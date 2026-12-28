import * as THREE from 'three';
import { BAG, BASE, BASES, DIRT, MOUND_H, MOUND_Z, moundHeight, PATH, PLATE, PLATE_Z, RUBBER } from './diamond';
import { BOX, CHALK, edge, FENCE, FOUL_START, GROUND, TRACK } from './outline';

/** A square of ground: its corner toward left field, and its side. */
type Square = typeof GROUND;
/** The one drawn sharper: home, the mound and the corners of the diamond. */
const NEAR: Square = { x0: -24, z0: -44, span: 50 };

function noise(ctx: CanvasRenderingContext2D, size: number, amount: number) {
  const img = ctx.getImageData(0, 0, size, size), d = img.data;
  let s = 7;
  for (let i = 0; i < d.length; i += 4) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const n = ((s >> 8) % 1000 / 1000 - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/** Drawing waiting to be done. It takes half a second, which fits in while the graphics card compiles. */
const easel: (() => void)[] = [];
export function paintField() { for (const f of easel.splice(0)) f(); }

function fieldTexture(size: number, { x0, z0, span }: Square) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  easel.push(() => {
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  const k = size / span;
  const X = (x: number) => (x - x0) * k, Z = (z: number) => (z - z0) * k;
  g.fillStyle = '#1f4d1c'; g.fillRect(0, 0, size, size);
  // mowing bands, arcs around home
  for (let r = 132, i = 0; r > 28; r -= 6.5, i++) {
    g.beginPath(); g.arc(X(0), Z(0), r * k, 0, Math.PI * 2);
    g.fillStyle = i % 2 ? '#25581f' : '#1c4719'; g.fill();
  }
  const dirt = '#7d4527';
  // warning track
  g.fillStyle = '#6b3d25'; g.beginPath();
  for (const grow of [0.5, -TRACK]) { for (let i = 0; i <= 400; i++) { const a = -Math.PI + (i / 400) * 2 * Math.PI, p = edge(a, grow); if (i) g.lineTo(X(p.x), Z(p.z)); else g.moveTo(X(p.x), Z(p.z)); } g.closePath(); }
  g.fill('evenodd');
  g.save();
  const far = 60; g.beginPath(); g.moveTo(X(0), Z(DIRT.back)); g.lineTo(X(far), Z(DIRT.back - far)); g.lineTo(X(far), Z(GROUND.z0)); g.lineTo(X(-far), Z(GROUND.z0)); g.lineTo(X(-far), Z(DIRT.back - far)); g.closePath(); g.clip();
  g.beginPath(); g.arc(X(0), Z(MOUND_Z), DIRT.infield * k, 0, 7); g.fillStyle = dirt; g.fill();
  g.restore();
  const w = DIRT.path; g.fillStyle = dirt; g.beginPath(); g.moveTo(X(0), Z(w)); g.lineTo(X(BASE + w), Z(-BASE)); g.lineTo(X(BASE), Z(-BASE - w)); g.lineTo(X(0), Z(-w)); g.lineTo(X(-BASE), Z(-BASE - w)); g.lineTo(X(-BASE - w), Z(-BASE)); g.closePath(); g.fill();
  // infield grass
  g.save(); g.translate(X(0), Z(-BASE)); g.rotate(Math.PI / 4);
  const h = (PATH / 2 - w) * k; g.beginPath(); g.roundRect(-h, -h, 2 * h, 2 * h, 3 * k); g.fillStyle = '#22531d'; g.fill(); g.clip();
  g.rotate(-Math.PI / 4); g.fillStyle = 'rgba(255,255,255,.035)';
  for (let i = -8; i < 8; i += 2) g.fillRect(i * 2.4 * k, -40 * k, 2.4 * k, 80 * k);
  g.restore();
  g.fillStyle = dirt;
  g.beginPath(); g.arc(X(0), Z(MOUND_Z), DIRT.mound * k, 0, 7); g.fill();
  g.beginPath(); g.arc(X(0), Z(0), DIRT.home * k, 0, 7); g.fill();
  noise(g, size, 16);
  // chalk
  g.strokeStyle = g.fillStyle = '#d8d5ca'; g.lineWidth = Math.max(1.5, CHALK * k);
  const pole = FENCE.line * Math.SQRT1_2; for (const s of [-1, 1]) {
    g.beginPath(); g.moveTo(X(s * FOUL_START), Z(-FOUL_START)); g.lineTo(X(s * pole), Z(-pole)); g.stroke();
    g.strokeRect(X((s * (BOX.near + BOX.far)) / 2) - ((BOX.far - BOX.near) / 2) * k, Z(BOX.front), (BOX.far - BOX.near) * k, (BOX.back - BOX.front) * k);
  }
  t.needsUpdate = true;
  });
  return t;
}

/** Multiply in a tiling close-up detail map by world position so turf and dirt stay crisp near the camera. */
function detailed(mat: THREE.MeshStandardMaterial, detail: THREE.Texture, light: THREE.Texture) {
  const { x0, z0, span } = GROUND, part = (v: string, from: number) => `(${v} - ${from.toFixed(1)}) / ${span.toFixed(1)}`; // the baked light covers all of it
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.detail = { value: detail }; sh.uniforms.baked = { value: light };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vW; uniform sampler2D detail, baked;').replace('#include <map_fragment>', `#include <map_fragment>
      float turf = smoothstep(0.0, 0.03, diffuseColor.g - diffuseColor.r);
      vec2 dt = vec2(texture2D(detail, vW * 0.55).r, texture2D(detail, vW * 0.8 + 0.37).g);
      diffuseColor.rgb *= mix(0.72 + 0.56 * dt.y, 0.5 + 1.0 * dt.x, turf);
      diffuseColor.rgb *= max(0.3, texture2D(baked, vec2(${part('vW.x', x0)}, ${part('vW.y', z0)})).r * 2.0); // soft light baked in Blender`);
  };
  return mat;
}
function detailTexture() {
  const n = 1024, cv = document.createElement('canvas'); cv.width = cv.height = n;
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16;
  easel.push(() => {
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  let s = 5; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = 'rgb(105,128,0)'; g.fillRect(0, 0, n, n); g.globalCompositeOperation = 'lighter';
  const wrap = (f: (x: number, y: number) => void, x: number, y: number) => { for (const dx of [0, -n, n]) for (const dy of [0, -n, n]) if (x + dx > -30 && x + dx < n + 30 && y + dy > -30 && y + dy < n + 30) f(x + dx, y + dy); };
  g.lineWidth = 1.6;
  for (let i = 0; i < 26000; i++) { const a = r() * 6.28, l = 5 + r() * 11, up = r() > 0.5; g.globalCompositeOperation = up ? 'lighter' : 'multiply'; g.strokeStyle = up ? `rgb(${18 + r() * 34},0,0)` : 'rgb(205,255,255)'; wrap((x, y) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }, r() * n, r() * n); }
  for (let i = 0; i < 15000; i++) { const up = r() > 0.5, q = 0.6 + r() ** 3 * 3.4; g.globalCompositeOperation = up ? 'lighter' : 'multiply'; g.fillStyle = up ? `rgb(0,${14 + r() * 34},0)` : 'rgb(255,215,255)'; wrap((x, y) => { g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); }, r() * n, r() * n); }
  t.needsUpdate = true;
  });
  return t;
}

