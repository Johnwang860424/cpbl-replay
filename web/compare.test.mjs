// What `npm run compare` serves and when it refuses. What its page does in the browser, and what the checks find there, is not tested here.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { LIMIT, LOCK, RUN, clone, finish, otherThree, typeError } from './throwaway.mjs';

const PORT = 4810, title = (t) => (s) => s.replace(/<title>[^<]*/, `<title>${t}`);
const hold = async () => { const s = createServer(); s.listen(PORT, '127.0.0.1'); await once(s, 'listening'); return () => new Promise((r) => s.close(r)); };
const page = async (path) => { const r = await fetch(`http://127.0.0.1:${PORT}${path}`); return { status: r.status, type: r.headers.get('content-type'), text: await r.text() }; };
const rebuild = async () => { const r = await fetch(`http://127.0.0.1:${PORT}/rebuild`, { method: 'POST' }); return { status: r.status, text: await r.text() }; };

let last = Promise.resolve();
/** The port is always the same: whatever needs it waits for its turn, and only the preparations run side by side. */
const alone = (f) => { const mine = last.then(f); last = mine.catch(() => {}); return mine; };

before(async () => { try { await (await hold())(); } catch { throw new Error(`Port ${PORT} is taken: stop the "npm run compare" that is running, then test again.`); } });
after(finish);

