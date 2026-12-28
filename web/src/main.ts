import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadGlow } from './glow';
import { buildField, paintField } from './field';
import { buildStadium, loadStadium } from './stadium';
import { BASES } from './diamond.ts';
import { Director } from './director';
import { AtBat } from './atbat';
import { Panels } from './panels';
import { labelOf, playable, type Game, type PA } from './plan.ts';
import { Timeline } from './timeline';
import { TAKEN } from './flight';
import { Squad, type Stage } from './stage';
import { CREW, lineOf, team } from './teams';

const mark = (n: string) => performance.mark(`load:${n}`); mark('script');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const q = new URLSearchParams(location.search);
const hq = (window as unknown as { HIGH: boolean }).HIGH; // decided in index.html, before anything downloads
/** Browser storage that may be blocked: reading gives null, writing says whether it worked. */
const recall = (s: 'localStorage' | 'sessionStorage', k: string) => { try { return window[s].getItem(k); } catch { return null; } };
const keep = (s: 'localStorage' | 'sessionStorage', k: string, v: string) => { try { window[s].setItem(k, v); return window[s].getItem(k) === v; } catch { return false; } };
/** Where to pick up after changing quality, which takes a reload. */
interface Resume { pa: number; mode: string; T: number; playing: boolean; why?: string }
const resume = ((): Resume | null => { try { const r = JSON.parse(location.hash.startsWith('#resume=') ? decodeURIComponent(location.hash.slice(8)) : recall('sessionStorage', 'resume') ?? 'null'); return r && Number.isFinite(r.pa) && Number.isFinite(r.T) ? r : null; } catch { return null; } })(); if (location.hash.startsWith('#resume=')) history.replaceState(null, '', location.pathname + location.search); try { sessionStorage.removeItem('resume'); } catch { /* blocked */ }

const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: !hq, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, hq ? 2 : 1.5));
renderer.debug.checkShaderErrors = import.meta.env.DEV; // asking makes the page wait for each program in turn
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene(); scene.background = new THREE.Color('#0a0e16'); scene.fog = new THREE.Fog('#141b29', 130, 330);
scene.add(new THREE.HemisphereLight('#dfe9ff', '#39452c', 0.38));
const director = new Director(hq), { camera, sun } = director;
scene.add(sun, sun.target);
for (const [x, z, i] of hq ? [[70, -20, 0.35], [-60, 40, 0.3], [0, -130, 0.55]] : [[10, -110, 0.85]]) { const l = new THREE.DirectionalLight('#e8f0ff', i); l.position.set(x, 55, z); scene.add(l); }
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera)); const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.6, 1.6); composer.addPass(bloom); composer.addPass(new OutputPass());
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();


