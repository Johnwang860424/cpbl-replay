import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { fenceR } from './field';
import { Player, type Team } from './player';

const FONT = '"Noto Sans TC","Microsoft JhengHei",sans-serif';
const DS = THREE.DoubleSide, Q = Math.PI / 4, N = 200;

/**
 * Playing-area outline as one closed curve, then offset along its normals so seating
 * rows stay parallel everywhere, including round the foul poles.
 * Angle a: 0 = centre field, +-PI/4 = foul poles, +-PI = behind home.
 */
const outline = (() => {
  const half: THREE.Vector3[] = [], S = Math.SQRT1_2;
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * (Q - 0.03); half.push(new THREE.Vector3(Math.sin(a) * fenceR(a), 0, -Math.cos(a) * fenceR(a))); }
  for (const [d, off] of [[93, 3.2], [78, 6], [60, 10], [42, 14], [24, 17.5], [8, 19]]) half.push(new THREE.Vector3(d * S + off * S, 0, -d * S + off * S));
  half.push(new THREE.Vector3(8.5, 0, 17.6));
  const left = half.slice(1).reverse().map((p) => new THREE.Vector3(-p.x, 0, p.z));
  const curve = new THREE.CatmullRomCurve3([...half, new THREE.Vector3(0, 0, 19.2), ...left], true, 'centripetal');
  const M = 1600, pts = curve.getSpacedPoints(M), len = curve.getLength();
  let pole = 0, best = 1e9; for (let i = 0; i < M / 2; i++) { const d = Math.hypot(pts[i].x - 99 * S, pts[i].z + 99 * S); if (d < best) { best = d; pole = i / M; } }
  return { pts, len, pole, M };
})();
export function edge(a: number, grow = 0, y = 0) {
  const { pts, pole, M } = outline, t = Math.abs(a) <= Q ? (Math.abs(a) / Q) * pole : pole + ((Math.abs(a) - Q) / (Math.PI - Q)) * (0.5 - pole);
  const f = t * M, i = Math.floor(f), get = (k: number) => pts[((k % M) + M) % M];
  const p = get(i).clone().lerp(get(i + 1), f - i), d = get(i + 14).clone().sub(get(i - 14)).normalize();   // wide stencil rounds the corners
  p.x += d.z * grow; p.z -= d.x * grow; // outward normal: the curve runs from centre field toward first base
  return new THREE.Vector3(a < 0 ? -p.x : p.x, y, p.z);
}
const at = edge;
const angles = Array.from({ length: N + 1 }, (_, i) => -Math.PI + (2 * Math.PI * i) / N);

