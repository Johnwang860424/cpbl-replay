// Serves two versions of the site side by side, to see what a change did to the plays.
//   npm run compare             main at /old/, the working folder as it is now at /new/
//   npm run compare <commit>    another commit at /old/
// Then paste tools/compare.js into the page. Both versions are kept in memory: once they are served, nothing is left on disk.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, checkout, firstFew, otherModels, otherPackages } from './commit-build.mjs';

const HERE = fileURLToPath(new URL('./', import.meta.url)), PORT = 4810, name = process.argv[2] ?? 'main';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
const stop = (why) => { console.error(`\ncompare: ${why}\n`); process.exit(1); };
const load = (dir, at) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => { const path = join(f.parentPath, f.name); return [at + path.slice(dir.length + 1).replaceAll('\\', '/'), readFileSync(path)]; });

let commit; try { commit = execFileSync('git', ['rev-parse', '--verify', '--quiet', '--end-of-options', `${name}^{commit}`], { cwd: HERE, encoding: 'utf8' }).trim(); } catch { stop(`there is no commit called ${name}.`); }
const files = new Map(), server = createServer((q, r) => {
  const path = decodeURIComponent(new URL(q.url, 'http://x').pathname), body = files.get(path.endsWith('/') ? `${path}index.html` : path);
  if (body) r.writeHead(200, { 'content-type': TYPES[extname(path) || '.html'] ?? 'application/octet-stream', 'content-length': body.length, 'cache-control': 'no-store' }).end(body); else r.writeHead(404).end();
});
await new Promise((done) => server.once('error', (e) => stop(e.code === 'EADDRINUSE' ? `port ${PORT} is taken, probably by another compare. Stop that one first.` : e.message)).listen(PORT, '127.0.0.1', done)); // before the work, not after
try {
  const { web, tidy } = checkout(commit), out = join(web, '../../new');
  for (const [who, dir] of [[name, web], ['The working folder', HERE]]) { const p = otherPackages(dir); if (p.length) throw new Error(`${who} needs other packages than the ones installed here (${firstFew(p)}), so the two cannot be built alike. Run "npm install" if yours are out of date; otherwise compare with a commit that uses the same ones.`); }
  const models = otherModels(web), gone = [...new Set([...models, ...otherModels(HERE)])].filter((n) => !existsSync(join(HERE, 'public/models', n))); if (gone.length) throw new Error(`Models are missing here (${firstFew(gone)}). Get them with "npm run models" first.`);
  if (models.length) console.log(`compare: ${name} was made for other models than the ones here (${firstFew(models)}). Both versions get the ones here, so what the models changed does not show.`);
  console.log(`compare: building ${name} (${commit.slice(0, 7)}) and the working folder…`);
  const built = await Promise.allSettled([build(web), build(HERE, out)]), bad = built.findIndex((b) => b.reason); // both have to be over before the folder can go
  if (bad >= 0) throw new Error(`${[name, 'The working folder'][bad]}: ${built[bad].reason.message}`);
  for (const f of [...load(join(web, 'dist'), '/old/'), ...load(out, '/new/')]) files.set(...f); tidy();
} catch (e) { stop(e.message); }
files.set('/index.html', Buffer.from(`<!doctype html><meta charset="utf-8"><title>compare</title><p>Paste tools/compare.js here.</p><p><a href="old/">old</a>: ${name.replace(/[&<]/g, '')} (${commit.slice(0, 7)})</p><p><a href="new/">new</a>: the working folder</p>`));
console.log(`compare: ready. Paste tools/compare.js into http://127.0.0.1:${PORT}/\n  old  http://127.0.0.1:${PORT}/old/\n  new  http://127.0.0.1:${PORT}/new/\nCtrl-C to stop.`);
