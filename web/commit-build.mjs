// Builds a commit in a temporary folder with the site's own build: only what is committed counts, and the working folder is
// left alone. Packages and models are borrowed from this checkout instead of being downloaded again, so ask first
// whether they are the ones the commit needs (otherPackages, otherModels). compare.mjs builds the working folder with it too,
// and pre-push.mjs runs `npm test` there (runTests).
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('./', import.meta.url)), ROOT = fileURLToPath(new URL('../', import.meta.url)), PACKAGES = join(HERE, 'node_modules'), MODELS = join(HERE, 'public/models'), KEPT = join(ROOT, 'assets/models');
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
/** For messages: the start of a list that may be long. */
export const firstFew = (list) => `${list.slice(0, 5).join(', ')}${list.length > 5 ? ', …' : ''}`;
const print = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

const running = new Set(); let ending = false;
/** Ends the process, but not before the last build or test run is over: a build that goes on would write into a folder that is already gone. */
const end = async () => { ending = true; await Promise.allSettled(running); process.exit(1); };

let watching = false;
/** From now on an interruption goes through end(), however often Ctrl-C is pressed. */
const watch = () => { if (!watching) for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, end); watching = true; };
/** A temporary folder that goes with tidy(), or at the latest with this process. `link` says where in it a link to a folder elsewhere will be, if there will be one. */
export function scratch(link = '') {
  watch(); /* so that 'exit' tidies up */ const top = realpathSync(mkdtempSync(join(tmpdir(), 'cpbl-replay-')));
  const tidy = () => { // the link goes first, so that nothing behind it is touched; whatever has just let go of the folder may need a moment
    for (let i = 0; ; i++) try { if (link && existsSync(join(top, link))) unlinkSync(join(top, link)); rmSync(top, { recursive: true, force: true }); return void process.off('exit', tidy); } catch (e) { if (i === 100) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); }
  };
  process.on('exit', tidy); return { top, tidy };
}

/** What a model is called in the bucket: its name with the start of its fingerprint. */
export const remote = (name, hash) => name.replace(/(\.\w+)$/, `.${hash.slice(0, 12)}$1`);
/** The files of a models.json, by name, if every one of them is on this disk: among the models in use here, or in assets/models under the name it has in the bucket. */
function ownModels(list) {
  const at = Object.entries(list).map(([name, hash]) => [name, [join(MODELS, name), join(KEPT, remote(name, hash))].find((p) => existsSync(p) && print(p) === hash)]);
  return at.every(([, p]) => p) ? new Map(at) : null;
}

/** Lays out a commit in a temporary folder and returns its web/ folder, and whether it got the models it was made for; if not, it got the ones in use here. The folder goes as in scratch(). */
export function checkout(commit) {
  const { top, tidy } = scratch('repo/web/node_modules'), web = join(top, 'repo/web'), link = join(web, 'node_modules'), git = (...args) => execFileSync('git', args, { cwd: ROOT, env: { ...process.env, GIT_INDEX_FILE: join(top, 'index') } });
  git('read-tree', commit); git('checkout-index', '--all', `--prefix=${join(top, 'repo').replaceAll('\\', '/')}/`);
  if (!existsSync(join(web, 'models.json'))) throw new Error('The commit is from before models.json, so nobody can tell which models it needs.');
  symlinkSync(PACKAGES, link, 'junction'); mkdirSync(join(web, 'public/models'), { recursive: true });
  const list = json(join(web, 'models.json')), own = ownModels(list);
  for (const name of Object.keys(list)) { const from = own?.get(name) ?? join(MODELS, name); if (existsSync(from)) copyFileSync(from, join(web, 'public/models', name)); }
  return { web, tidy, own: !!own };
}

/** Packages on which a web/ folder's package.json, its package-lock.json and what is installed here disagree. */
export function otherPackages(web) {
  const wish = json(join(web, 'package.json')), lock = json(join(web, 'package-lock.json')).packages, at = join(PACKAGES, '.package-lock.json'), have = existsSync(at) ? json(at).packages : {};
  const unlocked = ['dependencies', 'devDependencies'].flatMap((k) => Object.keys({ ...wish[k], ...lock[''][k] }).filter((n) => wish[k]?.[n] !== lock[''][k]?.[n]));
  const other = Object.keys({ ...lock, ...have }).filter((k) => k && lock[k]?.version !== have[k]?.version && !(lock[k]?.optional && !have[k])); // optional ones are for other systems
  return [...new Set([...unlocked, ...other.map((k) => k.replace(/^node_modules\//, ''))])];
}

/** Models here that are not the ones the commit's models.json describes, missing and unlisted ones included. */
export function otherModels(web) {
  const list = json(join(web, 'models.json')), have = existsSync(MODELS) ? readdirSync(MODELS) : [];
  return [...new Set([...Object.keys(list), ...have])].filter((n) => !have.includes(n) || print(join(MODELS, n)) !== list[n]);
}

/** Runs an npm command in a web/ folder. When it fails, so does this, with `failed` and everything it had to say. */
function npm(web, command, failed) {
  watch();
  const b = new Promise((done, fail) => {
    const p = spawn(`npm ${command}`, { cwd: web, shell: true, env: { ...process.env, NO_COLOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }); let said = '';
    for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (d) => { said += d; });
    p.on('error', fail).on('close', (code) => (code ? fail(new Error(`${failed}:\n\n${said.trim()}`)) : done()));
  });
  running.add(b); return b.finally(() => { running.delete(b); return ending ? new Promise(() => {}) : undefined; }); // once the end has come, nobody goes on from here
}

/** Type check and build, as on the server, into dist/ or another folder. */
export const build = (web, out) => npm(web, `run --silent build${out ? ` -- --emptyOutDir --outDir "${out}"` : ''}`, 'The build failed');
/** The files of tools/ that the page of `npm run compare` can run, by name. */
export const CHECKS = ['compare', 'layout', 'controls', 'motion', 'catching', 'gear', 'batting', 'sheet'];
/** What `npm test` covers, apart from the rest of the site's own src/ and public/, which it only builds, as git pathspecs from the top of the repository: a push that changes any of it has to pass the tests (pre-push.mjs), and they run on it as it is in the working folder (throwaway.mjs). */
export const TESTED = [':/.githooks', ':/.gitignore', ':(top,glob)web/*.mjs', ':/web/compare.html', ':/web/package.json', ':/web/package-lock.json', ':/web/models.json', ':/web/index.html', ':/web/vite.config.ts', ':/web/tsconfig.json', ':/web/src/outline.ts', ':/web/src/plan.ts', ':/web/src/diamond.ts', ':/web/src/maths.ts', ':/web/src/hands.json', ':(top,glob)tools/*.js'];
/** Everything `npm test` runs: the tests of these scripts, which need a repository to clone (so not for the folder of checkout()), those of tools/, those of the ground plan, the field and the decks, and where home runs come down on them. */
export const runTests = (web) => npm(web, 'test --silent', 'The tests failed');
