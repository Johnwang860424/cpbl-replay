import * as THREE from 'three';
import type { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MOUND_Z } from './diamond';
import { FENCE, frame, INFIELD, inFeet, OUTFIELD, POSTS, RIBBON, seating, share, SIGN, TIERS, WALL, type SeatSpot } from './outline';
import { canvasTex, FONT } from './lettering';
import { dice } from './maths';
import { Player, type Team } from './player';

/** Baked light is normalised to 1 on the infield; this matches it to the live lights on the players and turf. */
const LEVEL = 1.3;

/** The decks at the wall of the field, by their places in TIERS: there the chairs are seen from close by, also under who sits in them. */
const INFRONT = new Set([INFIELD[0], OUTFIELD[0]].map((t) => TIERS.indexOf(t)));

/** Sets a font of `px` pixels, or as much smaller as it takes for the text to be no wider than `wide`. */
function fit(g: CanvasRenderingContext2D, text: string, px: number, wide: number) { do g.font = `800 ${px--}px ${FONT}`; while (g.measureText(text).width > wide); }

// ------------------------------------------------------------------ crowd impostors
const COLS = 8, ROWS = 4, CW = 1.5, CH = 2.25;
type Fan = [jersey: string, trim: string];
/** The first four are for the home team, the others for the visitors: `buildCrowd` goes by that. */
const fansOf = (home: Team, away: Team): Fan[] => [
  [home.jersey, home.trim], [home.jersey, home.trim], ['#e9e6db', home.jersey], [home.trim, home.jersey],
  [away.jersey, away.trim], ['#a9adb2', away.jersey], ['#2b2f38', '#2b2f38'], [away.jersey, '#ffffff'],
];

function crowdAtlas(renderer: THREE.WebGLRenderer, gltf: GLTF, px: number, fans: Fan[]) {
  const W = px * COLS, H = px * 1.5 * ROWS;
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.colorSpace = THREE.SRGBColorSpace; white.needsUpdate = true;
  const s = new THREE.Scene(); s.add(new THREE.HemisphereLight('#ffffff', '#59606b', 2.6));
  const d = new THREE.DirectionalLight('#fff4e2', 2.4); d.position.set(1.5, 4, 2.5); s.add(d);
  const cam = new THREE.OrthographicCamera(-CW / 2, CW / 2, CH, 0, 0.1, 10); cam.position.set(0, 0, 5);
  const poses: [string, number][] = [['sit_clap', 20], ['sit_clap', 58], ['victory', 60], ['victory', 150]];
  // Small and far away: plain materials will do, and one program serves nearly all of them.
  const plain = new Map<THREE.Material, THREE.MeshLambertMaterial>(), simple = (m: THREE.MeshStandardMaterial) => { let o = plain.get(m); if (!o) { o = new THREE.MeshLambertMaterial({ color: m.userData.tone ?? m.color, map: m.map ?? white, side: THREE.DoubleSide, emissive: '#1b1b1b' }); plain.set(m, o); } return o; };
  const people = fans.map(([jersey, trim], c) => {
    const team: Team = { name: '  ', jersey, trim, ink: trim, pants: ['#23283a', '#3b4250', '#6b6457', '#191c22'][c % 4], cap: trim };
    const p = new Player(gltf, team, '', '', '', 'fan', false, c * 5 + 2, false, true); p.tag.visible = false; p.root.rotation.y = ((c * 7) % 5 - 2) * 0.09; p.root.visible = false; s.add(p.root);
    p.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material) m.material = Array.isArray(m.material) ? m.material.map((x) => simple(x as THREE.MeshStandardMaterial)) : simple(m.material as THREE.MeshStandardMaterial); }); return p;
  });
  const compile = () => { const t = renderer.getRenderTarget(), k = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; renderer.setRenderTarget(rt); renderer.compile(s, cam); renderer.setRenderTarget(t); renderer.toneMapping = k; };
  const draw = () => {
  const old = renderer.getRenderTarget(), color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), tm = renderer.toneMapping, sh = renderer.shadowMap.enabled;
  renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = false; renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.autoClear = false; rt.scissorTest = true;
  people.splice(0).forEach((p, c) => { // done once, and nobody keeps them after it
    p.root.visible = true;
    poses.forEach(([clip, f], r) => {
      p.pose(clip, f + c * 3); p.root.updateMatrixWorld(true);
      rt.viewport.set(c * px, r * px * 1.5, px, px * 1.5); rt.scissor.copy(rt.viewport); renderer.setRenderTarget(rt); renderer.render(s, cam);
    });
    s.remove(p.root); p.dispose();
  });
  rt.scissorTest = false; rt.viewport.set(0, 0, W, H); renderer.autoClear = true; renderer.setRenderTarget(old); renderer.setClearColor(color, alpha); renderer.toneMapping = tm; renderer.shadowMap.enabled = sh; plain.forEach((m) => m.dispose()); plain.clear(); white.dispose();
  };
  return { texture: rt.texture, compile, draw };
}

