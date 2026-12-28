// Run `npm run compare` in web/ and call start('batting') in the console of the page it names, then result(): it runs this in the old and in the new version and
// lists what is wrong only in the new one, then what is there more often or worse, and of the rest only how much there is. start('batting', 'new') looks at
// the new version only and gives what this gives when it is pasted. Set what is said below about window.__... in that page first.
// window.__found has what this gave for both versions (`most` is only there), and window.__compared all that the lists cut short.
// Or paste it into the page (dev server, or old/ and new/ of `npm run compare`). The lines of the box it reads from src/outline.ts of that same version.
// It checks how batters stand and swing, at every pitch of two games. A ball in play it follows until the swing
// is over (for the swing with which a right-hander hits singles and ground balls, which walks him out of the box, 0.2 s after he hits the ball), any
// other pitch until the scene ends or he drops the bat. It begins with the scene or, before the last pitch, with the first moment shown. Plays on the bases between pitches count as pitches. It lists, in metres:
// `slides`, how far one foot went along the ground in one go, or both at once while both were down (somebody standing on a foot scores 0), and that counts twice;
// `leaves the box`, how far a whole foot was outside the lines, which count as inside;
// `misses the ball`, how far the bat was from a ball it hits, less the thickness of both;
// `moves`, how far from where he stood at the first pitch of the plate appearance he stands at this one;
// `lets go`, how far a wrist came off the place where it holds the bat; `jumps`, the most his hips' speed changes in one frame (m/s), until he is on his way.
// An empty `wrong` means all is well. `most` has the worst of each over everything, for swings only.
// Set window.__games = [[game id, [indices]], ...] first to choose (leave out the indices for the whole game),
// and window.__all = true to list all of `wrong` instead of the first eight of each kind (when pasted, window.__wrong has them all
// in any case).
async () => {
  while (!document.getElementById('load').classList.contains('off')) await new Promise((r) => setTimeout(r, 100));
  if (document.getElementById('play').textContent !== '▶') document.getElementById('play').click();
  const D = window.__dbg, V = D.camera.position.constructor, { squad, teams, hq } = D.ab.last, AtBat = D.ab.constructor, wrong = [], problems = (window.__problems = []) /* the same for the page of npm run compare, which holds two versions against each other */, most = {}, DT = 1 / 60, began = performance.now(); let scenes = 0, swings = 0;
  const { BOX: b0, CHALK } = await import(new URL('src/outline.ts', document.baseURI).href); if (!b0 || !CHALK) throw new Error('src/outline.ts of this version does not say where the batter\'s boxes and their lines are.');
  const HALF = CHALK / 2, BOX = { near: b0.near - HALF, far: b0.far + HALF, front: b0.front - HALF, back: b0.back + HALF }, LIMIT = { slides: 0.16, 'leaves the box': 0, 'misses the ball': 0.01, moves: 0.05, 'lets go': 0.04, jumps: 1.2 }, SIDES = ['Left', 'Right'];
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  for (const [name, only] of window.__games ?? [['CPBL-2026-TaiwanSeries-G4'], ['CPBL-2026-TaiwanSeries-G2']]) {
    const game = await fetch(`games/${name}.json`).then((r) => r.json());
    for (const i of only ?? game.pas.map((p) => p.i)) { window.__progress = `${name.replace('CPBL-2026-', '')} #${i}`;
      let ab; try { ab = new AtBat(squad, game, game.pas[i], teams, hq); } catch (e) { if (only || game.pas[i].result) { wrong.push(`${name.slice(-2)}#${i}: did not load: ${e.message}`); problems.push({ what: 'did not load', who: `${name.slice(-2)}#${i}`, where: e.message }); } continue; } let first = null;
      for (const s of ab.scenes) {
        const b = s.batter, side = b.mirror ? 1 : -1, play = s.ball !== undefined, clip = (s.swung ?? s.swing)?.clip ?? s.swing, shot = s.shots.find((q) => !q.replay), code = s.pitchEv.code, tc = s.tContact; scenes++; if (clip) swings++;
        const end = play ? (clip === 'hit_single' ? tc + 0.2 : s.tCut - DT) : Math.min(s.tEnd, s.tDrop), hits = play || ['tip', 'foul'].includes(s.deed), found = {}, note = (what, v, t) => { if (v > (found[what]?.v ?? 0)) found[what] = { v, t }; };
        const at = (t) => { s.update(t, D.camera); const p = (n) => b.bonePos(n, new V()), bat = b.bone('Bat'), size = new V().setFromMatrixScale(bat.matrixWorld).x; return { hip: p('Hips'), root: b.root.position.clone(), feet: SIDES.map((k) => ['Foot', 'ToeBase', 'Toe_End'].map((n) => p(k + n))), hands: SIDES.map((k) => bat.worldToLocal(p(k + 'Hand')).multiplyScalar(size)) }; };
        const begin = play || s.last ? 0 : shot.a, start = at(begin); first ??= start; note('moves', flat(start.root, first.root), begin);
        let was = null, speed, both = 0; const along = [0, 0];
        for (let t = begin; t <= (play ? s.tCut + 0.4 : end); t += DT) {
          const now = at(t);
          if (was) {
            const step = now.feet.map((f, k) => Math.min(flat(f[0], was.feet[k][0]), flat(f[1], was.feet[k][1]))), down = now.feet.map((f, k) => Math.max(f[1].y, was.feet[k][1].y) < 0.072 /* his toes, standing: 3 to 6 cm */);
            if (t > end) down.fill(false); if (down[0] && down[1]) both += Math.max(0, Math.min(...step) - 0.001); down.forEach((d, k) => { along[k] = d ? along[k] + Math.max(0, step[k] - 0.001) : 0; note('slides', along[k], t); }); note('slides', both * 2, t);
            const v = now.hip.clone().sub(was.hip).divideScalar(DT); if (speed) note('jumps', v.distanceTo(speed), t); speed = v;
          }
          if (t <= end) for (const f of now.feet) { const out = (q) => Math.max(BOX.near - q.x * side, q.x * side - BOX.far, BOX.front - q.z, q.z - BOX.back); note('leaves the box', Math.min(...f.map(out)), t); }
          was = now;
        }
        if (clip && hits) { // the ball against the middle line of the bat, a moment either side
          let near = 9, when = tc; for (let t = tc - 0.012; t <= tc; t += 0.001) { s.update(t, D.camera); b.root.updateWorldMatrix(true, true); const m = b.bone('Bat').matrixWorld, from = new V().setFromMatrixPosition(m), up = new V().setFromMatrixColumn(m, 1).normalize(), q = s.ballPos(t, new V()).sub(from), k = Math.min(0.82, Math.max(0.35, q.dot(up))), d = q.addScaledVector(up, -k).length(); if (d < near) { near = d; when = t; } }
          note('misses the ball', near - 0.07, when);
        }
        if (clip) { // his hands on the bat, against the same moment of the swing with nothing done to it
          for (const t of [tc - 0.1, tc - 0.03, tc, tc + 0.08]) { const held = at(t).hands, frame = b.actions.get(clip).time * 60 + 1; b.unpin(); b.pose(clip, frame); const bat = b.bone('Bat'); SIDES.forEach((k, j) => note('lets go', held[j].distanceTo(bat.worldToLocal(b.bonePos(k + 'Hand', new V())).multiplyScalar(new V().setFromMatrixScale(bat.matrixWorld).x)), t)); }
        }
        for (const [what, { v, t }] of Object.entries(found)) { if (clip && v > (most[what]?.[0] ?? 0)) most[what] = [+v.toFixed(3), `${name.slice(-2)}#${i}.${ab.scenes.indexOf(s) + 1}`]; if (v > LIMIT[what]) { const where = `${name.slice(-2)}#${i}.${ab.scenes.indexOf(s) + 1}`, how = `(${game.pas[i].bh}) ${code} ${clip ?? 'no swing'}`; wrong.push(`${where} ${b.name} ${how}: ${what} ${v.toFixed(2)} at ${(t - tc).toFixed(2)}`); problems.push({ what, who: b.name, where: `${where} ${how} at ${(t - tc).toFixed(2)}`, bad: v, as: v.toFixed(2) }); } }
      }
      ab.dispose(); await new Promise((r) => setTimeout(r));
    }
  }
  D.load(D.ab.pa); const kinds = {}; for (const w of wrong) { const k = w.match(/(?<=: )\D+$|(?<=: )\D+/)[0].trim(); (kinds[k] ??= []).push(w); }
  window.__wrong = wrong; return { scenes, swings, seconds: Math.round((performance.now() - began) / 1000), counts: Object.fromEntries(Object.entries(kinds).map(([k, l]) => [k, l.length])), most, wrong: Object.fromEntries(Object.entries(kinds).map(([k, l]) => [k, l.slice(0, window.__all ? Infinity : 8)])) };
}
