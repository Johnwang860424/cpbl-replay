// What `npm run compare` serves and when it refuses. What its page does in the browser, and what the checks find there, is not tested here.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, readdirSync } from 'node:fs';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { CHECKS, remote } from './commit-build.mjs';
import { LIMIT, LOCK, RUN, clone, finish, otherThree, typeError } from './throwaway.mjs';

const title = (t) => (s) => s.replace(/<title>[^<]*/, `<title>${t}`);
/** Takes a port, a free one unless it is named, and returns which one and how to let go of it. */
const hold = async (port = 0) => { const s = createServer(); s.listen(port, '127.0.0.1'); await once(s, 'listening'); return { port: s.address().port, free: () => new Promise((r) => s.close(r)) }; };
/** Makes a request, and again when it fails or hangs, as a local connection now and then does (#44). Whatever answer it gets counts, good or bad. */
const persist = async (request, wait) => { for (let i = 1; ; i++) { const c = new AbortController(), timer = setTimeout(() => c.abort(new Error(`No answer in ${wait} ms`)), wait); try { return await request(c); } catch (e) { if (i === 4) throw e; } finally { clearTimeout(timer); } } };
/** A whole answer. A rebuild whose answer got lost on the way is asked for again too: that can fail a test, but never pass one. */
const ask = (url, how, wait = 1000) => persist(async ({ signal }) => { const r = await fetch(url, { ...how, signal }); return { status: r.status, type: r.headers.get('content-type'), text: await r.text() }; }, wait);
/** Holds both versions as a running check does, until the function it returns is called. Not with fetch: when nobody keeps the answer, garbage collection may end the request too early. */
const holding = async (at) => { const [check, answer] = await persist(async ({ signal }) => { const q = get(`${at}/check`, { agent: false, signal }), [r] = await once(q, 'response'); return [q, r]; }, 1000); for (const s of [check, answer]) s.on('error', () => {}); assert.equal(answer.statusCode, 200); await once(answer, 'data'); await once(answer, 'data'); /* it goes on writing, or it would not notice an end that got lost */ return () => check.destroy(); };

after(finish);

/** Starts it on a port the system picks, waits until it serves, looks, and stops it. What looks gets the ways to ask that server, its address and what it said so far. */
const serving = async (c, args, look) => {
  const p = c.start('compare.mjs', args, { port: 0 }), over = once(p, 'exit'); let said = '', at; for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (d) => { said += d; });
  try {
    for (const t0 = Date.now(); !(at = /ready\. Open (http:\/\/127\.0\.0\.1:\d+)\/ /.exec(said)?.[1]); ) { if (p.exitCode !== null || Date.now() - t0 > LIMIT) throw new Error(`It does not serve: ${said}`); await new Promise((r) => setTimeout(r, 30)); }
    await look({ at, page: (path) => ask(at + path), rebuild: (wait = LIMIT) => ask(`${at}/rebuild`, { method: 'POST' }, wait), said: () => said });
  } finally { p.kill(); await over; }
};