function buildCrowd(tex: THREE.Texture, seats: { s: SeatSpot; lum: number; r: number }[]) {
  const rnd = dice(11);
  const pos: number[] = [], info: number[] = [], lum: number[] = [];
  for (const { s, lum: l } of seats) {
    const home = rnd() < (s.p.x > 0 ? 0.88 : 0.45), v = Math.floor(rnd() * 4) + (home ? 0 : 4);
    pos.push(s.p.x, s.p.y, s.p.z); info.push(v, rnd(), 0.93 + rnd() * 0.14, v < 4 ? 1 : 0); lum.push(l);
  }
  const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(CW, CH).translate(0, CH / 2, 0);
  g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
  g.setAttribute('seat', new THREE.InstancedBufferAttribute(new Float32Array(pos), 3)); g.setAttribute('info', new THREE.InstancedBufferAttribute(new Float32Array(info), 4)); g.setAttribute('lum', new THREE.InstancedBufferAttribute(new Float32Array(lum), 1));
  g.instanceCount = lum.length;
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, time: { value: 0 }, cheer: { value: 0 }, side: { value: 1 }, dim: { value: 0.62 * LEVEL } }, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 seat; attribute vec4 info; attribute float lum; uniform float time, cheer, side; varying vec2 vUv; varying float vD;
      void main() {
        float up = step(info.y, cheer * mix(1.0 - info.w, info.w, side) * 1.05);
        float beat = fract(time * mix(0.55, 1.5, up) + info.y * 7.0);
        float row = up * 2.0 + step(0.5, beat);
        float fx = mix(uv.x, 1.0 - uv.x, step(0.5, fract(info.y * 31.0)));
        vUv = vec2((info.x + fx) / ${COLS}.0, (row + uv.y) / ${ROWS}.0);
        vec3 p = seat; p.y += up * abs(sin((time * 1.5 + info.y * 7.0) * 3.14159)) * 0.22;
        vec2 d = normalize(cameraPosition.xz - seat.xz); vec3 right = vec3(d.y, 0.0, -d.x);
        p += right * position.x * info.z + vec3(0.0, position.y * info.z, 0.0);
        vD = lum * (0.75 + 0.35 * fract(info.y * 13.0)) * mix(0.55, 1.0, smoothstep(0.0, 0.28, uv.y)); // feet sit in the shade of the row in front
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
/** What the main board and LED ribbon say. `rows` are runs by inning, away first; null = not batted yet. */
export interface Board { rows: (number | null)[][]; text: string; big: boolean; ribbon: string }
export interface Stadium { group: THREE.Group; /** The crowd's portraits: ask for their programs early, draw them once those are ready. */ crowd: { compile(): void; draw(): void }; show(b: Board): void; /** What they say now, null before the first `show`. */ readonly board: Board | null; update(t: number, cheer: number, homeFans: boolean): void }
export interface StadiumAssets { model: GLTF; light: THREE.Texture; field: THREE.Texture; meta: { /** Of each deck, how high up in the picture the strips of its rows are, a riser and a tread each, and from where to where they go across. */ bowl: [number, number][][]; span: [number, number][] } }

export async function loadStadium(gltf: GLTFLoader, file: string, progress?: (e: ProgressEvent) => void): Promise<StadiumAssets> {
  const tl = new THREE.TextureLoader();
  const map = async (f: string) => { const t = await tl.loadAsync(`models/${f}.webp`); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.channel = 1; return t; };
  const [model, light, field, meta] = await Promise.all([gltf.loadAsync(file, progress), map('light'), map('fieldlight'), fetch('models/stadium.json').then((r) => r.json())]);
  light.anisotropy = 4; return { model, light, field, meta };
}

/** Read the baked light at each seat so the crowd sits in the same light as the building. */
function lightReader({ light, meta }: StadiumAssets) {
  const img = light.image as HTMLImageElement, cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
  const g = cv.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, cv.width, cv.height).data;
  return (s: SeatSpot) => {
    const [u0, u1] = meta.span[s.tier], u = u0 + (u1 - u0) * share(TIERS[s.tier], s.a), [v0, v1] = meta.bowl[s.tier][2 * s.row + 1];
    const x = Math.min(cv.width - 1, Math.floor(u * cv.width)), y = Math.floor((1 - (v0 + v1) / 2) * cv.height);
    return Math.pow(d[(y * cv.width + x) * 4] / 255, 2.2) * 2;
  };
}

