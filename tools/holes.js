// Paste into the page (dev server, old/ or new/ of `npm run compare`, or live; opened with &t=0) to find holes in the ballpark: it is drawn from 260 places on
// and above the field, looking every way, with the emptiness behind it in magenta, and the magenta that shows is counted.
// `bad` says from how many places any is seen, `worst` the ten with most of it: `px` of the 129,600 in the picture, where that camera stood and where it looked
// (x, y, z each), how much it saw from top to bottom (degrees), and `way`, the direction of the middle of what shows. Single pixels along an edge are no holes: pieces of the model that
// meet there are rounded to a centimetre or two. It cannot tell a hole through which something else is seen, or the back of a wall.
// Set window.__cams = [[x, y, z, x, y, z, degrees], ...] first to look from there too. window.__cams = [...], window.__show = true shows only those, up to nine, over the page, magenta included; window.__holesOff() is rid of them.
async () => {
  const $ = (id) => document.getElementById(id), t0 = performance.now(); while (!$('load').classList.contains('off')) { if (performance.now() - t0 > 60000) throw new Error(`The page did not load: ${$('loadText').textContent}`); await new Promise((r) => setTimeout(r, 100)); }
  window.__holesOff?.(); const { scene, camera, renderer } = window.__dbg, V = camera.position.constructor, own = window.__cams ?? [], show = window.__show, cols = Math.ceil(Math.sqrt(own.length)), W = show ? Math.floor(innerWidth / cols) : 480, H = show ? Math.floor(innerHeight / Math.ceil(own.length / cols)) : 270;
  if (show && (!own.length || own.length > 9)) throw new Error('window.__show needs one to nine cameras in window.__cams.');
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, cams = show ? own : [...own, ...Array.from({ length: 260 }, (_, i) => { const a = rnd() * 2 * Math.PI, r = Math.sqrt(rnd()) * 48, x = Math.cos(a) * r, z = Math.sin(a) * r - 50, y = i % 3 ? 1.5 + rnd() * 8 : 10 + rnd() * 20, d = rnd() * 2 * Math.PI, up = rnd() * 0.7 - 0.15; return [x, y, z, x + Math.cos(d), y + up, z + Math.sin(d), 20 + rnd() * 50]; })];
  const paper = Object.assign(document.createElement('canvas'), show ? { width: innerWidth, height: innerHeight } : { width: W, height: H }), g = paper.getContext('2d', { willReadFrequently: !show }), eye = camera.clone(), bad = []; eye.clearViewOffset(); eye.near = 0.3; eye.far = 900; eye.aspect = W / H;
  let w = 0, h = 0, clear; renderer.getSize({ set: (a, b) => { w = a; h = b; } }); renderer.getClearColor({ copy: (c) => { clear = c.clone(); } }); const ratio = renderer.getPixelRatio(), alpha = renderer.getClearAlpha(), tone = renderer.toneMapping, { background, fog } = scene;
  try {
    renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.setRenderTarget(null); renderer.setClearColor(0xff00ff, 1); renderer.toneMapping = 0; scene.background = scene.fog = null;
    for (const [i, c] of cams.entries()) {
      eye.position.set(c[0], c[1], c[2]); eye.fov = c[6]; eye.lookAt(c[3], c[4], c[5]); eye.updateProjectionMatrix(); eye.updateMatrixWorld(true); renderer.render(scene, eye);
      if (show) { g.drawImage(renderer.domElement, (i % cols) * W, Math.floor(i / cols) * H); continue; }
      g.drawImage(renderer.domElement, 0, 0); const px = g.getImageData(0, 0, W, H).data; let n = 0, x = 0, y = 0; for (let k = 0; k < W * H; k++) if (px[k * 4] > 235 && px[k * 4 + 1] < 25 && px[k * 4 + 2] > 235) { n++; x += k % W; y += Math.floor(k / W); }
      const round = (a) => a.map((v) => +v.toFixed(2)); if (n) bad.push({ px: n, camera: round(c), way: round(new V((x / n / W) * 2 - 1, 1 - (y / n / H) * 2, 0.5).unproject(eye).sub(eye.position).normalize().toArray()) });
    }
  } finally { Object.assign(scene, { background, fog }); renderer.toneMapping = tone; renderer.setClearColor(clear, alpha); renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); }
  if (show) { paper.style.cssText = 'position:fixed;inset:0;z-index:99999'; document.body.append(paper); window.__holesOff = () => paper.remove(); return { shown: cams.length }; }
  bad.sort((a, b) => b.px - a.px); return { looked: cams.length, bad: bad.length, worst: bad.slice(0, 10) };
}