export function buildField(hq: boolean, light: THREE.Texture) {
  const G = new THREE.Group(), detail = detailTexture();
  const plane = (size: number, square: Square, y: number) => {
    const { x0, z0, span } = square, geo = new THREE.PlaneGeometry(span, span).rotateX(-Math.PI / 2).translate(x0 + span / 2, 0, z0 + span / 2);
    const mat = detailed(new THREE.MeshStandardMaterial({ map: fieldTexture(size, square), roughness: 0.96 }), detail, light);
    const m = new THREE.Mesh(geo, mat); m.position.y = y; m.receiveShadow = true; G.add(m); return m;
  };
  plane(hq ? 4096 : 2048, GROUND, 0);
  const near = plane(hq ? 4096 : 2048, NEAR, 0.004);
  const apron = new THREE.Mesh(new THREE.CircleGeometry(170, 64).rotateX(-Math.PI / 2).translate(0, -0.03, -40), new THREE.MeshStandardMaterial({ color: '#1c4719', roughness: 1 }));
  G.add(apron);
  // mound: a displaced disc that shares the infield texture, so there is no seam
  const disc = new THREE.RingGeometry(0.001, 3, 72, 24).rotateX(-Math.PI / 2).translate(0, 0, MOUND_Z), p = disc.attributes.position, uv = disc.attributes.uv;
  for (let i = 0; i < p.count; i++) { p.setY(i, moundHeight(p.getX(i), p.getZ(i))); uv.setXY(i, (p.getX(i) - NEAR.x0) / NEAR.span, 1 - (p.getZ(i) - NEAR.z0) / NEAR.span); }
  disc.computeVertexNormals();
  const mound = new THREE.Mesh(disc, near.material); mound.position.y = 0.006; mound.receiveShadow = true; G.add(mound);
  const white = new THREE.MeshStandardMaterial({ color: '#d5d2c8', roughness: 0.6 });
  const rubber = new THREE.Mesh(new THREE.BoxGeometry(...RUBBER), white); rubber.position.set(0, MOUND_H, MOUND_Z); rubber.receiveShadow = true; G.add(rubber);
  const half = PLATE / 2, sh = new THREE.Shape([[-half, 0], [half, 0], [half, half], [0, PLATE], [-half, half]].map(([x, y]) => new THREE.Vector2(x, y)));
  const plate = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false }).rotateX(Math.PI / 2), white);
  plate.position.set(0, 0.014, PLATE_Z); plate.receiveShadow = true; G.add(plate);
  for (let i = 1; i < 4; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(BAG.side, BAG.high, BAG.side), white); b.position.copy(BASES[i]).setY(BAG.high / 2); b.rotation.y = Math.PI / 4; b.castShadow = b.receiveShadow = true; G.add(b);
  }
  return G;
}
