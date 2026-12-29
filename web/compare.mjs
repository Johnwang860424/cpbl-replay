// Serves two versions of the site side by side, to see what a change did, and runs the checks that compare them.
//   npm run compare             main at /old/, the working folder as it is now at /new/
//   npm run compare <commit>    another commit at /old/
// It uses port 4810, or the one in the environment variable PORT (0: any free one), and stops when that is taken.
// In the console of the page it names (compare.html):
//   await start('compare')      runs tools/compare.js in the background, as it is in the working folder now; the others are in CHECKS (commit-build.mjs).
//                               compare, layout and controls look at both versions themselves, the others are run in one after the other and their findings held against each other
//   await start('motion', 'new')  runs one of those others in the new version only
//   result()                    whether it is still running and how far it is, what it found, or why it failed
//   await rebuild()             builds the working folder again and serves that at /new/; when it cannot be built it says why, and /new/ stays as it was
// From a command line, `curl http://127.0.0.1:4810/result` waits until the check that was started last is over and prints what result() says then. It ends
// also when no check was started, or some ten seconds after the page of a running one has gone (thirty when the end of its connection gets lost), and says so.
// The old version gets the models it was made for if all of them are on this disk: in public/models, or in ../assets/models under the names they have in the bucket (README.md).
// Otherwise it gets the ones that were here at the last build, like the new one, and what a change of models does does not show.
// No version is replaced while a check runs, or for some ten seconds after its page has gone, and no check starts during a rebuild. Games that are only on this disk
// at the last build are there for both versions.
// Both versions are kept in memory: once they are served, nothing is left on disk.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKS, build, checkout, firstFew, otherModels, otherPackages, scratch } from './commit-build.mjs';

const HERE = fileURLToPath(new URL('./', import.meta.url)), PORT = process.env.PORT || '4810', name = process.argv[2] ?? 'main';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
const stop = (why) => { console.error(`\ncompare: ${why}\n`); process.exit(1); };
const load = (dir) => new Map(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => { const path = join(f.parentPath, f.name); return [path.slice(dir.length + 1).replaceAll('\\', '/'), readFileSync(path)]; }));
/** The sources of a version, for some tools to read: they go beside it at src/. To be taken before the build begins. */
const sources = (web) => new Map([...load(join(web, 'src'))].map(([path, body]) => [`src/${path}`, body]));
/** A source as a module that a browser can load. */
const asModule = (path, text) => (path.endsWith('.json') ? `export default ${text}` : stripTypeScriptTypes(text).replaceAll("from 'three'", "from '/three/three.module.js'"));
const lock = () => readFileSync(join(HERE, 'package-lock.json'), 'utf8');

if (!/^\d{1,5}$/.test(PORT) || PORT > 65535) stop(`PORT has to be a number from 0 to 65535, not ${PORT}.`);
let commit; try { commit = execFileSync('git', ['rev-parse', '--verify', '--quiet', '--end-of-options', `${name}^{commit}`], { cwd: HERE, encoding: 'utf8' }).trim(); } catch { stop(`there is no commit called ${name}.`); }
const served = { old: new Map(), new: new Map() }, checks = new Set(); let rebuilding = true; // until both are there for the first time
/** Whether the old version has the models it was made for. */
let ownModels = false;
/** A file of a version. The old one gets the games it does not have from the new one, and its models if it has not its own. */
const find = (side, path) => (side === 'old' && path.startsWith('models/') && !ownModels ? served.new.get(path) : served[side].get(path) ?? (path.startsWith('games/') ? served.new.get(path) : undefined));
const packagesFit = (who, dir) => { const p = otherPackages(dir); if (p.length) throw new Error(`${who} needs other packages than the ones installed here (${firstFew(p)}), so the two cannot be built alike. Run "npm install" if yours are out of date; otherwise compare with a commit that uses the same ones.`); };
const modelsAreHere = (names) => { const gone = [...new Set(names)].filter((n) => !existsSync(join(HERE, 'public/models', n))); if (gone.length) throw new Error(`Models are missing here (${firstFew(gone)}). Get them with "npm run models" first.`); };