/** Quad strip between two offset rings; u runs along the ring in metres. */
function strip(a0: number, a1: number, g0: number, y0: number, g1: number, y1: number, mat: THREE.Material, n = N) {
  const v: number[] = [], uv: number[] = [], idx: number[] = []; let len = 0, prev: THREE.Vector3 | null = null;
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n, p = at(a, g0, y0), q = at(a, g1, y1);
    if (prev) len += Math.hypot(p.x - prev.x, p.z - prev.z); prev = p;
    v.push(p.x, p.y, p.z, q.x, q.y, q.z); uv.push(len, 0, len, 1);
    if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.userData.len = len; return m;
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// ------------------------------------------------------------------ crowd impostors
const COLS = 8, ROWS = 4, CW = 1.5, CH = 2.25;
const FANS: [string, string, 0 | 1][] = [ // jersey, trim, 1 = supports the batting side
  ['#f3b200', '#14213f', 1], ['#f3b200', '#14213f', 1], ['#e9e6db', '#f3b200', 1], ['#1c2b4d', '#f3b200', 1],
  ['#b3141f', '#15181f', 0], ['#a9adb2', '#b3141f', 0], ['#2b2f38', '#2b2f38', 0], ['#c61c28', '#ffffff', 0],
];

function crowdAtlas(renderer: THREE.WebGLRenderer, gltf: GLTF, px: number) {
  const W = px * COLS, H = px * 1.5 * ROWS;
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const s = new THREE.Scene(); s.add(new THREE.HemisphereLight('#ffffff', '#59606b', 2.6));
  const d = new THREE.DirectionalLight('#fff4e2', 2.4); d.position.set(1.5, 4, 2.5); s.add(d);
  const cam = new THREE.OrthographicCamera(-CW / 2, CW / 2, CH, 0, 0.1, 10); cam.position.set(0, 0, 5);
  const poses: [string, number][] = [['sit_clap', 20], ['sit_clap', 58], ['victory', 60], ['victory', 150]];
  const old = renderer.getRenderTarget(), color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), tm = renderer.toneMapping, sh = renderer.shadowMap.enabled;
  renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = false; renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.autoClear = false; rt.scissorTest = true;
  FANS.forEach(([jersey, trim], c) => {
    const team: Team = { name: '  ', jersey, trim, ink: trim, pants: ['#23283a', '#3b4250', '#6b6457', '#191c22'][c % 4], cap: trim };
    const p = new Player(gltf, team, '', '', '', 'fan', false, c * 5 + 2); p.tag.visible = false; s.add(p.root);
    p.root.rotation.y = ((c * 7) % 5 - 2) * 0.09;
    poses.forEach(([clip, f], r) => {
      p.pose(clip, f + c * 3); p.root.updateMatrixWorld(true);
      rt.viewport.set(c * px, r * px * 1.5, px, px * 1.5); rt.scissor.copy(rt.viewport); renderer.setRenderTarget(rt); renderer.render(s, cam);
    });
    s.remove(p.root); p.dispose();
  });
  rt.scissorTest = false; rt.viewport.set(0, 0, W, H); renderer.autoClear = true; renderer.setRenderTarget(old); renderer.setClearColor(color, alpha); renderer.toneMapping = tm; renderer.shadowMap.enabled = sh;
  return rt.texture;
}

