// Paste into the page (dev server, old/ or new/ of `npm run compare`, or live; opened with &t=0) to hold the ballpark against the real one: above, a photo of the Taipei Dome of
// 18 November 2023 turned into the picture of an ordinary lens; below, the page seen from where its camera stood, the same way and with the same lens. README.md says more.
// The photos are by the Taipei City Government, on Wikimedia Commons: Interior_of_Taipei_Dome_20231118_01.jpg (from beside first base) and _02.jpg (from behind home), licence
// Attribution: name them wherever you show the picture (it does so itself). They are fetched from there every time, so this needs the internet; never add them to git.
// Set first, if you like:
//   window.__view = 'home' (as it is without) or 'first', from which photo
//   window.__look = 'field' (without), 'infield', 'left', 'right' (the foul poles) or 'centre', or [x, y, z, degrees]: the point in the middle, and how much is seen from top to bottom
//   window.__lines = true draws the plan of src/outline.ts over both: foot and top of the wall, edge of the turf, foul lines, poles.
// It returns where the bases, the mound, the poles and the wall of this page would be in the photo, against where they are: `px` in the photo at 3840 wide, `metres` across the line of sight.
// Neither that nor the lines on the live site or in a version from before #78: they need src/outline.ts, with that wall.
// The places of the cameras were worked out from the same photos, from the bases, the batter's boxes and the fence, at its published distances down the lines and to centre field, 1 px off on average. The points it returns
// were read off one by one and are up to 10 px off. It draws without the glow of high quality, and
// for 'first' without what is less than 14 m from the lens: there somebody's head fills the picture.
// The picture lies over the page: take a screenshot, or save window.__photo, its canvas. window.__photoOff() is rid of it.
async () => {
  const $ = (id) => document.getElementById(id), t0 = performance.now(); while (!$('load').classList.contains('off')) { if (performance.now() - t0 > 60000) throw new Error(`The page did not load: ${$('loadText').textContent}`); await new Promise((r) => setTimeout(r, 100)); }
  window.__photoOff?.();
  const { scene, camera, renderer, BASES } = window.__dbg, V = camera.position.constructor, view = window.__view ?? 'home', F = 1664.25, PW = 3840, PH = 2560, W = 1280, H = 720;
  // where each camera stood, how it was turned (axis times angle), from how far on the page is drawn (metres), and its photo; F is the length of the lens in pixels, which is the fisheye that keeps areas (equisolid)
  const CAMERAS = {
    home: { at: [-0.694, 12.752, 36.521], turn: [0.17229, 0.04856, -0.01654], near: 0.5, file: '2/2d/Interior_of_Taipei_Dome_20231118_02.jpg' },
    first: { at: [33.807, 12.71, 24.119], turn: [0.18231, -0.70019, -0.07226], near: 14, file: 'c/cd/Interior_of_Taipei_Dome_20231118_01.jpg' },
  };
  const LOOKS = { field: [0, 4, -62, 62], infield: [0, 0, -19, 34], left: [-70, 6, -72, 17], right: [70, 6, -72, 17], centre: [0, 3, -120, 14] }; // roughly toward them: where they are is for src/
  const cam = CAMERAS[view], look = Array.isArray(window.__look) ? window.__look : LOOKS[window.__look ?? 'field']; if (!cam || look?.length !== 4) throw new Error('window.__view or window.__look says something this does not know. See the top of tools/photo.js.');
  const at = new V(...cam.at), axis = new V(...cam.turn), angle = axis.length(); axis.normalize();
  /** A direction in the photo's own space, x right, y up, z backward, and where that is in the photo. */
  const inside = (d) => d.clone().applyAxisAngle(axis, angle), onPhoto = (d) => { const across = Math.hypot(d.x, d.y) || 1e-9, k = 2 * F * Math.sin(Math.atan2(across, -d.z) / 2); return [PW / 2 + (k * d.x) / across, PH / 2 - (k * d.y) / across]; };

  // --- the photo, through an ordinary lens
  const name = cam.file.split('/').pop(), answer = await fetch(`https://upload.wikimedia.org/wikipedia/commons/thumb/${cam.file}/${PW}px-${name}`).catch(() => null); if (!answer?.ok) throw new Error(`The photo could not be fetched from Wikimedia Commons (${answer ? answer.status : 'no connection'}): ${name}`);
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }), src = canvas(PW, PH), sg = src.getContext('2d', { willReadFrequently: true }); sg.drawImage(await createImageBitmap(await answer.blob()), 0, 0, PW, PH); const from = sg.getImageData(0, 0, PW, PH).data;
  const eye = camera.clone(); eye.clearViewOffset(); eye.fov = look[3]; eye.aspect = W / H; eye.near = cam.near; eye.far = 600; eye.position.copy(at); eye.lookAt(new V(...look.slice(0, 3))); eye.updateProjectionMatrix(); eye.updateMatrixWorld(true);
  const half = Math.tan((look[3] * Math.PI) / 360), axes = [0, 1, 2].map((i) => inside(new V().setFromMatrixColumn(eye.matrixWorld, i))), paper = canvas(W, 2 * H), g = paper.getContext('2d'), out = g.createImageData(W, H), d = new V();
  for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) {
    d.set(0, 0, 0).addScaledVector(axes[0], (((x + 0.5) / W) * 2 - 1) * half * (W / H)).addScaledVector(axes[1], (1 - ((y + 0.5) / H) * 2) * half).sub(axes[2]);
    const [px, py] = onPhoto(d), ix = Math.floor(px - 0.5), iy = Math.floor(py - 0.5), fx = px - 0.5 - ix, fy = py - 0.5 - iy; if (ix < 0 || iy < 0 || ix > PW - 2 || iy > PH - 2) continue; // beyond its edge: left black
    const k = (iy * PW + ix) * 4; for (let c = 0; c < 3; c++) out.data[o + c] = (from[k + c] * (1 - fx) + from[k + 4 + c] * fx) * (1 - fy) + (from[k + PW * 4 + c] * (1 - fx) + from[k + PW * 4 + 4 + c] * fx) * fy; out.data[o + 3] = 255;
  }
  g.fillStyle = '#000'; g.fillRect(0, 0, W, 2 * H); g.putImageData(out, 0, 0);

  // --- the page from there, drawn and taken in one go: its canvas keeps nothing
  let w = 0, h = 0; renderer.getSize({ set: (a, b) => { w = a; h = b; } }); const ratio = renderer.getPixelRatio();
  try { renderer.setPixelRatio(1); renderer.setSize(W * 2, H * 2, false); renderer.setRenderTarget(null); renderer.render(scene, eye); g.imageSmoothingQuality = 'high'; g.drawImage(renderer.domElement, 0, H, W, H); } finally { renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); }

  // --- the plan over both, and how far off the known points are
  const [plan, spots] = await Promise.all(['outline', 'diamond'].map((n) => import(new URL(`src/${n}.ts`, document.baseURI).href).catch(() => null))), said = { photo: name, seen: look };
  const spot = (p) => { const q = p.clone().project(eye); return q.z < 1 && p.clone().sub(at).dot(new V().setFromMatrixColumn(eye.matrixWorld, 2)) < 0 ? [((q.x + 1) / 2) * W, ((1 - q.y) / 2) * H] : null; };
  if (plan?.wallTop) {
    const round = (f) => Array.from({ length: 721 }, (_, i) => f(-Math.PI + (i / 720) * 2 * Math.PI)), pole = (s, y) => plan.edge((s * Math.PI) / 4, 0, y);
    if (window.__lines) for (const top of [0, H]) { g.save(); g.beginPath(); g.rect(0, top, W, H); g.clip(); g.lineWidth = 1; for (const [colour, pts] of [['#00e5ff', round((a) => plan.edge(a))], ['#ff40ff', round((a) => plan.edge(a, 0, plan.wallTop(a)))], ['#fff', plan.turfEdge().map((p) => new V(p.x, 0, p.z))], ...[-1, 1].flatMap((s) => [['#ff0', [pole(s, 0), pole(s, plan.POLE_H)]], ['#f00', [new V(0, 0, 0), pole(s, 0)]]])]) { g.strokeStyle = colour; g.beginPath(); let on = false; for (const p of pts) { const q = spot(p); if (q) g[on ? 'lineTo' : 'moveTo'](q[0], q[1] + top); on = !!q; } g.stroke(); } g.restore(); }
    // read off the photos at 3840 wide; the first number of each pair is across, the second down
    const bag = (i) => BASES[i].clone().setY(spots.BAG.high), mound = new V(0, 0, spots.MOUND_Z), KNOWN = {
      home: [['first base', bag(1), 2392.7, 1365.5], ['second base', bag(2), 1852, 1269], ['third base', bag(3), 1314.5, 1353.6], ['mound, middle of its dirt', mound, 1857, 1373], ['left pole, top', pole(-1, plan.POLE_H), 886, 918], ['right pole, top', pole(1, plan.POLE_H), 2813, 947], ['fence in centre field, foot', plan.edge(0), 1850, 1126.5]],
      first: [['first base', bag(1), 2528, 1436.7], ['second base', bag(2), 2262, 1260], ['third base', bag(3), 1623, 1265.5], ['mound, middle of its dirt', mound, 1960, 1344], ['left pole, top', pole(-1, plan.POLE_H), 1704, 876], ['left pole, foot', pole(-1, 0), 1702.1, 1108.4], ['fence in centre field, foot', plan.edge(0), 2703, 1140]],
    }[view];
    said.off = KNOWN.map(([what, p, x, y]) => { const l = p.clone().sub(at), [u, v] = onPhoto(inside(l)), px = Math.hypot(u - x, v - y); return { what, px: +px.toFixed(1), metres: +((px / F) * l.length()).toFixed(2) }; });
  } else said.off = 'src/outline.ts of this version cannot be read here, or knows no such wall.';
  g.font = '600 15px system-ui, sans-serif'; g.textBaseline = 'middle'; for (const [text, y] of [[`照片：臺北市政府，維基共享資源 ${name}，授權 Attribution，已轉成一般鏡頭`, 0], ['網頁，同一個相機位置和角度', H]]) { g.fillStyle = 'rgba(8,10,14,.8)'; g.fillRect(0, y, g.measureText(text).width + 24, 30); g.fillStyle = '#fff'; g.fillText(text, 12, y + 16); }
  const scale = Math.min(innerWidth / W, innerHeight / (2 * H)); paper.style.cssText = `position:fixed;left:0;top:0;z-index:99999;width:${W * scale}px;height:${2 * H * scale}px`; document.body.append(paper); window.__photo = paper; window.__photoOff = () => paper.remove(); return said;
}
