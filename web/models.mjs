// The 3D models are not in the repo: they contain Mixamo work, which may be shown on a site but not handed out as files.
// models.json lists each one with its fingerprint; the files live in a bucket under names that carry it, so any commit
// can be built with exactly the models it was made for.
//   node models.mjs        fetch what is missing (runs before every build; needs MODELS_URL)
//   node models.mjs pack   after rebuilding models: update models.json and lay out the files to upload in ../assets/upload
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';

const HERE = new URL('./', import.meta.url), DIR = new URL('public/models/', HERE), LIST = new URL('models.json', HERE), UP = new URL('../assets/upload/', HERE);
const print = (b) => createHash('sha256').update(b).digest('hex');
const remote = (name, hash) => name.replace(/(\.\w+)$/, `.${hash.slice(0, 12)}$1`);
const local = (name) => readFile(new URL(name, DIR)).catch(() => null);

if (process.argv[2] === 'pack') {
  const list = {}; await rm(UP, { recursive: true, force: true }); await mkdir(UP, { recursive: true });
  for (const name of (await readdir(DIR)).sort()) { const b = await readFile(new URL(name, DIR)); list[name] = print(b); await copyFile(new URL(name, DIR), new URL(remote(name, list[name]), UP)); console.log(remote(name, list[name]), `${Math.ceil(b.length / 1024)} KB`); }
  await writeFile(LIST, JSON.stringify(list, null, 2) + '\n'); console.log('Upload everything in assets/upload to the bucket, then commit models.json.');
} else {
  const list = JSON.parse(await readFile(LIST, 'utf8')), base = process.env.MODELS_URL?.trim().replace(/\/+$/, ''); await mkdir(DIR, { recursive: true });
  const stop = (why) => { console.error(`\nmodels: ${why}\n`); process.exit(1); };
  for (const [name, hash] of Object.entries(list)) {
    const have = await local(name); if (have && print(have) === hash) continue;
    if (have && !process.env.CI) { console.warn(`models: ${name} differs from models.json; using the local one. Run "npm run models:pack" before publishing.`); continue; }
    if (!base) stop(`${name} is missing and MODELS_URL is not set. Set it to the public address of the bucket that holds the models.`);
    const url = `${base}/${remote(name, hash)}`; let r, b;
    for (let i = 0; i < 3; i++) { try { r = await fetch(url, { signal: AbortSignal.timeout(60000) }); b = r.ok ? Buffer.from(await r.arrayBuffer()) : null; if (b || r.status === 404) break; } catch (e) { r = { status: e.cause?.code ?? e.message }; } await new Promise((f) => setTimeout(f, 1000 * (i + 1))); }
    if (!b) stop(`could not download ${remote(name, hash)} (${r.status}). Is it in the bucket, and is the bucket public?`);
    if (print(b) !== hash) stop(`${remote(name, hash)} is not the file models.json describes.`);
    await writeFile(new URL(name, DIR), b); console.log(`models: ${name} ${Math.ceil(b.length / 1024)} KB`);
  }
}
