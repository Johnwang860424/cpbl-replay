// Run `npm run compare` in web/ and call start('layout') in the console of the page it names, then result() for how it goes and what it found (or paste
// this into that page), to see how the panels that lie over the picture (score, menu, pitch panel,
// caption, controls, data note, replay tag, short message, title card and loading bar) sit in the old and the new version of the site, at window sizes from a
// small phone to a wide desktop and on both sides of every width and height at which web/src/style.css changes the layout. It lists, in CSS pixels:
// - differences: panels whose edges or size are 1 px or more off between the versions;
// - overlaps: two panels that lie over each other by more than 1 px in both directions when a viewer can see both;
// - spills: panels that reach past the window, and controls that reach past the box they are in.
// Overlaps and spills say whether they are in both versions, larger in the new one, only in the new one or only in the old one.
// The pitch panel is up through the whole plate appearance, so a caption always comes with one, though below 360 px wide the style sheet hides the panel
// meanwhile. The state with a caption but no pitch panel is there for versions of before #43, which showed it only for a while after each pitch; the one
// with neither also finds the largest scoreboard, for the others.
// The scores, captions, pitch panels and title cards are everything the page writes there in the games it looks at (GAMES), one after the other, at the end of their
// transitions. The edges are the farthest any of that gets, so a change that only moves what is shorter does not show. The menu and the controls are
// taken at their fullest: the plate appearances of all those games, the longest count of plate appearances and the longer name of the two qualities. The
// short message (a link that cannot be copied, a change of quality) is up all the time, as it can come at any moment without a title card; when a card goes up over it, the page itself hides it.
// Set window.__sizes = [[width, height], ...] or window.__games = [game id, ...] first to choose.
// Two of GAMES are only on the disk of whoever converted them (README.md), not in git. The result lists the games it looked at and the MISSING ones, which
// were not there when the versions were built (convert them, then rebuild()); it goes on without those, so it may then not see what only long names and captions do.
// All sizes take about a minute and a half. Keep the page in front meanwhile.
// NOT CHECKED at the end names panels that could not be measured or that this does not know, widths and heights at which the style sheet changes the
// layout but that were not tried on both sides (each by itself: not whether a rule for both was tried at its corner), and what this never looks at.
async () => { const free = await window.hold?.(); try { // no rebuild meanwhile
  const SIZES = [[320, 568], [320, 640], [359, 640], [360, 560], [360, 640], [360, 740], [375, 553], [375, 667], [390, 664], [390, 844], [400, 860], [401, 860], [412, 732], [430, 932], [720, 900], [721, 900], [768, 954], [768, 1024], [820, 1106],
    [559, 480], [559, 520], [559, 521], [560, 480], [560, 481], [568, 320], [640, 360], [667, 331], [667, 375], [740, 360], [844, 340], [844, 390], [932, 380], [932, 430], [844, 480], [844, 481], [844, 520], [844, 521],
    [1024, 650], [1024, 700], [1180, 746], [1280, 600], [1366, 625], [1440, 900], [1536, 730], [1920, 950], [1920, 1080]]; // many are what a browser leaves of a phone or laptop screen
  const GAMES = ['CPBL-2026-TaiwanSeries-G4', 'CPBL-2026-TaiwanSeries-G2', 'CPBL-2026-Challenge-G4' /* the longest team names and the widest captions */, 'CPBL-2026-G101' /* the tallest captions */];
  const PANELS = { scoreboard: '#bug', menu: '#pick', 'pitch panel': '#pitch', caption: '#call', controls: 'footer', 'data note': '#note', 'replay tag': '#replayTag', 'short message': '#toast', 'title card': '#card .in', 'loading bar': '#load div' };
  const sizes = window.__sizes ?? SIZES, asked = (window.__games ?? GAMES).map((g) => [g].flat()[0]) /* compare.js has them in lists */, games = [], absent = [], SIDES = ['old', 'new'], sleep = (ms) => new Promise((r) => setTimeout(r, ms)), began = performance.now();
  for (const g of asked) ((await Promise.all(SIDES.map((s) => (window.get ?? fetch)(`/${s}/games/${g}.json`, { method: 'HEAD' })))).every((r) => r.ok) ? games : absent).push(g);
  if (!sizes.length || !games.length) throw new Error(`Nothing to look at: check window.__sizes and window.__games.${absent.length ? ` Not in both versions: ${absent.join(', ')}. Convert what is missing, then rebuild().` : ''}`);
  /** Tried again when it fails or hangs, as a local connection now and then does. */
  const open = async (side, game) => { for (let i = 1; ; i++) { const f = document.createElement('iframe'); try { return await enter(f, side, game); } catch (e) { f.remove(); if (i === 3) throw e; } } };
  const enter = async (f, side, game) => {
    f.style.cssText = 'position:absolute;left:0;top:0;width:480px;height:270px;border:0'; f.src = `/${side}/?q=low&t=0&game=${game}`; document.body.append(f); await Promise.race([new Promise((r) => { f.onload = r; }), sleep(8000)]);
    const w = f.contentWindow, $ = (id) => w.document.getElementById(id), t0 = performance.now(); while (!$('load')?.classList.contains('off')) { if (!$('load') || /失敗|找不到/.test($('loadText')?.textContent) || performance.now() - t0 > 20000) throw new Error(`${side}/ did not load ${game}: ${$('loadText')?.textContent ?? 'nothing came'}`); await sleep(50); }
    if (!w.__dbg) throw new Error(`${side}/ has no window.__dbg to read from`);
    // frames are made when asked for: from here on the page changes nothing by itself
    let next = null; w.requestAnimationFrame = (g) => { next = g; return 1; }; for (let i = 0; !next; i++) { if (i > 200) throw new Error('No frames are being drawn. Keep this page in front.'); await sleep(20); }
    $('seek').step = 'any'; w.__dbg.renderer.render = () => {}; return { f, w, $, frame(T) { const s = $('seek'); s.value = String(T / w.__dbg.TOTAL); s.oninput(); const g = next; next = null; g(w.performance.now()); } };
  };
  /** Everything the page writes into its panels in a game. What differs only in its digits or its Chinese characters takes the same room. */
  const gather = async ({ w, $, frame }, all) => {
    const put = (kind, ...ids) => all[kind].set(ids.map((id) => $(id).textContent.replace(/\d/g, '0').replace(/\p{Script=Han}/gu, '字')).join('|'), Object.fromEntries(ids.map((id) => [id, $(id).innerHTML]))), on = (id) => $(id).classList.contains('on'), options = [...$('hits').options].map((o) => o.value);
    all.menu += $('hits').innerHTML; for (const i of options) { w.__dbg.load(w.__dbg.game.pas[i]); const { ab } = w.__dbg; for (const x of ab.scenes) x.update = x.late = () => {}; // how everybody moves takes long and is in no panel
      for (const c of ab.cuts) { const times = c.shot.replay ? [0.5] : [0.25, 0.5, 0.75, 1].map((k) => k - 1e-3), told = (c.scene.told + 0.1 - c.shot.a) / (c.shot.b - c.shot.a); if (!c.shot.replay && told > 0 && told < 1) times.push(told);
        for (const k of times) { frame(c.at + c.len * k); put('bug', 'bug'); if (on('call') && on('pitch')) put('both', 'call', 'pitch'); else if (on('call')) put('call', 'call'); else if (on('pitch')) put(on('replayTag') ? 'replay' : 'pitch', 'pitch'); } }
      await sleep(0); }
    for (const m of ['reel', 'full']) { $('mode').querySelector(`[data-m=${m}]`).click(); for (const i of options) { $('hits').value = i; $('hits').onchange(); put('card', 'card'); if ($('nth').textContent.length > all.nth.length) all.nth = $('nth').textContent; } }
  };
  /** What is on the screen together, and which of its panels gets the contents. */
  const STATES = [['scoreboard', 'bug', ['scoreboard', 'menu', 'controls', 'data note']], ['caption', 'call', ['scoreboard', 'menu', 'caption', 'controls', 'data note']], ['pitch', 'pitch', ['scoreboard', 'menu', 'pitch panel', 'controls', 'data note']],
    ['caption and pitch', 'both', ['scoreboard', 'menu', 'pitch panel', 'caption', 'controls', 'data note']], ['replay', 'replay', ['scoreboard', 'menu', 'pitch panel', 'replay tag', 'controls', 'data note']],
    ['title card', 'card', ['title card', 'controls', 'data note']], ['loading', 'card', ['title card', 'loading bar', 'data note']]];
  /** How bad a fault is: an overlap by its area, a spill by how far it goes. */
  const extent = (k, [x, y]) => (k.startsWith('overlaps') ? x * y : Math.max(x, y));
  /** One version at one size: the farthest edges [left, top, right, bottom, width, height] of the panels in each state, and what is in the way of what. */
  const measure = ({ w, $ }, all, [W, H]) => {
    const edges = new Map(), faults = new Map(), box = (e) => { if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null; const b = e.getBoundingClientRect(); return b.width && b.height ? [b.left, b.top, b.right, b.bottom, b.width, b.height] : null; }, fault = (k, x, y) => { const f = faults.get(k); if (!f || extent(k, [x, y]) > extent(k, f)) faults.set(k, [x, y]); };
    const past = (b, [l, t, r, d]) => [Math.max(l - b[0], b[2] - r, 0), Math.max(t - b[1], b[3] - d, 0)]; let fullest = ['', 0];
    for (let [state, kind, names] of STATES) {
      const is = (id, c, v) => $(id)?.classList.toggle(c, v); is('call', 'on', names.includes('caption')); is('pitch', 'on', names.includes('pitch panel')); is('replayTag', 'on', state === 'replay'); is('card', 'on', kind === 'card'); is('load', 'mini', state === 'loading'); is('load', 'off', state !== 'loading'); names = [...names, 'short message'];
      for (const fill of all[kind].values()) { for (const id in fill) $(id).innerHTML = fill[id];
        const seen = names.map((n) => [n, w.document.querySelector(PANELS[n])]).map(([n, e]) => [n, e, e && box(e)]).filter((x) => x[2]);
        for (const [i, [n, e, b]] of seen.entries()) {
          const k = `${n}|${state}`, m = edges.get(k); edges.set(k, m ? [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3]), Math.max(m[4], b[4]), Math.max(m[5], b[5])] : b);
          const [x, y] = past(b, [0, 0, W, H]); if (Math.max(x, y) > 1) fault(`spills|${n} past the window|${state}`, x, y);
          if (n === 'controls') for (const c of e.children) { const q = box(c), [x, y] = q ? past(q, b) : [0, 0]; if (Math.max(x, y) > 1) fault(`spills|#${c.id} past the controls|${state}`, x, y); }
          for (const [o, , q] of seen.slice(i + 1)) { const x = Math.min(b[2], q[2]) - Math.max(b[0], q[0]), y = Math.min(b[3], q[3]) - Math.max(b[1], q[1]); if (x > 1 && y > 1) fault(`overlaps|${n} and ${o}|${state}`, x, y); }
          if (state === 'scoreboard' && n === 'scoreboard' && b[4] * b[5] > fullest[1]) fullest = [fill.bug, b[4] * b[5]];
        } }
      for (const e of w.document.body.children) if (!Object.values(PANELS).some((q) => e.matches(q) || e.querySelector(q)) && e.id !== 'c' && box(e)) unknown.add(e.id ? `#${e.id}` : e.localName);
      if (state === 'scoreboard') $('bug').innerHTML = fullest[0]; // the largest score stays up for the others
    }
    return { edges, faults };
  };
  const wrote = {}, sides = {}, pages = [], unknown = new Set(); for (const s of SIDES) wrote[s] = { bug: new Map(), call: new Map(), pitch: new Map(), both: new Map(), replay: new Map(), card: new Map(), menu: '', nth: '' };
  for (const game of games) await Promise.all(SIDES.map(async (s) => { const p = await open(s, game); await gather(p, wrote[s]); if (sides[s]) p.f.remove(); else { sides[s] = p; pages.push(p); } }));
  for (const s of SIDES) { const { w, $ } = sides[s], still = w.document.createElement('style'); still.textContent = '*,*::before,*::after { transition:none !important; animation:none !important; }'; w.document.head.append(still); $('hits').innerHTML = wrote[s].menu; $('toast').textContent = '無法複製，請從網址列複製' /* the longest short message in panels.ts */; $('toast').classList.add('on'); $('nth').textContent = wrote[s].nth; $('quality').textContent = '高畫質'; }
  const moved = new Map(), faults = { overlaps: new Map(), spills: new Map() }, measured = new Set(), px = (x) => `${x > 0 ? '+' : ''}${Math.round(x)}`; let looks = 0;
  for (const [W, H] of sizes) {
    const size = `${W}x${H}`; for (const p of pages) { p.f.style.width = `${W}px`; p.f.style.height = `${H}px`; } await sleep(40);
    for (const p of pages) if (p.w.innerWidth !== W || p.w.innerHeight !== H) throw new Error(`The page did not take the size ${size}.`);
    const [a, b] = SIDES.map((s) => measure(sides[s], wrote[s], [W, H]));
    for (const k of new Set([...a.edges.keys(), ...b.edges.keys()])) { looks++;
      const [panel, state] = k.split('|'), p = a.edges.get(k), q = b.edges.get(k); if (p && q) measured.add(panel); const parts = p && q ? ['left', 'top', 'right', 'bottom', 'width', 'height'].map((e, i) => [e, q[i] - p[i], p[i], q[i]]).filter((x) => Math.abs(x[1]) >= 1) : [];
      const what = !p || !q ? `only in the ${p ? 'old' : 'new'} version` : parts.map((x) => `${x[0]} ${px(x[1])}`).join(', '); if (!what) continue;
      const g = `${panel}: ${what}`, d = moved.get(g) ?? { at: new Set(), states: new Set(), first: parts.map((x) => `${x[0]} ${Math.round(x[2])} -> ${Math.round(x[3])}`).join(', ') }; d.at.add(size); d.states.add(state); moved.set(g, d); }
    for (const k of new Set([...a.faults.keys(), ...b.faults.keys()])) {
      const [kind, what, state] = k.split('|'), p = a.faults.get(k), q = b.faults.get(k), g = `${p && q ? (extent(k, q) > extent(k, p) && (q[0] - p[0] >= 1 || q[1] - p[1] >= 1) ? 'LARGER IN THE NEW' : 'in both') : p ? 'ONLY IN THE OLD' : 'ONLY IN THE NEW'}: ${what}`, by = (f) => `${Math.round(f[0])} x ${Math.round(f[1])}`, at = faults[kind].get(g) ?? new Map();
      const text = p && q && by(p) !== by(q) ? `${by(p)} -> ${by(q)}` : by(q ?? p); at.set(size, [...(at.get(size) ?? []), [text, state]]); faults[kind].set(g, at); }
  }
  /** Where the style sheets change the layout, and whether there was a size on each side of it. */
  const untried = new Set(); for (const p of pages) for (const sheet of p.w.document.styleSheets) for (const r of sheet.cssRules) for (const [, rule] of (r.media?.mediaText ?? '').matchAll(/\(([^()]*(?:width|height)[^()]*)\)/g)) { // (max-width: 720px) is (width <= 720px) once built
    const i = /width/.test(rule) ? 0 : 1, edges = [...rule.matchAll(/([\d.]+)px/g)].map((m) => Number(m[1])), tried = (v) => sizes.some((s) => s[i] === v); if (!edges.length || !edges.every((v) => tried(v) && (tried(v - 1) || tried(v + 1)))) untried.add(`(${rule})`); }
  for (const p of pages) p.f.remove();
  if (!measured.size) throw new Error('No panel was measured in both versions, so nothing was compared.');
  const list = (m) => (m.size ? Object.fromEntries([...m].sort(([a], [b]) => (a < b ? 1 : -1)).map(([g, at]) => [g, [...at].map(([size, l]) => `${size}: ${[...Map.groupBy(l, (x) => x[0])].map(([t, x]) => `${t} px (${x.map((y) => y[1]).join(', ')})`).join('; ')}`)])) : 'none'), missing = Object.keys(PANELS).filter((n) => !measured.has(n)), n = wrote.new;
  return { games, 'MISSING GAMES': absent.length ? absent : 'none', looked: `${sizes.length} sizes, ${measured.size} panels, ${looks} places; new version: ${n.bug.size} scores, ${n.call.size} captions, ${n.pitch.size} pitch panels, ${n.both.size} times caption and pitch panel together, ${n.replay.size} replays, ${n.card.size} title cards`, seconds: Math.round((performance.now() - began) / 1000),
    differences: moved.size ? Object.fromEntries([...moved].map(([g, d]) => [g, `at ${[...d.at].join(' ')} (${[...d.states].join(', ')})${d.first ? `; at ${[...d.at][0]}: ${d.first}` : ''}`])) : 'none', overlaps: list(faults.overlaps), spills: list(faults.spills),
    'NOT CHECKED': [...(absent.length ? [`the games that are missing: ${absent.join(', ')}`] : []), ...(missing.length ? [`panels not found in both versions: ${missing.join(', ')}`] : []), ...(unknown.size ? [`panels this does not know: ${[...unknown].join(', ')}`] : []), ...(untried.size ? [`both sides of ${[...untried].join(', ')}`] : []), 'colours and fonts', 'text cut off inside a panel', 'the first loading screen and its errors', 'the tip over the win probability curve', 'transitions', 'notches (safe areas), browser bars and real phones'] };
} finally { free?.(); } }
