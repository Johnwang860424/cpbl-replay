// What `npm run compare` serves and when it refuses. What tools/compare.js finds in the browser is not tested here.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { clone, finish } from './throwaway.mjs';

const PORT = 4810, RUN = 'web/src/run.ts', wrong = (s) => `${s}\nexport const wrong: number = 'text';\n`, title = (t) => (s) => s.replace(/<title>[^<]*/, `<title>${t}`);
const other = (s) => { const j = JSON.parse(s); j.packages['node_modules/three'].version = '0.0.1'; return JSON.stringify(j, null, 2); };
const hold = async () => { const s = createServer(); s.listen(PORT, '127.0.0.1'); await once(s, 'listening'); return () => new Promise((r) => s.close(r)); };
const page = async (path) => { const r = await fetch(`http://127.0.0.1:${PORT}${path}`); return { status: r.status, text: await r.text() }; };

let last = Promise.resolve();
/** The port is always the same: whatever needs it waits for its turn, and only the preparations run side by side. */
const alone = (f) => { const mine = last.then(f); last = mine.catch(() => {}); return mine; };

before(async () => { try { await (await hold())(); } catch { throw new Error(`Port ${PORT} is taken: stop the "npm run compare" that is running, then test again.`); } });
after(finish);

/** Starts it, waits until it serves, looks, and stops it. */
const serving = (c, args, look) => alone(async () => {
  const p = c.start('compare.mjs', args), over = once(p, 'exit'); let said = ''; for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (d) => { said += d; });
  try { while (!/ready/.test(said)) { if (p.exitCode !== null) throw new Error(said); await new Promise((r) => setTimeout(r, 30)); } await look(); } finally { p.kill(); await over; }
});

describe('npm run compare', { concurrency: 4 }, () => {
  test('serves main and the working folder, unfinished work included', async () => {
    const c = await clone(); c.edit('web/index.html', title('changed')); c.write('web/public/loose.txt', 'loose'); const was = await c.state();
    await serving(c, [], async () => {
      const [old, now] = await Promise.all([page('/old/'), page('/new/')]); assert.doesNotMatch(old.text, /<title>changed/); assert.match(now.text, /<title>changed/);
      assert.equal((await page('/old/loose.txt')).status, 404); assert.equal((await page('/new/loose.txt')).text, 'loose'); assert.equal((await page(`/old/${/assets\/[^"]+\.js/.exec(old.text)[0]}`)).status, 200); assert.equal((await page('/new/models/player.glb')).status, 200);
      assert.deepEqual(c.left(), [], 'on disk while serving');
    });
    assert.equal(await c.state(), was);
  });
  test('serves another commit when it is named', async () => {
    const c = await clone(); c.edit('web/index.html', title('second')); await c.commit(); c.edit('web/index.html', title('third')); await c.commit();
    await serving(c, ['HEAD~1'], async () => { assert.match((await page('/old/')).text, /<title>second/); assert.match((await page('/new/')).text, /<title>third/); });
  });

  /** Name, what is done before, the commit named, what it has to say. */
  const refuses = [
    ['an unknown commit', async () => {}, ['nowhere'], /no commit called nowhere/],
    ['other packages in the commit', async (c) => { c.edit('web/package-lock.json', other); await c.commit(); await c.git('checkout', '-q', 'HEAD~1', '--', 'web/package-lock.json'); }, ['HEAD'], /HEAD needs other packages[^]*three/],
    ['other packages in the working folder', async (c) => c.edit('web/package-lock.json', other), [], /The working folder needs other packages[^]*three/],
    ['a missing model', async (c) => c.remove('web/public/models/light.webp'), [], /missing here \(light\.webp\)[^]*npm run models/],
    ['a commit that cannot be built', async (c) => { c.edit(RUN, wrong); await c.commit(); await c.git('checkout', '-q', 'HEAD~1', '--', RUN); }, ['HEAD'], /HEAD: The build failed[^]*TS2322/],
    ['a working folder that cannot be built', async (c) => c.edit(RUN, wrong), [], /The working folder: The build failed[^]*TS2322/],
  ];
  for (const [name, prepare, args, says] of refuses) test(`refuses: ${name}`, async () => {
    const c = await clone(); await prepare(c); const was = await c.state(), r = await alone(() => c.script('compare.mjs', args)); assert.equal(r.code, 1, r.said); assert.match(r.said, says); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
  });
  test('refuses: a port that is taken', async () => {
    const c = await clone(), r = await alone(async () => { const free = await hold(); try { return await c.script('compare.mjs'); } finally { await free(); } }); assert.equal(r.code, 1, r.said); assert.match(r.said, /port 4810 is taken/);
  });
  for (const stop of [0, 300, 700]) test(`leaves nothing behind when interrupted from ${stop} ms on`, async () => {
    const c = await clone(), was = await c.state(), r = await alone(() => c.script('compare.mjs', [], { stop })); assert.equal(r.code, 1, r.said); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
  });
});
