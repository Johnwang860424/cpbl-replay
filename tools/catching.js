// Run `npm run compare` in web/ and call start('catching') in the console of the page it names, then result(): it runs this in the old and in the new version and
// lists what is wrong only in the new one, then what is there more often or worse, and of the rest only how much there is. start('catching', 'new') looks at
// the new version only and gives what this gives when it is pasted. Set what is said below about window.__... in that page first.
// window.__found has what this gave for both versions (`most`, `steps` and `reached` are only there), and window.__compared all that the lists cut short.
// Or paste it into the page (dev server, or old/ and new/ of `npm run compare`, with ?q=low&t=0).
// It checks how the catcher takes every pitch of two games, from the first moment shown until he
// is up (or, if he stays down, until the shot ends). It lists, in metres:
// `slides`, how far a foot went along the ground while it was down, all told, in either direction, until he begins to get up;
// `spot`, how far he crouches from where he did it for the first pitch of all, before the ball is thrown;
// `off the ball`, how far the pocket of his mitt is from the ball where the page says he takes it (balls nobody hits only; one that hits the batter does not count);
// `jumps`, the most his hips' speed changes in one frame (m/s), until he is up.
// `jerks`, the same for the wrist of his glove arm; `flips`, the most that hand turns in one frame (degrees).
// An empty `wrong` means all is well, as long as `NOT CHECKED` says `none`: a version of the page that does not tell where he takes the ball leaves out
// `off the ball`. `most` has the worst of each. `steps` has every pitch for which a foot leaves the ground before he gets up, with where the
// mitt goes for it (metres to the side, first base is +, and up), and how far the foot went; `reached` the ones farthest to each side that he went for without.
// When pasted, it leaves how far off the ball he was for each pitch he takes in window.__off, to hold against another version's.
// Set window.__games = [[game id, [indices]], ...] first to choose (leave out the indices for the whole game),
// and window.__all = true to list all of `wrong` instead of the first eight of each kind.
async () => {
  while (!document.getElementById('load').classList.contains('off')) await new Promise((r) => setTimeout(r, 100));
  if (document.getElementById('play').textContent !== '▶') document.getElementById('play').click();
  const D = window.__dbg, { TAKEN } = D, V = D.camera.position.constructor, { squad, teams, hq } = D.ab.last, AtBat = D.ab.constructor, wrong = [], problems = (window.__problems = []) /* the same for the page of npm run compare, which holds two versions against each other */, most = {}, steps = [], reached = [null, null], DT = 1 / 60, began = performance.now(); let pitches = 0, spot = null, rise; window.__off = [];
  const LIMIT = { slides: 0.02, spot: 0.01, 'off the ball': 0.19 /* one along the ground is out of reach of a mitt that stays above it */, jumps: 1, jerks: 4, flips: 45 }, SIDES = ['Left', 'Right'], flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), r2 = (x) => +x.toFixed(2);
  for (const [name, only] of window.__games ?? [['CPBL-2026-TaiwanSeries-G4'], ['CPBL-2026-TaiwanSeries-G2']]) {
    const game = await fetch(`games/${name}.json`).then((r) => r.json());
    for (const i of only ?? game.pas.map((p) => p.i)) { window.__progress = `${name.replace('CPBL-2026-', '')} #${i}`;
      let ab; try { ab = new AtBat(squad, game, game.pas[i], teams, hq); } catch (e) { if (only || game.pas[i].result) { wrong.push(`${name.slice(-2)}#${i}: did not load: ${e.message}`); problems.push({ what: 'did not load', who: `${name.slice(-2)}#${i}`, where: e.message }); } continue; }
      for (const s of ab.scenes) {
        if (!s.pitch) continue; pitches++;
        const C = s.catcher, play = s.ball !== undefined, code = s.pitchEv.code, shot = s.shots.find((q) => !q.replay), caught = !play && !['foul', 'hurt'].includes(s.deed), tc = s.tContact, where = `${name.slice(-2)}#${i}.${ab.scenes.indexOf(s) + 1} ${code} mitt to ${r2(s.mittAt.x)} ${r2(s.mittAt.y)}`;
        const crouch = s.crouch; s.crouch = function (t, up, still) { rise = up; crouch.call(this, t, up, still); }; s.update(shot.a, D.camera); // so the scene itself says when he gets up
        const up = Math.min(rise - 0.7, shot.b), end = Math.min(rise, shot.b), found = {}, note = (what, v, t) => { if (v > (found[what]?.v ?? 0)) found[what] = { v, t }; };
        const at = (t) => { s.update(t, D.camera); const hand = C.bone('LeftHand'); return { hip: C.bonePos('Hips', new V()), wrist: C.bonePos('LeftHand', new V()), axes: [0, 1, 2].map((k) => new V().setFromMatrixColumn(hand.matrixWorld, k).normalize()), feet: SIDES.map((k) => [C.bonePos(k + 'Foot', new V()), C.bonePos(k + 'ToeBase', new V())]) }; };
        const begin = shot.a, start = at(begin), still = start.feet.map((f) => f[0].y), slid = [0, 0]; spot ??= start; note('spot', Math.max(...start.feet.map((f, k) => flat(f[0], spot.feet[k][0]))), begin);
        let was = null, speed, pace, went = 0;
        for (let t = begin; t <= end; t += DT) {
          const now = at(t); now.feet.forEach((f, k) => { if (t <= up) went = Math.max(went, f[0].y - still[k] > 0.02 ? flat(f[0], start.feet[k][0]) : 0); });
          if (was) {
            if (t <= up) now.feet.forEach((f, k) => { if (Math.max(f[1].y, was.feet[k][1].y) < start.feet[k][1].y + 0.012) slid[k] += Math.min(flat(f[0], was.feet[k][0]), flat(f[1], was.feet[k][1])); note('slides', slid[k], t); });
            const v = now.hip.clone().sub(was.hip).divideScalar(DT); if (speed) note('jumps', v.distanceTo(speed), t); speed = v;
            const p = now.wrist.clone().sub(was.wrist).divideScalar(DT); if (pace) note('jerks', p.distanceTo(pace), t); pace = p; note('flips', (Math.acos(Math.max(-1, Math.min(1, (now.axes.reduce((x, a, k) => x + a.dot(was.axes[k]), 0) - 1) / 2))) * 180) / Math.PI, t);
          }
          was = now;
        }
        if (caught && TAKEN) { const got = s.pitch.arrive + s.pitch.beyond(TAKEN); s.update(got, D.camera); const off = C.pocket(new V()).distanceTo(s.pitch.pos(got, new V())); note('off the ball', off, got); window.__off.push([where, +off.toFixed(3)]); }
        if (went) steps.push(`${where}: ${r2(went)}`); else { const k = s.mittAt.x > 0 ? 1 : 0; if (!reached[k] || Math.abs(s.mittAt.x) > Math.abs(reached[k].x)) reached[k] = { x: s.mittAt.x, where }; }
        for (const [what, { v, t }] of Object.entries(found)) { if (v > (most[what]?.v ?? 0)) most[what] = { v, where: `${where} at ${r2(t - tc)}` }; if (v > LIMIT[what]) { wrong.push(`${what} ${v.toFixed(3)}: ${where} at ${r2(t - tc)}`); problems.push({ what, who: C.name, where: `${where} at ${r2(t - tc)}`, bad: v, as: v.toFixed(3) }); } }
      }
      ab.dispose?.(); await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
    }
  }
  D.load(D.game.pas[0]); const seen = {}, count = {}; for (const w of wrong) { const k = w.replace(/ [\d.]+:.*/, ''); count[k] = (count[k] ?? 0) + 1; }
  return { 'NOT CHECKED': TAKEN ? 'none' : '`off the ball`: this version does not tell where the catcher takes the ball', pitches, seconds: Math.round((performance.now() - began) / 1000), count, wrong: window.__all ? wrong : wrong.filter((w) => { const k = w.replace(/ [\d.]+:.*/, ''); return (seen[k] = (seen[k] ?? 0) + 1) <= 8; }), most: Object.fromEntries(Object.entries(most).map(([k, { v, where }]) => [k, `${v.toFixed(3)} in ${where}`])), steps, reached: reached.map((r) => r?.where) };
}