describe('npm run compare', { concurrency: 4 }, () => {
  test('serves main and the working folder, unfinished work included', async () => {
    const c = await clone(); c.edit('web/index.html', title('changed')); c.write('web/public/loose.txt', 'loose'); const was = await c.state();
    await serving(c, [], async ({ page }) => {
      const [old, now] = await Promise.all([page('/old/'), page('/new/')]); assert.doesNotMatch(old.text, /<title>changed/); assert.match(now.text, /<title>changed/);
      assert.equal((await page('/old/loose.txt')).status, 404); assert.equal((await page('/new/loose.txt')).text, 'loose'); assert.equal((await page(`/old/${/assets\/[^"]+\.js/.exec(old.text)[0]}`)).status, 200); assert.equal((await page('/new/models/player.glb')).status, 200);
      assert.deepEqual(c.left(), [], 'on disk while serving');
    });
    assert.equal(await c.state(), was);
  });
  test('serves another commit when it is named', async () => {
    const c = await clone(); c.edit('web/index.html', title('second')); await c.commit(); c.edit('web/index.html', title('third')); await c.commit();
    await serving(c, ['HEAD~1'], async ({ page }) => { assert.match((await page('/old/')).text, /<title>second/); assert.match((await page('/new/')).text, /<title>third/); });
  });

  test('gives each version the models it was made for when they are on this disk, and otherwise both the ones here', async () => {
    const c = await clone(), DIR = join(c.web, 'public/models'), LIGHT = 'web/public/models/light.webp', LIST = 'web/models.json', print = (b) => createHash('sha256').update(b).digest('hex'), was = readFileSync(join(DIR, 'light.webp')), list = () => c.write(LIST, JSON.stringify(Object.fromEntries(readdirSync(DIR).map((f) => [f, print(readFileSync(join(DIR, f)))]))));
    list(); c.edit('web/index.html', title('own')); await c.commit(); c.write(LIGHT, 'changed'); list();
    const got = async ({ page }) => Promise.all(['old', 'new'].map(async (side) => (await page(`/${side}/models/light.webp`)).text === 'changed'));
    await serving(c, ['HEAD'], async (s) => { assert.deepEqual(await got(s), [true, true]); assert.match(s.said(), /other models[^]*light\.webp/); });
    c.write(`assets/models/${remote('light.webp', print(was))}`, was); await serving(c, ['HEAD'], async (s) => { assert.deepEqual(await got(s), [false, true]); assert.doesNotMatch(s.said(), /other models/); });
    c.write(`assets/models/${remote('light.webp', print(was))}`, 'another'); await serving(c, ['HEAD'], async (s) => assert.deepEqual(await got(s), [true, true], 'one with the right name and the wrong content'));
  });

  test('hands its page the checks as they are in the working folder', async () => {
    const c = await clone(); await serving(c, [], async ({ page }) => {
      const top = await page('/'); assert.match(top.type, /text\/html/); assert.match(top.text, /old<\/a>: main \([0-9a-f]{7}\)/);
      c.edit('tools/layout.js', (s) => `// edited\n${s}`); assert.deepEqual(CHECKS.toSorted(), ['batting', 'catching', 'compare', 'controls', 'gear', 'layout', 'motion', 'sheet']); for (const t of CHECKS) assert.equal((await page(`/tools/${t}.js`)).text, readFileSync(join(c.web, `../tools/${t}.js`), 'utf8')); assert.equal((await page('/tools/nothing.js')).status, 404);
    });
  });
  test('hands out the sources of each version as they were when it was built', async () => {
    const c = await clone(), PLAN = 'web/src/outline.ts', HANDS = 'web/src/hands.json', wide = (n) => (s) => s.replace(/CHALK = [\d.]+/, `CHALK = ${n}`); c.edit(PLAN, wide(0.7)); c.edit(HANDS, () => '{"甲":{"bats":"L","source":"x"}}');
    /** What a module says, read the way the browser does: with the addresses it names taken from the same server. */
    const says = async (at, path) => { const r = await ask(at + path); assert.equal(r.status, 200, path); assert.match(r.type, /^text\/javascript/, path); for (const [, from] of r.text.matchAll(/from '([^']+)'/g)) assert.equal((await ask(new URL(from, at + path).href)).status, 200, from); return import(`data:text/javascript,${encodeURIComponent(r.text.replace(/'\/three\/[^']+'/g, `'${import.meta.resolve('three')}'`))}`); };
    await serving(c, [], async ({ at, page, rebuild }) => {
      const old = await says(at, '/old/src/outline.ts'), now = await says(at, '/new/src/outline.ts'); assert.equal(old.CHALK, 0.1); assert.equal(now.CHALK, 0.7); assert.equal(now.BOX.near, old.BOX.near);
      assert.ok((await says(at, '/old/src/hands.json')).default['岳政華']); assert.deepEqual((await says(at, '/new/src/hands.json')).default, { 甲: { bats: 'L', source: 'x' } }); assert.equal((await page('/new/src/nothing.ts')).status, 404);
      assert.equal((await page('/three/three.core.js')).status, 200, 'what three itself asks for'); assert.equal((await page('/three/nothing.js')).status, 404);
      c.edit(PLAN, wide(0.8)); assert.equal((await says(at, '/new/src/outline.ts')).CHALK, 0.7, 'before it is told to'); assert.equal((await rebuild()).status, 200); assert.equal((await says(at, '/new/src/outline.ts')).CHALK, 0.8); assert.equal((await says(at, '/old/src/outline.ts')).CHALK, 0.1);
    });
  });
  test('rebuilds the working folder, and keeps the last good one when that fails', async () => {
    const c = await clone(); await serving(c, [], async ({ page, rebuild }) => {
      const old = (await page('/old/')).text; c.edit('web/index.html', title('second')); assert.doesNotMatch((await page('/new/')).text, /<title>second/, 'before it is told to');
      let r = await rebuild(); assert.equal(r.status, 200, r.text); const good = await page('/new/'), script = `/new/${/assets\/[^"]+\.js/.exec(good.text)[0]}`; assert.match(good.text, /<title>second/); assert.equal((await page('/old/')).text, old);
      const was = readFileSync(join(c.web, '../', RUN), 'utf8'); c.edit(RUN, typeError); c.edit('web/index.html', title('third')); r = await rebuild(); assert.equal(r.status, 500); assert.match(r.text, /stays as it was[^]*TS2322/); assert.equal((await page('/new/')).text, good.text); assert.equal((await page(script)).status, 200);
      c.write(RUN, was); r = await rebuild(); assert.equal(r.status, 200, r.text); assert.match((await page('/new/')).text, /<title>third/);
      c.edit(LOCK, otherThree); r = await rebuild(); assert.equal(r.status, 500); assert.match(r.text, /package-lock\.json has changed/); assert.deepEqual(c.left(), [], 'on disk while serving');
    });
  });
  test('replaces no version while a check runs, and starts no check during a rebuild', async () => {
    const c = await clone(); await serving(c, [], async ({ at, page, rebuild, said }) => {
      const release = await holding(at); c.edit('web/index.html', title('second'));
      const r = await rebuild(); assert.equal(r.status, 409); assert.match(r.text, /A check is running/); assert.doesNotMatch((await page('/new/')).text, /<title>second/);
      release(); let going; const builds = () => /building the working folder again/.test(said());
      for (const t0 = Date.now(); !builds(); await new Promise((f) => setTimeout(f, 30))) { let over = false; going = rebuild(); going.finally(() => { over = true; }).catch(() => {}); while (!over && !builds()) await new Promise((f) => setTimeout(f, 10)); assert.ok(Date.now() - t0 < 3 * LIMIT, `It never heard that the check is over: ${said()}`); } // the server hears of the end a moment later, or after some 20 s when it got lost
      assert.equal((await page('/check')).status, 409); assert.equal((await rebuild(1000)).status, 409, 'a second one'); assert.equal((await going).status, 200); assert.match((await page('/new/')).text, /<title>second/);
    });
  });
  test('keeps what a check found for whoever waits for it, and says so when there is nothing to wait for', async () => {
    const c = await clone(); await serving(c, [], async ({ at, page, rebuild }) => {
      const tell = (id, body) => ask(`${at}/result?id=${id}`, { method: 'POST', body: JSON.stringify(body) }), wait = () => { const w = { over: false }; w.answer = ask(`${at}/result`, {}, 2 * LIMIT).then((r) => { w.over = true; return r; }); return w; }, still = async (w) => { await new Promise((r) => setTimeout(r, 500)); assert.equal(w.over, false); };
      let r = await page('/result'); assert.equal(r.status, 404); assert.match(r.text, /No check was started/);
      await tell('a', { state: 'running' }); let release = await holding(at); const first = [wait(), wait()]; await still(first[0]); release(); await tell('a', { state: 'done', found: '甲' });
      for (const w of first) { r = await w.answer; assert.equal(r.status, 200); assert.deepEqual(JSON.parse(r.text), { state: 'done', found: '甲' }); } assert.match((await page('/result')).text, /甲/, 'later on too');
      await tell('b', { state: 'running' }); r = await rebuild(); assert.equal(r.status, 409, 'before it holds the versions'); assert.match(r.text, /A check is running/); const second = wait(); await tell('a', { state: 'done', found: 'late' }); await still(second); await tell('b', { state: 'failed', error: 'no luck' }); assert.deepEqual(JSON.parse((await second.answer).text), { state: 'failed', error: 'no luck' });
      await tell('c', { state: 'running' }); release = await holding(at); const third = wait(); await still(third); release(); r = await third.answer; assert.equal(r.status, 410); assert.match(r.text, /closed or loaded again/); assert.equal((await page('/result')).status, 410);
    });
  });
  test('has the games that are only on this disk in both versions, and leaves them out of git', async () => {
    const c = await clone(), game = (n) => `web/public/games/${n}.json`; c.write(game('here'), '{"here":1}'); const tracked = await c.git('ls-files'), known = tracked.split('\n').find((f) => f.startsWith('web/public/games/')), was = readFileSync(join(c.web, '..', known), 'utf8'); c.write(known, '{"changed":1}');
    await serving(c, [], async ({ page, rebuild }) => {
      for (const side of ['old', 'new']) { const r = await page(`/${side}/games/here.json`); assert.equal(r.text, '{"here":1}', side); assert.match(r.type, /json/); assert.equal((await page(`/${side}/games/later.json`)).status, 404); }
      const path = known.replace('web/public', ''); assert.equal((await page(`/old${path}`)).text, was, 'one that is in git stays as it was there'); assert.equal((await page(`/new${path}`)).text, '{"changed":1}');
      c.write(game('later'), '{"later":1}'); assert.equal((await rebuild()).status, 200); for (const side of ['old', 'new']) assert.equal((await page(`/${side}/games/later.json`)).text, '{"later":1}', side);
    });
    await c.commit(); assert.equal(await c.git('ls-files'), tracked, 'even when everything is added'); assert.equal(await c.git('status', '--porcelain'), '');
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
    const c = await clone(); await prepare(c); const was = await c.state(), r = await c.script('compare.mjs', args, { port: 0 }); assert.equal(r.code, 1, r.said); assert.match(r.said, says); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
  });
  test('refuses: a port that is taken, and takes no other instead', async () => {
    const c = await clone(), { port, free } = await hold(); try { const r = await c.script('compare.mjs', [], { port }); assert.equal(r.code, 1, r.said); assert.match(r.said, new RegExp(`port ${port} is taken`)); assert.doesNotMatch(r.said, /ready/); } finally { await free(); }
  });
  test('uses port 4810 unless PORT says otherwise', async () => { // seen from its refusal, so that it passes beside a compare that is running
    const c = await clone(), held = await hold(4810).catch((e) => { if (e.code !== 'EADDRINUSE') throw e; }); try { for (const port of [undefined, '']) { const r = await c.script('compare.mjs', [], { port }); assert.equal(r.code, 1, r.said); assert.match(r.said, /port 4810 is taken/); } } finally { await held?.free(); }
  });
  test('refuses: a PORT that is no port', async () => {
    const c = await clone(); await Promise.all(['abc', '-1', '65536', '48.1'].map(async (port) => { const r = await c.script('compare.mjs', [], { port }); assert.equal(r.code, 1, r.said); assert.match(r.said, new RegExp(`PORT has to be[^\\n]*not ${port}\\.`)); }));
  });
  for (const stop of [0, 300, 700]) test(`leaves nothing behind when interrupted from ${stop} ms on`, async () => {
    const c = await clone(), was = await c.state(), r = await c.script('compare.mjs', [], { stop, port: 0 }); assert.equal(r.code, 1, r.said); assert.match(r.said, /^compare: building main [^\n]*\s*$/); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
  });
});
