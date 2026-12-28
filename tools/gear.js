// Run `npm run compare` in web/ and call start('gear') in the console of the page it names, then result(): it runs this in the old and in the new version and
// lists what is wrong only in the new one, then what is there more often or worse, and of the rest only how much there is. start('gear', 'new') looks at
// the new version only and gives what this gives when it is pasted. Set what is said below about window.__... in that page first.
// window.__found has what this gave for both versions, and window.__compared all that the lists cut short.
// It takes the high quality there unless window.__quality = 'low'.
// Or paste it into the page (dev server, or old/ and new/ of `npm run compare`). Who throws and bats left it reads from src/hands.json of that same version.
// It lists everybody whose gear does not fit his part, over two games: who wears something he should not
// or goes without something he needs, at any pitch; whose glove is on the hand he throws with; whose glove changes colour; whose team-mates' gloves have fewer than three colours
// between them; where a ball somebody has caught or picked up does not sit in his glove; where a pitch or a ground ball goes through
// leather on its way in; where the glove is not on the ground when it takes a ground ball, or sinks into it before or after; and where the
// fielder folds up over the ball. Of everybody in a cap or a batting helmet: whose head comes through it, whose eyes it covers, and whose does
// not read as his team's character from the front, the right way round (the umpire's cap must read as nothing). Of batters, and of everybody who celebrates a walk-off: whose shoulder, sleeve,
// hand or bat goes through his cap or helmet, how deep and how long after the pitch comes in. Of batters and runners: whose helmet does not guard the ear that faces
// the pitcher when he bats, or hides the other, or changes ears during a game. Of the catcher and the umpire: whose face comes through his mask,
// whose eyes do not show through it, and where the catcher's neck, chest guard, arm, mitt or back gets into his, or his mitt into the ground; where his clothes come through his guards, where these stand off him, and where
// they are pulled out of shape. An empty `wrong` means all is well, as long as `NOT CHECKED` says `none`: in a version of the page that does not tell
// where the catcher takes a pitch, pitches are not looked at in his mitt or on their way through it. The colours of team-mates' gloves are only counted over a whole game.
// Set window.__games = [[game id, [indices]], ...] first to choose (leave out the indices for the whole game). Only games between the two
// teams on the page: it dresses everybody in their colours.
// To see that it notices, set one of these first: window.__swap = ["InfieldGlove", "OutfieldGlove"], and whoever wears the one is read as
// wearing the other; window.__dye = "a player's name", and his glove is read as another colour every other time; window.__shift = 0.05, and
// every held ball is read as that many metres higher; window.__flip = "a player's name", and the front of his cap or helmet is read in a mirror;
// window.__swell = 0.01, and every head is read as that many metres bigger all round; window.__turn = "a player's name", and his
// helmet is read as guarding the other ear and his glove as on the other hand; window.__bow = 0.1, and every mask is read as that many metres lower, and so is every cap or helmet an arm may go into;
// window.__fat = 0.03, and the catcher's clothes are read as that many metres thicker.
// It goes by the names of the meshes and by measuring, so whether they look right is for you to see.
async () => {
  while (!document.getElementById('load').classList.contains('off')) await new Promise((r) => setTimeout(r, 100));
  if (document.getElementById('play').textContent !== '▶') document.getElementById('play').click(); // or the page takes the wait for a slow machine and changes to the light version
  const CLOTHES = ['Body', 'Eyelashes', 'Shoes', 'Socks', 'Pants', 'Jersey', 'Undershirt', 'Hair', 'BatMesh'];
  const FIELD = [['投手', 'PitcherGlove'], ['捕手', 'CatcherMitt'], ['一壘手', 'FirstBaseMitt'], ['二壘手', 'InfieldGlove'], ['三壘手', 'InfieldGlove'], ['游擊手', 'InfieldGlove'], ['左外野手', 'OutfieldGlove'], ['中外野手', 'OutfieldGlove'], ['右外野手', 'OutfieldGlove']]
    .map(([part, glove]) => [part, part === '捕手' ? ['CatcherMask', 'ChestGuard', 'ShinGuards', glove] : ['Cap', glove]]);
  const { ab, camera, TAKEN } = window.__dbg, { squad, teams, hq } = ab.last, AtBat = ab.constructor, V = camera.position.constructor, began = performance.now(), wrong = new Map(), swap = window.__swap ?? [], problems = (window.__problems = []); // the same as `wrong` for the page of npm run compare, which holds two versions against each other
  /** What is wrong, where and with whom, and if it can be measured how bad it is and how that is written. */
  const note = (what, where, who, bad = 0, as = '') => { if (!wrong.has(what)) wrong.set(what, new Set()); const all = wrong.get(what), line = [where, who, as].filter(Boolean).join(' '); if (all.has(line)) return; all.add(line); problems.push({ what, who, where, bad, as }); };
  const club = (name) => [teams.bat, teams.field].find((t) => name.includes(t.name)); // both games are between the two teams on the page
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
  /** What keeps a ball at `at` from sitting in his glove, if anything, and by how many centimetres if that can be said: it has to touch the leather, be on the side of the palm, and be within its own radius of the pocket. */
  const misplaced = (p, at, BALL) => {
    const m = leather(p); if (!m) return ['no glove']; p.root.updateWorldMatrix(true, true);
    const P = m.geometry.attributes.position, N = m.geometry.attributes.normal, here = placed(m), q = new V(), far = []; let near = 1e9, facing = 0;
    for (let k = 0; k < P.count; k++) near = Math.min(near, (far[k] = q.fromBufferAttribute(P, k).applyMatrix4(here).distanceTo(at)));
    for (let k = 0; k < P.count; k++) if (far[k] < near * 1.4) facing += Math.sign(at.clone().sub(q.fromBufferAttribute(P, k).applyMatrix4(here)).dot(new V().fromBufferAttribute(N, k).transformDirection(here)));
    const off = p.model.getObjectByName(`${m.name}Pocket`)?.getWorldPosition(new V()).distanceTo(at) ?? 1e9;
    return near > 1.5 * BALL ? ['off the leather', Math.min(99, Math.round((near - BALL) * 100))] : near < BALL * 0.4 ? ['inside the leather'] : facing <= 0 ? ['behind the leather'] : off > BALL ? ['out of the pocket'] : [];
  };
  // ---- caps and helmets, in the space of the head's bone, in centimetres: x to his left, y up, z forward
  const LETTER = { 兄弟: '兄', 味全: '味' }, EYES = 10.5, bone = (p) => p.bones.get('Head'), seen = new Set(), worn = new Map(), signs = new Map();
  const name_ = (b) => b.name.replace(/^mixamorig\d*:?/, '');
  const inHead = (m) => { const i = m.skeleton.bones.findIndex((b) => /Head$/.test(b.name)); return { i, to: m.skeleton.boneInverses[i].clone().multiply(m.bindMatrix) }; };
  const points = (m) => { const { to } = inHead(m), P = m.geometry.attributes.position; return Array.from({ length: P.count }, (_, k) => new V().fromBufferAttribute(P, k).applyMatrix4(to)); };
  const shell = (p, hat) => { const all = []; p.meshes.get(hat).traverse((m) => { if (!m.isMesh) return; const q = points(m), I = m.geometry.index; for (let f = 0; f < I.count; f += 3) all.push([q[I.getX(f)], q[I.getX(f + 1)], q[I.getX(f + 2)]]); }); return all; };
  /** The skin of his head as he is built, his own face included. */
  const skull = (p, above) => {
    const out = []; p.meshes.get('Body').traverse((m) => {
      if (!m.isMesh) return; const { i, to } = inHead(m), P = m.geometry.attributes.position, J = m.geometry.attributes.skinIndex, W = m.geometry.attributes.skinWeight, mp = m.geometry.morphAttributes.position, inf = m.morphTargetInfluences ?? [];
      for (let k = 0; k < P.count; k++) { let w = 0; for (let j = 0; j < 4; j++) if (J.getComponent(k, j) === i) w += W.getComponent(k, j); if (w < 0.8) continue; const q = new V().fromBufferAttribute(P, k); if (mp) inf.forEach((a, j) => { if (a) q.addScaledVector(new V().fromBufferAttribute(mp[j], k), a); }); q.applyMatrix4(to); if (q.y > above) out.push(q); }
    }); return out;
  };
  /** The triangles of a hat by the way they lie from a point inside it, all round in 48 parts, or every point would be held against every triangle. */
  const PARTS = 48, part = (q, mid) => ((Math.atan2(q.x - mid.x, q.z - mid.z) / Math.PI + 1) / 2) * PARTS;
  const sorted = (hat, mid) => { const ways = Array.from({ length: PARTS }, () => []); for (const t of hat) { const at = t.map((q) => part(q, mid)), lo = Math.min(...at), hi = Math.max(...at); if (hi - lo > PARTS / 4) ways.forEach((w) => w.push(t)); else for (let k = Math.floor(lo - 0.01); k <= hi + 0.01; k++) ways[(k + PARTS) % PARTS].push(t); } return ways; };
  /** The box round some points, and whether two of them overlap. */
  const box = (l) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const q of l) { if (q.x < b[0]) b[0] = q.x; if (q.x > b[3]) b[3] = q.x; if (q.y < b[1]) b[1] = q.y; if (q.y > b[4]) b[4] = q.y; if (q.z < b[2]) b[2] = q.z; if (q.z > b[5]) b[5] = q.z; } return b; }, meet = (a, b) => a[0] <= b[3] && b[0] <= a[3] && a[1] <= b[4] && b[1] <= a[4] && a[2] <= b[5] && b[2] <= a[5];
  /** Goes through the cells of 2 cm that a box touches, no farther than another box, until `f` says true. */
  const inCells = (b, within, f) => { const at = (i) => [Math.floor(Math.max(b[i], within[i]) / 2), Math.floor(Math.min(b[i + 3], within[i + 3]) / 2)], [x, y, z] = [0, 1, 2].map(at); for (let i = x[0]; i <= x[1]; i++) for (let j = y[0]; j <= y[1]; j++) for (let k = z[0]; k <= z[1]; k++) if (f(((i + 99) * 200 + j + 99) * 200 + k + 99)) return true; return false; };
  /** Where the line from `o` by way of `o + d` meets some triangles, in lengths of `d`. */
  const meets = (o, d, triangles) => { const out = []; for (const [a, b0, c0] of triangles) { const b = b0.clone().sub(a), c = c0.clone().sub(a), h = d.clone().cross(c), det = b.dot(h); if (Math.abs(det) < 1e-9) continue; const w = o.clone().sub(a), u = w.dot(h) / det; if (u < 0 || u > 1) continue; const e = w.cross(b), v = d.dot(e) / det, x = c.dot(e) / det; if (v >= 0 && u + v <= 1 && x > 0) out.push(x); } return out; };
  const covers = (p, hat) => {
    const low = Math.min(...hat.flat().map((q) => q.y)), head = skull(p, low), mid = head.reduce((a, q) => a.add(q), new V()).divideScalar(head.length).setY(low), out = [];
    const ways = sorted(hat, mid);
    for (const q of head) { // on the way out from the middle of the head to its skin there must be nothing of the hat
      const d = q.clone().sub(mid); d.setLength(d.length() + (window.__swell ?? 0) * 100);
      const x = Math.min(...meets(mid, d, ways[Math.floor(part(q, mid)) % PARTS])); if (x < 1) out.push((1 - x) * d.length());
    }
    return out.length ? Math.max(...out) : 0;
  };
  /** A character as black on nothing, seen through a window `VIEW` points wide round its middle, every other point. */
  const VIEW = 88, sign = (c, flip, px) => { const key = c + flip + px; if (!signs.has(key)) { const cv = document.createElement('canvas'); cv.width = cv.height = VIEW; const g = cv.getContext('2d', { willReadFrequently: true }); if (flip) { g.translate(VIEW, 0); g.scale(-1, 1); } g.font = `800 ${px}px "Noto Sans TC","Microsoft JhengHei",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(c, VIEW / 2, VIEW / 2); const d = g.getImageData(0, 0, VIEW, VIEW).data; signs.set(key, Array.from({ length: (VIEW / 2) ** 2 }, (_, i) => d[(Math.floor(i / (VIEW / 2)) * 2 * VIEW + (i % (VIEW / 2)) * 2) * 4 + 3] / 255)); } return signs.get(key); };
  const alike = (a, b) => { const n = a.length, ma = a.reduce((x, y) => x + y) / n, mb = b.reduce((x, y) => x + y) / n; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; } return ab / Math.sqrt(aa * bb || 1); };
  /** What the front of his cap or helmet says: the character that fits best, how well (0-1), whether in a mirror, and how far off the middle (cm). */
  const reads = (p, hat) => {
    const { renderer, scene } = window.__dbg, N = 160, HALF = 5.5, was = p.root.parent, shown = p.root.visible, screen = {}, front = hat.flat().filter((q) => Math.abs(q.x) < 3), high = Math.max(...front.map((q) => q.y));
    // read out on the infield, where nobody stands before him
    const stood = p.root.position.clone(); scene.add(p.root); p.root.position.set(9, 0, -11); p.root.visible = true; const tag = p.tag.visible; p.tag.visible = false; p.root.updateWorldMatrix(true, true); const M = bone(p).matrixWorld, size = new V().setFromMatrixScale(M).x, at = new V(0, high - 5.5, 0).applyMatrix4(M), ahead = new V(0, 0, 1).transformDirection(M), up = new V(0, 1, 0).transformDirection(M);
    const c = camera.clone(); c.clearViewOffset(); c.position.copy(at).addScaledVector(ahead, 200 * size); c.up.copy(up); c.near = 170 * size; c.far = 200 * size; c.fov = (Math.atan(HALF / 190) * 360) / Math.PI; c.aspect = 1; c.lookAt(at); c.updateProjectionMatrix(); c.updateMatrixWorld();
    const gloss = []; p.root.traverse((o) => { if (o.isMesh && o.material.roughness !== undefined) { gloss.push([o.material, o.material.roughness]); o.material.roughness = 1; } }); // a gleam across the letter would spoil the reading
    renderer.getSize({ set: (w, h) => Object.assign(screen, { w, h }) }); renderer.setSize(N, N, false); renderer.render(scene, c); const cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d', { willReadFrequently: true }); if (p.name === window.__flip) { g.translate(N, 0); g.scale(-1, 1); } g.drawImage(renderer.domElement, 0, 0, N, N); renderer.setSize(screen.w, screen.h, false);
    for (const [m, r] of gloss.reverse()) m.roughness = r;
    p.root.position.copy(stood); was?.add(p.root); if (!was) p.root.removeFromParent(); p.root.visible = shown; p.tag.visible = tag;
    const d = g.getImageData(0, 0, N, N).data, px = (x, y) => [0, 1, 2].map((k) => d[(y * N + x) * 4 + k]), cloth = [40, 60, 80].flatMap((y) => [px(22, y), px(138, y)]).sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2])[3], far = Float32Array.from({ length: N * N }, (_, i) => Math.hypot(...px(i % N, Math.floor(i / N)).map((v, k) => v - cloth[k])));
    let best = { fit: 0 }; for (let dy = 0; dy < N - VIEW; dy += 4) for (let dx = 0; dx < N - VIEW; dx += 4) { const part = Array.from({ length: (VIEW / 2) ** 2 }, (_, i) => far[(dy + Math.floor(i / (VIEW / 2)) * 2) * N + dx + (i % (VIEW / 2)) * 2]); for (const c of Object.values(LETTER)) for (const flip of [false, true]) for (const size of [68, 75]) { const fit = alike(part, sign(c, flip, size)); if (fit > best.fit) best = { fit, c, flip, off: ((dx + VIEW / 2 - N / 2) / N) * 2 * HALF }; } }
    return best;
  };
  /** Which of his ears the helmet guards, as he stands in the world: the helmet is mirrored with the man. */
  const guarded = (p) => {
    const all = shell(p, 'Helmet'), skin = skull(p, 5).filter((q) => q.y < 11), M = bone(p).matrixWorld, found = [];
    const hidden = (x, y, z, s) => all.some(([a, b, c]) => { const e = (i, j) => (j.y - i.y) * (z - i.z) - (j.z - i.z) * (y - i.y), u = e(a, b), v = e(b, c), w = e(c, a); if (!((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) || !(u + v + w)) return false; return s * ((a.x * v + b.x * w + c.x * u) / (u + v + w)) > s * x; }); // seen from that side, straight on
    for (const s of [1, -1]) {
      const tip = skin.reduce((a, q) => (s * q.x > s * a.x ? q : a)), mid = tip.y - 1.4; // it stands out most above its middle
      const around = [200, 225, 250, 270, 290, 315, 340].flatMap((d) => [2.9, 3.5].map((r) => hidden(tip.x - s * 2, mid + r * Math.sin((d * Math.PI) / 180), tip.z + r * Math.cos((d * Math.PI) / 180), s))).filter(Boolean).length / 14; // beside and below it, clear of the hole
      if (around > 0.8) found.push(s); else if (around > 0.3 || [tip.y, mid].some((y) => hidden(tip.x, y, tip.z, s))) found.push('half');
    }
    return found.includes('half') ? 'half an' : found.length === 1 ? (found[0] > 0 === M.determinant() > 0 ? 'left' : 'right') : found.length ? 'either' : 'no';
  };
  const masks = new Map(), lowered = (all) => all.map((t) => t.map((q) => q.clone().setY(q.y - 100 * (window.__bow ?? 0))));
  /** How a mask fits the face behind it. */
  const checkMask = (p, mask, where) => {
    const all = lowered(shell(p, mask)), out = covers(p, all), front = all.filter((t) => t.some((q) => q.z > 5)); const ways = sorted(all, new V(0, 0, 2)); masks.set(p, { ways, rims: ways.map((w) => Math.min(...w.flat().map((q) => q.y))), low: Math.min(...all.flat().map((q) => q.y)) }); hats++;
    const hidden = [3.4, -3.4].map((x) => [-0.6, 0, 0.6].flatMap((a) => [-0.6, 0, 0.6].map((b) => meets(new V(x + a, EYES + b, 8), new V(0, 0, 1), front).length > 0)).filter(Boolean).length / 9); // seen straight on
    if (out > 0.05) note(`face comes through the ${mask}`, where, p.name, out, `${(out * 10).toFixed(1)} mm`); if (Math.max(...hidden) > 0.2) note(`${mask} hides the eyes`, where, p.name, Math.max(...hidden), `${hidden.map((h) => Math.round(h * 100)).join(' and ')} %`);
  };
  /** What goes through his cap, helmet or mask as he stands now, if anything: which part of his arms or shoulders, or his bat (or, with `BACK`, of the shirt on his back), and how deep in centimetres. */
  const ARMS = { set: 'arms', mine: /Shoulder|Arm|Hand|Bat/, not: /Head|Neck/, share: 0.3 }, FOREARMS = { set: 'forearms', mine: /Arm|Hand/, not: /Head|Neck/, share: 0.5 } /* without the shoulders, where the soft straps of a chest guard lie */, BACK = { set: 'back', mesh: 'Jersey', mine: /Spine|Neck/, not: /Head/, share: 0.6 }, hatted = new Map(), throughHat = (p, hat, those = ARMS) => {
    const { set, mesh, mine, not, share } = those, key = p.root.uuid + hat + set; if (!hatted.has(key)) {
      const all = lowered(shell(p, hat)), flat = all.flat(), low = Math.min(...flat.map((q) => q.y)), mid = new V(0, low + 0.45 * (Math.max(...flat.map((q) => q.y)) - low), 1), limbs = [];
      (mesh ? p.meshes.get(mesh) : p.root).traverse((m) => {
        if (!m.isSkinnedMesh) return; const { skinIndex: J, skinWeight: W } = m.geometry.attributes, of = m.skeleton.bones.map(name_), I = m.geometry.index, main = (k) => { let most = 0, name = '', arm = 0; for (let j = 0; j < 4; j++) { const w = W.getComponent(k, j), n = of[J.getComponent(k, j)]; if (w > 0.05 && not.test(n)) return ''; if (mine.test(n)) { arm += w; if (w > most) { most = w; name = n; } } } return arm > share ? name : ''; };
        // `made` is where each point is before the skeleton moves it: worked out anew at every look, that would take most of the time
        const unit = 1 / new V().setFromMatrixScale(m.skeleton.boneInverses[0].clone().invert()).x, names_ = Array.from({ length: J.count }, (_, k) => main(k)), mp = m.geometry.morphAttributes.position, inf = m.morphTargetInfluences ?? [], made = names_.map((n, k) => { if (!n) return null; const q = new V().fromBufferAttribute(m.geometry.attributes.position, k); if (mp) inf.forEach((x, j) => { if (x) q.addScaledVector(new V().fromBufferAttribute(mp[j], k), x); }); return q.applyMatrix4(m.bindMatrix); }), tris = new Map(); for (let f = 0; f < I.count; f += 3) { const t = [I.getX(f), I.getX(f + 1), I.getX(f + 2)]; if (!t.every((k) => names_[k])) continue; const n = names_[t[0]]; if (!tris.has(n)) tris.set(n, []); tris.get(n).push(t); }
        for (const [n, list] of tris) { // with a ball round what goes with each bone, to pass over what is nowhere near
          const i = of.indexOf(n), into = m.skeleton.boneInverses[i].clone().multiply(m.bindMatrix), q = [...new Set(list.flat())].map((k) => new V().fromBufferAttribute(m.geometry.attributes.position, k).applyMatrix4(into)), c = q.reduce((a, x) => a.add(x), new V()).divideScalar(q.length); limbs.push({ m, tris: list, names_, made, points_: [...new Set(list.flat())], joint: m.skeleton.bones[i], c, wide: Math.max(...q.map((x) => x.distanceTo(c))) + 5, long: Math.max(...list.map((t) => { const [a, b, d] = t.map((k) => made[k]); return Math.max(a.distanceTo(b), b.distanceTo(d), d.distanceTo(a)); })) * unit * 1.3 });
        }
      });
      const cells = new Map(); for (const t of all) { const h = { t, box: box(t) }; inCells(h.box, h.box, (id) => { if (!cells.has(id)) cells.set(id, []); cells.get(id).push(h); }); }
      hatted.set(key, { cells, ways: sorted(all, mid), mid, near: Math.max(...flat.map((q) => q.distanceTo(mid))), box: box(flat), limbs });
    }
    const { cells, ways, mid, near, box: round, limbs } = hatted.get(key); p.root.updateMatrixWorld(true); const to = bone(p).matrixWorld.clone().invert(), shown = (o) => !o || (o.visible && shown(o.parent)), cuts = (a, b) => [0, 1, 2].some((e) => meets(a[e], a[(e + 1) % 3].clone().sub(a[e]), [b]).some((x) => x > 0 && x < 1)); let worst = null;
    for (const { m, tris, names_, made, points_, joint, c, wide, long } of limbs) {
      if (c.clone().applyMatrix4(joint.matrixWorld).applyMatrix4(to).distanceTo(mid) > near + wide || !shown(m)) continue; const { skinIndex: J, skinWeight: W } = m.geometry.attributes, moved = [], by = (i) => (moved[i] ??= to.clone().multiply(m.skeleton.bones[i].matrixWorld).multiply(m.skeleton.boneInverses[i])), at = new Map(), v = new V(), here = (k) => { let q = at.get(k); if (!q) { q = new V(); for (let j = 0; j < 4; j++) { const w = W.getComponent(k, j); if (w) q.addScaledVector(v.copy(made[k]).applyMatrix4(by(J.getComponent(k, j))), w); } at.set(k, q); } return q; };
      const near_ = new Set(); for (const k of points_) { const q = here(k); if (q.x > round[0] - long && q.x < round[3] + long && q.y > round[1] - long && q.y < round[4] + long && q.z > round[2] - long && q.z < round[5] + long) near_.add(k); }
      const close = tris.filter((k) => near_.has(k[0])).map((k) => ({ k, t: k.map(here) })).filter((c) => { c.box = box(c.t); return meet(c.box, round); }), cut = close.find((c) => inCells(c.box, round, (id) => cells.get(id)?.some((h) => meet(c.box, h.box) && (cuts(c.t, h.t) || cuts(h.t, c.t))))); if (!cut) continue;
      let deep = 0.1, what = names_[cut.k[0]]; for (const { k, t } of close) for (let e = 0; e < 3; e++) for (let j = 0; j < 8; j++) { const o = t[e].clone().lerp(t[(e + 1) % 3], j / 8).sub(mid), x = (Math.max(0, ...meets(mid, o, ways[Math.floor(part(o.clone().add(mid), mid)) % PARTS])) - 1) * o.length(); if (x > deep) { deep = x; what = names_[k[e]]; } } // how far inside the outside of it
      if (!worst || deep > worst.deep) worst = { deep, what };
    }
    return worst;
  };
  /** How far the catcher's neck comes through his mask and his chest guard gets under it as he stands now, in centimetres. */
  const inMask = (p) => {
    const found = { neck: 0, guard: 0 }; if (!masks.has(p)) return found; const { ways, rims, low } = masks.get(p); p.root.updateMatrixWorld(true); const to = bone(p).matrixWorld.clone().invert();
    for (const [name, kind] of [['Body', 'neck'], ['ChestGuard', 'guard']]) p.meshes.get(name)?.traverse((m) => {
      if (!m.isMesh) return; const v = new V(), P = m.geometry.attributes.position, { i } = inHead(m), J = m.geometry.attributes.skinIndex, W = m.geometry.attributes.skinWeight;
      for (let k = 0; k < P.count; k += kind === 'neck' ? 1 : 3) {
        if (kind === 'neck') { let w = 0; for (let j = 0; j < 4; j++) if (J.getComponent(k, j) === i) w += W.getComponent(k, j); if (w < 0.05 || w > 0.8) continue; }
        m.getVertexPosition(k, v); v.applyMatrix4(m.matrixWorld).applyMatrix4(to); if (v.y < low || v.y > 12) continue; const o = new V(0, v.y, 2), d = v.clone().sub(o), x = meets(o, d, ways[Math.floor(part(v, o)) % PARTS]);
        for (const far of x) if (kind === 'neck' ? far < 1 : far > 1) found[kind] = Math.max(found[kind], Math.min(Math.abs(1 - far) * d.length(), kind === 'neck' ? 99 : v.y - rims[Math.floor(part(v, o)) % PARTS]));      // what lies under the mask is in it as far as it rises above the rim
      }
    }); return found;
  };
  // ---- the catcher's guards, in the world
  const parts = (p, name) => { const all = []; p.meshes.get(name).traverse((m) => m.isMesh && all.push(m)); return all; };
  /** The points of a mesh as it is posed, each with the way it faces, the bone that carries most of it and how much his arms do. */
  const posed = (m) => {
    const { position: P, normal: N, skinIndex: J, skinWeight: W } = m.geometry.attributes, mp = m.geometry.morphAttributes.position, inf = m.morphTargetInfluences ?? [], bones = m.skeleton.bones.map(name_), to = m.skeleton.bones.map((b, i) => b.matrixWorld.clone().multiply(m.skeleton.boneInverses[i]).multiply(m.bindMatrix)), a = new V(), q = new V(), f = new V();
    return Array.from({ length: P.count }, (_, k) => {
      q.fromBufferAttribute(P, k); if (mp) inf.forEach((x, j) => { if (x) q.addScaledVector(a.fromBufferAttribute(mp[j], k), x); }); f.fromBufferAttribute(N, k); const at = new V(), n = new V(); let most = 0, bone = '', arm = 0;
      for (let j = 0; j < 4; j++) { const w = W.getComponent(k, j); if (!w) continue; const i = J.getComponent(k, j); at.addScaledVector(a.copy(q).applyMatrix4(to[i]), w); n.addScaledVector(a.copy(f).transformDirection(to[i]), w); if (w > most) { most = w; bone = bones[i]; } if (/Arm$/.test(bones[i])) arm += w; }
      return { k, at, n: n.normalize(), bone, arm };
    });
  };
  /** Finds what lies near a point: all within `CELL` metres, and some up to twice as far. */
  const CELL = 0.03, nearby = (list) => { const g = new Map(), id = (at, x = 0, y = 0, z = 0) => `${Math.floor(at.x / CELL) + x},${Math.floor(at.y / CELL) + y},${Math.floor(at.z / CELL) + z}`; for (const q of list) { const k = id(q.at); if (!g.has(k)) g.set(k, []); g.get(k).push(q); } return (at) => { const out = []; for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) out.push(...(g.get(id(at, x, y, z)) ?? [])); return out; }; };
  const BONES = { ShinGuards: ['Left', 'Right'].flatMap((L) => ['Leg', 'KneeLow', 'KneeHigh', 'Foot'].map((b) => L + b)), ChestGuard: ['LeftShoulderCap', 'RightShoulderCap', 'Spine1', 'Spine2'] };
  /** How the catcher's guards sit as he stands now: the clothes that come out through them (centimetres), how much a part is longer or shorter than it was made, and how much of a guard has no clothes near it (shares). Straps give, so they do not count.
   * Then which parts are missing, how much of the knee's bend lies between its two lames, and how much of the straps lies under the clothes. */
  const guards = (p, guard, clothes) => {
    p.root.updateMatrixWorld(true); const at = (n) => p.bones.get(n).getWorldPosition(new V()), joints = new Map(), middle = (q) => { const L = q.bone.startsWith('Left') ? 'Left' : 'Right', ends = /Leg$/.test(q.bone) ? [L + 'Leg', L + 'Foot'] : /Knee/.test(q.bone) ? [L + 'Leg', L + 'Leg'] : /Foot$/.test(q.bone) ? [L + 'Foot', L + 'ToeBase'] : /Cap$/.test(q.bone) ? [L + 'Arm', L + 'Arm'] : { Hips: ['Hips', 'Spine'], Spine: ['Spine', 'Spine1'], Spine1: ['Spine1', 'Spine2'] }[q.bone] ?? ['Spine2', 'Neck'], id = ends[0]; if (!joints.has(id)) joints.set(id, ends.map(at)); const [a, b] = joints.get(id), d = b.clone().sub(a), l = d.lengthSq(); return a.clone().addScaledVector(d, l ? Math.max(0, Math.min(1, q.at.clone().sub(a).dot(d) / l)) : 0); };
    let through = 0, points = 0, bare = 0, all = 0; const drawn = [], plates = [], straps = [], worn_ = clothes.flatMap((c) => parts(p, c).flatMap((m) => { const now = posed(m), I = m.geometry.index; now.forEach((q) => { q.tris = []; }); for (let f = 0; f < I.count; f += 3) { const t = [now[I.getX(f)], now[I.getX(f + 1)], now[I.getX(f + 2)]]; for (const q of t) q.tris.push(t); } return now; })), torso = guard === 'ChestGuard' ? worn_.filter((q) => q.arm < 0.15) : worn_, cloth = nearby(torso); // a sleeve may well lie on the chest guard
    for (const m of parts(p, guard)) {
      if (m.material.color.getHexString() === STRAPS) { // the middle of every triangle: in the light version its corners are far between
        const now = posed(m), I = m.geometry.index; for (let f = 0; f < I.count; f += 3) { const t = [0, 1, 2].map((k) => now[I.getX(f + k)]), q = { at: t.reduce((a, x) => a.add(x.at), new V()).divideScalar(3), n: t.reduce((a, x) => a.add(x.n), new V()).normalize(), bone: t[0].bone }; if (!/Knee/.test(q.bone) && q.n.dot(q.at.clone().sub(middle(q)).normalize()) > 0.6) straps.push(q); } continue;
      } const now = posed(m), I = m.geometry.index, P = m.geometry.attributes.position, made = (k) => new V().fromBufferAttribute(P, k); now.forEach((q) => { q.tris = []; });
      for (let f = 0; f < I.count; f += 3) { const t = [now[I.getX(f)], now[I.getX(f + 1)], now[I.getX(f + 2)]]; for (const q of t) q.tris.push(t); }
      for (let f = 0; f < I.count; f += 9) { const a = I.getX(f), b = I.getX(f + 1), was = made(a).distanceTo(made(b)), long = now[a].at.distanceTo(now[b].at); if (long > 0.007) drawn.push(long / was); }
      plates.push(...now.filter((q) => q.n.dot(q.at.clone().sub(middle(q)).normalize()) > 0.35));
    }
    for (const q of plates) if (/Leg$|Spine/.test(q.bone)) { all++; if (!cloth(q.at).length) bare++; }
    const missing = BONES[guard].filter((b) => plates.filter((q) => q.bone === b).length < 12), lame = (n) => plates.filter((q) => q.bone === n).reduce((a, q) => a.add(q.at), new V()).divideScalar(plates.filter((q) => q.bone === n).length || 1), turns = [];
    if (guard === 'ShinGuards' && !missing.length) for (const L of ['Left', 'Right']) { const knee = at(L + 'Leg'), bend = knee.clone().sub(at(L + 'UpLeg')).angleTo(at(L + 'Foot').sub(knee)); if (bend > 1.2) turns.push(lame(L + 'KneeHigh').sub(knee).angleTo(lame(L + 'KneeLow').sub(knee)) / bend); }
    const facing = new V(0, 0, 1).transformDirection(p.root.matrixWorld), shoulders = guard === 'ChestGuard' ? plates.filter((q) => !/Cap$/.test(q.bone) && q.n.dot(facing) < 0.2 && q.at.y > at('Spine2').y + 0.05) : [], every = nearby(worn_);
    const bent = Math.max(...['Left', 'Right'].map((L) => at(L + 'Leg').sub(at(L + 'UpLeg')).angleTo(at(L + 'Foot').sub(at(L + 'Leg'))))), soft = [...shoulders, ...(guard === 'ChestGuard' || bent < 1.2 ? straps : [])]; // the calf straps vanish between calf and thigh when he crouches
    let under = 0; for (const q of soft) if (every(q.at).some((c) => meets(q.at, q.n.clone().multiplyScalar(0.03), c.tris.map((t) => t.map((x) => x.at))).some((x) => x > 0.05 && x < 1))) under++;
    const hard = nearby(plates);
    for (const q of torso) {
      q.at.addScaledVector(q.n, window.__fat ?? 0); let best = null, near = CELL * CELL; for (const h of hard(q.at)) { const d = h.at.distanceToSquared(q.at); if (d < near) { near = d; best = h; } } if (!best) continue; const deep = q.at.clone().sub(best.at).dot(best.n); if (deep < 0.004) continue;
      const in_ = middle(best).sub(q.at).setLength(0.04), hit = meets(q.at, in_, best.tris.map((t) => t.map((x) => x.at))); if (hit.some((x) => x < 1)) { points++; if (deep > through) { through = deep; } } // the guard lies between it and the middle of his body
    }
    drawn.sort((a, b) => a - b); const usual = drawn[drawn.length >> 1], stretch = Math.max(drawn[Math.floor(drawn.length * 0.98)] / usual - 1, 1 - drawn[Math.floor(drawn.length * 0.02)] / usual); // all but the odd few, against the most of them: a mesh is packed in a measure of its own
    return { through: through * 100, points, stretch, bare: bare / Math.max(1, all), missing, turn: Math.min(1, ...turns), under: under / Math.max(1, soft.length) };
  };
  const checkHat = (p, hat, where) => {
    const all = shell(p, hat), out = covers(p, all), kind = hat.toLowerCase(),
      over = Math.min(...all.flat().filter((q) => Math.abs(q.x) < 4.5 && q.z > 5).map((q) => q.y)) - EYES, /* how far its front stays above the eyes */ want = LETTER[p.team.name], got = reads(p, all);
    if (out > 0.05) note(`head comes through the ${kind}`, where, p.name, out, `${(out * 10).toFixed(1)} mm`); if (over < 1.2) note(`${kind} over the eyes`, where, p.name, -over, `${Math.round(over * 10)} mm above them`);
    if (hat === 'PlateCap') { if (got.fit >= 0.7) note('umpire\'s cap has a letter', where, p.name, got.fit, got.c); } else if (got.fit < 0.7 || Math.abs(got.off) > 0.6) note(`${kind} without a letter in the middle of its front`, where, p.name, 1 - got.fit, `${got.fit.toFixed(2)} ${got.off?.toFixed(1)}`); else if (got.c !== want || got.flip) note(`${kind} reads ${got.c}${got.flip ? ' in a mirror' : ''}, should read ${want}`, where, p.name); hats++;
  };
  const looked = (await import(new URL('src/hands.json', document.baseURI).href)).default; // men who only run, and fielders who throw left-handed
  const GUARDS = [['ShinGuards', ['Pants', 'Socks', 'Shoes'], 0.1], ['ChestGuard', ['Jersey'], 0.6]], STRAPS = '15171b'; let turn = 0; // the last of each is how much of its length may give: a chest guard is stuffed, and folds when he bends low. Straps go by their colour, `dark` in player.ts
  /** Which hand his glove is on, as he stands in the world: the one on the side of that shoulder. */
  const gloved = (p) => { p.root.updateMatrixWorld(true); const on = leather(p).skeleton.bones[leather(p).geometry.attributes.skinIndex.getX(0)], at = (b) => b.getWorldPosition(new V()), ahead = new V(0, 0, 1).transformDirection(p.root.matrixWorld).setY(0), left = new V(0, 1, 0).cross(ahead); let arm = on; while (!/Arm$/.test(arm.name) || /ForeArm$/.test(arm.name)) arm = arm.parent; return at(arm).sub(at(p.bones.get('Neck'))).dot(left) > 0 === (p.name !== window.__turn) ? 'left' : 'right'; };
  let people = 0, pitches = 0, pas = 0, held = 0, hats = 0;
  for (const [id, only] of window.__games ?? [['CPBL-2026-TaiwanSeries-G4'], ['CPBL-2026-TaiwanSeries-G2']]) {
    const game = await fetch(`games/${id}.json`).then((r) => r.json()), hides = new Map(), sides = new Map(), ears = new Map();
    const throws = (name, i, s, k) => (k ? looked[name]?.throws ?? 'R' : s.pitchEv.ph ?? game.pas[i].ph), bats = (name, i) => { const own = game.pas.filter((q) => q.batter === name); return (own.filter((q) => q.i <= i).at(-1) ?? own[0])?.bh ?? looked[name]?.bats ?? 'R'; };
    for (const i of only ?? game.pas.map((p) => p.i)) { window.__progress = `${id.replace('CPBL-2026-', '')} #${i}`;
      const [batting, fielding] = game.pas[i].half ? [game.home, game.away] : [game.away, game.home], one = new AtBat(squad, game, game.pas[i], { ...teams, bat: club(batting), field: club(fielding) }, hq), at = `${id.replace('CPBL-2026-', '')} #${i}`; pas++;
      for (const s of one.scenes) {
        pitches++; s.update(s.tContact, camera);
        const cast = [...s.players.slice(0, 9).map((p, k) => [p, ...FIELD[k]]), [s.batter, '打者', ['Helmet']], [s.ump, '主審', ['PlateCap', 'UmpireMask']], ...s.movers.map((m) => [m.p, '跑者', ['Helmet']]), ...s.mates.map((m) => [m.p, '隊友', ['Cap']])];
        for (const p of s.players) if (!cast.some(([q]) => q === p)) cast.push([p, '不明', []]);
        for (const [p, part, want] of new Map(cast.map((c) => [c[0], c])).values()) {
          people++; const has = wears(p), should = [...want].sort().join(' + ') || 'nothing'; if (has !== should) note(`${part}: wears ${has}, should wear ${should}`, at, p.name);
          for (const mask of ['CatcherMask', 'UmpireMask']) if (names(p).includes(mask) && !masks.has(p)) checkMask(p, mask, at);
          for (const hat of ['Cap', 'PlateCap', 'Helmet']) if (names(p).includes(hat) && !seen.has(p.name + hat + p.mirror)) { seen.add(p.name + hat + p.mirror); checkHat(p, hat, at); }
          if (!names(p).includes('Helmet')) continue; if (!worn.has(p)) worn.set(p, guarded(p)); let ear = worn.get(p); if (p.name === window.__turn) ear = ear === 'left' ? 'right' : 'left';
          const facing = bats(p.name, i) === 'L' ? 'right' : 'left'; if (ear !== facing) note(`${part}: helmet guards ${ear} ear, should guard his ${facing}`, at, p.name); if ((ears.get(p.name + facing) ?? ear) !== ear) note('helmet changes ears', at, p.name); ears.set(p.name + facing, ear);
        }
        s.players.slice(0, 9).forEach((p, k) => { if (!leather(p) || !p.name) return; const on = gloved(p), should = throws(p.name, i, s, k) === 'L' ? 'right' : 'left'; if (on !== should) note(`${FIELD[k][0]}: glove on his ${on} hand, should be on his ${should}`, at, p.name); });
        for (const p of s.players.slice(0, 9)) { const m = leather(p); if (!m || !p.name) continue; const hide = p.name === window.__dye && pas % 2 ? 'dyed' : m.material.color.getHexString(); if ((hides.get(p.name) ?? hide) !== hide) note('glove changes colour', at, p.name); hides.set(p.name, hide); const side = `${id.slice(-2)} ${game.pas[i].half ? game.away : game.home}`; if (!sides.has(side)) sides.set(side, new Set()); sides.get(side).add(hide); }
        if (s === one.scenes[0] || s === one.last) for (const t of [0.4, s.tContact, s.tContact + 0.7, s.tEnd - 0.1]) { s.update(t, camera); const { neck, guard } = inMask(s.catcher); if (neck > 0.3) note('neck through the CatcherMask', at, s.catcher.name, neck, `${neck.toFixed(1)} cm`); if (guard > 2.5 /* its straps are soft: a chin may press on them, or the rim behind when he looks up */) note('chest guard in the CatcherMask', at, s.catcher.name, guard, `${guard.toFixed(1)} cm`); }
        if (s === one.last) { const t = [0.4, s.tContact, s.tContact + 0.25, s.tContact + 0.5, s.tContact + 1.2, s.tEnd - 0.1][turn++ % 6]; // another moment every time: over a game all of them come up
          s.update(Math.min(t, s.tEnd), camera); for (const [guard, clothes, gives] of GUARDS) { if (!names(s.catcher).includes(guard)) continue; const f = guards(s.catcher, guard, clothes), tell = (what, bad, as) => note(`${guard}: ${what}`, at, s.catcher.name, bad, as);
            if (f.points > 25 && f.through > 1.5) tell('clothes come through', f.through, `${f.through.toFixed(1)} cm`); if (f.stretch > gives) tell('pulled or squeezed', f.stretch, `${Math.round(f.stretch * 100)} %`); if (f.bare > 0.4) tell('stands off his clothes', f.bare, `${Math.round(f.bare * 100)} % of it`);
            if (f.missing.length) tell(`nothing on ${f.missing.join(', ')}`); if (f.turn < 0.28) tell('lames do not turn with the knee', 1 - f.turn, `${Math.round(f.turn * 100)} % of the way`); if (f.under > 0.05) tell('straps under the clothes', f.under, `${Math.round(f.under * 100)} % of them`); }
        }
        if (s.pitch) { // his swing, and at the end what he does with his bat
          let worst = null; for (const t of [-0.08, -0.05, -0.03, -0.015, 0, 0.02, 0.04, 0.07, 0.1, 0.14, 0.2, 0.26, 0.32, 0.36, 0.42, 0.5, ...(s === one.last ? Array.from({ length: 16 }, (_, k) => 0.7 + k * 0.2) : [])]) { if (s.tContact + t > s.tEnd) break; s.update(s.tContact + t, camera); const x = throughHat(s.batter, 'Helmet'); if (x && x.deep > (worst?.deep ?? 0)) worst = { ...x, t }; }
          if (worst) note(`${worst.what === 'Bat' ? 'bat' : 'arm or shoulder'} through the batter's helmet`, `${at}.${one.scenes.indexOf(s)} at ${worst.t.toFixed(2)}`, s.batter.name, worst.deep, `${worst.what} ${worst.deep.toFixed(1)} cm`);
        }
        if (s.pitch) { // the catcher: his arm and his back clear of the mask, his mitt of the ground
          const worst = {}, tell = (what, deep, t) => { if (deep > (worst[what]?.[0] ?? 0)) worst[what] = [deep, t]; };
          for (const t of [-0.3, -0.22, -0.17, -0.12, -0.06, 0, 0.08, 0.17, 0.25, 0.35, 0.45, 0.55, 0.61, 0.67, 0.73, 0.8, 0.9, ...(s === one.last ? [1.1, 1.3, 1.8, 2.4] : [])]) { if (s.tContact + t > s.tEnd) break; s.update(s.tContact + t, camera); const c = s.catcher; tell('arm or mitt through the CatcherMask', throughHat(c, 'CatcherMask', FOREARMS)?.deep, t); tell('back in the rim of the CatcherMask', throughHat(c, 'CatcherMask', BACK)?.deep, t); const low = -100 * lowest(c); if (low > 0.3) tell('mitt in the ground', low, t); }
          for (const [what, [deep, t]] of Object.entries(worst)) note(what, `${at}.${one.scenes.indexOf(s)} at ${t.toFixed(2)}`, s.catcher.name, deep, `${deep.toFixed(1)} cm`);
        }
        if (s.walkoff) { // the party at the plate, arms in the air: everybody from the moment he pulls up
          const party = [...s.movers.filter((m) => m.run).map((m) => ({ p: m.p, part: '跑者', hat: 'Helmet', run: m.run })), ...s.mates.map((m) => ({ p: m.p, part: '隊友', hat: 'Cap', run: m.run }))];
          for (let t = Math.min(...party.map((q) => q.run.end)) - 0.1; t < s.tEnd; t += 0.1) { s.update(t, camera); for (const q of party) { if (t < q.run.end - 0.1 || !names(q.p).includes(q.hat)) continue; const x = throughHat(q.p, q.hat); if (!x) continue; q.from ??= t; q.to = t; if (x.deep > (q.worst?.deep ?? 0)) q.worst = { ...x, t }; } }
          for (const { p, part, hat, worst, from, to } of party) if (worst) note(`arm through his ${hat.toLowerCase()} as he celebrates`, `${at} at ${(worst.t - s.tContact).toFixed(1)}, between ${(from - s.tContact).toFixed(1)} and ${(to - s.tContact).toFixed(1)}`, `${part} ${p.name}`, worst.deep, `${worst.what} ${worst.deep.toFixed(1)} cm`);
        }
        // whoever ends up with the ball, and when he has it
        const pitched = s.pitch && s.deed && !['foul', 'hurt'].includes(s.deed), B = s.ball, from = pitched ? (TAKEN ? s.tContact + s.pitch.beyond(TAKEN) + 0.08 : null) : B && !B.homer ? s.tReach + 0.02 : null; if (from === null) continue;
        const who = pitched ? s.catcher : s.fielder, kind = pitched ? 'pitch' : B.caught ? 'fly' : 'ground ball';
        if (kind !== 'fly' && pierces(s, who, from - (pitched ? 0.08 : 0.02))) note(`${kind} goes through the leather`, at, who.name);
        if (kind === 'ground ball') {
          const above = () => lowest(who) - (who === s.pitcher ? who.root.position.y : 0), tell = (what, m, bad = m) => note(what, at, who.name, bad, `${Math.round(m * 100)} cm`); let deep = 0, head = 9;
          for (let q = -0.3; q < 0.5; q += 0.05) { s.update(s.tReach + q, camera); deep = Math.min(deep, above()); head = Math.min(head, who.bonePos('Head', new V()).y - who.root.position.y); }
          s.update(s.tReach, camera); if (above() > 0.05) tell('glove off the ground for a ground ball', above()); if (deep < -0.03) tell('glove in the ground around a ground ball', deep, -deep); if (head < 0.4) tell('head by the ground for a ground ball', head, -head);
        }
        for (const later of [0, 0.35, pitched ? 0.9 : 1.6]) { const t = from + later; if (t > s.tEnd) continue; s.update(t, camera); held++; const [why, cm] = !s.ballMesh.visible ? ['not to be seen'] : misplaced(who, s.ballMesh.position.clone().setY(s.ballMesh.position.y + (window.__shift ?? 0)), s.ballMesh.geometry.parameters.radius); if (why) note(`${kind}, ball ${why}`, `${at} +${later} s`, who.name, cm, cm && `${cm} cm`); }
      }
      one.dispose(); await new Promise((r) => setTimeout(r));
    }
    if (!only) for (const [side, set] of sides) if (set.size < 3) note('team-mates\' gloves look alike', id.replace('CPBL-2026-', ''), side.slice(3), -set.size, `${set.size} colours`);
  }
  return { 'NOT CHECKED': TAKEN ? 'none' : 'pitches in the mitt and on their way through it: this version does not tell where the catcher takes them', checked: `${pas} plate appearances, ${pitches} pitches, ${people} people, ${held} looks at a held ball, ${hats} caps, helmets and masks, ${hq ? 'high' : 'light'} quality`, seconds: Math.round((performance.now() - began) / 1000),
    wrong: Object.fromEntries([...wrong].map(([k, v]) => [k, `${v.size} times: ${[...v].slice(0, 6).join(', ')}${v.size > 6 ? ' …' : ''}`])) };
}
