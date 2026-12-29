// Lighter models for phones: node blender/lite.mjs   (after build.sh and stadium.sh; run from web/)
// Reads the uncompressed intermediates in assets/build and writes player-lite.glb and stadium-lite.glb.
import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const cli = createRequire(process.cwd() + '/node_modules/@gltf-transform/cli/package.json'), from = async (n) => import(pathToFileURL(cli.resolve(n)).href);
const { NodeIO } = await from('@gltf-transform/core'), { ALL_EXTENSIONS } = await from('@gltf-transform/extensions'), F = await from('@gltf-transform/functions'), { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } = await from('meshoptimizer'), sharp = cli('sharp');
await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const tris = (m) => m.listPrimitives().reduce((s, p) => s + p.getIndices().getCount() / 3, 0);

/** Simplify with an eye on the shading: plain simplification keeps the outline but leaves streaks across a face. */
function simplifyShaded(p, ratio, error) {
  const I = Uint32Array.from(p.getIndices().getArray()), el = (s) => { const a = p.getAttribute(s), n = a.getElementSize(), out = new Float32Array(a.getCount() * n), v = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); out.set(v, i * n); } return out; };
  const [J] = MeshoptSimplifier.simplifyWithAttributes(I, el('POSITION'), 3, el('NORMAL'), 3, [0.6, 0.6, 0.6], null, Math.floor((I.length * ratio) / 3) * 3, error); p.getIndices().setArray(J); F.compactPrimitive(p);
}

