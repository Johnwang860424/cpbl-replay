import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildField } from './field';
import { buildStadium, loadStadium } from './stadium';
import { BASES } from './diamond.ts';
import { HITS, isHit, lineScore, type Game, type PA } from './plan.ts';
import { Play, PITCH, Squad, ss } from './play';
import type { Team } from './player';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const q = new URLSearchParams(location.search);
const hq = q.has('q') ? q.get('q') !== 'low' : !matchMedia('(pointer: coarse)').matches;
const TEAMS: Record<string, Team> = {
  crew: { name: '  ', jersey: '#1d2128', trim: '#0e1014', ink: '#1d2128', pants: '#5d6269', cap: '#0e1014' },
  中信兄弟: { name: '兄弟', jersey: '#f3b200', trim: '#14213f', ink: '#14213f', pants: '#d3d0c6', cap: '#14213f' },
  味全龍: { name: '味全', jersey: '#b3141f', trim: '#1a1d24', ink: '#ffffff', pants: '#a9adb2', cap: '#9c0f19' },
};

const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: !hq, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, hq ? 2 : 1.5));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene(); scene.background = new THREE.Color('#0a0e16'); scene.fog = new THREE.Fog('#141b29', 130, 330);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.3;
scene.add(new THREE.HemisphereLight('#dfe9ff', '#39452c', 0.38));
const key = new THREE.DirectionalLight('#fff4e2', 2.9); key.castShadow = true; key.shadow.mapSize.setScalar(hq ? 4096 : 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012; key.shadow.radius = 2.5;
scene.add(key, key.target);
for (const [x, z, i] of [[70, -20, 0.35], [-60, 40, 0.3], [0, -130, 0.55]]) { const l = new THREE.DirectionalLight('#e8f0ff', i); l.position.set(x, 55, z); scene.add(l); }
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 600);
const orbit = new OrbitControls(camera, renderer.domElement); orbit.enableDamping = true; orbit.maxPolarAngle = 1.53; orbit.maxDistance = 90; orbit.enabled = true;
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera)); const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.6, 1.6); composer.addPass(bloom); composer.addPass(new OutputPass());
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

const FIELD: Record<string, string> = { '7': '左外野', '8': '中外野', '9': '右外野', '78': '左中外野', '89': '右中外野', '3': '一壘方向', '4': '二壘方向', '5': '三壘方向', '6': '游擊方向', '34': '一、二壘間', '56': '三遊間', '1': '投手前', '13': '投手前', '15': '投手前', '2': '本壘前', '23': '本壘前', '25': '本壘前' };
const where = (pa: PA) => FIELD[/^\d+/.exec(pa.loc ?? '')?.[0] ?? ''] ?? '', how = (pa: PA) => ({ G: '滾地', L: '平飛', F: '高飛', P: '小飛' })[pa.traj ?? ''] ?? '';
type Cam = 'auto' | 'tv' | 'catcher' | 'side' | 'free';
const CAMS: [Cam, string][] = [['auto', '導播'], ['tv', '中外野'], ['catcher', '捕手後方'], ['side', '打擊區'], ['free', '自由']];

