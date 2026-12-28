// Run `npm run compare` in web/ and call start('compare') in the console of the page it names, then result() for how it goes and what it found (or
// paste this into that page), to list where the old and the new version of the site differ, for every
// plate appearance of two games. Both are put at the same moment of the same pitch, by that scene's own clock, so a pitch that lasts longer does
// not make everything after it differ. Twice per second of screen time, replays included, it looks at: camera, shadow (where the light that casts
// it stands and points, and how far it reaches), crowd (how loud, for whom), what is in the caption, scoreboard, pitch panel and replay tag, and of
// everybody on the field his pose (from 1 mm at the hips, elbows, hands, knees, feet and the bat, or half a degree at the head) and his name tag
// (not where it hangs: it goes with his head), and the ball (from 1 mm). Shots whose length, speed or start (from the ball's arrival, by 0.01 s or
// more) changed are listed by how much (compared for as long as both last), and so is what only one version has.
// It only lists: whether a difference was meant is for you to say. It leaves out the drawing, and runs the light version unless
// window.__quality = 'high' was set first: what it looks at is nearly the same in either quality (more people celebrate a walk-off in high quality), but
// some of the code behind it is not.
// Not compared, so look for yourself (sheet.js): how things look, the other lights, the scoreboard inside the dome, a dropped bat, how smoothly the
// camera follows while playing (every moment is a still), the crowd's own clock, and whatever lasts less than half a second. Where the panels sit
// on the page is for layout.js.
// Set window.__games = [[game id, [indices]], ...] first to choose (leave out the indices, or give just the id, for the whole game).
// Per item, the first shots, for poses the worst (#plate appearance.scene, counted from 1; a pitch or a play on the bases; R = its replay, /2 its
// second shot), with the first and the last second from the ball's arrival at which they differ and what the first two values were, old -> new, or
// for a pose or head the farthest it is off; then the numbers of the others, or, past 20, only how many. window.__diffs has all of them in full.
async () => { const free = await window.hold?.(); try { // no rebuild meanwhile
  const STEP = 0.5, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), began = performance.now(), diffs = (window.__diffs = []), games = (window.__games ?? ['CPBL-2026-TaiwanSeries-G4', 'CPBL-2026-TaiwanSeries-G2']).map((g) => [g].flat()) /* layout.js takes plain ids */; let samples = 0, pas = 0, shots = 0;
  const JOINTS = ['Hips', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot', 'Bat'];
  /** Tried again when it fails or hangs, as a local connection now and then does. */
  const open = async (side, game) => { for (let i = 1; ; i++) { const f = document.createElement('iframe'); try { return await enter(f, side, game); } catch (e) { f.remove(); if (i === 3) throw e; } } };
  const enter = async (f, side, game) => {
    f.style.cssText = 'width:480px;height:270px;border:0'; f.src = `/${side}/?q=${window.__quality ?? 'low'}&t=0&game=${game}`; document.body.append(f); await Promise.race([new Promise((r) => { f.onload = r; }), sleep(8000)]);
    const w = f.contentWindow, $ = (id) => w.document.getElementById(id), t0 = performance.now(); while (!$('load')?.classList.contains('off')) { if (!$('load') || /失敗|找不到/.test($('loadText')?.textContent) || performance.now() - t0 > 20000) throw new Error(`${side}/ did not load ${game}: ${$('loadText')?.textContent ?? 'nothing came'}`); await sleep(50); }
    if (!w.__dbg) throw new Error(`${side}/ has no window.__dbg to read from`);
    // frames are made when asked for, not when the screen is ready: faster, and the same number on both sides
    let next = null; w.requestAnimationFrame = (g) => { next = g; return 1; }; for (let i = 0; !next; i++) { if (i > 200) throw new Error('No frames are being drawn. Keep this page in front.'); await sleep(20); }
    let crowd, sun; w.__dbg.scene.traverse((o) => { if (o.material?.uniforms?.cheer) crowd = o.material.uniforms; if (o.isDirectionalLight && o.castShadow) sun = o; }); $('seek').step = 'any'; w.__dbg.renderer.render = () => {}; // nobody looks at the picture
    const n = (...v) => v.map((x) => x.toFixed(3)).join(' '), shown = (id, on = true) => { const e = $(id); return !e ? 'missing' : on && !e.classList.contains('on') ? 'off' : e.innerHTML; };
    return { f, w, load(i) { w.__dbg.load(w.__dbg.game.pas[i]); return w.__dbg.ab; }, ids: [...$('hits').options].map((o) => Number(o.value)),
      at(T) { const s = $('seek'), c = w.__dbg.camera; s.value = String(T / w.__dbg.TOTAL); s.oninput(); const g = next; next = null; g(w.performance.now());
        return { camera: n(...c.position, ...c.quaternion, c.fov), shadow: sun ? n(...sun.position, ...sun.target.position, ...['left', 'right', 'top', 'bottom', 'near', 'far'].map((e) => sun.shadow.camera[e])) : 'missing', crowd: crowd ? n(crowd.cheer.value, crowd.side.value) : 'missing', caption: shown('call'), scoreboard: shown('bug', false), 'pitch panel': shown('pitch'), 'replay tag': shown('replayTag') }; },
      /** Everybody in the scene, by what he is there. */
      cast(s) { const out = new Map(), count = {}; for (const [i, p] of s.players.entries()) {
        const what = p === s.batter ? 'batter' : p === s.ump ? 'umpire' : i === 0 ? 'pitcher' : i === 1 ? 'catcher' : i < 9 ? 'fielder' : s.movers.some((m) => m.p === p) ? 'runner' : 'teammate', k = (count[what] = (count[what] ?? 0) + 1); p.root.updateWorldMatrix(true, true);
        const e = (b) => p.bone(b).matrixWorld.elements, h = e('Head'), axes = [0, 4, 8].map((a) => { const l = Math.hypot(h[a], h[a + 1], h[a + 2]); return [h[a] / l, h[a + 1] / l, h[a + 2] / l]; });
        out.set(`${what} ${k}`, { what, on: p.root.visible, joints: JOINTS.map((b) => e(b).slice(12, 15)), axes, tag: p.root.visible && p.tag.visible ? `${p.name}, size ${p.tag.scale.x.toFixed(3)}` : 'none' }); } return out; } };
  };
  const found = new Map(), note = (where, item, u, old, now, off = 0, how = '') => { const k = `${where.game}|${where.shot}|${item}`; let d = found.get(k); if (!d) { d = { ...where, item, at: [], old, new: now, off, how }; found.set(k, d); diffs.push(d); } if (u !== null) d.at.push(u); if (off > d.off) { d.off = off; d.how = how; } };
  const compareCast = (where, u, a, b) => { for (const k of new Set([...a.keys(), ...b.keys()])) {
    const p = a.get(k), q = b.get(k), what = (p ?? q).what; if (!p?.on || !q?.on) { if (!!p?.on !== !!q?.on) note(where, `${what} on the field`, u, p?.on ? 'there' : 'missing', q?.on ? 'there' : 'missing'); continue; }
    p.joints.forEach((v, i) => { const off = Math.hypot(v[0] - q.joints[i][0], v[1] - q.joints[i][1], v[2] - q.joints[i][2]); if (off >= 0.001) note(where, `pose of the ${what}`, u, '', '', off, `${JOINTS[i]} ${off.toFixed(3)} m`); });
    const turn = (Math.acos(Math.max(-1, Math.min(1, (p.axes.reduce((x, v, i) => x + v[0] * q.axes[i][0] + v[1] * q.axes[i][1] + v[2] * q.axes[i][2], 0) - 1) / 2))) * 180) / Math.PI; if (turn >= 0.5) note(where, `head of the ${what}`, u, '', '', turn, `${turn.toFixed(1)} degrees`);
    if (p.tag !== q.tag) note(where, `name tag of the ${what}`, u, p.tag, q.tag);
  } };
  /** The shots of a plate appearance by scene, live or replay, and turn, which is what they are matched by. */
  const shotsOf = (ab) => { const out = new Map(), count = {}; for (const c of ab.cuts) { const k = `${ab.scenes.indexOf(c.scene) + 1}${c.shot.replay ? 'R' : ''}`, i = (count[k] = (count[k] ?? 0) + 1); out.set(`${k}|${i}`, c); } return out; };
  for (const [game, only] of games) {
    const sides = await Promise.all(['old', 'new'].map((s) => open(s, game))), [old, now] = sides, there = (x) => (x ? 'there' : 'missing');
    for (const i of only ?? [...new Set([...old.ids, ...now.ids])].sort((a, b) => a - b)) {
      const has = sides.map((s) => s.ids.includes(i)); if (!has[0] || !has[1]) { note({ game, pa: i, shot: `${i}` }, 'plate appearance', null, there(has[0]), there(has[1])); continue; }
      const [a, b] = sides.map((s) => shotsOf(s.load(i))); pas++;
      for (const [j, k] of [...new Set([...a.keys(), ...b.keys()])].entries()) {
        const x = a.get(k), y = b.get(k), where = { game, pa: i, shot: `${i}.${k.replace('|1', '').replace('|', '/')}` }; if (!x || !y) { note(where, 'shot', null, there(x), there(y)); continue; }
        shots++; const more = y.len - x.len, s = x.shot, z = y.shot; if (Math.abs(more) > 5e-4) note(where, `length of a shot, ${Math.abs(more) < 0.01 ? 'by less than 0.01' : (more > 0 ? '+' : '') + more.toFixed(2)} s`, null, `${x.len.toFixed(3)} s`, `${y.len.toFixed(3)} s`); const late = z.a - y.scene.tContact - (s.a - x.scene.tContact); if (Math.abs(late) >= 0.01) note(where, `start of a shot, ${late > 0 ? '+' : ''}${late.toFixed(2)} s`, null, `${(s.a - x.scene.tContact).toFixed(3)} s`, `${(z.a - y.scene.tContact).toFixed(3)} s`); if (s.rate !== z.rate) note(where, 'speed of a shot', null, `${s.rate}`, `${z.rate}`);
        const begin = Math.max(s.a, z.a), end = Math.min(s.b, z.b), step = STEP * s.rate; // on the scene's clock
        for (let t = begin + 0.002 + ((i * 0.618 + j * 0.382) % 1) * Math.min(step, end - begin - 0.004); t < end - 0.001; t += step) { // a different start each time: what is brief but regular shows somewhere
          const p = old.at(x.at + (t - s.a) / s.rate), q = now.at(y.at + (t - z.a) / z.rate), u = t - x.scene.tContact; samples++; for (const item in p) if (p[item] !== q[item]) note(where, item, u, p[item], q[item]); compareCast(where, u, old.cast(x.scene), now.cast(y.scene));
          const [f, g] = [x, y].map((c) => c.scene.ballMesh), off = f.position.distanceTo(g.position); if (f.visible !== g.visible) note(where, 'ball in sight', u, `${f.visible}`, `${g.visible}`); else if (f.visible && off >= 0.001) note(where, 'ball', u, '', '', off, `${off.toFixed(3)} m`); }
      }
      await sleep(0);
    }
    sides.forEach((s) => s.f.remove());
  }
  if (!samples) throw new Error('Nothing was compared: check window.__games.');
  /** Both values from a little before the first character on which they part, cut to fit a line. */
  const part = ({ old: a, new: b }) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; i = Math.max(0, i - 12); return [a, b].map((s) => (i ? '…' : '') + s.slice(i, i + 44) + (s.length > i + 44 ? '…' : '')).join(' -> '); };
  const short = (d) => d.game.replace('CPBL-2026-', ''), kinds = Object.groupBy(diffs, (d) => d.item), far = (at) => (Math.min(...at) === Math.max(...at) ? at[0].toFixed(1) : `${Math.min(...at).toFixed(1)} to ${Math.max(...at).toFixed(1)}`);
  const line = (d) => `${short(d)} #${d.shot}${d.at.length ? ` at ${far(d.at)} s` : ''}: ${d.how || part(d)}`, rest = (l) => Object.entries(Object.groupBy(l, short)).map(([g, x]) => `${g} #${x.map((d) => d.shot).join(' #')}`).join(', ');
  return { compared: `${pas} plate appearances, ${shots} shots, ${samples} moments`, seconds: Math.round((performance.now() - began) / 1000), differences: diffs.length ? Object.fromEntries(Object.entries(kinds).map(([item, l]) => { l = l.toSorted((a, b) => b.off - a.off); return [`${item}, in ${l.length} shots`, [...l.slice(0, 5).map(line), ...(l.length > 25 ? [`and ${l.length - 5} more`] : l.length > 5 ? [`and ${rest(l.slice(5))}`] : [])]]; })) : 'none' };
} finally { free?.(); } }
