import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { bar, breathe, doing, failed, files, loaded, loading, mark, programs, settled, small, visit } from './loading';
import { AtBat } from './atbat';
import { Controls } from './controls';
import { BASES } from './diamond.ts';
import { Director } from './director';
import { buildField, paintField } from './field';
import { TAKEN } from './flight';
import { Panels } from './panels';
import { playable, type PA } from './plan.ts';
import { Playback } from './playback';
import { hq, Quality, resume } from './quality';
import { buildStadium } from './stadium';
import { Squad, type Stage } from './stage';
import { CREW, team } from './teams';

mark('script');
const q = new URLSearchParams(location.search);

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c')!, antialias: !hq, powerPreference: 'high-performance' });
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

async function main() {
  const { game, gltf, dome, glow } = await files(q.get('game'));
  // reflections come from the dome itself, seen from the plate (tools/envmap.js)
  scene.environment = glow; scene.environmentIntensity = 0.85; mark('environment');
  /** Ask for every program the scene needs without waiting for any: the driver compiles them side by side. */
  const compile = () => { renderer.setRenderTarget(hq ? composer.readBuffer : null); renderer.compile(scene, camera); renderer.setRenderTarget(null); };
  const stadium = buildStadium(renderer, gltf, dome, { away: game.away, home: game.home, kits: { home: team(game.home), away: team(game.away) } }, hq);
  stadium.crowd.compile(); mark('stadium'); await breathe(); scene.add(buildField(hq, dome.field), stadium.group); mark('field');
  const cast = new THREE.Group(); scene.add(cast); const squad = new Squad(gltf, cast, hq), shown = game.pas.filter(playable), reel = game.key.map((i) => shown.find((p) => p.i === i)).filter((p): p is PA => !!p);

  let ab: AtBat | null = null, on: Stage | null = null; // the plate appearance on the field, and the scene of it that is drawn
  const panels = new Panels(game, reel, shown, (b) => stadium.show(b)), playback = new Playback(reel, shown, {
    load(pa) {
      ab?.dispose(); squad.begin(); const next = (ab = new AtBat(squad, game, pa, { bat: team(pa.half ? game.home : game.away), field: team(pa.half ? game.away : game.home), crew: CREW }, hq)); squad.trim(); next.scenes.forEach((x, i) => { cast.add(x.group); x.group.visible = !i; });
      on = next.scenes[0]; director.cut(); panels.load(next); controls.choose(pa);
      Object.assign(window, { __dbg: { play: next.last, ab: next, scene, camera, renderer, LIVE: next.live, TOTAL: next.total, game, load: (p: PA) => playback.put(p), get board() { return stadium.board; }, BASES, TAKEN } }); // for the scripts in tools/
      return next;
    },
    warm() { draw(0, true); director.cut(); panels.forget(); },
    card(p) { if (!p) return panels.uncover(); panels.card(p, playback.mode === 'full'); controls.heading(p); },
    cue: () => controls.cue(), plays: (is) => controls.plays(is), mode: (m) => controls.mode(m), address: () => controls.address(),
  });
  const controls = new Controls(game, reel, shown, playback, panels, q), quality = new Quality(() => playback.state, () => playback.rolling, (k) => { renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * k); resize(); });
  const at = Number(q.get('t')), moment = q.has('t') && Number.isFinite(at) ? at : null, wanted = resume?.playing ?? moment === null; controls.plays(wanted); // the moment the address asks to stop at: none if it is no finite number, the top if it is empty
  playback.begin({ pa: String(resume?.pa ?? q.get('pa')), mode: (resume?.mode ?? q.get('mode')) === 'full' ? 'full' : 'reel', T: resume?.T ?? moment ?? 0 }); mark('cast'); controls.cue();

  /** Draws the moment that playback has come to. `dt`: the seconds played since the last picture, for the camera; 0 when nothing plays. `warm`: behind a card, only to have it on the graphics card. */
  function draw(dt: number, warm = false) {
    const { atBat: ab, time: T, now: pa } = playback, { scene: play, t, replay } = ab.at(T); if (play !== on) { ab.scenes.forEach((x) => { x.group.visible = x === play; }); on = play; director.change(); } play.group.visible = true;
    play.update(t, camera); director.film(play, t, replay, dt); play.late(camera);
    director.names(play, replay);
    const last = play === ab.last, big = 0.3 + Math.min(0.7, Math.abs(pa.wpa) * 2.4);
    stadium.update(replay || !last ? T : t, replay ? 0 : Math.min(1, big * play.noise(t)), (pa.wpa >= 0) === (pa.half === 1));
    director.light(); controls.move(warm);
    // behind a card or the loading screen, pictures are drawn only to warm up: nothing may be read out from them
    panels.update({ play, t, replay, next: playback.covered ? playback.here : null, secret: playback.covered || loading() });
    if (hq) composer.render(); else renderer.render(scene, camera);
  }

  // --- the first card doubles as the rest of the loading screen
  const shownAt = performance.now(); if (wanted) { panels.card(playback.now, playback.mode === 'full'); small(); }
  // --- wait for the programs, then draw each kind of shot once
  doing('準備畫面中…'); compile(); renderer.getContext().flush(); mark('asked'); await breathe(); paintField(); mark('painted'); bar(0.75); await breathe();
  await programs(renderer); mark('compiled'); stadium.crowd.draw(); mark('crowd');
  { const { atBat: ab, time: T0 } = playback, w = ab.last.tContact; await visit(scene, [0.2, ...[w - 0.1, w + 0.6].map((x) => ab.when(x)), ab.live - 0.3, Math.min(ab.total, ab.live + 1)], (T) => { playback.visit(T); draw(playback.run(0)); }); playback.visit(T0); draw(playback.run(0)); }
  mark('visited'); bar(0.97); await settled(renderer); mark('settled'); bar(1);
  let last = performance.now();
  renderer.setAnimationLoop((now) => { const ms = now - last; last = now; draw(playback.run(Math.min(0.05, ms / 1000))); quality.watch(ms); });
  playback.start(wanted, Math.max(0, (shownAt + 1500 - performance.now()) / 1000)); // give the card time to be read
  loaded(); if (resume?.why === 'slow') panels.say('slow');
}
main().catch(failed);