/** Starts it, waits until it serves, looks, and stops it. */
const serving = (c, args, look) => alone(async () => {
  const p = c.start('compare.mjs', args), over = once(p, 'exit'); let said = ''; for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (d) => { said += d; });
  try { for (const t0 = Date.now(); !/ready/.test(said); ) { if (p.exitCode !== null || Date.now() - t0 > LIMIT) throw new Error(`It does not serve: ${said}`); await new Promise((r) => setTimeout(r, 30)); } await look(); } finally { p.kill(); await over; }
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

  test('hands its page the checks as they are in the working folder', async () => {
    const c = await clone(); await serving(c, [], async () => {
      const top = await page('/'); assert.match(top.type, /text\/html/); assert.match(top.text, /old<\/a>: main \([0-9a-f]{7}\)/);
      c.edit('tools/layout.js', (s) => `// edited\n${s}`); for (const t of ['layout', 'compare']) assert.equal((await page(`/tools/${t}.js`)).text, readFileSync(join(c.web, `../tools/${t}.js`), 'utf8')); assert.equal((await page('/tools/nothing.js')).status, 404);
    });
  });
  test('rebuilds the working folder, and keeps the last good one when that fails', async () => {
    const c = await clone(); await serving(c, [], async () => {
      const old = (await page('/old/')).text; c.edit('web/index.html', title('second')); assert.doesNotMatch((await page('/new/')).text, /<title>second/, 'before it is told to');
      let r = await rebuild(); assert.equal(r.status, 200, r.text); const good = await page('/new/'), script = `/new/${/assets\/[^"]+\.js/.exec(good.text)[0]}`; assert.match(good.text, /<title>second/); assert.equal((await page('/old/')).text, old);
      const was = readFileSync(join(c.web, '../', RUN), 'utf8'); c.edit(RUN, typeError); c.edit('web/index.html', title('third')); r = await rebuild(); assert.equal(r.status, 500); assert.match(r.text, /stays as it was[^]*TS2322/); assert.equal((await page('/new/')).text, good.text); assert.equal((await page(script)).status, 200);
      c.write(RUN, was); r = await rebuild(); assert.equal(r.status, 200, r.text); assert.match((await page('/new/')).text, /<title>third/);
      c.edit(LOCK, otherThree); r = await rebuild(); assert.equal(r.status, 500); assert.match(r.text, /package-lock\.json has changed/); assert.deepEqual(c.left(), [], 'on disk while serving');
    });
  });
  test('replaces no version while a check runs, and starts no check during a rebuild', async () => {
    const c = await clone(); await serving(c, [], async () => {
      const check = new AbortController(); assert.equal((await fetch(`http://127.0.0.1:${PORT}/check`, { signal: check.signal })).status, 200); c.edit('web/index.html', title('second'));
      const r = await rebuild(); assert.equal(r.status, 409); assert.match(r.text, /A check is running/); assert.doesNotMatch((await page('/new/')).text, /<title>second/);
      check.abort(); let going; for (const t0 = Date.now(); ; await new Promise((f) => setTimeout(f, 30))) { going = rebuild(); const early = await Promise.race([going, new Promise((f) => setTimeout(f, 300))]); if (early?.status !== 409 || Date.now() - t0 > LIMIT) break; } // the server hears of the end a moment later
      assert.equal((await page('/check')).status, 409); assert.equal((await rebuild()).status, 409, 'a second one'); assert.equal((await going).status, 200); assert.match((await page('/new/')).text, /<title>second/);
    });
  });
  test('has the games that are only on this disk in both versions, and leaves them out of git', async () => {
    const c = await clone(), game = (n) => `web/public/games/${n}.json`; c.write(game('here'), '{"here":1}'); const tracked = await c.git('ls-files'), known = tracked.split('\n').find((f) => f.startsWith('web/public/games/')), was = readFileSync(join(c.web, '..', known), 'utf8'); c.write(known, '{"changed":1}');
    await serving(c, [], async () => {
      for (const side of ['old', 'new']) { const r = await page(`/${side}/games/here.json`); assert.equal(r.text, '{"here":1}', side); assert.match(r.type, /json/); assert.equal((await page(`/${side}/games/later.json`)).status, 404); }
      const path = known.replace('web/public', ''); assert.equal((await page(`/old${path}`)).text, was, 'one that is in git stays as it was there'); assert.equal((await page(`/new${path}`)).text, '{"changed":1}');
      c.write(game('later'), '{"later":1}'); assert.equal((await rebuild()).status, 200); for (const side of ['old', 'new']) assert.equal((await page(`/${side}/games/later.json`)).text, '{"later":1}', side);
    });
    assert.equal(await c.git('ls-files'), tracked);
  });

  /** Name, what is done before, the commit named, what it has to say. */
  const refuses = [
    ['an unknown commit', async () => {}, ['nowhere'], /no commit called nowhere/],
    ['other packages in the commit', async (c) => { c.edit(LOCK, otherThree); await c.commit(); await c.git('checkout', '-q', 'HEAD~1', '--', LOCK); }, ['HEAD'], /HEAD needs other packages[^]*three/],
    ['other packages in the working folder', async (c) => c.edit(LOCK, otherThree), [], /The working folder needs other packages[^]*three/],
    ['a missing model', async (c) => c.remove('web/public/models/light.webp'), [], /missing here \(light\.webp\)[^]*npm run models/],
    ['a commit that cannot be built', async (c) => { c.edit(RUN, typeError); await c.commit(); await c.git('checkout', '-q', 'HEAD~1', '--', RUN); }, ['HEAD'], /HEAD: The build failed[^]*TS2322/],
    ['a working folder that cannot be built', async (c) => c.edit(RUN, typeError), [], /The working folder: The build failed[^]*TS2322/],
  ];
  for (const [name, prepare, args, says] of refuses) test(`refuses: ${name}`, async () => {
    const c = await clone(); await prepare(c); const was = await c.state(), r = await alone(() => c.script('compare.mjs', args)); assert.equal(r.code, 1, r.said); assert.match(r.said, says); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
  });
  test('refuses: a port that is taken', async () => {
    const c = await clone(), r = await alone(async () => { const free = await hold(); try { return await c.script('compare.mjs'); } finally { await free(); } }); assert.equal(r.code, 1, r.said); assert.match(r.said, /port 4810 is taken/);
  });
  for (const stop of [0, 300, 700]) test(`leaves nothing behind when interrupted from ${stop} ms on`, async () => {
    const c = await clone(), was = await c.state(), r = await alone(() => c.script('compare.mjs', [], { stop })); assert.equal(r.code, 1, r.said); assert.match(r.said, /^compare: building main [^\n]*\s*$/); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
  });
});
