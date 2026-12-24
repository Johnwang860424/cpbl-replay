import * as THREE from 'three';
import { edge } from './stadium';

/** Metres. Home plate at origin, centre field toward -Z, first base toward +X. */
export const BASE = 27.432 / Math.SQRT2;
export const MOUND_Z = -18.44;
export const MOUND_H = 0.254;
export const BASES = [
  new THREE.Vector3(0, 0, 0), new THREE.Vector3(BASE, 0, -BASE),
  new THREE.Vector3(0, 0, -2 * BASE), new THREE.Vector3(-BASE, 0, -BASE),
];
/** Outfield fence: 99 m lines, 122 m centre. */
export function fenceR(a: number) { return 99 + 23 * Math.pow(Math.max(0, Math.cos(a * 2)), 0.8 + 0.4 * Math.abs(a)); }
export const fenceAt = (a: number) => new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)).multiplyScalar(fenceR(a));

/** rebas.tw location codes -> metres, measured from the published zone chart (12.3 px = 1 m). */
const CHART: Record<string, [number, number]> = {
  '7S': [513, 935], '7': [418, 775], '78S': [710, 843], '8': [963, 626], '9S': [1417, 935],
};
export function zoneCenter(code: string) {
  const [px, py] = CHART[code];
  return new THREE.Vector3((px - 965) / 12.3, 0, (py - 1690) / 12.3);
}

export const moundHeight = (x: number, z: number) => {
  const d = Math.hypot(x, z - MOUND_Z), t = Math.min(1, Math.max(0, (d - 0.75) / 2.05));
  return MOUND_H * (1 - t) * (1 - t * 0.25) * (1 - t ** 6);
};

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

function fieldTexture(size: number, x0 = -75, z0 = -130, span = 150) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d')!;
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
  for (const grow of [0.5, -4.2]) { for (let i = 0; i <= 400; i++) { const a = -Math.PI + (i / 400) * 2 * Math.PI, p = edge(a, grow); if (i) g.lineTo(X(p.x), Z(p.z)); else g.moveTo(X(p.x), Z(p.z)); } g.closePath(); }
  g.fill('evenodd');
  g.save();
  g.beginPath(); g.moveTo(X(0), Z(1.2)); g.lineTo(X(60), Z(-58.8)); g.lineTo(X(60), Z(-130)); g.lineTo(X(-60), Z(-130)); g.lineTo(X(-60), Z(-58.8)); g.closePath(); g.clip();
  g.beginPath(); g.arc(X(0), Z(MOUND_Z), 28.96 * k, 0, 7); g.fillStyle = dirt; g.fill();
  g.restore();
  for (const b of [BASES[1], BASES[3]]) { g.beginPath(); g.arc(X(b.x), Z(b.z), 2.3 * k, 0, 7); g.fillStyle = dirt; g.fill(); }
  g.beginPath(); g.moveTo(X(0), Z(1.6)); g.lineTo(X(BASE + 1.6), Z(-BASE)); g.lineTo(X(BASE), Z(-BASE - 1.6)); g.lineTo(X(0), Z(-1.6)); g.lineTo(X(-BASE), Z(-BASE - 1.6)); g.lineTo(X(-BASE - 1.6), Z(-BASE)); g.closePath(); g.fill();
  // infield grass
  g.save(); g.translate(X(0), Z(-BASE)); g.rotate(Math.PI / 4);
  const h = (27.432 / 2 - 1.6) * k; g.beginPath(); g.roundRect(-h, -h, 2 * h, 2 * h, 3 * k); g.fillStyle = '#22531d'; g.fill(); g.clip();
  g.rotate(-Math.PI / 4); g.fillStyle = 'rgba(255,255,255,.035)';
  for (let i = -8; i < 8; i += 2) g.fillRect(i * 2.4 * k, -40 * k, 2.4 * k, 80 * k);
  g.restore();
  g.fillStyle = dirt;
  g.beginPath(); g.arc(X(0), Z(MOUND_Z), 2.75 * k, 0, 7); g.fill();
  g.beginPath(); g.arc(X(0), Z(0), 3.96 * k, 0, 7); g.fill();
  noise(g, size, 16);
  // chalk
  g.strokeStyle = g.fillStyle = '#d8d5ca'; g.lineWidth = Math.max(1.5, 0.1 * k);
  for (const s of [-1, 1]) {
    g.beginPath(); g.moveTo(X(s * 1.1), Z(-1.1)); g.lineTo(X(s * 70), Z(-70)); g.stroke();
    g.strokeRect(X(s * 0.98) - 0.61 * k, Z(-1.13), 1.22 * k, 1.83 * k);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return t;
}

