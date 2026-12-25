// Paste into the page (dev server) to list everybody whose gear does not fit his part: who wears something he should not, or goes
// without something he needs, at any pitch of two games. An empty `wrong` means all is well.
// Set window.__games = [[game id, [indices]], ...] first to choose (leave out the indices for the whole game).
// To see that it notices, set window.__swap = ["InfieldGlove", "Glove"] first: whoever wears the one is then read as wearing the other.
// It goes by the names of the meshes, so whether they look right and sit right is for you to see.
async () => {
  while (!document.getElementById('load').classList.contains('off')) await new Promise((r) => setTimeout(r, 100));
  const CLOTHES = ['Body', 'Eyelashes', 'Shoes', 'Socks', 'Pants', 'Jersey', 'Undershirt', 'Hair', 'BatMesh'];
  const FIELD = [['投手', 'Glove'], ['捕手', 'Mitt'], ['一壘手', 'Glove'], ['二壘手', 'InfieldGlove'], ['三壘手', 'InfieldGlove'], ['游擊手', 'InfieldGlove'], ['左外野手', 'Glove'], ['中外野手', 'Glove'], ['右外野手', 'Glove']]
    .map(([part, glove]) => [part, part === '捕手' ? ['CatcherMask', 'ChestGuard', 'ShinGuards', glove] : ['Cap', glove]]);
  const { ab, camera } = window.__dbg, { squad, teams, hq } = ab.last, AtBat = ab.constructor, began = performance.now(), wrong = new Map(), swap = window.__swap ?? [];
  const wears = (p) => [...p.meshes].filter(([name, mesh]) => (mesh.visible || p.worn.has(name)) && !CLOTHES.includes(name)).map(([name]) => (name === swap[0] ? swap[1] : name)).sort().join(' + ') || 'nothing'; // the light version melts what he wears into one mesh and keeps the names in `worn`
  let people = 0, pitches = 0, pas = 0;
  for (const [id, only] of window.__games ?? [['CPBL-2026-TaiwanSeries-G4'], ['CPBL-2026-TaiwanSeries-G2']]) {
    const game = await fetch(`games/${id}.json`).then((r) => r.json());
    for (const i of only ?? game.pas.map((p) => p.i)) {
      const one = new AtBat(squad, game, game.pas[i], teams, hq); pas++;
      for (const s of one.scenes) {
        pitches++; s.update(s.tContact, camera);
        const cast = [...s.players.slice(0, 9).map((p, k) => [p, ...FIELD[k]]), [s.batter, '打者', ['Helmet']], [s.ump, '主審', ['CatcherMask']], ...s.movers.map((m) => [m.p, '跑者', ['Helmet']]), ...s.mates.map((m) => [m.p, '隊友', ['Cap']])];
        for (const p of s.players) if (!cast.some(([q]) => q === p)) cast.push([p, '不明', []]);
        for (const [p, part, want] of new Map(cast.map((c) => [c[0], c])).values()) {
          people++; const has = wears(p), should = [...want].sort().join(' + ') || 'nothing'; if (has === should) continue;
          const key = `${part}: wears ${has}, should wear ${should}`; if (!wrong.has(key)) wrong.set(key, new Set()); wrong.get(key).add(`${id.replace('CPBL-2026-', '')} #${i} ${p.name}`);
        }
      }
      one.dispose(); await new Promise((r) => setTimeout(r));
    }
  }
  return { checked: `${pas} plate appearances, ${pitches} pitches, ${people} people, ${hq ? 'high' : 'light'} quality`, seconds: Math.round((performance.now() - began) / 1000),
    wrong: Object.fromEntries([...wrong].map(([k, v]) => [k, `${v.size} times: ${[...v].slice(0, 6).join(', ')}${v.size > 6 ? ' …' : ''}`])) };
}
