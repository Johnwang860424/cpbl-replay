// For the tests: throwaway clones that push to a throwaway remote on this disk, never to the real one. They hold the scripts as they are in
// the working folder, committed or not, and their own copies of the models. The packages are only linked to.
import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url)), PACKAGES = join(ROOT, 'web/node_modules'), top = realpathSync(mkdtempSync(join(tmpdir(), 'cpbl-test-'))), clones = [];
writeFileSync(join(top, 'gitconfig'), '[user]\n\tname = test\n\temail = test@example.invalid\n[receive]\n\tdenyDeleteCurrent = ignore\n[init]\n\tdefaultBranch = main\n');
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|NODE_|npm_)/i.test(k))); // nothing from a hook, a test runner or npm around us
export const env = { ...clean, GIT_CONFIG_GLOBAL: join(top, 'gitconfig'), GIT_CEILING_DIRECTORIES: top };

/** Runs a program to its end; a failure is an answer like any other. */
export const run = (file, args, { input, ...o }) => new Promise((done) => { const p = execFile(file, args, { env, ...o }, (e, out, err) => done({ code: e ? e.code ?? 1 : 0, said: out + err })); p.stdin.on('error', () => {}).end(input); });
const git = async (cwd, ...args) => { const r = await run('git', args, { cwd }); if (r.code) throw new Error(`git ${args.join(' ')}: ${r.said}`); return r.said.trim(); };
/** Every file with its size and time: enough to notice that one was touched. */
const list = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.parentPath.includes('.vite')).map((f) => { const p = join(f.parentPath, f.name), s = statSync(p); return `${p} ${s.size} ${s.mtimeMs}`; }).sort().join('\n');
const packages = list(PACKAGES);

const base = (async () => {
  const from = join(top, 'base'); await git(top, 'clone', '-q', ROOT, from); await git(from, 'switch', '-q', '-C', 'main');
  for (const f of ['.githooks', 'web/package.json', 'web/package-lock.json', 'web/models.json', ...readdirSync(join(ROOT, 'web')).filter((n) => n.endsWith('.mjs')).map((n) => `web/${n}`)]) cpSync(join(ROOT, f), join(from, f), { recursive: true });
  await git(from, 'add', '-A'); await git(from, 'commit', '-q', '--allow-empty', '-m', 'as in the working folder'); return from;
})();

/** A clone of its own, on main, with a remote and a temporary folder of its own. */
export async function clone() {
  const dir = join(top, String(clones.length)), web = join(dir, 'repo/web'), repo = join(dir, 'repo'), remote = join(dir, 'remote.git'), temp = join(dir, 'temp'), link = join(web, 'node_modules'); clones.push({ temp, link }); mkdirSync(temp, { recursive: true });
  await git(top, 'clone', '-q', '--bare', '--single-branch', '--branch', 'main', await base, remote); await git(dir, 'clone', '-q', remote, repo); await git(repo, 'config', 'core.hooksPath', '.githooks');
  symlinkSync(PACKAGES, link, 'junction'); cpSync(join(ROOT, 'web/public/models'), join(web, 'public/models'), { recursive: true });
  const o = { env: { ...env, TEMP: temp, TMP: temp, TMPDIR: temp } }, path = (f) => join(repo, f);
  const c = {
    repo, web, temp, env: o.env, git: (...args) => git(repo, ...args),
    write: (f, text) => writeFileSync(path(f), text), edit: (f, change) => writeFileSync(path(f), change(readFileSync(path(f), 'utf8'))), remove: (f) => rmSync(path(f)),
    commit: async () => { await git(repo, 'add', '-A'); await git(repo, 'commit', '-q', '-m', 'a change'); },
    main: () => git(remote, 'for-each-ref', '--format=%(objectname)', 'refs/heads/main'),
    /** What no check may change: files, changes not committed yet, models. */
    state: async () => [await git(repo, 'status', '--porcelain'), await git(repo, 'diff', 'HEAD'), list(join(web, 'public/models'))].join('\n'),
    left: () => readdirSync(temp).filter((n) => n.startsWith('cpbl-replay-')),
    push: (...args) => run('git', ['push', 'origin', ...args], { cwd: repo, ...o }),
    /** One of the scripts by itself. With `stop`, it is told to stop from that many milliseconds on, over and over, while its builds are told nothing. */
    script: (name, args = [], { stop, input } = {}) => run(process.execPath, [...(stop === undefined ? [] : ['--import', `data:text/javascript,setTimeout(()=>setInterval(()=>process.emit('SIGINT'),50),${stop})`]), name, ...args], { cwd: web, input, ...o }),
    start: (name, args = []) => spawn(process.execPath, [name, ...args], { cwd: web, stdio: ['ignore', 'pipe', 'pipe'], ...o }),
  };
  return c;
}

/** To be called last: says what was left behind or touched, a moment later so that stragglers show, and removes everything. */
export async function finish() {
  await new Promise((r) => setTimeout(r, 2500));
  const wrong = clones.flatMap(({ temp }) => readdirSync(temp).filter((n) => n.startsWith('cpbl-replay-')).map((n) => `left behind: ${join(temp, n)}`)); if (list(PACKAGES) !== packages) wrong.push('web/node_modules was changed');
  for (const { link } of clones) if (existsSync(link)) unlinkSync(link); // first, so that nothing behind it is touched
  rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); if (wrong.length) throw new Error(wrong.join('\n'));
}