async function lighten(src, out, want, drop, tidy) {
  const doc = await io.read(src), root = doc.getRoot(); let a = 0, b = 0;
  for (const n of root.listNodes()) if (drop.includes(n.getName())) { n.getMesh()?.dispose(); n.dispose(); }
  await doc.transform(F.weld());
  for (const n of root.listNodes()) {
    const m = n.getMesh(); if (!m) continue; if (/Glove|Mitt/.test(n.getName())) /* without their laces: thinned out, they turn to splinters */ for (const p of m.listPrimitives()) sift(p, (t) => t > 200, 1e5) /* a lace has 100 at most, the smallest part of a web 300 */; const k = want[n.getName()] ?? want[n.getName().replace(/\d+$/, '')] ?? want['*'], t = tris(m), ratio = Math.min(1, k <= 1 ? k : k / t); a += t;
    if (ratio < 1) for (const p of m.listPrimitives()) if (want.shaded?.includes(n.getName())) simplifyShaded(p, ratio, 0.05); else F.simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio, error: want.error ?? 0.02, lockBorder: false }); b += tris(m); console.log('  ', n.getName(), t, '->', tris(m));
  }
  await tidy?.(doc); await doc.transform(F.prune({ keepAttributes: true, keepLeaves: true /* the pockets of the gloves */ }), F.dedup({ propertyTypes: ['Accessor', 'Mesh', 'Texture'] }), /* materials that look alike still mean different cloth */ F.reorder({ encoder: MeshoptEncoder }), F.quantize(), F.meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(out, doc); console.log(out, a, '->', b, 'triangles');
}
/** Cut a mesh that runs all the way round the field into wedges, so the ones behind the camera are not drawn. */
function wedges(doc, node, parts) {
  const [p] = node.getMesh().listPrimitives(), I = p.getIndices().getArray(), pos = p.getAttribute('POSITION'), v = [0, 0, 0], bin = Array.from({ length: parts }, () => []), m = node.getWorldMatrix();
  for (let i = 0; i < I.length; i += 3) { let x = 0, z = 0; for (let k = 0; k < 3; k++) { pos.getElement(I[i + k], v); x += m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12]; z += m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]; } bin[Math.min(parts - 1, Math.floor(((Math.atan2(z / 3 + 40, x / 3) + Math.PI) / (2 * Math.PI)) * parts))].push(I[i], I[i + 1], I[i + 2]); }
  const name = node.getName(), home = node.getParentNode() ?? doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  bin.forEach((b, k) => { if (!b.length) return; const q = p.clone().setIndices(doc.createAccessor().setType('SCALAR').setBuffer(doc.getRoot().listBuffers()[0]).setArray(new Uint32Array(b))); for (const s of q.listSemantics()) q.setAttribute(s, q.getAttribute(s).clone()); F.compactPrimitive(q); home.addChild(doc.createNode(`${name}_${k}`).setMatrix(node.getMatrix()).setMesh(doc.createMesh(`${name}_${k}`).addPrimitive(q))); });
  node.dispose();
}
/** Join all meshes of a kind, the ones named after it with a number or some letters behind that say which, into one with its name; but not those of the kinds `except`, whose names begin alike. */
function gather(doc, kind, except = []) {
  const all = doc.getRoot().listNodes().filter((n) => n.getMesh() && n.getName().startsWith(kind) && !except.some((e) => n.getName().startsWith(e))), ps = all.flatMap((n) => n.getMesh().listPrimitives()), one = ps[0].getMaterial(); if (all.some((n) => n.getMatrix().some((v, i) => Math.abs(v - (i % 5 ? 0 : 1)) > 1e-6))) throw new Error(`${kind}: not all in the same place`);
  ps.forEach((p) => p.setMaterial(one)); const whole = F.joinPrimitives(ps), [first, ...rest] = all; first.setName(kind).setMesh(doc.createMesh(kind).addPrimitive(whole)); rest.forEach((n) => n.dispose());
}
/** Keep only the connected pieces whose triangle count passes. Points closer than 1 / `fine` count as one. */
function sift(p, keep, fine = 500) {
  const I = p.getIndices().getArray(), P = p.getAttribute('POSITION').getArray(), n = P.length / 3, par = Int32Array.from({ length: n }, (_, i) => i), find = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; }, at = new Map();
  for (let i = 0; i < n; i++) { const k = [0, 1, 2].map((c) => Math.round(P[i * 3 + c] * fine)).join(), j = at.get(k); if (j === undefined) at.set(k, i); else par[find(i)] = find(j); }
  for (let i = 0; i < I.length; i += 3) { par[find(I[i])] = find(I[i + 1]); par[find(I[i + 1])] = find(I[i + 2]); }
  const count = new Map(); for (let i = 0; i < I.length; i += 3) { const r = find(I[i]); count.set(r, (count.get(r) ?? 0) + 1); }
  const out = []; for (let i = 0; i < I.length; i += 3) if (keep(count.get(find(I[i])))) out.push(I[i], I[i + 1], I[i + 2]);
  p.getIndices().setArray(new I.constructor(out)); F.compactPrimitive(p); console.log('   pieces kept', out.length / 3, 'of', I.length / 3);
}
await lighten('../assets/build/c.glb', 'public/models/player-lite.glb',
  { shaded: ['Body', 'Helmet', 'CatcherMask', 'UmpireMask', 'ChestGuard', 'ShinGuards'], Body: 4800, Hair: 1500, Jersey: 1900, Pants: 2600, Shoes: 900, Undershirt: 900, PitcherGlove: 1300, InfieldGlove: 1400, OutfieldGlove: 1300, FirstBaseMitt: 1200, CatcherMitt: 1200, CatcherMask: 3600, UmpireMask: 1900, ChestGuard: 3900, ShinGuards: 4600, Helmet: 2600, Cap: 900, PlateCap: 700, Socks: 400, BatMesh: 1, '*': 1 }, ['Eyelashes'],
  async (doc) => { // no normal maps, half-size pictures, and none for what the page paints in one colour or draws itself
    for (const m of doc.getRoot().listMaterials()) { m.setNormalTexture(null); if (/^(hide |cap$)/.test(m.getName())) m.setBaseColorTexture(null); m.setMetallicRoughnessTexture(null); m.setOcclusionTexture(null); m.getExtension('KHR_materials_specular')?.dispose(); }
    for (const t of doc.getRoot().listTextures()) { const img = t.getImage(), s = sharp(img), { width } = await s.metadata(); if (width > 512) t.setImage(new Uint8Array(await s.resize(512).webp({ quality: 84 }).toBuffer())).setMimeType('image/webp'); }
  });
await lighten('../assets/build/stadium/a.glb', 'public/models/stadium-lite.glb', { '*': 1 /* thinning out the decks saves next to nothing, and pulls the back of their last rows from under the seats */ }, [], (doc) => {
  // the roof keeps its main trusses and loses the lacing between them: thousands of thin bars nobody sees on a phone
  for (const n of doc.getRoot().listNodes()) if (n.getName() === 'Props') for (const p of n.getMesh().listPrimitives()) if (p.getMaterial()?.getName() === 'truss') sift(p, (t) => t > 12);
  for (const n of doc.getRoot().listNodes()) if (n.getName() === 'Props') { const m = n.getMesh(), ps = m.listPrimitives(), one = ps[0].getMaterial(); ps.forEach((p) => p.setMaterial(one)); const all = F.joinPrimitives(ps); ps.forEach((p) => p.dispose()); m.addPrimitive(all); } // they share one material on the page
  for (const [kind, ...except] of [['Bowl'], ['Front'], ['Soffit'], ['Floor'], ['Glass'], ['Ledge'], ['HallLow'], ['HallBand'], ['HallTop'], ['Rim'], ['Tower']]) gather(doc, kind, except); // to be drawn in one go: the page gives all of a kind the same material
  for (const n of doc.getRoot().listNodes()) if (/^(Props|Bowl)$/.test(n.getName())) wedges(doc, n, 8);
});