/** Multiply in a tiling close-up detail map by world position so turf and dirt stay crisp near the camera. */
function detailed(mat: THREE.MeshStandardMaterial, detail: THREE.Texture) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.detail = { value: detail };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vW; uniform sampler2D detail;').replace('#include <map_fragment>', `#include <map_fragment>
      float turf = smoothstep(0.0, 0.03, diffuseColor.g - diffuseColor.r);
      vec2 dt = vec2(texture2D(detail, vW * 0.55).r, texture2D(detail, vW * 0.8 + 0.37).g);
      diffuseColor.rgb *= mix(0.72 + 0.56 * dt.y, 0.5 + 1.0 * dt.x, turf);`);
  };
  return mat;
}
function detailTexture() {
  const n = 1024, cv = document.createElement('canvas'); cv.width = cv.height = n; const g = cv.getContext('2d')!;
  let s = 5; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = 'rgb(105,128,0)'; g.fillRect(0, 0, n, n); g.globalCompositeOperation = 'lighter';
  const wrap = (f: (x: number, y: number) => void, x: number, y: number) => { for (const dx of [0, -n, n]) for (const dy of [0, -n, n]) if (x + dx > -30 && x + dx < n + 30 && y + dy > -30 && y + dy < n + 30) f(x + dx, y + dy); };
  g.lineWidth = 1.6;
  for (let i = 0; i < 26000; i++) { const a = r() * 6.28, l = 5 + r() * 11, up = r() > 0.5; g.globalCompositeOperation = up ? 'lighter' : 'multiply'; g.strokeStyle = up ? `rgb(${18 + r() * 34},0,0)` : 'rgb(205,255,255)'; wrap((x, y) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }, r() * n, r() * n); }
  for (let i = 0; i < 15000; i++) { const up = r() > 0.5, q = 0.6 + r() ** 3 * 3.4; g.globalCompositeOperation = up ? 'lighter' : 'multiply'; g.fillStyle = up ? `rgb(0,${14 + r() * 34},0)` : 'rgb(255,215,255)'; wrap((x, y) => { g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); }, r() * n, r() * n); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; return t;
}

export function buildField(hq: boolean) {
  const G = new THREE.Group(), detail = detailTexture();
  const plane = (size: number, x0: number, z0: number, span: number, y: number, shape?: THREE.BufferGeometry) => {
    const geo = shape ?? new THREE.PlaneGeometry(span, span).rotateX(-Math.PI / 2).translate(x0 + span / 2, 0, z0 + span / 2);
    const mat = detailed(new THREE.MeshStandardMaterial({ map: fieldTexture(size, x0, z0, span), roughness: 0.96 }), detail);
    const m = new THREE.Mesh(geo, mat); m.position.y = y; m.receiveShadow = true; G.add(m); return m;
  };
  plane(hq ? 4096 : 2048, -75, -130, 150, 0);
  // sharp layer over home, mound and the corners of the diamond
  const near = plane(hq ? 4096 : 2048, -24, -44, 50, 0.004);
  const apron = new THREE.Mesh(new THREE.CircleGeometry(170, 64).rotateX(-Math.PI / 2).translate(0, -0.03, -40), new THREE.MeshStandardMaterial({ color: '#1c4719', roughness: 1 }));
  G.add(apron);
  // mound: a displaced disc that shares the infield texture, so there is no seam
  const disc = new THREE.RingGeometry(0.001, 3, 72, 24).rotateX(-Math.PI / 2).translate(0, 0, MOUND_Z), p = disc.attributes.position, uv = disc.attributes.uv;
  for (let i = 0; i < p.count; i++) { p.setY(i, moundHeight(p.getX(i), p.getZ(i))); uv.setXY(i, (p.getX(i) + 24) / 50, 1 - (p.getZ(i) + 44) / 50); }
  disc.computeVertexNormals();
  const mound = new THREE.Mesh(disc, near.material); mound.position.y = 0.006; mound.receiveShadow = true; G.add(mound);
  const white = new THREE.MeshStandardMaterial({ color: '#d5d2c8', roughness: 0.6 });
  const rubber = new THREE.Mesh(new THREE.BoxGeometry(0.61, 0.03, 0.15), white); rubber.position.set(0, MOUND_H + 0.0, MOUND_Z); rubber.receiveShadow = true; G.add(rubber);
  const sh = new THREE.Shape([[-0.216, 0], [0.216, 0], [0.216, 0.216], [0, 0.432], [-0.216, 0.216]].map(([x, y]) => new THREE.Vector2(x, y)));
  const plate = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false }).rotateX(Math.PI / 2), white);
  plate.position.set(0, 0.014, -0.432); plate.receiveShadow = true; G.add(plate);
  for (let i = 1; i < 4; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.42), white); b.position.copy(BASES[i]).setY(0.04); b.rotation.y = Math.PI / 4; b.castShadow = b.receiveShadow = true; G.add(b);
  }
  return G;
}