async function main() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [game, gltf, dome, mask] = await Promise.all([
    fetch(`games/${(q.get('game') ?? 'CPBL-2026-TaiwanSeries-G4').replace(/[^\w-]/g, '')}.json`).then((r) => r.json() as Promise<Game>),
    loader.loadAsync('models/player.glb', (e) => { if (e.total) $('bar').style.width = `${(e.loaded / e.total) * 100}%`; }),
    loadStadium(loader),
    new THREE.TextureLoader().loadAsync('models/facemask.webp'),
    document.fonts.ready,
  ]);
  mask.flipY = false; mask.anisotropy = 4; gltf.userData.mask = mask;
  const team = (n: string) => TEAMS[n] ?? { name: n.slice(0, 2), jersey: '#3f6fb0', trim: '#14213f', ink: '#ffffff', pants: '#d3d0c6', cap: '#14213f' };
  const stadium = buildStadium(renderer, gltf, dome, { away: game.away, home: game.home, kits: { home: team(game.home), away: team(game.away) } }, hq);
  scene.add(buildField(hq, dome.field), stadium.group);
  // reflections come from the dome itself, seen from the plate
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(scene, 0, 0.5, 400, { position: new THREE.Vector3(0, 1.4, -2) }).texture; scene.environmentIntensity = 0.85;
  const cast = new THREE.Group(); scene.add(cast); const squad = new Squad(gltf, cast, hq), hits = game.pas.filter(isHit), title = /TaiwanSeries-G(\d+)/.exec(game.id);
  document.title = `${title ? `${game.date.slice(0, 4)} 台灣大賽第 ${title[1]} 戰` : `${game.season} ${game.away} VS ${game.home}`} 3D 重播`;
  let pa!: PA, play!: Play, LIVE = 0, TOTAL = 0;
  /** Screen time -> play time through the shot list. */
  const map = (T: number): [number, boolean] => { let u = T; for (const s of play.shots) { const d = (s.b - s.a) / s.rate; if (u <= d) return [s.a + u * s.rate, s.replay]; u -= d; } const e = play.shots[play.shots.length - 1]; return [e.b, e.replay]; };
  const load = (p: PA) => {
    if (play) play.dispose(); pa = p; play = new Play(squad, game, pa, { bat: team(pa.half ? game.home : game.away), field: team(pa.half ? game.away : game.home), crew: TEAMS.crew }, hq); scene.add(play.group);
    const len = (r: boolean) => play.shots.filter((s) => s.replay === r).reduce((n, s) => n + (s.b - s.a) / s.rate, 0); LIVE = len(false); TOTAL = LIVE + len(true); shot = ''; bugKey = '';
    const ev = play.pitchEv, side = pa.half, team_ = side ? game.home : game.away, we = side ? pa.homeWE : 1 - pa.homeWE, names = play.scorers.filter((n) => n !== pa.batter), runs = play.scores.length;
    $('pitch').innerHTML = `<div class="kph">${ev.kph ?? '–'}<small>km/h</small></div><div class="t">${PITCH[ev.type ?? '']?.[0] ?? ''}</div><div class="m">投手 ${pa.pitcher}<br>打者 ${pa.batter}</div>`;
    $('call').innerHTML = `<h1>${pa.batter} ${play.walkoff ? '再見' : ''}${play.walkoff && pa.result === '1B' ? '安打' : HITS[pa.result]}</h1><p>${where(pa)}${how(pa)}${pa.result === 'HR' ? '，' + (runs > 1 ? `${runs} 分砲` : '陽春砲') : names.length ? `，${names.join('、')} 回本壘得分` : ''}<br>${team_}勝率 <b>${(we * 100).toFixed(1)}%</b> → <b>${THREE.MathUtils.clamp((we + pa.wpa) * 100, 0, 100).toFixed(1).replace(/\.0$/, '')}%</b></p>`;
    $<HTMLSelectElement>('hits').value = String(pa.i);
    Object.assign(window, { __dbg: { play, scene, camera, renderer, LIVE, TOTAL, game, load } });
    };

  let T = Number(q.get('t') ?? 0), playing = !q.has('t'), cam: Cam = (q.get('cam') as Cam) ?? 'auto';
  const passed = (t: number, replay: boolean) => (replay ? 0 : play.scores.filter((x) => t > x).length);
  const drawBug = (n: number, on: number) => {
    const s = [...pa.score0]; s[pa.half] += n; const ev = play.pitchEv, before = pa.events.filter((e) => e.t === 'PITCH').slice(-2, -1)[0];
    const d = (x: number, y: number, f: boolean) => `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" transform="rotate(45 ${x} ${y})" fill="${f ? '#f5b700' : 'none'}" stroke="#f5b700" stroke-width="1.5"/>`;
    $('bug').innerHTML = `<div class="teams"><div class="team" style="--t:${team(game.away).jersey}">${game.away}<b>${s[0]}</b></div><div class="team" style="--t:${team(game.home).jersey}">${game.home}<b>${s[1]}</b></div></div><div class="state"><span>${pa.inn} 局${pa.half ? '下' : '上'}</span><svg class="bases" viewBox="0 0 44 32">${d(33, 21, !!(on & 1))}${d(22, 10, !!(on & 2))}${d(11, 21, !!(on & 4))}</svg><span class="count">${ev === before ? 0 : before?.b ?? 0}–${before?.s ?? 0}</span><span class="outs" aria-label="${pa.outs0} 出局">${[0, 1].map((i) => `<i class="${i < pa.outs0 ? 'on' : ''}"></i>`).join('')}</span></div>`;
    const rows = lineScore(game, pa.i, false), now = rows[pa.half], done = play.walkoff && n > 0; now[pa.inn - 1] = (now[pa.inn - 1] ?? 0) + n; if (!done && pa.half === 1 && !now[pa.inn - 1] && !n && pa.inn > 9) now[pa.inn - 1] = null;
    const num = (pa.half ? game.numbers.home : game.numbers.away)[pa.batter] ?? '', label = title ? `台灣大賽 第 ${title[1]} 戰` : game.season;
    stadium.show({ rows, big: n > 0, text: done ? `再見安打！ ${pa.batter}` : n ? `${pa.batter} ${n} 分打點！` : `打者　${num}　${pa.batter}`, ribbon: done ? `再見安打！　${pa.batter}　${game.home} 勝利` : n ? `得分！　${pa.batter}　${pa.half ? game.home : game.away}` : `${label}　${game.away} VS ${game.home}` });
  };
  let bugKey = '', shot = '';

  const camsEl = $('cams');
  const setCam = (c: Cam) => { cam = c; camsEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.c === c))); };
  for (const [c, label] of CAMS) { const b = document.createElement('button'); b.textContent = label; b.dataset.c = c; b.onclick = () => setCam(c); camsEl.append(b); }
  setCam(cam);
  orbit.addEventListener('start', () => { if (cam !== 'free') setCam('free'); });
  const playBtn = $('play'), seek = $<HTMLInputElement>('seek');
  const setPlaying = (p: boolean) => { playing = p; playBtn.textContent = p ? '❚❚' : '▶'; };
  const toggle = () => { if (T >= TOTAL) T = 0; setPlaying(!playing); };
  playBtn.onclick = toggle; seek.oninput = () => { T = Number(seek.value) * TOTAL; setPlaying(false); };
  addEventListener('keydown', (e) => { if (e.code === 'Space' && e.target !== playBtn) { e.preventDefault(); toggle(); } });
  setPlaying(playing);

  const look = new THREE.Vector3(), pos = new THREE.Vector3(), bp = new THREE.Vector3(), rp = new THREE.Vector3(); const smooth = new THREE.Vector3();
  const pick = $<HTMLSelectElement>('hits'); pick.innerHTML = hits.map((p) => `<option value="${p.i}">${p.inn}${p.half ? '下' : '上'} ${p.batter} ${HITS[p.result]}</option>`).join('');
  pick.onchange = () => { load(hits.find((p) => p.i === Number(pick.value))!); T = 0; history.replaceState(null, '', `?${new URLSearchParams({ ...Object.fromEntries(q), pa: pick.value })}`); setPlaying(true); pick.blur(); };
  load(hits.find((p) => p.i === Number(q.get('pa') ?? -1)) ?? hits[hits.length - 1]);
  const portrait = () => Math.max(1, 1.25 / camera.aspect);
  function direct(t: number, replay: boolean, dt: number) {
    play.ballPos(t, bp); let fov = 30, name = '', follow = 0;
    const seen = play.ball.homer ? play.tLand + 0.9 : Math.max(play.tContact + 1.6, play.tReach - 0.15), star = play.star(t);
    const mode = cam === 'auto' ? (replay ? 'side' : t < play.tContact + 0.28 ? 'tv' : t < seen ? 'fly' : star.to === 4 ? 'home' : 'base') : cam;
    const dbg = (window as unknown as { __cam?: number[] }).__cam;
    if (import.meta.env.DEV && dbg) { camera.position.fromArray(dbg); camera.fov = dbg[6]; camera.updateProjectionMatrix(); camera.lookAt(dbg[3], dbg[4], dbg[5]); orbit.target.set(dbg[3], dbg[4], dbg[5]); return; }
    if (mode === 'free') { orbit.enabled = true; orbit.update(); return; }
    if (mode === 'tv') { const k = ss(0, play.tRelease, t); pos.set(7.6, 5.4, -66 + 2 * k); look.set(-0.15, 1.12, -4); fov = 7.6 - 0.7 * k; name = 'tv'; if (cam === 'tv' && t > play.tContact + 0.3) fov = 24; }
    else if (mode === 'fly') {
      const k = ss(play.tContact, seen, t), far = play.ball.pick.length(), sx = play.ball.pick.x > 6 ? -1 : 1, z = Math.min(1, far / 70);
      pos.set((4 - 5 * k) * sx, 5.5 + (play.ball.homer ? 3 : 5) * k, 11 - 16 * k * z); look.copy(bp).setY(bp.y * (play.ball.homer ? 0.55 : 0.6) + 0.6); fov = play.ball.homer ? 50 - 22 * ss(0.45, 1, k) : 40 - 20 * k * z; name = 'fly'; follow = 9;
    }
    else if (mode === 'home') { star.p.bonePos('Hips', rp); pos.set(9.6, 2.1, 6.4); look.copy(rp).setY(0.95); fov = THREE.MathUtils.clamp(2 * Math.atan(1.8 / rp.distanceTo(pos)) * 57.3, 8, 34); name = 'home'; follow = 12; }
    else if (mode === 'base') { // beyond the bag he is heading for, so he runs into the lens
      const b = BASES[star.to % 4], d = b.clone().sub(BASES[star.to - 1]).normalize(); star.p.bonePos('Hips', rp);
      pos.copy(b).addScaledVector(d, 9).add(rp.clone().set(-d.z, 0, d.x).multiplyScalar(3.2)).setY(2.2); look.copy(rp).setY(0.95); fov = THREE.MathUtils.clamp(2 * Math.atan(1.9 / rp.distanceTo(pos)) * 57.3, 9, 36); name = 'base' + star.to; follow = 12;
    }
    else if (mode === 'catcher') { pos.set(0.55, 2.15, 6.6); look.set(0, 1.25, -12); fov = 34; name = 'catcher'; if (t > play.tContact) { look.lerp(bp, ss(play.tContact, play.tContact + 0.6, t)); } }
    else { const k = replay ? ss(play.tRelease, play.tContact + 0.6, t) : 0.5; const sx = pa.bh === 'L' ? -1 : 1; pos.set((4.9 - k * 0.5) * sx, 1.25, -3.1 + k * 0.7); look.set(-0.25 * sx, 1.08, -0.4); fov = 29; name = 'side'; }
    if (name !== shot || !follow || dt === 0) smooth.copy(look); else smooth.lerp(look, 1 - Math.exp(-follow * dt)); shot = name;
    camera.position.copy(pos); camera.fov = Math.min(75, fov * portrait()); camera.updateProjectionMatrix(); camera.lookAt(smooth); orbit.target.copy(smooth);
  }

  function frame(dt: number) {
    if (playing) { T += dt; if (T >= TOTAL) { T = TOTAL; setPlaying(false); } }
    const [t, replay] = map(T);
    play.update(t, camera); direct(t, replay, playing ? dt : 0); play.update(t, camera);
    play.setTags(shot.startsWith('base') || shot === 'home' ? 'run' : shot); if (replay || shot === 'side') play.hideTags();
    const n = passed(t, replay), big = 0.3 + Math.min(0.7, Math.abs(pa.wpa) * 2.4), lastRun = play.scores[play.scores.length - 1];
    stadium.update(replay ? T : t, replay ? 0 : big * (0.6 * ss(play.tContact, play.tContact + 0.7, t) + (lastRun ? 0.4 * ss(lastRun - 0.6, lastRun + 0.2, t) : 0)) * (play.walkoff || lastRun ? 1 : 1 - ss(play.tReach + 1, play.tReach + 3, t)), pa.half === 1);
    const f = orbit.target; const near = shot === 'side'; const s = near ? 4.5 : shot === 'tv' ? 13 : 26;
    const c = key.shadow.camera; if (c.right !== s) { c.left = c.bottom = -s; c.right = c.top = s; c.near = 1; c.far = 160; c.updateProjectionMatrix(); }
    const fx = shot === 'tv' ? 0 : f.x, fz = shot === 'tv' ? -9 : f.z; key.target.position.set(fx, 0, fz); key.position.set(fx + 22, 62, fz + 26);
    seek.value = String(T / TOTAL);
    const told = lastRun ? play.scores[play.scores.length - 1] - 0.2 : Math.max(play.tReach, play.tContact + 2);
    $('pitch').classList.toggle('on', t > play.tRelease + 0.15 && (replay || t < told - 0.6)); $('call').classList.toggle('on', !replay && t > told); $('replayTag').classList.toggle('on', replay);
    const on = replay || t < play.tContact + 1.5 ? pa.bases0 : pa.bases1, k = `${n}|${on}`; if (k !== bugKey) { bugKey = k; drawBug(n, on); }
    if (hq) composer.render(); else renderer.render(scene, camera);
  }
  // Visit every shot once behind the loading screen so nothing compiles or uploads mid-play.
  { const T0 = T, was = playing; playing = false; $('loadText').textContent = '準備畫面中…'; await new Promise((r) => setTimeout(r, 30));
    const culled: THREE.Object3D[] = []; scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
    for (const x of [0.2, play.tContact - 0.1, play.tContact + 0.6, play.tContact + 1.4, LIVE * 0.45, LIVE * 0.6, LIVE * 0.75, LIVE - 0.3, LIVE + 1, LIVE + 4]) { T = x; frame(0); }
    culled.forEach((o) => { o.frustumCulled = true; });
    renderer.getContext().finish(); // wait for the uploads
    T = T0; playing = was; }
  // The GPU does one long tidy-up a couple of seconds after the first frames; sit it out behind the loading screen.
  const autoplay = playing; setPlaying(false);
  let last = performance.now();
  renderer.setAnimationLoop((now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; frame(dt); });
  await new Promise<void>((done) => { const t0 = performance.now(); let p = t0; const f = () => { const n = performance.now(); if (n - t0 > 2600 || (n - p > 200 && n - t0 > 700)) done(); else { p = n; requestAnimationFrame(f); } }; requestAnimationFrame(f); });
  $('load').classList.add('off');
  setPlaying(autoplay);
}
main().catch((e) => { console.error(e); $('loadText').textContent = '載入失敗，請重新整理頁面。'; });