function buildCrowd(tex: THREE.Texture, seats: THREE.Vector3[]) {
  let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [], info: number[] = [];
  for (const p of seats) {
    if (rnd() < 0.07) continue;
    const home = rnd() < (p.x > 0 ? 0.88 : 0.45), v = Math.floor(rnd() * 4) + (home ? 0 : 4);
    pos.push(p.x, p.y, p.z); info.push(v, rnd(), 0.93 + rnd() * 0.14, FANS[v][2]);
  }
  const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(CW, CH).translate(0, CH / 2, 0);
  g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
  g.setAttribute('seat', new THREE.InstancedBufferAttribute(new Float32Array(pos), 3)); g.setAttribute('info', new THREE.InstancedBufferAttribute(new Float32Array(info), 4));
  g.instanceCount = pos.length / 3;
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, time: { value: 0 }, cheer: { value: 0 }, dim: { value: 0.62 } }, side: DS,
    vertexShader: `attribute vec3 seat; attribute vec4 info; uniform float time, cheer; varying vec2 vUv; varying float vD;
      void main() {
        float up = step(info.y, cheer * info.w * 1.05);
        float beat = fract(time * mix(0.55, 1.5, up) + info.y * 7.0);
        float row = up * 2.0 + step(0.5, beat);
        float fx = mix(uv.x, 1.0 - uv.x, step(0.5, fract(info.y * 31.0)));
        vUv = vec2((info.x + fx) / ${COLS}.0, (row + uv.y) / ${ROWS}.0);
        vec3 p = seat; p.y += up * abs(sin((time * 1.5 + info.y * 7.0) * 3.14159)) * 0.22;
        vec2 d = normalize(cameraPosition.xz - seat.xz); vec3 right = vec3(d.y, 0.0, -d.x);
        p += right * position.x * info.z + vec3(0.0, position.y * info.z, 0.0);
        vD = 0.6 + 0.4 * fract(info.y * 13.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform sampler2D map; uniform float dim; varying vec2 vUv; varying float vD;
      void main() { vec4 c = texture2D(map, vUv); if (c.a < 0.45) discard; gl_FragColor = vec4(c.rgb / c.a * dim * vD, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; return m;
}

// ------------------------------------------------------------------ building
export interface Board { away: string; home: string; awayScores: string[]; homeScores: string[]; inn: number; half: 0 | 1; batter: string; number: string }
export interface Stadium { group: THREE.Group; update(t: number, cheer: number, scored: boolean): void }

export function buildStadium(renderer: THREE.WebGLRenderer, gltf: GLTF, board: Board, hq: boolean): Stadium {
  const G = new THREE.Group(), add = <T extends THREE.Object3D>(o: T) => (G.add(o), o);
  const std = (color: string, roughness = 0.9, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, side: DS, ...extra });

  // padded wall, lettered in the outfield
  const wallLen = strip(-Q, Q, 0, 0, 0, 1, std('#fff'), 60).userData.len as number;
  const pad = (w: number, h: number, metres: number, label: boolean) => canvasTex(w, h, (g) => {
    const k = w / metres; g.fillStyle = '#10294f'; g.fillRect(0, 0, w, h);
    const sh = g.createLinearGradient(0, 0, 0, h); sh.addColorStop(0, 'rgba(255,255,255,.10)'); sh.addColorStop(0.5, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.35)'); g.fillStyle = sh; g.fillRect(0, 0, w, h);
    for (let x = 0; x < metres; x += 2.4) { g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(x * k, 0, Math.max(1.5, 0.03 * k), h); g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(x * k + 0.04 * k, 0, 0.12 * k, h); }
    g.fillStyle = '#e2aa10'; g.fillRect(0, 0, w, h * 0.055);
    if (!label) return;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const text = (s: string, u: number, px: number, col: string) => { g.font = `900 ${px * h}px ${FONT}`; g.fillStyle = col; g.fillText(s, u * w, h * 0.55); };
    text('122', 0.5, 0.42, '#f4f1ea'); for (const u of [0.3, 0.7]) text('2026 台灣大賽', u, 0.4, '#e2aa10'); for (const u of [0.13, 0.87]) text('臺北大巨蛋', u, 0.36, '#f4f1ea');
    text('99', 0.02, 0.36, '#f4f1ea'); text('99', 0.98, 0.36, '#f4f1ea');
  });
  const of = pad(8192, 160, wallLen, true); of.repeat.set(1 / wallLen, 1); of.wrapS = THREE.RepeatWrapping;
  const foulPad = pad(480, 128, 24, false); foulPad.repeat.set(1 / 24, 1); foulPad.wrapS = THREE.RepeatWrapping;
  add(strip(-Q, Q, 0, 0, 0, 2.6, new THREE.MeshStandardMaterial({ map: of, roughness: 0.65, side: DS }), 60)).receiveShadow = true;
  for (const [a0, a1] of [[Q, Math.PI], [-Math.PI, -Q]]) add(strip(a0, a1, 0, 0, 0, 1.5, new THREE.MeshStandardMaterial({ map: foulPad, roughness: 0.65, side: DS }), 54)).receiveShadow = true;
  for (const s of [-1, 1]) { const p = add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 15, 10), std('#ffcf1f', 0.5))); p.position.copy(at(s * Q)).setY(7.5); }

  // stepped seating
  const seats: THREE.Vector3[] = [], tread = std('#20262f'), riser = std('#161b23');
  const seatTex = canvasTex(128, 128, (g) => { g.fillStyle = '#0d1420'; g.fillRect(0, 0, 128, 128); const sh = g.createLinearGradient(0, 0, 0, 128); sh.addColorStop(0, '#3c6396'); sh.addColorStop(0.5, '#274872'); sh.addColorStop(1, '#152c4b'); g.fillStyle = sh; g.beginPath(); g.roundRect(10, 6, 108, 116, 20); g.fill(); g.fillStyle = 'rgba(255,255,255,.10)'; g.beginPath(); g.roundRect(20, 14, 88, 10, 5); g.fill(); });
  seatTex.wrapS = THREE.RepeatWrapping; seatTex.repeat.set(1 / 0.56, 1);
  const back = new THREE.MeshStandardMaterial({ map: seatTex, roughness: 0.55, side: DS });
  const aisles: { a: number; x: number; z: number; nx: number; nz: number }[] = [];
  { let run = 5; for (let i = 1; i <= N; i++) { const p = at(angles[i - 1], 8), q = at(angles[i], 8); run += p.distanceTo(q); if (run > 12) { run = 0; const o = at(angles[i], 30).sub(q).normalize(); aisles.push({ a: angles[i], x: q.x, z: q.z, nx: o.x, nz: o.z }); } } }
  const tier = (g0: number, y0: number, rows: number, rise: number, skip: number) => {
    for (let r = 0; r < rows; r++) {
      const g = g0 + r * 0.92, y = y0 + r * rise;
      for (const [a0, a1] of [[skip, Math.PI], [-Math.PI, -skip]]) {
        const n = Math.round(N / 2);
        add(strip(a0, a1, g, y - rise, g, y, riser, n)); add(strip(a0, a1, g, y, g + 0.92, y, tread, n));
        add(strip(a0, a1, g + 0.82, y + 0.12, g + 0.86, y + 0.82, back, n));
      }
      // seats every 0.56 m of arc; aisles stay on fixed bearings so they line up between rows
      let carry = 0;
      for (let i = 1; i <= N; i++) {
        const p = at(angles[i - 1], g + 0.5, y), q = at(angles[i], g + 0.5, y), L = p.distanceTo(q);
        let d = carry;
        for (; d < L; d += 0.56) {
          const a = angles[i - 1] + ((angles[i] - angles[i - 1]) * d) / L; if (Math.abs(a) < skip + 0.01) continue;
          const c = p.clone().lerp(q, d / L);
          if (aisles.some((e) => Math.abs(e.a - a) < 0.25 && Math.abs((c.x - e.x) * e.nz - (c.z - e.z) * e.nx) < 0.55)) continue;
          seats.push(c);
        }
        carry = d - L;
      }
    }
    return [g0 + rows * 0.92, y0 + rows * rise];
  };
  // the lower deck starts just above each wall height
  const eye = 0.115;
  const [g1, y1] = tier(1.2, 2.5, 24, 0.42, eye);
  add(strip(-Math.PI, Math.PI, 0, 1.5, 1.2, 2.2, riser)); add(strip(-Q, Q, 0, 2.6, 1.2, 2.6, std('#e2aa10', 0.6), 60));
  add(strip(-Math.PI, Math.PI, g1, y1, g1, y1 + 4.2, std('#0c1018')));
  const [g2, y2] = tier(g1 - 3, y1 + 4.6, 22, 0.56, eye);
  add(strip(-Math.PI, Math.PI, g1 - 3, y1 + 4.1, g1, y1 + 4.1, std('#0c1018')));
  add(strip(-Math.PI, Math.PI, g2, y2, g2 + 6, y2 + 16, std('#0b0f18', 1)));
  // batter's eye
  const hill = add(new THREE.Mesh(new THREE.PlaneGeometry(33, 14), std('#0d2018', 1))); hill.position.set(0, 7.5, -fenceR(0) - 7);

  // LED ribbon + main board
  const ribbonTex = (s: string, col: string, bg: string) => canvasTex(2048, 64, (g) => { g.fillStyle = bg; g.fillRect(0, 0, 2048, 64); g.font = `800 44px ${FONT}`; g.textBaseline = 'middle'; g.fillStyle = col; for (let x = 20; x < 2000; x += 1014) g.fillText(s, x, 34); });
  const calm = ribbonTex(`台灣大賽 第四戰　${board.away} VS ${board.home}`, '#ffd35a', '#0a1430'), hot = ribbonTex(`再見安打！　${board.batter}　${board.home} 勝利`, '#14213f', '#ffbe0a');
  for (const t of [calm, hot]) { t.wrapS = THREE.RepeatWrapping; t.repeat.set(1 / 46, 1); }
  const led = new THREE.MeshBasicMaterial({ map: calm, side: DS, color: new THREE.Color(0.9, 0.9, 0.9) });
  add(strip(-Math.PI, Math.PI, g1 - 3.05, y1 + 3.2, g1 - 3.05, y1 + 4.6, led));

  const cv = document.createElement('canvas'); cv.width = 1536; cv.height = 512; const bt = new THREE.CanvasTexture(cv); bt.colorSpace = THREE.SRGBColorSpace; bt.anisotropy = 8;
  const drawBoard = (scored: boolean) => {
    const g = cv.getContext('2d')!; g.fillStyle = '#070b14'; g.fillRect(0, 0, 1536, 512); g.textBaseline = 'middle';
    const n = Math.max(9, board.inn), x0 = 330, cw = (1536 - x0 - 150) / n;
    g.font = `600 40px ${FONT}`; g.textAlign = 'center'; g.fillStyle = '#8fa0bd';
    for (let i = 0; i < n; i++) g.fillText(String(i + 1), x0 + cw * (i + 0.5), 56); g.fillText('R', 1450, 56);
    ([[board.away, board.awayScores, 0], [board.home, board.homeScores, 1]] as const).forEach(([name, sc, h], r) => {
      const y = 150 + r * 104; g.fillStyle = r ? '#2b2205' : '#2a0c10'; g.fillRect(0, y - 46, 1536, 92);
      g.textAlign = 'left'; g.font = `800 56px ${FONT}`; g.fillStyle = r ? '#ffc52e' : '#ff6a70'; g.fillText(name, 26, y);
      g.textAlign = 'center'; g.fillStyle = '#f4f1ea'; let sum = 0;
      sc.forEach((v, i) => { const now = i + 1 === board.inn && h === board.half; if (i + 1 > board.inn) return; const val = now && !scored ? '' : v; sum += Number(val) || 0; g.fillText(val, x0 + cw * (i + 0.5), y); });
      g.font = `900 64px ${FONT}`; g.fillStyle = '#ffc52e'; g.fillText(String(sum), 1450, y);
    });
    g.textAlign = 'left'; g.font = `800 ${scored ? 104 : 72}px ${FONT}`; g.fillStyle = scored ? '#ffc52e' : '#f4f1ea';
    g.fillText(scored ? `再見安打！ ${board.batter}` : `打者　${board.number}　${board.batter}`, 40, 410); bt.needsUpdate = true;
  };
  const screen = add(new THREE.Mesh(new THREE.PlaneGeometry(39, 13), new THREE.MeshBasicMaterial({ map: bt, color: new THREE.Color(1.15, 1.15, 1.15) })));
  screen.position.set(0, 24.5, -fenceR(0) - 15); screen.rotation.x = 0.08;
  const frame = add(new THREE.Mesh(new THREE.BoxGeometry(41, 15, 1), std('#05070c'))); frame.position.set(0, 24.5, -fenceR(0) - 16.7);

  // dugouts
  for (const s of [-1, 1]) {
    const a = s * 2.52, p = at(a, -1.6), d = new THREE.Group(); d.position.copy(p); { const q0 = at(a - 0.05), q1 = at(a + 0.05); d.rotation.y = Math.atan2(-(q1.z - q0.z), q1.x - q0.x) + (s > 0 ? Math.PI : 0); if (new THREE.Vector3(0, 0, 1).applyEuler(d.rotation).dot(new THREE.Vector3(-p.x, 0, -18 - p.z)) < 0) d.rotation.y += Math.PI; }; G.add(d);
    const box = (w: number, h: number, dp: number, x: number, y: number, z: number, m: THREE.Material) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, dp), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; d.add(b); };
    box(19, 0.18, 3, 0, 2.35, 0, std(s > 0 ? '#14213f' : '#7d1019', 0.5)); box(19, 2.3, 0.1, 0, 1.15, -1.4, std('#0b0e15')); box(0.2, 2.3, 3, -9.5, 1.15, 0, std('#1a202c')); box(0.2, 2.3, 3, 9.5, 1.15, 0, std('#1a202c'));
    box(18.6, 0.07, 0.07, 0, 1.05, 1.35, std('#c9ced6', 0.35)); box(18.6, 0.05, 0.05, 0, 0.55, 1.35, std('#c9ced6', 0.35)); for (let x = -9; x <= 9; x += 3) box(0.07, 1.1, 0.07, x, 0.55, 1.35, std('#c9ced6', 0.35)); for (const x of [-6.3, 0, 6.3]) box(0.14, 2.3, 0.14, x, 1.15, 1.2, std('#2a3342', 0.5)); box(17, 0.45, 0.5, 0, 0.23, -0.9, std('#5b3d22'));
  }

  // roof, trusses, light banks
  const roof = add(new THREE.Mesh(new THREE.SphereGeometry(230, 48, 16, 0, Math.PI * 2, 0, 0.85), new THREE.MeshStandardMaterial({ color: '#28303f', roughness: 1, side: THREE.BackSide }))); roof.position.set(0, -160, -40);
  const truss = std('#4a5568', 0.6);
  for (let i = -5; i <= 5; i++) for (const dir of [0, 1]) {
    const pts = Array.from({ length: 21 }, (_, j) => { const u = (j / 10 - 1) * 140, w = i * 22, x = dir ? w : u, z = dir ? u : w, q = x * x + z * z; return q > 150 * 150 ? null : new THREE.Vector3(x, Math.sqrt(228 * 228 - q) - 160, z - 40); }).filter(Boolean) as THREE.Vector3[];
    if (pts.length > 3) add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.38, 5), truss));
  }
  const bank = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.3, 0.9), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5.1, 5.4) }), 240), m = new THREE.Matrix4(); let k = 0;
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2, cx = Math.sin(a) * 74, cz = -42 - Math.cos(a) * 74; for (let j = 0; j < 10; j++) { m.makeRotationY(-a); m.setPosition(cx + Math.cos(a) * (j % 5 - 2) * 1.9, 53 - (j > 4 ? 1.1 : 0), cz + Math.sin(a) * (j % 5 - 2) * 1.9); bank.setMatrixAt(k++, m); } }
  bank.frustumCulled = false; add(bank);

  mergeStrips(G);
  const crowd = add(buildCrowd(crowdAtlas(renderer, gltf, hq ? 192 : 96), hq ? seats : seats.filter((_, i) => i % 5 < 3)));
  let state: boolean | null = null;
  return {
    group: G,
    update(t, cheer, scored) {
      const u = (crowd.material as THREE.ShaderMaterial).uniforms; u.time.value = t; u.cheer.value = cheer;
      calm.offset.x = hot.offset.x = t * 0.03;
      if (scored !== state) { state = scored; drawBoard(scored); led.map = scored ? hot : calm; }
    },
  };
}

/** Collapse the many seating strips that share a material into one draw call each. */
function mergeStrips(G: THREE.Group) {
  const by = new Map<THREE.Material, THREE.Mesh[]>();
  for (const o of [...G.children]) { const x = o as THREE.Mesh; if (x.isMesh && x.userData.len !== undefined) { const mat = x.material as THREE.Material; by.set(mat, [...(by.get(mat) ?? []), x]); } }
  for (const [mat, list] of by) {
    if (list.length < 3) continue;
    const pos: number[] = [], nor: number[] = [], uvs: number[] = [], idx: number[] = [];
    for (const x of list) { const base = pos.length / 3, g = x.geometry; for (const v of g.attributes.uv.array) uvs.push(v); for (const v of g.attributes.position.array) pos.push(v); for (const v of g.attributes.normal.array) nor.push(v); for (const i of g.index!.array) idx.push(i + base); G.remove(x); g.dispose(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
    const r = new THREE.Mesh(g, mat); r.receiveShadow = false; G.add(r);
  }
}
