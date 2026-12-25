// Run `npm run compare` in web/ and paste this into the page it names, to list where the old and the new version of the site differ:
// camera, crowd, caption, scoreboard, pitch panel and replay tag, for every plate appearance of two games, twice per second of screen time.
// It also lists plate appearances whose length changed (compared up to the shorter end) and those that only one version has.
// It only lists: whether a difference was meant is for you to say. It runs the light version, which draws faster and gives the same values.
// Not compared, so look for yourself: how things look, the scoreboard inside the dome, the cameras chosen by hand, how smoothly the camera
// follows while playing (every moment is a still), and whatever lasts less than half a second.
// Set window.__games = [[game id, [indices]], ...] first to choose (leave out the indices for the whole game).
// Per item, the first plate appearances with the seconds at which they differ and what the first two values were, old -> new, then the numbers
// of the others. window.__diffs has all of them, with the first two values in full.
async () => {
  const STEP = 0.5, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), began = performance.now(), diffs = (window.__diffs = []); let samples = 0, pas = 0;
  const open = async (side, game) => {
    const f = document.createElement('iframe'); f.style.cssText = 'width:480px;height:270px;border:0'; f.src = `/${side}/?q=low&t=0&game=${game}`; document.body.append(f); await Promise.race([new Promise((r) => { f.onload = r; }), sleep(20000)]);
    const w = f.contentWindow, $ = (id) => w.document.getElementById(id), t0 = performance.now(); while (!$('load')?.classList.contains('off')) { if (/失敗|找不到/.test($('loadText')?.textContent) || performance.now() - t0 > 60000) throw new Error(`${side}/ did not load ${game}: ${$('loadText')?.textContent}`); await sleep(50); }
    if (!w.__dbg) throw new Error(`${side}/ has no window.__dbg to read from`);
    // frames are drawn when asked for, not when the screen is ready: faster, and the same number on both sides
    let next = null; w.requestAnimationFrame = (g) => { next = g; return 1; }; for (let i = 0; !next; i++) { if (i > 200) throw new Error('No frames are being drawn. Keep this page in front.'); await sleep(20); }
    let crowd; w.__dbg.scene.traverse((o) => { if (o.material?.uniforms?.cheer) crowd = o.material.uniforms; }); $('seek').step = 'any';
    const n = (...v) => v.map((x) => x.toFixed(3)).join(' '), shown = (id, on = true) => { const e = $(id); return !e ? 'missing' : on && !e.classList.contains('on') ? 'off' : e.innerHTML; };
    return { f, w, load(i) { w.__dbg.load(w.__dbg.game.pas[i]); return w.__dbg.TOTAL; }, ids: [...$('hits').options].map((o) => Number(o.value)),
      at(T) { const s = $('seek'), c = w.__dbg.camera; s.value = String(T / w.__dbg.TOTAL); s.oninput(); const g = next; next = null; g(w.performance.now());
        return { camera: n(...c.position, ...c.quaternion, c.fov), crowd: crowd ? n(crowd.cheer.value, crowd.side.value, crowd.time.value) : 'missing', caption: shown('call'), scoreboard: shown('bug', false), 'pitch panel': shown('pitch'), 'replay tag': shown('replayTag') }; } };
  };
  /** Both values from a little before the first character on which they part, cut to fit a line. */
  const part = ({ old: a, new: b }) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; i = Math.max(0, i - 12); return [a, b].map((s) => (i ? '…' : '') + s.slice(i, i + 44) + (s.length > i + 44 ? '…' : '')); };
  for (const [game, only] of window.__games ?? [['CPBL-2026-TaiwanSeries-G4'], ['CPBL-2026-TaiwanSeries-G2']]) {
    const sides = await Promise.all(['old', 'new'].map((s) => open(s, game))), [old, now] = sides;
    for (const i of only ?? [...new Set([...old.ids, ...now.ids])].sort((a, b) => a - b)) {
      const has = sides.map((s) => s.ids.includes(i)); if (!has[0] || !has[1]) { diffs.push({ game, pa: i, item: 'plate appearance', at: [], old: has[0] ? 'there' : 'missing', new: has[1] ? 'there' : 'missing' }); continue; }
      const len = sides.map((s) => s.load(i)), found = new Map(), end = Math.min(...len); pas++; if (len[0].toFixed(3) !== len[1].toFixed(3)) diffs.push({ game, pa: i, item: 'length', at: [], old: `${len[0].toFixed(3)} s`, new: `${len[1].toFixed(3)} s` });
      for (let T = ((i * 0.618) % 1) * STEP; T < end; T += STEP) { // a different start each time: what is brief but regular shows somewhere
        const a = old.at(T), b = now.at(T); samples++; for (const item in a) if (a[item] !== b[item]) { if (!found.has(item)) found.set(item, { game, pa: i, item, at: [], old: a[item], new: b[item] }); found.get(item).at.push(T); } }
      diffs.push(...found.values()); await sleep(0);
    }
    sides.forEach((s) => s.f.remove());
  }
  const spans = (at) => { const out = []; for (const t of at) { const l = out.at(-1); if (l && t - l[1] < STEP * 1.5) l[1] = t; else out.push([t, t]); } return out.map(([a, b]) => (a === b ? a.toFixed(1) : `${a.toFixed(1)}-${b.toFixed(1)}`)).join(', '); };
  const kinds = {}; for (const d of diffs) (kinds[d.item] ??= []).push(d);
  const line = (d) => `${d.game.replace('CPBL-2026-', '')} #${d.pa}${d.at.length ? ` at ${spans(d.at)} s` : ''}: ${part(d).join(' -> ')}`, rest = (l) => Object.entries(Object.groupBy(l, (d) => d.game.replace('CPBL-2026-', ''))).map(([g, x]) => `${g} #${x.map((d) => d.pa).join(' #')}`).join(', ');
  return { compared: `${pas} plate appearances, ${samples} moments`, seconds: Math.round((performance.now() - began) / 1000), differences: diffs.length ? Object.fromEntries(Object.entries(kinds).map(([item, l]) => [`${item}, in ${l.length} of ${pas}`, [...l.slice(0, 8).map(line), ...(l.length > 8 ? [`and ${rest(l.slice(8))}`] : [])]])) : 'none' };
}
