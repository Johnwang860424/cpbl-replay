// What the page of `npm run compare` (compare.html) does: its own script, run here against a few stand-ins for the browser and the server.
// What the server really answers is in compare.test.mjs. Pictures, memory and whether the site really loads are for the browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { CHECKS } from './commit-build.mjs';

const SCRIPT = /<script>([^]*)<\/script>/.exec(readFileSync(new URL('./compare.html', import.meta.url), 'utf8'))[1];
const answer = (text = '', status = 200) => new Response(text, { status }), later = () => { let done; const over = new Promise((r) => { done = r; }); return { over, done }; };
const until = async (is) => { for (const t0 = Date.now(); !(await is()); await new Promise((r) => setTimeout(r, 5))) assert.ok(Date.now() - t0 < 5000, 'it never came to that'); };
/** An answer to /check that stays open, and tells when the page lets go of it. */
const checking = (events) => new Response(new ReadableStream({ start(c) { c.enqueue('go'); events.push('held'); }, cancel() { events.push('released'); } }));

/** The page as it is after loading. `serve` answers what it asks for, by address without the first slash, and `take` what it tells the server about a check; `frames` says what a version is like once it is in a frame. What survives when it loads itself again is in `store`, and what the browser keeps for good in `kept`. */
function page({ serve = {}, frames = () => ({}), store = new Map(), kept = new Map(), events = [], take = () => answer() } = {}) {
  const storage = (of) => ({ get length() { return of.size; }, key: (i) => [...of.keys()][i] ?? null, clear: () => of.clear(), getItem: (k) => of.get(k) ?? null, setItem: (k, v) => of.set(k, String(v)), removeItem: (k) => of.delete(k) });
  const inside = [], window = {
    fetch: async (url, how) => { const id = /^\/result\?id=(.+)$/.exec(url)?.[1]; if (id) return take(how, id); events.push(url); const s = serve[url.replace(/^\//, '')]; if (s) return s(how); if (url === '/check') return checking(events); return answer('There is nothing here.', 404); },
    sessionStorage: storage(store), localStorage: storage(kept), addEventListener() {}, removeEventListener() {}, location: { reload: () => events.push('reload') }, innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
    performance, crypto, setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 5)), clearTimeout, URL, URLSearchParams, Response,
    document: {
      querySelectorAll: () => [...inside], body: { append: (f) => { inside.push(f); events.push(`opened ${f.src ?? f.tag}`); setTimeout(() => f.onload?.(), 0); } },
      createElement: (tag) => {
        const f = { tag, style: {}, remove: () => { const i = inside.indexOf(f); if (i >= 0) inside.splice(i, 1); }, getContext: () => ({ scale() {}, fillRect() {} }) }; if (tag !== 'iframe') return f;
        Object.defineProperty(f, 'contentWindow', { get() { if (!f.w) { const side = f.src.split('/')[1], is = { loaded: true, ...frames(side, f.src) }; f.w = vm.createContext({ side, location: { href: `http://x${f.src}` }, navigator: {}, performance: { now: () => 0, getEntriesByName: () => [] }, setTimeout, clearTimeout, addEventListener() {}, document: { documentElement: {}, getElementById: (id) => (id === 'load' ? { classList: { contains: () => is.loaded } } : { textContent: is.loaded ? '' : '載入失敗' }) }, __dbg: {}, ...is.has }); f.w.window = f.w; f.w.eval = (s) => vm.runInContext(s, f.w); } return f.w; } });
        return f;
      },
    },
  };
  window.window = window; vm.runInContext(SCRIPT, vm.createContext(window)); return { window, events, store, inside, over: async () => { await until(() => window.result().state !== 'running'); return window.result(); } };
}
/** What came out of the page is from another realm, which a strict comparison would mind. */
const plain = (x) => JSON.parse(JSON.stringify(x));
const tool = (text) => () => answer(`// a tool\n${text}`);
/** A tool for one version at a time that finds what `found` has for that version. */
const finds = (found) => ({ 'tools/motion.js': tool(`async () => { window.__problems = ${JSON.stringify(found)}[side]; return { 'NOT CHECKED': 'none', from: side }; }`) });
const G4 = 'CPBL-2026-TaiwanSeries-G4';

describe('the page of npm run compare', () => {
  test('runs a check in the background and tells how it goes', async () => {
    const { over, done } = later(), p = page({ serve: { 'tools/layout.js': tool('async () => { await window.gate; return "well"; }') } }); p.window.gate = over;
    assert.match(p.window.result().state, /nothing was started/); assert.match(await p.window.start('layout'), /layout is running/); assert.equal(p.window.result().state, 'running'); await assert.rejects(p.window.start('compare'), /layout is still running/);
    done(); const r = await p.over(); assert.equal(r.state, 'done'); assert.equal(r.found, 'well');
  });

  test('holds the versions before start() is over, so that no rebuild gets in between, and lets go at the end', async () => {
    for (const [check, text] of [['layout', 'async () => { const free = await window.hold(); try { await window.gate; } finally { free(); } }'], ['motion', 'async () => { await parent_.gate; return {}; }']]) {
      const { over, done } = later(), slow = later(), events = [], p = page({ events, serve: { [`tools/${check}.js`]: tool(text), check: async () => { await slow.over; return checking(events); } }, frames: () => ({ has: { parent_: p.window } }) }); p.window.gate = over;
      let started = false; const going = p.window.start(check).then(() => { started = true; }); await until(() => events.includes('/check')); await new Promise((r) => setTimeout(r, 20)); assert.equal(started, false, `${check}: before the server has said yes`);
      slow.done(); await going; assert.ok(events.includes('held')); assert.ok(!events.includes('released'), check); done(); assert.equal((await p.over()).state, 'done'); await until(() => events.includes('released'));
    }
  });
  test('starts nothing during a rebuild, and passes on why there is no rebuild', async () => {
    const refuse = (why) => () => answer(why, 409); let p = page({ serve: { ...finds({ old: [], new: [] }), check: refuse('It is being built.') } }); await assert.rejects(p.window.start('motion'), /being built/); const r = await p.over(); assert.equal(r.state, 'failed'); assert.match(r.error, /being built/); assert.ok(!p.events.some((e) => /^opened/.test(e)));
    p = page({ serve: { rebuild: refuse('A check is running.') } }); await assert.rejects(p.window.rebuild(), /A check is running/); p = page({ serve: { rebuild: (how) => answer(`Rebuilt by ${how.method}`) } }); assert.equal(await p.window.rebuild(), 'Rebuilt by POST');
  });
  test('asks again when a connection fails, four times in all', async () => {
    const failing = (times) => { let n = 0; return { count: () => n, serve: () => { if (n++ < times) throw new TypeError('Failed to fetch'); return answer('async () => "well"'); } }; };
    let f = failing(3), p = page({ serve: { 'tools/layout.js': f.serve } }); await p.window.start('layout'); assert.equal((await p.over()).found, 'well'); assert.equal(f.count(), 4);
    f = failing(9); p = page({ serve: { 'tools/layout.js': f.serve } }); await assert.rejects(p.window.start('layout'), /Failed to fetch/); assert.equal(f.count(), 4); assert.equal(p.window.result().state, 'failed');
  });
  test('says why a check failed, takes its frames away and can start another', async () => {
    const events = [], p = page({ events, serve: { 'tools/layout.js': tool('async () => { document.body.append(document.createElement("iframe")); throw new Error("no luck"); }') } });
    await p.window.start('layout'); const r = await p.over(); assert.deepEqual([r.state, r.error], ['failed', 'no luck']); assert.equal(p.inside.length, 0); assert.match(await p.window.start('layout'), /starts in a moment/);
    const q = page(); await assert.rejects(q.window.start('nothing'), (e) => e.message.includes('no check called nothing') && e.message.includes(`use ${CHECKS.join(', ')}.`)); assert.equal(q.window.result().state, 'failed');
  });
  test('loads itself again before a second check, and then goes on with what was asked', async () => {
    const serve = finds({ old: [], new: [] }), store = new Map(), p = page({ serve, store }); await p.window.start('motion'); await p.over(); assert.ok(!p.events.includes('reload'));
    p.window.__games = [[G4, [3]]]; p.window.__quality = 'high'; assert.match(await p.window.start('motion', 'new'), /starts in a moment/); assert.equal(p.window.result().state, 'running'); await assert.rejects(p.window.rebuild(), /motion is still running/, 'nor a rebuild in between'); await until(() => p.events.includes('reload')); assert.equal(p.events.filter((e) => /tools/.test(e)).length, 1, 'not before it is loaded again');
    const next = page({ serve, store }), r = await next.over(); assert.deepEqual(plain(r.found), { 'TaiwanSeries-G4': { 'NOT CHECKED': 'none', from: 'new' } }); assert.deepEqual(next.events.filter((e) => /^opened/.test(e)), [`opened /new/?q=high&t=0&game=${G4}`]); assert.match(page({ serve, store }).window.result().state, /nothing was started/, 'only once');
  });
  test('holds the problems of both versions against each other', async () => {
    const at = (what, who, where, bad, more) => ({ what, who, where, bad, as: `${bad.toFixed(1)} m`, ...more });
    const old = [at('slides', '甲', '#1', 1), at('slides', '乙', '#1', 1), at('slides', '丙', '#1', 1), at('slides', '丁', '#1', 2), at('slides', '戊', '#1', 1), at('jumps', '己', '#1', 1)];
    const now = [at('slides', '甲', '#1', 1.01), at('slides', '乙', '#1', 1), at('slides', '乙', '#2', 0.5), at('slides', '丙', '#3', 3), at('slides', '丁', '#1', 1), at('jumps', '戊', '#7', 1, { n: 4 }), at('jumps', '己', '#1', 0.5, { n: 3 })];
    const p = page({ serve: finds({ old, new: now }) }); p.window.__games = [G4]; await p.window.start('motion'); const r = await p.over(); assert.equal(r.state, 'done', r.error); const { seconds, ...found } = plain(r.found);
    assert.deepEqual(Object.keys(found), ['NOT CHECKED', 'only in the new version', 'more often or worse in the new version', 'how many others']); assert.deepEqual(found, {
      'NOT CHECKED': 'none', 'only in the new version': { jumps: ['戊: 4 times, worst 1.0 m in #7'] },
      'more often or worse in the new version': { slides: ['乙: old 1 time, worst 1.0 m in #1 | new 2 times, worst 1.0 m in #1', '丙: old 1 time, worst 1.0 m in #1 | new 1 time, worst 3.0 m in #3'], jumps: ['己: old 1 time, worst 1.0 m in #1 | new 3 times, worst 0.5 m in #1'] },
      'how many others': { 'as in the old one': 1, 'less often or less bad': 1, 'only in the old one': 1 },
    });
  });
  test('tells why a tool does not run in the old version, and what it finds in the new one all the same', async () => {
    const serve = { 'tools/gear.js': tool('async () => { if (side === "old") throw new Error("nobody wears anything"); return { wrong: {} }; }') };
    let p = page({ serve }); await p.window.start('gear'); assert.deepEqual(plain((await p.over()).found), { old: 'could not be checked: nobody wears anything', new: { wrong: {} } }); assert.equal(p.inside.length, 0);
    p = page({ serve: { 'tools/gear.js': tool('async () => ({ wrong: {} })') }, frames: (side) => ({ loaded: side === 'new' }) }); await p.window.start('gear'); const r = await p.over(); assert.match(r.found.old, /could not be checked: it did not load .*載入失敗/); assert.deepEqual(plain(r.found.new), { wrong: {} });
    p = page({ serve: { 'tools/gear.js': tool('async () => { if (side === "new") throw new Error("nobody wears anything"); }') } }); await p.window.start('gear'); assert.match((await p.over()).error, /new\/: nobody wears anything/);
  });
  test('tells how far it is', async () => {
    const { over, done } = later(), p = page({ serve: { 'tools/motion.js': tool('async () => { window.__progress = "3 of 9"; await gate; return {}; }') }, frames: () => ({ has: { gate: over } }) }); await p.window.start('motion'); await until(() => /3 of 9/.test(p.window.result().progress)); assert.match(p.window.result().progress, /^new\/ TaiwanSeries-G4: 3 of 9$/); done(); assert.equal('progress' in (await p.over()), false);
  });
  test('tells the server when a check starts and what came of it, also after loading itself again', async () => {
    const told = [], store = new Map(), serve = { ...finds({ old: [], new: [] }), 'tools/gear.js': tool('async () => { throw new Error("no luck"); }') }; const take = (how, id) => { assert.equal(how.method, 'POST'); told.push([id, JSON.parse(how.body)]); return answer(); };
    let p = page({ serve, store, take }); const going = p.window.start('motion', 'new'); await going; assert.equal(told[0][1].state, 'running', 'before start() is over'); await p.over(); await until(() => told.length === 2); assert.equal(told[1][0], told[0][0]); assert.deepEqual(told[1][1], plain(p.window.result()));
    await p.window.start('gear', 'new'); assert.equal(told.length, 3); assert.equal(told[2][1].state, 'running'); assert.notEqual(told[2][0], told[0][0]); assert.ok(!p.events.includes('reload'), 'told before it loads itself again');
    p = page({ serve, store, take }); await p.over(); await until(() => told.length === 5); assert.equal(told[4][1].state, 'failed'); assert.match(told[4][1].error, /no luck/); assert.equal(told[4][0], told[3][0]);
  });
  test('starts nothing later on when the server cannot be told of a second check', async () => {
    let up = true; const store = new Map(), p = page({ serve: finds({ old: [], new: [] }), store, take: () => { if (!up) throw new TypeError('Failed to fetch'); return answer(); } }); await p.window.start('motion', 'new'); await p.over(); await p.window.rebuild().catch(() => {});
    up = false; await assert.rejects(p.window.start('motion', 'new'), /Failed to fetch/); assert.equal(p.window.result().state, 'done', 'the one before is still there'); assert.equal(store.size, 0); assert.ok(!p.events.includes('reload'));
  });
  test('asks for a rebuild only once the server knows that the check is over', async () => {
    const { over, done } = later(), order = [], p = page({ serve: { ...finds({ old: [], new: [] }), rebuild: () => { order.push('rebuild'); return answer('Rebuilt'); } }, take: async (how) => { const { state } = JSON.parse(how.body); if (state === 'done') await over; order.push(state); return answer(); } });
    await p.window.start('motion', 'new'); await p.over(); const going = p.window.rebuild(); await new Promise((r) => setTimeout(r, 20)); done(); await going; assert.deepEqual(order, ['running', 'done', 'rebuild']);
  });
  test('tells again what came of a check when the connection fails', async () => {
    let n = 0; const told = [], p = page({ serve: finds({ old: [], new: [] }), take: (how) => { const b = JSON.parse(how.body); if (b.state !== 'running' && n++ < 2) throw new TypeError('Failed to fetch'); told.push(b.state); return answer(); } }); await p.window.start('motion', 'new'); await until(() => told.length === 2); assert.deepEqual(told, ['running', 'done']);
  });
  test('hands a tool what was set for it, plain game ids included', async () => {
    const read = new Set(), written = new Set(['dbg', 'patience', 'paper']); for (const t of CHECKS) { const s = readFileSync(new URL(`../tools/${t}.js`, import.meta.url), 'utf8').replace(/^\/\/.*$/gm, ''); for (const [, n, set] of s.matchAll(/window\.__(\w+)(\s*=(?!=))?/g)) (set ? written : read).add(n); }
    const options = [...read].filter((n) => !written.has(n)); assert.ok(options.length > 10, `${options}`);
    const p = page({ serve: { 'tools/gear.js': tool('async () => ({ got: Object.fromEntries(Object.entries(window).filter(([k]) => /^__/.test(k) && k !== "__dbg")) })') } }); for (const n of options) p.window[`__${n}`] = 'set'; p.window.__games = [G4]; p.window.__quality = 'low';
    await p.window.start('gear', 'new'); const r = await p.over(), got = plain(r.found?.got ?? r); assert.deepEqual(options.filter((n) => !(`__${n}` in got)), []); assert.deepEqual(got.__games, [[G4]]);
  });
  test('starts the check of the controls, which leaves what the browser keeps as it was', async () => {
    const kept = new Map([['mine', 'here']]), store = new Map([['also', 'here']]), p = page({ serve: { 'tools/controls.js': () => answer(readFileSync(new URL('../tools/controls.js', import.meta.url), 'utf8')) }, frames: () => ({ loaded: false }), kept, store }); assert.match(await p.window.start('controls'), /controls is running/);
    const r = await p.over(); assert.equal(r.state, 'failed'); assert.match(r.error, /Nothing was compared[^]*載入失敗/); for (const side of ['old', 'new']) assert.ok(p.events.some((e) => e.startsWith(`opened /${side}/?`) && e.includes(G4)), side);
    assert.deepEqual([...kept], [['mine', 'here']]); assert.deepEqual([...store], [['also', 'here']]); assert.equal(p.inside.length, 0);
  });
  test('compares in the light version unless told otherwise', async () => {
    for (const [set, q] of [[undefined, 'low'], ['high', 'high']]) { const p = page({ serve: { 'tools/compare.js': () => answer(readFileSync(new URL('../tools/compare.js', import.meta.url), 'utf8')) }, frames: () => ({ loaded: false }) }); p.window.__quality = set; await p.window.start('compare'); assert.match((await p.over()).error, /did not load/); for (const side of ['old', 'new']) assert.ok(p.events.includes(`opened /${side}/?q=${q}&t=0&game=${G4}`), `${side} ${q}`); }
  });
  test('takes only what a tool can do as the second word', async () => {
    const p = page(); await assert.rejects(p.window.start('layout', 'new'), /needs both versions/); await assert.rejects(p.window.start('gear', 'old'), /only be 'new', not old/); assert.match(p.window.result().state, /nothing was started/);
  });
});