/** A seat for the light version: a back and a pan. */
function flatSeat() {
  const g = new THREE.BufferGeometry(), w = 0.22; g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0.42, -0.2, w, 0.42, -0.2, w, 0.84, -0.26, -w, 0.84, -0.26, -w, 0.42, 0.2, w, 0.42, 0.2, w, 0.42, -0.2, -w, 0.42, -0.2], 3)); g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]); g.computeVertexNormals(); return g;
}

/** How far it is from home, painted on the fence in feet: beside both poles and in centre field, halfway up. */
function distances() {
  const h = SIGN.high * 1.4, w = SIGN.high * 2.8, pos: number[] = [], uv: number[] = [], index: number[] = [], far = [FENCE.line, FENCE.centre];
  const map = canvasTex(256, 256, (g) => { g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 125px ${FONT}`; g.fillStyle = '#d99a2b'; far.forEach((m, i) => g.fillText(String(inFeet(m)), 128, 70 + i * 128, 226)); });
  for (const [side, i] of [[-1, 0], [0, 1], [1, 0]]) {
    const f = frame((side * Math.PI) / 4), rx = -f.nz, rz = f.nx, x = f.x - side * SIGN.off * rx - f.nx * 0.04, z = f.z - side * SIGN.off * rz - f.nz * 0.04, n = pos.length / 3; // r: to the right, seen from the field
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { pos.push(x + rx * (u - 0.5) * w, WALL.fence / 2 + (v - 0.5) * h, z + rz * (u - 0.5) * w); uv.push(u, (1 - i + v) / 2); }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
}

export function buildStadium(renderer: THREE.WebGLRenderer, gltf: GLTF, assets: StadiumAssets, teams: { away: string; home: string; kits: { home: Team; away: Team } }, hq: boolean): Stadium {
  const G = new THREE.Group(); G.add(assets.model.scene);
  const tile = (t: THREE.Texture, w: number, h: number) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.repeat.set(1 / w, 1 / h); t.offset.y = 1 - 1 / h; return t; };
  const lit = (color: string, map: THREE.Texture | null = null) => new THREE.MeshBasicMaterial({ color, map, lightMap: assets.light, lightMapIntensity: 2 * LEVEL * Math.PI, side: THREE.DoubleSide });

  // --- drawn textures
  const speck = canvasTex(512, 512, (g) => { g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, 512, 512); const r = dice(3); for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '60,60,60'},${r() * 0.12})`; g.fillRect(r() * 512, r() * 512, 1 + r() * 3, 1 + r() * 3); } for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(40,40,46,${0.03 + r() * 0.05})`; g.beginPath(); g.ellipse(r() * 512, r() * 512, 20 + r() * 70, 8 + r() * 30, r() * 3, 0, 7); g.fill(); } });
  const padding = tile(canvasTex(512, 512, (g) => { // 4.8 m of the wall round the field: brown pads with a seam between them
    g.fillStyle = '#6e6365'; g.fillRect(0, 0, 512, 512); const r = dice(7); for (let i = 0; i < 7000; i++) { g.fillStyle = `rgba(${r() > 0.5 ? '255,250,245' : '20,16,14'},${r() * 0.04})`; g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1 + r() * 2); }
    for (const x of [0, 256]) { const sh = g.createLinearGradient(x, 0, x + 256, 0); sh.addColorStop(0, 'rgba(0,0,0,.3)'); sh.addColorStop(0.02, 'rgba(255,255,255,.05)'); sh.addColorStop(0.1, 'rgba(255,255,255,0)'); sh.addColorStop(0.97, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.25)'); g.fillStyle = sh; g.fillRect(x, 0, 256, 512); }
  }), 4.8, 4.8);
  const seams = tile(canvasTex(512, 64, (g) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 512, 64); g.fillStyle = '#5a5852'; g.fillRect(0, 0, 5, 64); }), POSTS.every, POSTS.every); // the joints of the grey wall stand as far apart as the posts below it
  const glass = canvasTex(1024, 128, (g) => { // 12 m of club-level windows
    g.fillStyle = '#0b1118'; g.fillRect(0, 0, 1024, 128); const r = dice(9);
    for (let i = 0; i < 4; i++) { const on = r() > 0.25, sh = g.createLinearGradient(0, 0, 0, 128); sh.addColorStop(0, on ? '#ffdca0' : '#2a3a4c'); sh.addColorStop(1, on ? '#7a5a34' : '#131c26'); g.fillStyle = sh; g.fillRect(i * 256 + 6, 8, 244, 114); g.fillStyle = 'rgba(20,16,14,.8)'; if (on) for (let j = 0; j < 7; j++) { const x = i * 256 + 24 + r() * 210, h = 34 + r() * 22; g.beginPath(); g.arc(x, 122 - h, 7, 0, 7); g.fill(); g.beginPath(); g.roundRect(x - 11, 128 - h, 22, h, 8); g.fill(); } g.fillStyle = 'rgba(190,215,240,.10)'; g.beginPath(); g.moveTo(i * 256 + 40, 8); g.lineTo(i * 256 + 110, 8); g.lineTo(i * 256 + 50, 122); g.lineTo(i * 256 + 6, 122); g.fill(); }
    g.fillStyle = '#2b323d'; for (let i = 0; i <= 8; i++) g.fillRect(i * 128 - 2, 0, 4, 128);
  });
  const ribbon = (s: string, col: string, bg: string) => tile(canvasTex(2048, 96, (g) => { g.fillStyle = bg; g.fillRect(0, 0, 2048, 96); g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = col; fit(g, s, 66, 900); for (const x of [512, 1536]) g.fillText(s, x, 50); g.fillStyle = 'rgba(0,0,0,.18)'; for (let y = 0; y < 96; y += 3) g.fillRect(0, y, 2048, 1); }), 36, RIBBON.high);
  const ribbons = new Map<string, THREE.Texture>(), strip = (text: string, hot: boolean) => { const k = text + hot; if (!ribbons.has(k)) ribbons.set(k, hot ? ribbon(text, '#14213f', '#ffbe0a') : ribbon(text, '#ffd35a', '#0a1430')); return ribbons.get(k)!; };
  const netTex = canvasTex(64, 64, (g) => { g.clearRect(0, 0, 64, 64); g.strokeStyle = 'rgba(8,8,10,.9)'; g.lineWidth = 5; g.strokeRect(0, 0, 64, 64); }); netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping; netTex.repeat.set(14, 14);
  const cv = document.createElement('canvas'); cv.width = 1536; cv.height = 512; const bt = new THREE.CanvasTexture(cv); bt.colorSpace = THREE.SRGBColorSpace; bt.anisotropy = 8; bt.flipY = false;

  // --- materials by object name
  const led = new THREE.MeshBasicMaterial({ map: strip(`${teams.away} VS ${teams.home}`, false), side: THREE.DoubleSide }), concrete = tile(speck, 3, 3);
  const mats: Record<string, THREE.Material> = {
    Bowl: lit('#8f8d88', concrete), Floor: lit('#8f8d88', concrete), Ledge: lit('#8f8d88', concrete), Kerb: lit('#a5a196', concrete), Front: lit('#a5a196', concrete), CapOF: lit('#e2a010'), CapFoul: lit('#a39d92'), Soffit: lit('#3b3c3f'), Rim: lit('#1d2127'),
    HallLow: lit('#9a948a'), Hall: lit('#a9a69b'), HallBand: lit('#cfccc0'), HallTop: lit('#706d67', seams), Tower: lit('#aea99c'), ClubWallRooms: lit('#6f6a62'),
    Wall: lit('#ffffff', padding),
    Glass: new THREE.MeshBasicMaterial({ map: tile(glass, 12, 2.2), side: THREE.DoubleSide, color: '#c8c8c8' }), LED: led,
    Props: new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(LEVEL, LEVEL, LEVEL), side: THREE.DoubleSide }),
    Lamps: new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6, 6.2) }), Spots: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 1.05, 0.95), side: THREE.DoubleSide }), Screen: new THREE.MeshBasicMaterial({ map: bt, color: new THREE.Color(1.15, 1.15, 1.15) }),
    Net: new THREE.MeshBasicMaterial({ map: netTex, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }),
  };
  const kinds = Object.keys(mats).sort((x, y) => y.length - x.length), kindOf = (o: THREE.Object3D | null) => kinds.find((k) => o?.name.startsWith(k)); // the longest that fits: HallBand is more than Hall
  assets.model.scene.traverse((o) => { const m = o as THREE.Mesh, kind = m.isMesh && (kindOf(o) ?? kindOf(o.parent)); if (kind) m.material = mats[kind]; });

  // --- people and seats
  const rnd = dice(5), empty = hq ? 0.07 : 0.45; // the share of seats nobody sits in
  const SHELLS = ['#dcdcd8', '#8d8f92', '#232427'], shades = dice(17), shell = () => { const k = shades(); return SHELLS[k < 0.72 ? 0 : k < 0.82 ? 1 : 2]; }; // the chairs of the dome: most of them white, some black, a few grey, in no order
  const spots = ((lum) => seating().map((s) => ({ s, lum: lum(s), r: rnd(), shell: s.dark ? '#1b1c1f' : shell() })))(lightReader(assets)) /* a scope of its own: the reader holds the whole picture, and what is returned below would keep that */, nobody = (x: { s: SeatSpot; r: number }) => x.s.dark || x.r <= empty, taken = spots.filter((x) => !nobody(x));
  const atlas = crowdAtlas(renderer, gltf, hq ? 192 : 96, fansOf(teams.kits.home, teams.kits.away)), crowd = buildCrowd(atlas.texture, taken); G.add(crowd);
  const seen = spots.filter((x) => nobody(x) || (hq && INFRONT.has(x.s.tier) && x.s.row < 5));
  const root = assets.model.scene.getObjectByName('Seat');
  if (root) {
    root.removeFromParent(); root.updateMatrixWorld(true);
    root.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return; const dark = (m.material as THREE.Material).name === 'dark'; if (!hq && dark) return;
      const im = new THREE.InstancedMesh(hq ? m.geometry : flatSeat(), new THREE.MeshLambertMaterial({ side: hq ? THREE.FrontSide : THREE.DoubleSide }), seen.length), M = new THREE.Matrix4(), c = new THREE.Color(), side = new THREE.Vector3();
      seen.forEach(({ s, lum: l, shell }, i) => { const f = Math.atan2(-s.p.x, MOUND_Z - s.p.z); M.makeRotationY(f).setPosition(s.p.x, s.p.y, s.p.z); if (hq) M.multiply(m.matrixWorld); if (s.dark) M.scale(side.set(1.06, 1, 1)); /* no light between the black ones */ im.setMatrixAt(i, M); im.setColorAt(i, c.set(dark ? '#1d232c' : shell).multiplyScalar(Math.min(1.1, l * 1.05))); });
      im.frustumCulled = false; G.add(im);
    });
  }

  const drawBoard = (b: Board) => {
    const g = cv.getContext('2d')!; g.fillStyle = '#070b14'; g.fillRect(0, 0, 1536, 512); g.textBaseline = 'middle';
    const n = Math.max(9, b.rows[0].length, b.rows[1].length), x0 = 330, cw = (1536 - x0 - 150) / n;
    g.font = `600 40px ${FONT}`; g.textAlign = 'center'; g.fillStyle = '#8fa0bd';
    for (let i = 0; i < n; i++) g.fillText(String(i + 1), x0 + cw * (i + 0.5), 56); g.fillText('R', 1450, 56);
    [teams.away, teams.home].forEach((name, r) => {
      const y = 150 + r * 104, kit = r ? teams.kits.home : teams.kits.away, c = new THREE.Color(kit.jersey), hex = (k: number, l: number) => '#' + c.clone().multiplyScalar(k).lerp(new THREE.Color('#ffffff'), l).getHexString(); g.fillStyle = hex(0.05, 0); g.fillRect(0, y - 46, 1536, 92);
      g.textAlign = 'left'; fit(g, name, 56, x0 - 26); /* clear of the first inning */ g.fillStyle = hex(1, 0.22); g.fillText(name, 26, y);
      g.textAlign = 'center'; g.font = `800 56px ${FONT}`; g.fillStyle = '#f4f1ea'; let sum = 0; b.rows[r].forEach((v, i) => { sum += v ?? 0; g.fillText(v === null ? '' : String(v), x0 + cw * (i + 0.5), y); });
      g.font = `900 64px ${FONT}`; g.fillStyle = '#ffc52e'; g.fillText(String(sum), 1450, y);
    });
    g.textAlign = 'left'; fit(g, b.text, b.big ? 104 : 72, 1440); g.fillStyle = b.big ? '#ffc52e' : '#f4f1ea'; g.fillText(b.text, 40, 410); bt.needsUpdate = true;
  };
  G.add(distances());
  let state = '';
  return {
    group: G, crowd: atlas,
    show(b) { const k = JSON.stringify(b); if (k === state) return; state = k; drawBoard(b); led.map = strip(b.ribbon, b.big); },
    get board() { return state ? (JSON.parse(state) as Board) : null; },
    update(t, cheer, homeFans) { const u = (crowd.material as THREE.ShaderMaterial).uniforms; u.time.value = t; u.cheer.value = cheer; u.side.value = homeFans ? 1 : 0; led.map!.offset.x = t * 0.03; },
  };
}
