// For the tests: throwaway clones that push to a throwaway remote on this disk, never to the real one. What the tests cover (TESTED) is in them as it
// is in the working folder, committed or not, the rest as in the last commit, and they have their own copies of the models. The packages are only linked to.
import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TESTED } from './commit-build.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url)), PACKAGES = join(ROOT, 'web/node_modules'), top = realpathSync(mkdtempSync(join(tmpdir(), 'cpbl-test-'))), clones = [];
writeFileSync(join(top, 'gitconfig'), '[user]\n\tname = test\n\temail = test@example.invalid\n[receive]\n\tdenyDeleteCurrent = ignore\n[init]\n\tdefaultBranch = main\n');
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|NODE_|npm_|PORT$)/i.test(k))); // nothing from a hook, a test runner, npm or a chosen port around us
export const env = { ...clean, GIT_CONFIG_GLOBAL: join(top, 'gitconfig'), GIT_CEILING_DIRECTORIES: top, NODE_DISABLE_COMPILE_CACHE: '1' }; // npm's cache would look like something left behind

/** As long as anything here may take, in milliseconds. */
export const LIMIT = 20000;
/** Runs a program to its end, or until LIMIT; a failure is an answer like any other. */
export const run = (file, args, { input, ...o }) => new Promise((done) => { const p = execFile(file, args, { env, timeout: LIMIT, killSignal: 'SIGKILL', ...o }, (e, out, err) => done({ code: e?.killed ? 'stopped: took too long' : e ? e.code ?? 1 : 0, said: out + err })); p.stdin.on('error', () => {}).end(input); });
const git = async (cwd, ...args) => { const r = await run('git', args, { cwd }); if (r.code) throw new Error(`git ${args.join(' ')}: ${r.said}`); return r.said.trim(); };
/** Every file with its size and time, enough to notice that one was touched, except in folders that change by themselves. */
const list = (dir, except) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !except.test(f.parentPath.slice(dir.length))).map((f) => { const p = join(f.parentPath, f.name), s = statSync(p); return `${p} ${s.size} ${s.mtimeMs}`; }).sort().join('\n');
const CACHE = /[\\/]\.vite/, packages = list(PACKAGES, CACHE); // vite's own

/** Changes to a file that a build or a check has to notice. */
export const RUN = 'web/src/run.ts', LOCK = 'web/package-lock.json', typeError = (s) => `${s}\nexport const wrong: number = 'text';\n`;
export const otherThree = (s) => { const j = JSON.parse(s); j.packages['node_modules/three'].version = '0.0.1'; return JSON.stringify(j, null, 2); };

const base = (async () => {
  const from = join(top, 'base'); await git(top, 'clone', '-q', '--no-hardlinks', ROOT, from); await git(from, 'switch', '-q', '-C', 'main');
  for (const f of (await git(ROOT, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...TESTED)).split('\0').filter(Boolean)) if (existsSync(join(ROOT, f))) cpSync(join(ROOT, f), join(from, f)); else rmSync(join(from, f), { force: true });
  await git(from, 'add', '-A'); await git(from, 'commit', '-q', '--allow-empty', '-m', 'as in the working folder'); return from;
})();

/** A clone of its own, on main, with a remote and a temporary folder of its own. */
export async function clone() {
  const dir = join(top, String(clones.length)), web = join(dir, 'repo/web'), repo = join(dir, 'repo'), remote = join(dir, 'remote.git'), temp = join(dir, 'temp'), link = join(web, 'node_modules'); clones.push({ temp, link }); mkdirSync(temp, { recursive: true });
  await git(top, 'clone', '-q', '--no-hardlinks', '--bare', '--single-branch', '--branch', 'main', await base, remote); await git(dir, 'clone', '-q', '--no-hardlinks', remote, repo); await git(repo, 'config', 'core.hooksPath', '.githooks');
  writeFileSync(join(repo, '.git/info/exclude'), 'node_modules\n'); // .gitignore means the folder, not a link to it
  symlinkSync(PACKAGES, link, 'junction'); cpSync(join(ROOT, 'web/public/models'), join(web, 'public/models'), { recursive: true });
  const o = { env: { ...env, TEMP: temp, TMP: temp, TMPDIR: temp } }, path = (f) => join(repo, f), on = (port) => (port === undefined ? o : { env: { ...o.env, PORT: String(port) } });
  const c = {
    web, temp, git: (...args) => git(repo, ...args),
    write: (f, text) => { mkdirSync(dirname(path(f)), { recursive: true }); writeFileSync(path(f), text); }, edit: (f, change) => writeFileSync(path(f), change(readFileSync(path(f), 'utf8'))), remove: (f) => rmSync(path(f)),
    commit: async () => { await git(repo, 'add', '-A'); await git(repo, 'commit', '-q', '-m', 'a change'); },
    main: () => git(remote, 'for-each-ref', '--format=%(objectname)', 'refs/heads/main'),
    /** What no check may change: what is staged, and every file, ignored ones and models included, packages aside (finish looks at those). */
    state: async () => `${await git(repo, 'status', '--porcelain')}\n${list(repo, /^[\\/](\.git|web[\\/]node_modules)([\\/]|$)/)}`,
    left: () => readdirSync(temp),
    push: (...args) => run('git', ['push', 'origin', ...args], { cwd: repo, ...o }),
    /** One of the scripts by itself. With `stop`, it is told to stop from that many milliseconds on, over and over, while its builds are told nothing. `port` is what PORT says; without it there is no PORT. */
    script: (name, args = [], { stop, input, port } = {}) => run(process.execPath, [...(stop === undefined ? [] : ['--import', `data:text/javascript,setTimeout(()=>setInterval(()=>process.emit('SIGINT'),50),${stop})`]), name, ...args], { cwd: web, input, ...on(port) }),
    start: (name, args = [], { port } = {}) => spawn(process.execPath, [name, ...args], { cwd: web, stdio: ['ignore', 'pipe', 'pipe'], ...on(port) }),
  };
  return c;
}

/** To be called last: says what was left behind or touched, a moment later so that stragglers show, and removes everything. */
export async function finish() {
  await new Promise((r) => setTimeout(r, 2500));
  const complaints = clones.flatMap(({ temp }) => readdirSync(temp).map((n) => `left behind: ${join(temp, n)}`)); if (list(PACKAGES, CACHE) !== packages) complaints.push('web/node_modules was changed');
  for (const { link } of clones) if (existsSync(link)) unlinkSync(link); // first, so that nothing behind it is touched
  // side by side, as one after the other takes much longer
  const gone = (dir) => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); await Promise.all(clones.map(({ temp }) => gone(dirname(temp)))); await gone(top);
  if (complaints.length) throw new Error(complaints.join('\n'));
}
