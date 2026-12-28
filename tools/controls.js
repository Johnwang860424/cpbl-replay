// Run `npm run compare` in web/ and call start('controls') in the console of the page it names, then result() for how it goes and what it found (or
// paste this into that page), to press the same buttons and keys in the old and the new version of the site and list where a viewer would see
// something else. One version goes after the other, in a frame of 1280 x 720, in rounds (ROUNDS) that each begin with the site loaded afresh:
// playing (play, pause, forwards, backwards, the progress bar, the menu, the space bar and the arrow keys, also right after a button was pressed),
// modes (the reel and the full game, stepped through both ways, and what comes after the last plate appearance), curve (the win probability curve by
// mouse, finger and keys, and copying the link), quality (changed while playing, paused, behind a title card and in the full game), blocked (the same when the
// browser lets the site keep nothing), slow (frames that take too long) and links (addresses with a plate appearance, a mode, a moment, or a game that
// does not exist). The first two are for every game, the others for the first one.
// After every press, and at every frame from there on, it compares: the menu's choice and its place in the list, how far along it is, whether it plays, what is
// on the title card, in the menu, on the buttons (and whether they can be pressed), in the address and in the page's title, the curve with its tip and team names, the
// scoreboard, the caption, the pitch panel, the replay tag, the short message, the text when there is no such game, what the browser keeps, what was copied, where the keys go, how large the picture is,
// where the camera is, where everybody on the field and the ball are (to 1 mm), and errors. Two games take some two and a quarter minutes.
// Once the site is loaded, time is this tool's own: its frames, performance.now() and setTimeout() move only when the tool says so, 30 times a second unless told otherwise. So
// nothing depends on how fast this computer is. (Date and setInterval() are left alone: after loading the site reads no Date, and its one interval has nothing left to do.) Loading goes at its own pace, and is given up after 40 s.
// Both versions share what the browser keeps for this address. It is emptied, but for the quality to begin in, whenever a round opens the site, and put back at the end, also when this page is closed meanwhile.
// Not compared, so look for yourself: what is drawn, anything on a phone (tools/layout.js has the panels), how long loading takes and what is shown meanwhile or when it fails, and what
// the browser does by itself with a key, as here only its press of a focused button is imitated (not the arrows in the menu or on the progress bar).
// Set window.__games = [[game id, [indices]], ...] first to choose; the plate appearances with these indices are played from beginning to end, or else
// the third of the reel. Set window.__quality = 'high' to begin in high quality instead of the light version (blocked begins light and slow in high quality all the same).
// Per item, the first steps: the game, the round, the number of the step and what was pressed, and how much later it first differs, old -> new. window.__diffs has all of
// them in full. A round that did not get to its end is tried again, twice at most: 'tried again' says how often and why.
async () => { const free = await window.hold?.(); /* no rebuild meanwhile */ const STORES = ['localStorage', 'sessionStorage'], had = STORES.map((s) => Array.from({ length: window[s].length }, (_, i) => window[s].key(i)).map((k) => [k, window[s].getItem(k)])), putBack = () => STORES.forEach((s, i) => { window[s].clear(); for (const [k, v] of had[i]) window[s].setItem(k, v); }); addEventListener('pagehide', putBack); try {
  const FRAME = 1000 / 30, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), began = performance.now(), games = (window.__games ?? ['CPBL-2026-TaiwanSeries-G4', 'CPBL-2026-TaiwanSeries-G2']).map((g) => [g].flat()), first = window.__quality ?? 'low';
  /** One version of the site in the hands of a viewer. `log` gets what is there to be seen, frame by frame. */
  const visit = (side, log) => {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:720px;border:0;pointer-events:none' /* no real mouse may join in */; let w, clock, frames, timers, blocked, copied, refuses, errors = [], step = 0, what = '', since = 0, was = {}; const $ = (id) => w.document.getElementById(id);
    /** The page that comes next, taken in hand before main.ts runs. Once it is loaded, everything goes by our clock. */
    const take = async () => {
      for (const t0 = performance.now(); ; await sleep(0)) { w = f.contentWindow; if (w.location.href !== 'about:blank' && !w.__taken && w.document?.documentElement) break; if (performance.now() - t0 > 8000) throw new Error('no page came'); } // reading the address of the browser's own error page throws
      if (w.performance.getEntriesByName('load:script').length) throw new Error('the page was already running when it was taken in hand');
      w.__taken = true; clock = 0; frames = []; timers = new Map(); copied = 'nothing'; const wait = w.setTimeout.bind(w), drop = w.clearTimeout.bind(w); let id = 1e9;
      w.performance.now = () => clock; w.requestAnimationFrame = (g) => frames.push(g); w.setTimeout = (g, ms = 0, ...a) => { if (!$('load')?.classList.contains('off')) return wait(g, ms, ...a); /* loading goes at its own pace */ timers.set(++id, { at: clock + ms, run: () => g(...a) }); return id; }; w.clearTimeout = (i) => { if (!timers.delete(i)) drop(i); };
      Object.defineProperty(w.document, 'hidden', { get: () => false }); Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async (s) => { if (refuses) throw new w.Error('refused'); copied = s; } } }); if (blocked) for (const s of STORES) Object.defineProperty(w, s, { get() { throw new w.DOMException('blocked', 'SecurityError'); } });
      w.addEventListener('error', (e) => errors.push(e.message)); w.addEventListener('unhandledrejection', (e) => errors.push(`${e.reason?.message ?? e.reason}`)); w.addEventListener('pagehide', () => { try { w.__dbg.renderer.forceContextLoss(); } catch { /* never got that far */ } }); // the browser keeps only so many
    };
    /** Until it is loaded, or says that there is no such game. */
    const loaded = async () => {
      for (const t0 = performance.now(); !$('load')?.classList.contains('off'); await sleep(20)) { const said = $('loadText')?.textContent ?? ''; if (/找不到/.test(said)) break; if (/失敗/.test(said) || performance.now() - t0 > 40000) throw new Error(`it did not load: ${said || 'nothing came'}`); }
      if (!$('load').classList.contains('off')) return note(); if (!w.__dbg) throw new Error('it has no window.__dbg to read from'); w.__dbg.renderer.render = () => {}; $('seek').step = 'any' /* its value to the last digit */; for (const t0 = performance.now(); !w.document.querySelector('#curve svg > *'); await sleep(20)) if (performance.now() - t0 > 5000) throw new Error('the curve is not being drawn: keep this page in front'); note();
    };
    const state = () => {
      const d = w.document, n = (...v) => v.map((x) => x.toFixed(3)).join(' '), shown = (id) => ($(id).classList.contains('on') ? $(id).innerHTML : 'off'), dbg = w.__dbg, c = dbg?.camera, scene = dbg?.ab.scenes.find((s) => s.group.visible);
      const at = (o) => o.matrixWorld.elements.slice(12, 15), body = (p) => { if (!p.root.visible) return 'out'; p.root.updateWorldMatrix(true, true); return n(...['Hips', 'Head', 'LeftHand', 'RightHand', 'LeftFoot', 'RightFoot'].flatMap((b) => [...at(p.bone(b))])); };
      return { 'plate appearance': `${$('hits').value} (${$('nth').textContent})`, 'position': $('seek').value, 'play button': $('play').textContent, 'title card': shown('card'), menu: [...$('hits').options].map((o) => o.textContent).join('\n'),
        buttons: [...d.querySelectorAll('button')].map((b) => `${b.id || b.dataset.m} ${[b.id === 'play' ? '' : b.textContent, b.title, b.getAttribute('aria-label'), b.getAttribute('aria-pressed') === 'true' && 'pressed in', b.disabled && 'cannot be pressed', b.hidden && 'hidden'].filter(Boolean).join(', ')}`).join('\n'),
        address: decodeURIComponent(w.location.href.split(`/${side}/`)[1]), 'page title': d.title, curve: $('we').innerHTML,
        scoreboard: $('bug').innerHTML, caption: shown('call'), 'pitch panel': shown('pitch'), 'replay tag': shown('replayTag'), 'short message': shown('toast'), loading: $('load').classList.contains('off') ? 'over' : $('loadText').textContent, 'kept by the browser': STORES.map((s) => JSON.stringify(Object.fromEntries(Object.entries(window[s])))).join(' '), copied: copied.replace(`/${side}/`, '/'), 'where the keys go': d.activeElement?.id || d.activeElement?.dataset?.m || 'the page',
        'size of the picture': `${$('c').width} x ${$('c').height}`, camera: c ? n(...c.position, ...c.quaternion, c.fov) : 'none', 'people and ball': scene ? [...scene.players.map(body), scene.ballMesh.visible ? n(...scene.ballMesh.position) : 'no ball'].join('\n') : 'none', errors: errors.join('\n') || 'none' };
    };
    const note = () => { const s = state(); for (const k in s) if (s[k] === was[k]) s[k] = was[k]; /* one copy of each text */ was = s; log.push({ step, what, after: (clock - since) / 1000, state: s }); };
    /** One press: what it does at once is noted before the next frame. */
    const press = async (name, act) => { step++; what = name; since = clock; act(); for (let i = 0; i < 9; i++) await null; /* the clipboard answers a little later; any longer and a page that loads itself again may be gone */ if (w.__dbg) note(); };
    const send = (e, Type, name, more) => e.dispatchEvent(new w[Type](name, { bubbles: true, cancelable: true, ...more })), button = (b) => $(b) ?? w.document.querySelector(`[data-m=${b}]`), along = (x) => { const r = $('curve').getBoundingClientRect(); return { clientX: r.left + x * r.width, clientY: r.top + r.height / 2 }; };
    const options = () => [...$('hits').options];
    const me = {
      f, options, stars: () => options().filter((o) => o.textContent.startsWith('★')).map((o) => o.value), plain: () => options().filter((o) => !o.textContent.startsWith('★')).map((o) => o.value), ended: () => $('play').textContent === '▶' || $('card').classList.contains('on'), off: (b) => button(b).disabled,
      open: async (query, { quality = first, nothing = false } = {}) => { if (w) await me.over(); f.remove(); STORES.forEach((s) => window[s].clear()); if (!nothing) localStorage.setItem('quality', quality); blocked = nothing; step++; what = `opened with ${new URLSearchParams(query)}`; since = 0; f.src = `/${side}/?${new URLSearchParams(query)}`; document.body.append(f); await take(); await loaded(); },
      /** The page loads itself again after a change of quality. */
      again: async () => { since = 0; what += ', and loaded again'; await take(); await loaded(); },
      /** Lets time go by, until `stop` says so at the latest. In one go, as a page that is about to load itself again would go in between. */
      run: async (seconds, { each = FRAME, stop = () => false } = {}) => { for (let t = 0; t < seconds * 1000 - 1e-6 && !stop(); t += each) { clock += each; for (const [i, x] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (x.at <= clock && timers.delete(i)) try { x.run(); } catch (e) { errors.push(e.message); } const now = frames; frames = []; for (const g of now) try { g(clock); } catch (e) { errors.push(e.message); } note(); } },
      click: (b) => press(`click ${b}`, () => { const e = button(b); if (e.disabled) return; e.focus(); send(e, 'MouseEvent', 'click', { detail: 1 }); }),
      focus: (id) => press(id ? `focus ${id}` : 'focus nothing', () => { if (id) $(id).focus(); else w.document.activeElement.blur(); }),
      key: (code) => press(`key ${code}`, () => { const e = w.document.activeElement ?? w.document.body, allowed = send(e, 'KeyboardEvent', 'keydown', { code, key: code === 'Space' ? ' ' : code }); if (allowed && e.localName === 'button' && !e.disabled && /Space|Enter/.test(code)) send(e, 'MouseEvent', 'click', { detail: 0 }); send(e, 'KeyboardEvent', 'keyup', { code }); }),
      seek: (x) => press(`progress bar to ${x}`, () => { const e = $('seek'); e.focus(); e.value = String(x); send(e, 'Event', 'input'); send(e, 'Event', 'change'); }),
      menu: (value) => press(`menu, ${value}`, () => { const e = $('hits'); if (!options().some((o) => o.value === value)) throw new Error(`there is no plate appearance ${value} in the menu`); e.focus(); e.value = value; send(e, 'Event', 'input'); send(e, 'Event', 'change'); }),
      point: (x) => press(`curve at ${x}, mouse over`, () => send($('curve'), 'PointerEvent', 'pointermove', { pointerType: 'mouse', ...along(x) })), leave: () => press('curve, mouse away', () => send($('curve'), 'PointerEvent', 'pointerleave', { pointerType: 'mouse' })),
      curve: (x) => press(`curve at ${x}, click`, () => { for (const t of ['pointermove', 'pointerdown', 'pointerup']) send($('curve'), 'PointerEvent', t, { pointerType: 'mouse', ...along(x) }); send($('curve'), 'MouseEvent', 'click', { detail: 1, ...along(x) }); }),
      slide: (x, y) => press(`curve from ${x} to ${y}, finger`, () => { const e = $('curve'), at = (z) => ({ pointerType: 'touch', pointerId: 7, ...along(z) }); e.setPointerCapture = () => {}; /* there is no such finger */ send(e, 'PointerEvent', 'pointerdown', at(x)); send(e, 'PointerEvent', 'pointermove', at(y)); note(); send(e, 'PointerEvent', 'pointerup', at(y)); send(e, 'MouseEvent', 'click', { detail: 1, ...along(y) }); }),
      refuse: () => { refuses = true; },
      /** What went wrong in a promise is only told once the browser gets a turn. */
      over: async () => { await sleep(0); note(); },
    }; return me;
  };
  /** Changes the quality wherever that makes a difference, on a site opened like this. */
  const changes = async (s, query, how) => {
    const swap = async (t) => { await s.click('quality'); await s.again(); await s.run(t); }; await s.open(query, how); await s.run(6); await swap(3); await s.click('play'); await s.seek(0.6); await s.run(0.2); await swap(1); await s.focus(''); await s.key('Space'); await s.run(1);
    await s.menu(s.stars()[3]); await s.run(1); await swap(4); await s.menu(s.stars()[5]); await s.run(0.1); /* before the card has put it on the field */ await swap(4); await s.click('full'); await s.run(1); await s.menu(s.plain()[4]); await s.run(4); await swap(4); await s.click('next'); await s.run(3);
  };
  const ROUNDS = {
    playing: async (s, game, whole) => {
      await s.open({ game }); await s.run(4); await s.click('play'); await s.run(0.5); await s.click('play'); await s.focus(''); for (const t of [1, 0.3, 0.3]) { await s.key('Space'); await s.run(t); }
      await s.key('Space'); await s.click('next'); await s.run(0.2); await s.seek(0.5); await s.run(2.4); for (const t of [0.3, 0.3]) { await s.key('Space'); await s.run(t); } await s.focus('');
      await s.click('next'); await s.run(3); for (const t of [0.3, 0.3]) { await s.key('Space'); await s.run(t); } // right after a click
      for (const t of [0.1, 6]) { await s.key('ArrowRight'); await s.run(t); } for (const t of [0.5, 6]) { await s.key('ArrowLeft'); await s.run(t); } for (const t of [0.5, 3]) { await s.click('prev'); await s.run(t); }
      for (const [b, t] of [['next', 0.1], ['next', 3], ['prev', 3], ['play', 0.3], ['play', 0.3]]) { await s.focus(b); await s.key(b === 'prev' ? 'Enter' : 'Space'); await s.run(t); } await s.key('ArrowRight'); await s.run(3); await s.focus('');
      for (const x of [0.3, 0.7, 0.1]) { await s.seek(x); await s.run(0.2); } for (const k of ['ArrowRight', 'ArrowLeft', 'Space']) { await s.key(k); await s.run(0.3); } await s.seek(1); await s.run(0.2); await s.key('Space'); await s.run(1); await s.focus('hits'); for (const k of ['ArrowRight', 'ArrowLeft', 'Space', 'Space']) { await s.key(k); await s.run(0.3); }
      const stars = s.stars(), plain = s.plain(), [a, b] = [plain[Math.floor(plain.length / 2)], stars.at(-1)]; await s.menu(a); await s.run(3); await s.click('next'); await s.run(3); await s.menu(a); await s.run(0.5); await s.click('prev'); await s.run(3);
      await s.menu(b); await s.run(3); await s.seek(0.97); await s.key('Space'); await s.run(4); await s.key('Space'); await s.run(3); // the end of the reel, and from there to its beginning
      for (const i of whole ?? stars.slice(2, 3)) { await s.menu(`${i}`); await s.run(2.5); await s.run(180, { stop: s.ended }); await s.run(3); }
    },
    modes: async (s, game) => {
      const walk = async (key, b) => { for (let i = s.options().length; i > 0 && !s.off(b); i--) await s.key(key); };
      await s.open({ game }); await s.run(3); const stars = s.stars(), plain = s.plain(); await walk('ArrowRight', 'next'); await s.run(3); await walk('ArrowLeft', 'prev'); await s.run(3); await s.click('full'); await s.run(3); await s.focus(''); await walk('ArrowRight', 'next'); await s.run(3); await s.seek(0.97); await s.focus(''); await s.key('Space'); await s.run(4); await s.key('Space'); await s.run(3); // the end of the game, and from there to its beginning
      await s.click('next'); await s.run(2); await s.click('next'); await s.run(4); for (const i of [plain[3], stars[1]]) { await s.menu(i); await s.run(3); await s.seek(0.9); await s.focus(''); await s.key('Space'); await s.run(8); }
      await s.menu(stars[2]); await s.run(3); await s.click('reel'); await s.run(1); await s.click('reel'); await s.run(0.3); await s.click('full'); await s.run(1); await s.menu(plain[5]); await s.run(3); await s.seek(0.5); await s.click('reel'); await s.run(3); await s.click('full'); await s.menu(s.options().at(-1).value); await s.run(0.5); await s.click('reel'); await s.run(3); await s.click('full'); await s.run(1); await s.menu(s.options().at(-1).value); await walk('ArrowLeft', 'prev'); await s.run(3);
    },
    curve: async (s, game) => {
      await s.open({ game }); await s.run(3); await s.point(0.3); await s.run(0.1); await s.leave(); await s.curve(0.25); await s.run(3); await s.curve(0.8); await s.run(0.5); await s.curve(0.5); await s.run(3); await s.focus('curve');
      for (const [k, t] of [['ArrowRight', 0.1], ['ArrowRight', 0.1], ['ArrowRight', 4], ['ArrowLeft', 0.1], ['Enter', 3], ['Home', 4], ['PageDown', 0.2], ['PageDown', 4], ['End', 4], ['PageUp', 4], ['Space', 0.5], ['Space', 0.5]]) { await s.key(k); await s.run(t); } await s.slide(0.3, 0.6); await s.run(3);
      await s.click('share'); await s.run(2.5); s.refuse(); await s.click('share'); await s.run(5.5);
    },
    quality: (s, game) => changes(s, { game }),
    blocked: (s, game) => changes(s, { game, q: 'low' }, { nothing: true }),
    slow: async (s, game) => {
      const each = 1000 / 18; await s.open({ game }, { quality: 'high' }); await s.run(3); await s.focus(''); await s.run(2.3, { each }); await s.run(2.5); await s.focus(''); await s.run(3.6, { each }); await s.again(); await s.run(3); await s.run(6); await s.focus(''); await s.run(8, { each }); await s.run(1);
    },
    links: async (s, game) => {
      await s.open({ game }); await s.run(0.5); const [a, b] = [s.plain()[6], s.stars()[4]]; await s.open({ game, pa: a, mode: 'full' }); await s.run(3); await s.click('next'); await s.run(3); await s.click('reel'); await s.run(3); await s.open({ game, pa: b, t: 3 }); await s.run(0.5); await s.click('share'); await s.focus(''); await s.key('Space'); await s.run(1); await s.click('quality'); await s.again(); await s.run(1); await s.open({ game, pa: 9999, mode: 'other' }); await s.run(3); await s.open({ game: 'CPBL-2026-Nothing' });
    },
  };
  const diffs = (window.__diffs = []), looked = { rounds: 0, steps: 0, moments: 0 }, again = [], unfinished = [];
  /** A round in one version, to its end or to where it did not go on. */
  const go = async (side, name, round) => { for (let i = 1; ; i++) { const log = [], s = visit(side, log); try { await round(s); await s.over(); return { log, failed: 'nothing' }; } catch (e) { const failed = e?.message ?? String(e); if (i === 3) return { log, failed }; again.push(`${side}/ ${name}: ${failed}`); } finally { s.f.remove(); } } };
  for (const [i, [game, whole]] of games.entries()) for (const name of i ? ['playing', 'modes'] : Object.keys(ROUNDS)) {
    const at = `${game.replace('CPBL-2026-', '')} ${name}`, [a, b] = [await go('old', at, (s) => ROUNDS[name](s, game, whole)), await go('new', at, (s) => ROUNDS[name](s, game, whole))], byStep = ({ log }) => Map.groupBy(log, (x) => x.step), p = byStep(a), q = byStep(b), seen = new Set();
    const add = (item, x, old, now) => { const k = `${x.step}|${item}`; if (seen.has(k)) return; seen.add(k); diffs.push({ item, game, round: name, step: x.step, what: x.what, after: x.after, old, new: now, at: `${at}, step ${x.step} (${x.what}), ${x.after.toFixed(2)} s later` }); };
    looked.rounds++; if (a.failed !== 'nothing' && b.failed !== 'nothing') unfinished.push(`${at}: ${a.failed === b.failed ? a.failed : `old: ${a.failed}; new: ${b.failed}`}`); if (a.failed !== b.failed) add('a round that did not get to its end', (a.failed === 'nothing' ? b : a).log.at(-1) ?? { step: 1, what: 'opened', after: 0 }, a.failed, b.failed);
    for (const k of new Set([...p.keys(), ...q.keys()])) { looked.steps++; const x = p.get(k) ?? [], y = q.get(k) ?? []; x.forEach((u, j) => { const v = y[j]; if (!v) return; looked.moments++; if (u.what !== v.what) add('what there was to press', u, u.what, v.what); for (const item in u.state) if (u.state[item] !== v.state[item]) add(item, u, u.state[item], v.state[item]); }); if (x.length !== y.length) add('how long it went on', (x.length > y.length ? x : y).at(-1), `${x.length} moments`, `${y.length} moments`); }
  }
  if (!looked.moments) throw new Error(`Nothing was compared: ${unfinished[0] ?? 'check window.__games.'}`);
  /** Both values from a little before the first character on which they part, cut to fit a line. */
  const part = ({ old: a, new: b }) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; i = Math.max(0, i - 12); return [a, b].map((s) => (i ? '…' : '') + s.slice(i, i + 60).replaceAll('\n', ' / ') + (s.length > i + 60 ? '…' : '')).join(' -> '); };
  return { compared: `${looked.rounds} rounds, ${looked.steps} steps, ${looked.moments} moments`, seconds: Math.round((performance.now() - began) / 1000), 'NOT CHECKED': unfinished.length ? unfinished : 'none', 'tried again': again.length ? again : 'none',
    differences: diffs.length ? Object.fromEntries(Object.entries(Object.groupBy(diffs, (d) => d.item)).map(([item, l]) => [`${item}, in ${l.length} steps`, [...l.slice(0, 5).map((d) => `${d.at}: ${part(d)}`), ...(l.length > 5 ? [`and ${l.length - 5} more`] : [])]])) : 'none' };
} finally { removeEventListener('pagehide', putBack); putBack(); free?.(); } }