/** Puts the working folder as it is now at /new/, all at once, or throws and leaves /new/ alone. */
const rebuild = async () => {
  if (lock() !== locked) throw new Error('package-lock.json has changed since the old version was built. Stop this and run "npm run compare" again.');
  packagesFit('The working folder', HERE); modelsAreHere(otherModels(HERE)); const { top, tidy } = scratch(), out = join(top, 'new');
  let next; try { const own = sources(HERE); await build(HERE, out); next = new Map([...load(out), ...own]); } finally { tidy(); } served.new = next;
};
/** What the page told of the check that was started last, and when anything was last heard of it. `body` is there once it is over. */
let last = null; const GONE = 10000; // ms without its page, which needs a moment to load itself again or to say what came of it
const heard = () => { if (last) last.heard = performance.now(); }, gone = () => !last.body && !checks.size && performance.now() - last.heard > GONE; // any tab's check counts, so with two of them going it may take until the other is over
const server = createServer(async (q, r) => {
  const say = (code, text) => r.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end(text), send = (path, body) => (body ? r.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'content-length': body.length, 'cache-control': 'no-store' }).end(body) : say(404, 'There is nothing here.'));
  let path; try { path = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { return say(400, 'What is that?'); }
  if (path === '/check') { // stays open for as long as a check runs, and closes by itself with its page
    if (rebuilding) return say(409, 'The new version is being built. Start the check when that is over.');
    checks.add(r); heard(); r.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).write('go');
    const beat = setInterval(() => r.write('.'), 1000); r.on('close', () => { clearInterval(beat); checks.delete(r); heard(); }); return; // the end of a local connection gets lost now and then (#45): only a write that nobody takes shows it, some 20 s later
  }
  if (path === '/result') {
    if (q.method === 'POST') { // a check begins, or is over; one that another has taken the place of has nothing more to say
      let body = ''; try { for await (const d of q.setEncoding('utf8')) body += d; } catch { return; /* cut off: the page tells again */ }
      let begins; try { begins = JSON.parse(body).state === 'running'; } catch { return say(400, 'That is no result.'); } const id = new URL(q.url, 'http://x').searchParams.get('id'); if (begins) last = { id }; else if (last?.id === id) last.body = body; heard(); return say(200, 'Noted.');
    }
    if (!last) return say(404, 'No check was started yet: call start() in the page first.'); let left = false; r.on('close', () => { left = true; });
    while (!left && !last.body && !gone()) await new Promise((f) => setTimeout(f, 100)); if (left) return;
    return last.body ? send('result.json', Buffer.from(`${JSON.stringify(JSON.parse(last.body), null, 2)}\n`)) : say(410, 'Nothing was heard of the page any more before the check was over: it was probably closed or loaded again. If it is still open, look at result() there before you start the check again.');
  }
  if (path === '/rebuild') {
    if (q.method !== 'POST') return say(405, 'Use POST.'); if (rebuilding) return say(409, 'A build is going on already.'); if (checks.size || (last && !last.body && !gone())) return say(409, 'A check is running, so the new version stays until it is over. See result().');
    rebuilding = true; const t0 = performance.now(); console.log('compare: building the working folder again…');
    try { await rebuild(); rebuilding = false; console.log('compare: /new/ is the working folder as it was just now.'); return say(200, `Rebuilt in ${((performance.now() - t0) / 1000).toFixed(1)} s: /new/ is the working folder as it was just now.`); } catch (e) { rebuilding = false; console.error(`compare: /new/ stays as it was. ${e.message}`); return say(500, `/new/ stays as it was. ${e.message}`); }
  }
  if (path === '/') return send('index.html', Buffer.from(readFileSync(join(HERE, 'compare.html'), 'utf8').replace('{{old}}', () => `${name.replace(/[&<]/g, '')} (${commit.slice(0, 7)})`)));
  const tool = /^\/tools\/(\w+)\.js$/.exec(path)?.[1]; if (CHECKS.includes(tool)) return send(`${tool}.js`, readFileSync(join(HERE, `../tools/${tool}.js`)));
  const three = /^\/three\/(three\.(?:module|core)\.js)$/.exec(path)?.[1]; if (three) return send(three, readFileSync(join(HERE, 'node_modules/three/build', three))); // for src/: both versions have the same packages
  const [, side, rest] = /^\/(old|new)\/(.*)$/.exec(path) ?? [], file = rest === '' || rest?.endsWith('/') ? `${rest}index.html` : rest; if (/^src\/.*\.(ts|json)$/.test(file) && find(side, file)) try { return send('module.js', Buffer.from(asModule(file, `${find(side, file)}`))); } catch (e) { return say(500, `${file} cannot be loaded by itself: ${e.message}`); }
  return side ? send(file, find(side, file)) : say(404, 'There is nothing here.');
});
server.keepAliveTimeout = 0; // never closes an idle connection: the browser does not always notice, and what it then asks for on that one never comes
await new Promise((done) => server.once('error', (e) => stop(e.code === 'EADDRINUSE' ? `port ${PORT} is taken, probably by another compare. Stop that one first, or choose another port with the environment variable PORT.` : e.message)).listen(+PORT, '127.0.0.1', done)); // before the work, not after
const AT = `http://127.0.0.1:${server.address().port}`;
const locked = lock();
try {
  const { web, tidy, own } = checkout(commit), out = join(web, '../../new'); packagesFit(name, web); packagesFit('The working folder', HERE);
  ownModels = own; const models = own ? [] : otherModels(web); modelsAreHere([...models, ...otherModels(HERE)]);
  if (models.length) console.log(`compare: ${name} was made for other models than the ones here (${firstFew(models)}). Both versions get the ones here, so what the models changed does not show.`);
  console.log(`compare: building ${name} (${commit.slice(0, 7)}) and the working folder…`);
  const texts = [sources(web), sources(HERE)], built = await Promise.allSettled([build(web), build(HERE, out)]), bad = built.findIndex((b) => b.reason); // both have to be over before the folder can go
  if (bad >= 0) throw new Error(`${[name, 'The working folder'][bad]}: ${built[bad].reason.message}`);
  served.old = new Map([...load(join(web, 'dist')), ...texts[0]]); served.new = new Map([...load(out), ...texts[1]]); tidy();
} catch (e) { stop(e.message); }
rebuilding = false;
console.log(`compare: ready. Open ${AT}/ and run await start('compare') there, then result(), and the same with ${CHECKS.slice(1).join(', ')}, and await rebuild() after a change. To wait for a check from a command line: curl ${AT}/result\n  old  ${AT}/old/\n  new  ${AT}/new/\nCtrl-C to stop.`);