class NoGame extends Error {}
async function main() {
  // --- progress: files by the byte, then the programs the graphics card has to compile
  const bar = (k: number) => { $('bar').style.width = `${Math.round(k * 100)}%`; }, sizes: Record<string, [number, number]> = { player: [0, hq ? 5.26e6 : 2.80e6], stadium: [0, hq ? 3.54e6 : 3.22e6] };
  const got = (k: string) => (e: ProgressEvent) => { beat(); sizes[k] = [e.loaded, e.lengthComputable ? e.total : Math.max(sizes[k][1], e.loaded)]; const v = Object.values(sizes); bar(0.6 * v.reduce((a, x) => a + x[0], 0) / v.reduce((a, x) => a + x[1], 0)); };
  /** Something arrived: index.html says so when nothing has for a while. */
  const beat = (over = false) => { (window as unknown as { __beat(over: boolean): void }).__beat(over); };
  const breathe = () => new Promise((f) => setTimeout(f)); // let the page paint
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [game, gltf, dome, mask, glow] = await Promise.all([
    fetch(`games/${(q.get('game') ?? 'CPBL-2026-TaiwanSeries-G4').replace(/[^\w-]/g, '')}.json`).then((r) => { if (!r.ok || !/json/.test(r.headers.get('content-type') ?? '')) throw new NoGame(); return r.json() as Promise<Game>; }),
    loader.loadAsync(`models/player${hq ? '' : '-lite'}.glb`, got('player')),
    loadStadium(loader, `models/stadium${hq ? '' : '-lite'}.glb`, got('stadium')),
    new THREE.TextureLoader().loadAsync('models/facemask.webp'),
    loadGlow(),
    document.fonts.ready,
  ]);
  beat(true); $('loadText').textContent = '搭建球場中…'; bar(0.62); await breathe();
  mark('files'); mask.flipY = false; mask.anisotropy = 4; gltf.userData.mask = mask;
  // reflections come from the dome itself, seen from the plate (tools/envmap.js)
  scene.environment = glow; scene.environmentIntensity = 0.85; mark('environment');
  /** Ask for every program the scene needs without waiting for any: the driver compiles them side by side. */
  const compile = () => { renderer.setRenderTarget(hq ? composer.readBuffer : null); renderer.compile(scene, camera); renderer.setRenderTarget(null); };
  const stadium = buildStadium(renderer, gltf, dome, { away: game.away, home: game.home, kits: { home: team(game.home), away: team(game.away) } }, hq);
  stadium.crowd.compile(); mark('stadium'); await breathe(); scene.add(buildField(hq, dome.field), stadium.group); mark('field');
  const cast = new THREE.Group(); scene.add(cast); const squad = new Squad(gltf, cast, hq), shown = game.pas.filter(playable);
  const reel = game.key.map((i) => shown.find((p) => p.i === i)).filter((p): p is PA => !!p), panels = new Panels(game, reel, shown, (b) => stadium.show(b));
  let pa!: PA, ab!: AtBat, scene_!: Stage, LIVE = 0, TOTAL = 0;
  const load = (p: PA) => {
    ab?.dispose(); pa = p; squad.begin(); ab = new AtBat(squad, game, pa, { bat: team(pa.half ? game.home : game.away), field: team(pa.half ? game.away : game.home), crew: CREW }, hq); squad.trim(); ab.scenes.forEach((x, i) => { cast.add(x.group); x.group.visible = !i; });
    scene_ = ab.scenes[0]; LIVE = ab.live; TOTAL = ab.total; director.cut();
    panels.load(ab);
    $<HTMLSelectElement>('hits').value = String(pa.i);
    Object.assign(window, { __dbg: { play: ab.last, ab, scene, camera, renderer, LIVE, TOTAL, game, load, get board() { return stadium.board; }, BASES, TAKEN } }); // for the scripts in tools/
  };

  let T = resume?.T ?? Number(q.get('t') ?? 0), playing = resume?.playing ?? !q.has('t');

  const playBtn = $('play'), seek = $<HTMLInputElement>('seek');
  const setPlaying = (p: boolean) => { playing = p; playBtn.textContent = p ? '❚❚' : '▶'; };
  // --- the reel: the game's key plate appearances in order, joined by a card that also hides the loading
  const COVER = 0.34;
  let mode: 'reel' | 'full' = (resume?.mode ?? q.get('mode')) === 'full' ? 'full' : 'reel';
  const list = () => (mode === 'full' ? shown : reel);
  /** In the full game only the key moments get their slow-motion replay. */
  const until = () => (mode === 'full' && !reel.includes(pa) ? LIVE : TOTAL);
  let card: { to: PA; len: number; t: number; loaded: boolean; warm: number[] } | null = null;
  const beside = (dir: 1 | -1, from: number) => (dir > 0 ? list().find((p) => p.i > from) : [...list()].reverse().find((p) => p.i < from));
  const here = () => card?.to ?? pa;
  const cue = () => { const l = list(), i = l.indexOf(here()); $('nth').textContent = i < 0 ? '' : `${i + 1} / ${l.length}`; $<HTMLButtonElement>('next').disabled = !beside(1, here().i); $<HTMLButtonElement>('prev').disabled = !beside(-1, here().i) && T < 1.5; };
  const address = () => { const u = new URLSearchParams(Object.fromEntries(q)); u.delete('t'); u.set('pa', String(pa.i)); if (mode === 'full') u.set('mode', 'full'); else u.delete('mode'); history.replaceState(null, '', `?${u}`); };
  /** Cut to a plate appearance behind its card. */
  const go = (p: PA, run = true) => { const quick = mode === 'full' && p.i === here().i + 1 && p.half === here().half && p.inn === here().inn; /* same half-inning: a short card */ curve.heading(p.i); panels.card(p, mode === 'full'); card = { to: p, len: quick ? 1.2 : 2.1, t: 0, loaded: false, warm: [] }; $<HTMLSelectElement>('hits').value = String(p.i); cue(); if (run) setPlaying(true); };
  /** Runs the card; false once the plate appearance may play. */
  const carding = (dt: number) => {
    if (!card) return false; card.t += dt;
    if (!card.loaded && card.t > COVER) { card.loaded = true; load(card.to); T = 0; address(); const w = ab.last.tContact; card.warm = [LIVE + 1, LIVE - 0.4, LIVE * 0.8, ...[w + 1.4, w + 0.6, w - 0.1].map((x) => ab.when(x)), 0.2].filter((x) => x >= 0); }
    else if (card.warm.length) { T = card.warm.pop()!; frame(0, true); T = 0; director.cut(); panels.forget(); } // everything it needs is on the graphics card before the lights go up
    if (card.loaded && !card.warm.length && card.t > card.len) { card = null; panels.uncover(); cue(); return false; }
    return true;
  };
  const step = (dir: 1 | -1) => { if (dir < 0 && !card && T > 3) { T = 0; setPlaying(true); return; } const p = beside(dir, here().i); if (p) go(p); else if (dir < 0) { T = 0; setPlaying(true); } };
  for (const [id, dir] of [['prev', -1], ['next', 1]] as const) $(id).onclick = (e) => { step(dir); if (e.detail) (e.currentTarget as HTMLElement).blur(); }; // after a click, Space should pause, not skip again
  const curve = new Timeline($('curve'), { game, keys: reel, home: lineOf(game.home, game), away: lineOf(game.away, game), label: labelOf, pick: (p) => { if (playable(p)) go(p); } });
  for (const [id, n] of [['weHome', game.home], ['weAway', game.away]]) { $(id).textContent = n; $(id).style.setProperty('--t', lineOf(n, game)); }
  const setMode = (m: typeof mode) => { mode = m; for (const b of $('mode').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.m === m)); };
  setMode(mode);
  for (const b of $('mode').querySelectorAll('button')) b.onclick = () => { // the full game starts from the top; the reel picks up at the next key moment
    if (b.dataset.m === mode) return; setMode(b.dataset.m as typeof mode); T = Math.min(T, until()); if (mode === 'full') go(shown[0]); else if (reel.includes(here())) { cue(); address(); } else go(beside(1, here().i) ?? reel[0]);
  };
  $('share').onclick = async () => { const u = new URL(location.href); u.searchParams.delete('t'); try { await navigator.clipboard.writeText(u.href); } catch { return panels.say('uncopied'); } $('share').textContent = '已複製'; setTimeout(() => ($('share').textContent = '複製連結'), 1800); };
  // --- quality: chosen by hand, or brought down when the machine cannot keep up
  const switchTo = (high: boolean, why?: string) => {
    const state = JSON.stringify({ pa: here().i, mode, T: card ? 0 : T, playing: playing || !!card, why } satisfies Resume), kept = keep('localStorage', 'quality', high ? 'high' : 'low') && keep('sessionStorage', 'resume', state);
    const u = new URL(location.href); u.searchParams.delete('t'); u.searchParams.set('pa', String(here().i)); if (kept) u.searchParams.delete('q'); else { u.searchParams.set('q', high ? 'high' : 'low'); u.hash = `resume=${encodeURIComponent(state)}`; } location.replace(u); // nothing can be stored: the address carries the choice
  };
  $('quality').textContent = hq ? '高畫質' : '輕量'; $('quality').title = hq ? '改用輕量版（較順、較省電）' : '改用高畫質'; $('quality').setAttribute('aria-label', `畫質：${hq ? '高畫質' : '輕量'}，按下切換`); $('quality').onclick = () => switchTo(!hq);
  const pace = { frames: 0, time: 0, slow: 0, scale: 1 };
  /** Watches real frame times while playing: three slow seconds in a row are no accident. */
  const watch = (ms: number) => {
    if (!playing || card || document.hidden || ms > 400) { pace.frames = pace.time = 0; if (ms > 400) pace.slow = 0; return; }
    pace.frames++; pace.time += ms; if (pace.time < 1000) return; const fps = (pace.frames * 1000) / pace.time; pace.frames = pace.time = 0;
    pace.slow = fps < (hq ? 24 : 28) ? pace.slow + 1 : 0; if (pace.slow < 3) return; pace.slow = 0;
    if (hq) switchTo(false, 'slow'); else if (pace.scale > 0.6) { pace.scale *= 0.82; renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * pace.scale); resize(); }
  };
  const toggle = () => { if (!card && T >= until()) { const l = list(); if (pa === l[l.length - 1]) return go(l[0]); T = 0; } setPlaying(!playing); };
  playBtn.onclick = toggle; seek.oninput = () => { if (card) return; T = Number(seek.value) * until(); setPlaying(false); cue(); };
  addEventListener('keydown', (e) => {
    const on = e.target as HTMLElement; if (e.code === 'Space' && on.tagName !== 'BUTTON') { e.preventDefault(); toggle(); }
    if (on.id === 'curve') return;
    if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && !/INPUT|SELECT/.test(on.tagName)) step(e.code === 'ArrowRight' ? 1 : -1);
  });
  setPlaying(playing);

  const pick = $<HTMLSelectElement>('hits');
  pick.onchange = () => { go(shown.find((p) => p.i === Number(pick.value))!); pick.blur(); };
  load(shown.find((p) => String(p.i) === String(resume?.pa ?? q.get('pa'))) ?? list()[0] ?? shown[0]); mark('cast'); cue();

  /** Behind a card or the loading screen, frames are drawn only to warm up: nothing may be read out from them. */
  const secret = () => !!card || !$('load').classList.contains('off');
  function frame(dt: number, hidden = false) {
    if (!hidden && card) { if (carding(playing ? dt : 0)) dt = 0; }
    if (playing && !card && !hidden) { const was = T; T += dt; if (T >= until()) { T = until(); const p = list().includes(pa) ? beside(1, pa.i) : undefined; if (p) go(p); else setPlaying(false); } if (was < 1.5 !== T < 1.5) cue(); }
    const { scene: play, t, replay } = ab.at(T); if (play !== scene_) { ab.scenes.forEach((x) => { x.group.visible = x === play; }); scene_ = play; director.change(); } play.group.visible = true;
    play.update(t, camera); director.film(play, t, replay, playing ? dt : 0); play.late(camera);
    director.names(play, replay);
    const last = play === ab.last, big = 0.3 + Math.min(0.7, Math.abs(pa.wpa) * 2.4);
    stadium.update(replay || !last ? T : t, replay ? 0 : Math.min(1, big * play.noise(t)), (pa.wpa >= 0) === (pa.half === 1));
    director.light();
    seek.value = String(Math.min(1, T / until())); if (!hidden) curve.move(card ? (card.loaded || card.to.i === pa.i ? card.to.i : pa.i + 0.999) : pa.i + Math.min(1, T / Math.max(LIVE, 0.1)) * 0.999);
    panels.update({ ab, play, t, replay, secret: secret() }); panels.menu(pa, here(), last && !card && (replay || t > play.told));
    if (hq) composer.render(); else renderer.render(scene, camera);
  }
  // --- the first card doubles as the rest of the loading screen
  const autoplay = playing, shownAt = performance.now(); playing = false;
  if (autoplay) { panels.card(pa, mode === 'full'); $('load').classList.add('mini'); }
  // --- wait for the programs, then draw each kind of shot once so nothing is left to upload mid-play
  $('loadText').textContent = '準備畫面中…'; compile(); renderer.getContext().flush(); mark('asked'); await breathe(); paintField(); mark('painted'); bar(0.75); await breathe();
  for (const t0 = performance.now(); performance.now() - t0 < 20000; ) { const all = renderer.info.programs ?? [], ok = all.filter((p) => (p as unknown as { isReady(): boolean }).isReady()).length; bar(0.75 + 0.05 * (ok / Math.max(1, all.length))); if (ok === all.length) break; await new Promise((f) => setTimeout(f, 15)); }
  mark('compiled'); stadium.crowd.draw(); mark('crowd');
  { const T0 = T, culled: THREE.Object3D[] = []; scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
    const w = ab.last.tContact; for (const x of [0.2, ...[w - 0.1, w + 0.6].map((q) => ab.when(q)), LIVE - 0.3, Math.min(TOTAL, LIVE + 1)]) { T = x; frame(0); bar(parseFloat($('bar').style.width) / 100 + 0.03); await breathe(); }
    culled.forEach((o) => { o.frustumCulled = true; }); T = T0; frame(0); }
  mark('visited'); bar(0.97);
  { const gl = renderer.getContext() as WebGL2RenderingContext, fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!; gl.flush(); // drawn is not done: the card may still be taking in textures
    for (const t0 = performance.now(); performance.now() - t0 < 8000 && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED; ) await new Promise((f) => setTimeout(f, 15)); gl.deleteSync(fence); }
  mark('settled'); bar(1);
  let last = performance.now();
  renderer.setAnimationLoop((now) => { const ms = now - last, dt = Math.min(0.05, ms / 1000); last = now; frame(dt); watch(ms); });
  if (autoplay) card = { to: pa, len: Math.max(0, (shownAt + 1500 - performance.now()) / 1000), t: 0, loaded: true, warm: [] }; // give it time to be read
  mark('ready'); $('load').classList.add('off');
  setPlaying(autoplay); if (resume?.why === 'slow') panels.say('slow');
}
main().catch((e) => { console.error(e); (window as unknown as { __beat(over: boolean): void }).__beat(true); $('load').classList.remove('mini'); $('loadText').textContent = e instanceof NoGame ? '找不到這場比賽，請檢查網址。' : '載入失敗，請重新整理頁面。'; });
