// Builds a commit in a temporary folder with the site's own build: only what is committed counts, and the working folder is
// left alone. Packages and models are borrowed from this checkout instead of being downloaded again, so a commit that needs
// other packages is refused; whether the models are the commit's own is for the caller to ask (otherModels).
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('./', import.meta.url)), ROOT = fileURLToPath(new URL('../', import.meta.url)), PACKAGES = join(HERE, 'node_modules'), MODELS = join(HERE, 'public/models');
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const print = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

/** Lays out a commit in a temporary folder that lasts as long as this process, and returns its web/ folder. */
export function checkout(commit) {
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(1)); // so that 'exit' tidies up, however often Ctrl-C is pressed
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'cpbl-replay-'))), web = join(top, 'repo/web'), link = join(web, 'node_modules'), git = (...args) => execFileSync('git', args, { cwd: ROOT, env: { ...process.env, GIT_INDEX_FILE: join(top, 'index') } });
  process.on('exit', () => { if (existsSync(link)) unlinkSync(link); rmSync(top, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); }); // the link goes first, so that nothing behind it is touched
  git('read-tree', commit); git('checkout-index', '--all', `--prefix=${join(top, 'repo').replaceAll('\\', '/')}/`);
  const differ = otherPackages(web); if (differ.length) throw new Error(`The commit needs other packages than the ones installed here (${differ.slice(0, 5).join(', ')}${differ.length > 5 ? ', …' : ''}). Run "npm install" in web/, and commit package.json and package-lock.json if they changed.`);
  symlinkSync(PACKAGES, link, 'junction'); mkdirSync(join(web, 'public/models'), { recursive: true });
  for (const name of Object.keys(json(join(web, 'models.json')))) if (existsSync(join(MODELS, name))) copyFileSync(join(MODELS, name), join(web, 'public/models', name));
  return web;
}

/** Packages on which package.json, package-lock.json and what is installed here disagree. */
function otherPackages(web) {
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

/** Type check and build, as on the server. Fails with everything the build had to say. */
export const build = (web) => new Promise((done, fail) => {
  const p = spawn('npm run --silent build', { cwd: web, shell: true, env: { ...process.env, NO_COLOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }); let said = '';
  for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (d) => { said += d; });
  p.on('error', fail).on('close', (code) => (code ? fail(new Error(`The build failed:\n\n${said.trim()}`)) : done()));
});
