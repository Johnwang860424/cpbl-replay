// Paste into the page (dev server) to list everybody whose gear does not fit his part, over two games: who wears something he should not
// or goes without something he needs, at any pitch; whose glove changes colour; whose team-mates' gloves have fewer than three colours
// between them; where a ball somebody has caught or picked up does not sit in his glove; where a pitch or a ground ball goes through
// leather on its way in; where the glove is not on the ground when it takes a ground ball, or sinks into it before or after; and where the
// fielder folds up over the ball. An empty `wrong` means all is well.
// Set window.__games = [[game id, [indices]], ...] first to choose (leave out the indices for the whole game).
// To see that it notices, set one of these first: window.__swap = ["InfieldGlove", "OutfieldGlove"], and whoever wears the one is read as
// wearing the other; window.__dye = "a player's name", and his glove is read as another colour every other time; window.__shift = 0.05, and
// every held ball is read as that many metres higher.
// It goes by the names of the meshes and by measuring, so whether they look right is for you to see.
async () => {
  while (!document.getElementById('load').classList.contains('off')) await new Promise((r) => setTimeout(r, 100));
  if (document.getElementById('play').textContent !== '▶') document.getElementById('play').click(); // or the page takes the wait for a slow machine and changes to the light version
  const CLOTHES = ['Body', 'Eyelashes', 'Shoes', 'Socks', 'Pants', 'Jersey', 'Undershirt', 'Hair', 'BatMesh'];
  const FIELD = [['投手', 'PitcherGlove'], ['捕手', 'CatcherMitt'], ['一壘手', 'FirstBaseMitt'], ['二壘手', 'InfieldGlove'], ['三壘手', 'InfieldGlove'], ['游擊手', 'InfieldGlove'], ['左外野手', 'OutfieldGlove'], ['中外野手', 'OutfieldGlove'], ['右外野手', 'OutfieldGlove']]
    .map(([part, glove]) => [part, part === '捕手' ? ['CatcherMask', 'ChestGuard', 'ShinGuards', glove] : ['Cap', glove]]);
  const { ab, camera } = window.__dbg, { squad, teams, hq } = ab.last, AtBat = ab.constructor, V = camera.position.constructor, began = performance.now(), wrong = new Map(), swap = window.__swap ?? [];
  const note = (what, where) => { if (!wrong.has(what)) wrong.set(what, new Set()); wrong.get(what).add(where); };
  const names = (p) => [...p.meshes].filter(([name, mesh]) => (mesh.visible || p.worn.has(name)) && !CLOTHES.includes(name)).map(([name]) => name); // the light version melts what he wears into one mesh and keeps the names in `worn`
  const wears = (p) => names(p).map((name) => (name === swap[0] ? swap[1] : name)).sort().join(' + ') || 'nothing';
  const leather = (p) => p.meshes.get(names(p).find((n) => /Glove|Mitt/.test(n)));
  /** Where a glove is: from its own points to the world. */
  const placed = (m) => { const i = m.geometry.attributes.skinIndex.getX(0); return m.skeleton.bones[i].matrixWorld.clone().multiply(m.skeleton.boneInverses[i]).multiply(m.bindMatrix); };
  const lowest = (p) => { const m = leather(p), P = m.geometry.attributes.position, q = new V(); p.root.updateWorldMatrix(true, true); const here = placed(m); let y = 1e9; for (let k = 0; k < P.count; k++) y = Math.min(y, q.fromBufferAttribute(P, k).applyMatrix4(here).y); return y; };
  /** Whether the middle of the ball goes through his glove in the last moments before `end`, seen from the glove, which moves too. */
  const pierces = (s, p, end) => {
    const m = leather(p), P = m.geometry.attributes.position, I = m.geometry.index, a = new V(), b = new V(), c = new V(), way = []; if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); const ball = m.geometry.boundingSphere;
    for (let t = end - 0.25; t <= end + 1e-6; t += 1 / 120) { s.update(t, camera); p.root.updateWorldMatrix(true, true); way.push(s.ballMesh.position.clone().applyMatrix4(placed(m).invert())); }
    for (let k = 1; k < way.length; k++) {
      const o = way[k - 1], d = way[k].clone().sub(o); if (Math.min(o.distanceTo(ball.center), way[k].distanceTo(ball.center)) > ball.radius * 1.5 && d.length() < ball.radius) continue;
      for (let f = 0; f < I.count; f += 3) { // the crossing of a line and a triangle
        a.fromBufferAttribute(P, I.getX(f)); b.fromBufferAttribute(P, I.getX(f + 1)).sub(a); c.fromBufferAttribute(P, I.getX(f + 2)).sub(a); const h = d.clone().cross(c), det = b.dot(h); if (Math.abs(det) < 1e-12) continue; const w = o.clone().sub(a), u = w.dot(h) / det; if (u < 0 || u > 1) continue; const e = w.cross(b), v = d.dot(e) / det, x = c.dot(e) / det; if (v >= 0 && u + v <= 1 && x >= 0 && x <= 1) return true;
      }
    }
    return false;
  };
  /** What keeps a ball at `at` from sitting in his glove, if anything: it has to touch the leather, be on the side of the palm, and be within its own radius of the pocket. */
  const misplaced = (p, at, BALL) => {
    const m = leather(p); if (!m) return 'no glove'; p.root.updateWorldMatrix(true, true);
    const P = m.geometry.attributes.position, N = m.geometry.attributes.normal, here = placed(m), q = new V(), far = []; let near = 1e9, facing = 0;
    for (let k = 0; k < P.count; k++) near = Math.min(near, (far[k] = q.fromBufferAttribute(P, k).applyMatrix4(here).distanceTo(at)));
    for (let k = 0; k < P.count; k++) if (far[k] < near * 1.4) facing += Math.sign(at.clone().sub(q.fromBufferAttribute(P, k).applyMatrix4(here)).dot(new V().fromBufferAttribute(N, k).transformDirection(here)));
    const off = p.model.getObjectByName(`${m.name}Pocket`)?.getWorldPosition(new V()).distanceTo(at) ?? 1e9;
    return near > 1.5 * BALL ? `${Math.min(99, Math.round((near - BALL) * 100))} cm off the leather` : near < BALL * 0.4 ? 'inside the leather' : facing <= 0 ? 'behind the leather' : off > BALL ? 'out of the pocket' : '';
  };
  let people = 0, pitches = 0, pas = 0, held = 0;
  for (const [id, only] of window.__games ?? [['CPBL-2026-TaiwanSeries-G4'], ['CPBL-2026-TaiwanSeries-G2']]) {
    const game = await fetch(`games/${id}.json`).then((r) => r.json()), hides = new Map(), sides = new Map();
    for (const i of only ?? game.pas.map((p) => p.i)) {
      const one = new AtBat(squad, game, game.pas[i], teams, hq), at = `${id.replace('CPBL-2026-', '')} #${i}`; pas++;
      for (const s of one.scenes) {
        pitches++; s.update(s.tContact, camera);
        const cast = [...s.players.slice(0, 9).map((p, k) => [p, ...FIELD[k]]), [s.batter, '打者', ['Helmet']], [s.ump, '主審', ['CatcherMask']], ...s.movers.map((m) => [m.p, '跑者', ['Helmet']]), ...s.mates.map((m) => [m.p, '隊友', ['Cap']])];
        for (const p of s.players) if (!cast.some(([q]) => q === p)) cast.push([p, '不明', []]);
        for (const [p, part, want] of new Map(cast.map((c) => [c[0], c])).values()) {
          people++; const has = wears(p), should = [...want].sort().join(' + ') || 'nothing'; if (has !== should) note(`${part}: wears ${has}, should wear ${should}`, `${at} ${p.name}`);
        }
        for (const p of s.players.slice(0, 9)) { const m = leather(p); if (!m || !p.name) continue; const hide = p.name === window.__dye && pas % 2 ? 'dyed' : m.material.color.getHexString(); if ((hides.get(p.name) ?? hide) !== hide) note('glove changes colour', `${at} ${p.name}`); hides.set(p.name, hide); const side = `${id.slice(-2)} ${game.pas[i].half ? game.away : game.home}`; if (!sides.has(side)) sides.set(side, new Set()); sides.get(side).add(hide); }
        // whoever ends up with the ball, and when he has it
        const pitched = s.pitch && s.deed && !['foul', 'hurt'].includes(s.deed), B = s.ball, from = pitched ? s.tContact + s.pitch.beyond(1.45) + 0.08 : B && !B.homer ? s.tReach + 0.02 : null; if (from === null) continue;
        const who = pitched ? s.catcher : s.fielder, kind = pitched ? 'pitch' : B.caught ? 'fly' : 'ground ball';
        if (kind !== 'fly' && pierces(s, who, from - (pitched ? 0.08 : 0.02))) note(`${kind} goes through the leather`, `${at} ${who.name}`);
        if (kind === 'ground ball') {
          const above = () => lowest(who) - (who === s.pitcher ? who.root.position.y : 0), tell = (what, m) => note(what, `${at} ${who.name} ${Math.round(m * 100)} cm`); let deep = 0, head = 9;
          for (let q = -0.3; q < 0.5; q += 0.05) { s.update(s.tReach + q, camera); deep = Math.min(deep, above()); head = Math.min(head, who.bonePos('Head', new V()).y - who.root.position.y); }
          s.update(s.tReach, camera); if (above() > 0.05) tell('glove off the ground for a ground ball', above()); if (deep < -0.03) tell('glove in the ground around a ground ball', deep); if (head < 0.4) tell('head by the ground for a ground ball', head);
        }
        for (const later of [0, 0.35, pitched ? 0.9 : 1.6]) { const t = from + later; if (t > s.tEnd) continue; s.update(t, camera); held++; const why = !s.ballMesh.visible ? 'not to be seen' : misplaced(who, s.ballMesh.position.clone().setY(s.ballMesh.position.y + (window.__shift ?? 0)), s.ballMesh.geometry.parameters.radius); if (why) note(`${kind}, ball ${why}`, `${at} ${who.name} +${later} s`); }
      }
      one.dispose(); await new Promise((r) => setTimeout(r));
    }
    if (!only) for (const [side, set] of sides) if (set.size < 3) note('team-mates\' gloves look alike', `${side}: ${set.size} colours`);
  }
  return { checked: `${pas} plate appearances, ${pitches} pitches, ${people} people, ${held} looks at a held ball, ${hq ? 'high' : 'light'} quality`, seconds: Math.round((performance.now() - began) / 1000),
    wrong: Object.fromEntries([...wrong].map(([k, v]) => [k, `${v.size} times: ${[...v].slice(0, 6).join(', ')}${v.size > 6 ? ' …' : ''}`])) };
}
