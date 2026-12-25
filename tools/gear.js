// Paste into the page (dev server) to list everybody whose gear does not fit his part, over two games: who wears something he should not
// or goes without something he needs, at any pitch; whose glove changes colour; and where a ball somebody has caught or picked up does
// not sit in his glove. An empty `wrong` means all is well.
// Set window.__games = [[game id, [indices]], ...] first to choose (leave out the indices for the whole game).
// To see that it notices, set window.__swap = ["InfieldGlove", "OutfieldGlove"] first: whoever wears the one is then read as wearing the other.
// It goes by the names of the meshes and by measuring, so whether they look right is for you to see.
async () => {
  while (!document.getElementById('load').classList.contains('off')) await new Promise((r) => setTimeout(r, 100));
  const CLOTHES = ['Body', 'Eyelashes', 'Shoes', 'Socks', 'Pants', 'Jersey', 'Undershirt', 'Hair', 'BatMesh'], BALL = 0.0365;
  const FIELD = [['投手', 'PitcherGlove'], ['捕手', 'CatcherMitt'], ['一壘手', 'FirstBaseMitt'], ['二壘手', 'InfieldGlove'], ['三壘手', 'InfieldGlove'], ['游擊手', 'InfieldGlove'], ['左外野手', 'OutfieldGlove'], ['中外野手', 'OutfieldGlove'], ['右外野手', 'OutfieldGlove']]
    .map(([part, glove]) => [part, part === '捕手' ? ['CatcherMask', 'ChestGuard', 'ShinGuards', glove] : ['Cap', glove]]);
  const { ab, camera } = window.__dbg, { squad, teams, hq } = ab.last, AtBat = ab.constructor, V = camera.position.constructor, began = performance.now(), wrong = new Map(), swap = window.__swap ?? [];
  const note = (what, where) => { if (!wrong.has(what)) wrong.set(what, new Set()); wrong.get(what).add(where); };
  const names = (p) => [...p.meshes].filter(([name, mesh]) => (mesh.visible || p.worn.has(name)) && !CLOTHES.includes(name)).map(([name]) => name); // the light version melts what he wears into one mesh and keeps the names in `worn`
  const wears = (p) => names(p).map((name) => (name === swap[0] ? swap[1] : name)).sort().join(' + ') || 'nothing';
  const leather = (p) => p.meshes.get(names(p).find((n) => /Glove|Mitt/.test(n)));
  /** What keeps a ball at `at` from sitting in his glove, if anything: it should touch the inside of the leather, within its own radius of the pocket. */
  const misplaced = (p, at) => {
    const m = leather(p); if (!m) return 'no glove'; p.root.updateWorldMatrix(true, true);
    const size = p.root.getWorldScale(new V()).y, pos = m.geometry.attributes.position, i = m.geometry.attributes.skinIndex.getX(0), here = m.skeleton.bones[i].matrixWorld.clone().multiply(m.skeleton.boneInverses[i]).multiply(m.bindMatrix);
    const q = new V(); let near = 1e9; for (let k = 0; k < pos.count; k++) near = Math.min(near, q.fromBufferAttribute(pos, k).applyMatrix4(here).distanceTo(at));
    const node = p.model.getObjectByName(`${m.name}Pocket`), off = node ? node.getWorldPosition(new V()).distanceTo(at) : 1e9;
    return near > 2 * BALL * size ? `${Math.min(99, Math.round(near * 100))} cm from the leather` : near < BALL * 0.4 ? 'inside the leather' : off > BALL ? 'out of the pocket' : '';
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
        for (const p of s.players.slice(0, 9)) { const m = leather(p); if (!m || !p.name) continue; const hide = m.material.color.getHexString(); if ((hides.get(p.name) ?? hide) !== hide) note('glove changes colour', `${at} ${p.name}`); hides.set(p.name, hide); const side = `${id.slice(-2)} ${game.pas[i].half ? game.away : game.home}`; if (!sides.has(side)) sides.set(side, new Set()); sides.get(side).add(hide); }
        // whoever ends up with the ball, and when he has it
        const pitched = s.pitch && s.deed && !['foul', 'hurt'].includes(s.deed), B = s.ball, from = pitched ? s.tContact + s.pitch.beyond(1.45) + 0.08 : B && !B.homer ? s.tReach + 0.02 : null; if (from === null) continue;
        const who = pitched ? s.catcher : s.fielder, kind = pitched ? 'pitch' : B.caught ? 'fly' : 'ground ball';
        for (const later of [0, 0.35, pitched ? 0.9 : 1.6]) { const t = from + later; if (t > s.tEnd) continue; s.update(t, camera); held++; const why = !s.ballMesh.visible ? 'not to be seen' : misplaced(who, s.ballMesh.position); if (why) note(`${kind}, ball ${why}`, `${at} ${who.name} +${later} s`); }
      }
      one.dispose(); await new Promise((r) => setTimeout(r));
    }
    if (!only) for (const [side, set] of sides) if (set.size < 3) note('team-mates\' gloves look alike', `${side}: ${set.size} colours`);
  }
  return { checked: `${pas} plate appearances, ${pitches} pitches, ${people} people, ${held} looks at a held ball, ${hq ? 'high' : 'light'} quality`, seconds: Math.round((performance.now() - began) / 1000),
    wrong: Object.fromEntries([...wrong].map(([k, v]) => [k, `${v.size} times: ${[...v].slice(0, 6).join(', ')}${v.size > 6 ? ' …' : ''}`])) };
}
