import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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
import { AtBat } from './atbat';
import { finalEvent, inPlay, isHit, labelOf, lineScore, playable, ranLabel, ranOut, type Game, type PA } from './plan.ts';
import { Play } from './play';
import { Timeline } from './timeline';
import { Quiet } from './quiet';
import { Sound } from './sound';
import { PITCH, Squad, ss, type Stage } from './stage';
import type { Team } from './player';

const mark = (n: string) => performance.mark(`load:${n}`); mark('script');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const q = new URLSearchParams(location.search);
const hq = (window as unknown as { HIGH: boolean }).HIGH; // decided in index.html, before anything downloads
/** Browser storage that may be blocked: reading gives null, writing says whether it worked. */
const recall = (s: 'localStorage' | 'sessionStorage', k: string) => { try { return window[s].getItem(k); } catch { return null; } };
const keep = (s: 'localStorage' | 'sessionStorage', k: string, v: string) => { try { window[s].setItem(k, v); return window[s].getItem(k) === v; } catch { return false; } };
/** Where to pick up after changing quality, which takes a reload. */
interface Resume { pa: number; mode: string; T: number; playing: boolean; cam: string; why?: string }
const resume = ((): Resume | null => { try { const r = JSON.parse(location.hash.startsWith('#resume=') ? decodeURIComponent(location.hash.slice(8)) : recall('sessionStorage', 'resume') ?? 'null'); return r && Number.isFinite(r.pa) && Number.isFinite(r.T) ? r : null; } catch { return null; } })(); if (location.hash.startsWith('#resume=')) history.replaceState(null, '', location.pathname + location.search); try { sessionStorage.removeItem('resume'); } catch { /* blocked */ }
const TEAMS: Record<string, Team> = {
  crew: { name: '  ', jersey: '#1d2128', trim: '#0e1014', ink: '#1d2128', pants: '#5d6269', cap: '#0e1014' },
  中信兄弟: { name: '兄弟', jersey: '#f3b200', trim: '#14213f', ink: '#14213f', pants: '#d3d0c6', cap: '#14213f' },
  味全龍: { name: '味全', jersey: '#b3141f', trim: '#1a1d24', ink: '#ffffff', pants: '#a9adb2', cap: '#9c0f19' },
  '統一7-ELEVEn獅': { name: '統一', jersey: '#e2601a', trim: '#1b2a24', ink: '#ffffff', pants: '#dcdad2', cap: '#1f4a35' },
  樂天桃猿: { name: '樂天', jersey: '#e9e6df', trim: '#6d1230', ink: '#6d1230', pants: '#e4e1da', cap: '#6d1230' },
  富邦悍將: { name: '富邦', jersey: '#1f5fb4', trim: '#10203f', ink: '#ffffff', pants: '#c9ccd1', cap: '#10203f' },
  台鋼雄鷹: { name: '台鋼', jersey: '#0c5a4c', trim: '#0a2b27', ink: '#e8c34a', pants: '#d8d4c4', cap: '#0a2b27' },
};

const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: !hq, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, hq ? 2 : 1.5));
renderer.debug.checkShaderErrors = import.meta.env.DEV; // asking makes the page wait for each program in turn
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene(); scene.background = new THREE.Color('#0a0e16'); scene.fog = new THREE.Fog('#141b29', 130, 330);
scene.add(new THREE.HemisphereLight('#dfe9ff', '#39452c', 0.38));
const key = new THREE.DirectionalLight('#fff4e2', 2.9); key.castShadow = true; key.shadow.mapSize.setScalar(hq ? 4096 : 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012; key.shadow.radius = 2.5;
scene.add(key, key.target);
for (const [x, z, i] of hq ? [[70, -20, 0.35], [-60, 40, 0.3], [0, -130, 0.55]] : [[10, -110, 0.85]]) { const l = new THREE.DirectionalLight('#e8f0ff', i); l.position.set(x, 55, z); scene.add(l); }
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 600);
const orbit = new OrbitControls(camera, renderer.domElement); orbit.enableDamping = true; orbit.maxPolarAngle = 1.53; orbit.maxDistance = 90; orbit.enabled = true;
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera)); const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.6, 1.6); composer.addPass(bloom); composer.addPass(new OutputPass());
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

const FIELD: Record<string, string> = { '7': '左外野', '8': '中外野', '9': '右外野', '78': '左中外野', '89': '右中外野', '3': '一壘方向', '4': '二壘方向', '5': '三壘方向', '6': '游擊方向', '34': '一、二壘間', '56': '三遊間', '1': '投手前', '13': '投手前', '15': '投手前', '2': '本壘前', '23': '本壘前', '25': '本壘前' };
const where = (pa: PA) => pa.loc?.endsWith('F') ? '界外' : FIELD[/^\d+/.exec(pa.loc ?? '')?.[0] ?? ''] ?? '', how = (pa: PA) => ({ G: '滾地', L: '平飛', F: '高飛', P: '內野高飛' })[pa.traj ?? ''] ?? '';
/** Team colours stepped to read as lines on the dark panel. */
const LINES: Record<string, string> = { 中信兄弟: '#c89200', 味全龍: '#e0484c', '統一7-ELEVEn獅': '#f07a35', 樂天桃猿: '#d98aa2', 富邦悍將: '#5b97e6', 台鋼雄鷹: '#2fa68c' };
type Cam = 'auto' | 'tv' | 'catcher' | 'side' | 'free';
const CAMS: [Cam, string][] = [['auto', '導播'], ['tv', '中外野'], ['catcher', '捕手後方'], ['side', '打擊區'], ['free', '自由']];

class NoGame extends Error {}
async function main() {
  // --- progress: files by the byte, then the programs the graphics card has to compile
  const bar = (k: number) => { $('bar').style.width = `${Math.round(k * 100)}%`; }, sizes: Record<string, [number, number]> = { player: [0, hq ? 4.23e6 : 2.81e6], stadium: [0, hq ? 3.54e6 : 3.04e6] };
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
  const team = (n: string) => TEAMS[n] ?? { name: n.slice(0, 2), jersey: '#3f6fb0', trim: '#14213f', ink: '#ffffff', pants: '#d3d0c6', cap: '#14213f' };
  // reflections come from the dome itself, seen from the plate (tools/envmap.js)
  scene.environment = glow; scene.environmentIntensity = 0.85; mark('environment');
  /** Ask for every program the scene needs without waiting for any: the driver compiles them side by side. */
  const compile = () => { renderer.setRenderTarget(hq ? composer.readBuffer : null); renderer.compile(scene, camera); renderer.setRenderTarget(null); };
  const stadium = buildStadium(renderer, gltf, dome, { away: game.away, home: game.home, kits: { home: team(game.home), away: team(game.away) } }, hq);
  stadium.crowd.compile(); mark('stadium'); await breathe(); scene.add(buildField(hq, dome.field), stadium.group); mark('field');
  const cast = new THREE.Group(); scene.add(cast); const squad = new Squad(gltf, cast, hq), shown = game.pas.filter(playable), title = /TaiwanSeries-G(\d+)/.exec(game.id);
  document.title = `${title ? `${game.date.slice(0, 4)} 台灣大賽第 ${title[1]} 戰` : `${game.season} ${game.away} VS ${game.home}`} 3D 重播`;
  let pa!: PA, ab!: AtBat, scene_!: Stage, LIVE = 0, TOTAL = 0;
  const CALLS: Record<string, string> = { S: '好球', SW: '揮空', B: '壞球', F: '界外', FT: '擦棒被捕', FOUL_BUNT: '觸擊界外', TRY_BUNT: '觸擊落空', BUNT: '觸擊', H: '擊出' };
  const load = (p: PA) => {
    ab?.dispose(); pa = p; squad.begin(); ab = new AtBat(squad, game, pa, { bat: team(pa.half ? game.home : game.away), field: team(pa.half ? game.away : game.home), crew: TEAMS.crew }, hq); squad.trim(); ab.scenes.forEach((x, i) => { cast.add(x.group); x.group.visible = !i; });
    scene_ = ab.scenes[0]; LIVE = ab.live; TOTAL = ab.total; shot = ''; bugKey = ''; pitchKey = ''; callKey = -1;
    const last = ab.last, side = pa.half, team_ = side ? game.home : game.away, we = side ? pa.homeWE : 1 - pa.homeWE, names = last.scorers.filter((n) => n !== pa.batter), runs = last.scores.length, code = last.pitchEv.code;
    const gone = (finalEvent(pa)?.moves ?? []).filter((m) => m.out && m.n !== pa.batter).map((m) => m.n);
    const too = pa.result === 'SO' || pa.result === 'uBB' ? (finalEvent(pa)?.moves ?? []).filter((m) => m.n !== pa.batter && (pa.result === 'SO' || m.t !== 'ADVANCE')).map((m) => `，${m.n} ${ranLabel(m)}`).join('') : '';
    const tried = isHit(pa) ? last.movers.find((m) => m.p === last.batter && m.leg.out) : undefined;
    const how_ = inPlay(pa) ? `${where(pa)}${code === 'BUNT' ? '觸擊' : pa.loc!.endsWith('F') && pa.traj === 'P' ? '高飛' : how(pa)}${gone.length ? `，${gone.join('、')} 出局` : ''}${tried ? `，${pa.batter} 搶攻${'一二三本'[tried.leg.to - 1]}壘出局` : ''}` : (pa.result === 'SO' ? (code === 'S' ? '站著不動被三振' : code === 'FT' ? '擦棒被捕，三振出局' : code === 'FOUL_BUNT' ? '兩好球後觸擊界外，三振出局' : '揮棒落空') : pa.result === 'HBP' ? '被投球擊中，上一壘' : pa.result === 'IBB' ? '未投球，直接上一壘' : '選到四壞球，上一壘') + too;
    const thrown = ranOut(pa);
    calls = ab.scenes.map((x) => x.pitchEv.moves.filter((m) => m.t !== 'PA').map((m) => { const i = x.pitchEv.on0.indexOf(m.n), to = m.run ? 4 : x.pitchEv.to[i]; return `<h1>${m.n} ${ranLabel(m)}</h1><p>${m.out ? `在${'一二三本'[(to ?? 1) - 1]}壘${to === 4 ? '前' : ''}出局` : to === 4 ? '回本壘得分' : to ? `上${'一二三'[to - 1]}壘` : ''}</p>`; }).join(''));
    if (thrown) calls[calls.length - 1] = `<h1>${thrown.n} ${ranLabel(thrown)}</h1><p>三人出局，${pa.batter} 的打席下一局重新開始<br>${team_}勝率 <b>${(we * 100).toFixed(1)}%</b> → <b>${THREE.MathUtils.clamp((we + pa.wpa) * 100, 0, 100).toFixed(1).replace(/\.0$/, '')}%</b></p>`;
    else calls[calls.length - 1] = `<h1>${pa.batter} ${last.walkoff ? '再見' : ''}${last.walkoff && pa.result === '1B' ? '安打' : labelOf(pa)}</h1><p>${how_}${pa.result === 'HR' ? '，' + (runs > 1 ? `${runs} 分砲` : '陽春砲') : names.length ? `，${names.join('、')} 回本壘得分` : ''}<br>${team_}勝率 <b>${(we * 100).toFixed(1)}%</b> → <b>${THREE.MathUtils.clamp((we + pa.wpa) * 100, 0, 100).toFixed(1).replace(/\.0$/, '')}%</b></p>`;
    $<HTMLSelectElement>('hits').value = String(pa.i);
    Object.assign(window, { __dbg: { sound: () => sound, play: last, ab, scene, camera, renderer, LIVE, TOTAL, game, load } });
  };

  let T = resume?.T ?? Number(q.get('t') ?? 0), playing = resume?.playing ?? !q.has('t'), cam = CAMS.map((c) => c[0]).find((c) => c === (resume?.cam ?? q.get('cam'))) ?? 'auto';
  /** Count, outs, runs and bases as they stand on screen. */
  interface Now { /** Batting side's runs when the scene opened. */ base: number; runs: number; on: number; b: number; s: number; outs: number; done: boolean }
  const drawBug = ({ base, runs: n, on, b, s: st, outs, done: over }: Now) => {
    const s = [...pa.score0]; s[pa.half] = base + n; const walk = ab.last.walkoff && n > 0;
    const d = (x: number, y: number, f: boolean) => `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" transform="rotate(45 ${x} ${y})" fill="${f ? '#f5b700' : 'none'}" stroke="#f5b700" stroke-width="1.5"/>`;
    $('bug').innerHTML = `<div class="teams"><div class="team" style="--t:${team(game.away).jersey}">${game.away}<b>${s[0]}</b></div><div class="team" style="--t:${team(game.home).jersey}">${game.home}<b>${s[1]}</b></div></div><div class="state"><span>${pa.inn} 局${pa.half ? '下' : '上'}</span><svg class="bases" viewBox="0 0 44 32">${d(33, 21, !!(on & 1))}${d(22, 10, !!(on & 2))}${d(11, 21, !!(on & 4))}</svg><span class="count">${b}–${st}</span><span class="outs" aria-label="${outs} 出局">${[0, 1].map((i) => `<i class="${i < outs ? 'on' : ''}"></i>`).join('')}</span></div>`;
    const before_ = game.pas.filter((p) => p.i < pa.i).at(-1)?.score1[pa.half] ?? 0, rows = lineScore(game, pa.i, false), now = rows[pa.half], done = walk; now[pa.inn - 1] = (now[pa.inn - 1] ?? 0) + n + base - before_; if (!done && pa.half === 1 && !now[pa.inn - 1] && !n && pa.inn > 9) now[pa.inn - 1] = null;
    const finish = pa.result === 'HR' ? '全壘打' : isHit(pa) ? '安打' : pa.result === 'HBP' ? '觸身球' : inPlay(pa) ? labelOf(pa) : '保送', num = (pa.half ? game.numbers.home : game.numbers.away)[pa.batter] ?? '', label = title ? `台灣大賽 第 ${title[1]} 戰` : game.season;
    stadium.show({ rows, big: n > 0, text: done ? `再見${finish}！ ${pa.batter}` : n ? `${pa.batter} ${n} 分打點！` : over && !isHit(pa) ? `${pa.batter}　${labelOf(pa)}` : `打者　${num}　${pa.batter}`, ribbon: done ? `再見${finish}！　${pa.batter}　${game.home} 勝利` : n ? `得分！　${pa.batter}　${pa.half ? game.home : game.away}` : `${label}　${game.away} VS ${game.home}` });
  };
  let callKey = -1, calls: string[] = [], bugKey = '', shot = '', pitchKey = '';
  /** The panel for the pitch on screen. */
  const drawPitch = (sc: Stage, landed: boolean) => {
    // the zone from the pitcher's side, as the broadcast camera sees it; 100 units = half the plate width plus a ball
    const all = ab.scenes.filter((x) => x.pitchEv.t === 'PITCH'), upto = all.indexOf(sc) + (landed ? 1 : 0), dots = all.slice(0, upto).map((x, i) => ({ e: x.pitchEv, i })).filter(({ e }) => e.x != null && e.y != null && e.t === 'PITCH');
    const cl = (v: number, m: number) => Math.max(-m, Math.min(m, v)), dot = ({ e, i }: { e: Stage['pitchEv']; i: number }) => { const x = cl(e.x!, 118), y = -cl(e.y!, 118), now = i === upto - 1 && landed; return `<g opacity="${now || !landed ? 1 : 0.72}"><circle cx="${x}" cy="${y}" r="${now ? 15 : 12}" fill="${PITCH[e.type ?? '']?.[1] ?? '#fff'}" stroke="${now ? '#fff' : 'rgba(0,0,0,.5)'}" stroke-width="${now ? 3.5 : 1.5}"/><text x="${x}" y="${y + 5.5}" text-anchor="middle" font-size="16" font-weight="800" fill="#10141c">${i + 1}</text></g>`; };
    const zone = `<svg class="z" viewBox="-135 -135 270 270" role="img" aria-label="進壘點"><rect x="-50.8" y="-61" width="101.6" height="122" fill="rgba(255,255,255,.06)" stroke="#fff" stroke-width="3"/><path d="M-17-61V61M17-61V61M-50.8-20.3H50.8M-50.8 20.3H50.8" stroke="rgba(255,255,255,.28)" stroke-width="1.5"/>${dots.map(dot).join('')}</svg>`;
    const e = sc.pitchEv, n = all.indexOf(sc) + 1; $('pitch').innerHTML = `<div class="kph">${e.kph ?? '–'}<small>km/h</small></div><div class="t">${PITCH[e.type ?? '']?.[0] ?? ''}</div><div class="r">第 ${n} 球${landed ? ` · ${sc === ab.last && pa.result === 'HBP' ? '觸身球' : CALLS[e.code ?? ''] ?? ''}` : ''}</div>${zone}<div class="m">投手 ${e.pitcher}<br>打者 ${pa.batter}</div>`;
  };

  const camsEl = $('cams');
  const setCam = (c: Cam) => { cam = c; camsEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.c === c))); };
  for (const [c, label] of CAMS) { const b = document.createElement('button'); b.textContent = label; b.dataset.c = c; b.onclick = () => setCam(c); camsEl.append(b); }
  setCam(cam);
  orbit.addEventListener('start', () => { if (cam !== 'free') setCam('free'); });
  const playBtn = $('play'), seek = $<HTMLInputElement>('seek');
  const setPlaying = (p: boolean) => { playing = p; playBtn.textContent = p ? '❚❚' : '▶'; };
  // --- the reel: the game's key plate appearances in order, joined by a card that also hides the loading
  const reel = game.key.map((i) => shown.find((p) => p.i === i)).filter((p): p is PA => !!p), COVER = 0.34;
  let mode: 'reel' | 'full' = (resume?.mode ?? q.get('mode')) === 'full' ? 'full' : 'reel';
  const list = () => (mode === 'full' ? shown : reel);
  /** In the full game only the key moments get their slow-motion replay. */
  const until = () => (mode === 'full' && !reel.includes(pa) ? LIVE : TOTAL);
  let card: { to: PA; len: number; t: number; loaded: boolean; warm: number[] } | null = null;
  const beside = (dir: 1 | -1, from: number) => (dir > 0 ? list().find((p) => p.i > from) : [...list()].reverse().find((p) => p.i < from));
  const here = () => card?.to ?? pa;
  const cue = () => { const l = list(), i = l.indexOf(here()); $('nth').textContent = i < 0 ? '' : `${i + 1} / ${l.length}`; $<HTMLButtonElement>('next').disabled = !beside(1, here().i); $<HTMLButtonElement>('prev').disabled = !beside(-1, here().i) && T < 1.5; };
  const drawCard = (p: PA) => {
    const e = p.events.find((x) => x.t !== 'SUB')!, on = e.at.reduce((m, b) => m | (1 << (b - 1)), 0), outs = e.outs - e.moves.filter((m) => m.out).length, names = e.at.slice().sort().map((b) => '一二三'[b - 1]), s = [...p.score0], n = reel.indexOf(p), k = shown.indexOf(p);
    s[p.half] -= p.events.slice(0, -1).flatMap((x) => (x === finalEvent(p) ? [] : x.moves)).filter((m) => m.run).length;
    const d = (x: number, y: number, f: boolean) => `<rect x="${x - 7}" y="${y - 7}" width="14" height="14" transform="rotate(45 ${x} ${y})" fill="${f ? '#f5b700' : 'none'}" stroke="#f5b700" stroke-width="1.5"/>`;
    $('card').innerHTML = `<div class="in"><div class="n">${mode === 'full' || n < 0 ? `第 ${k + 1} 個打席${n < 0 ? '' : '　★ 關鍵打席'}` : `關鍵打席 ${n + 1} / ${reel.length}`}</div><div class="when">${p.inn} 局${p.half ? '下' : '上'}</div><div class="score"><span style="--t:${team(game.away).jersey}">${game.away}</span><b>${s[0]} : ${s[1]}</b><span style="--t:${team(game.home).jersey}">${game.home}</span></div><div class="sit"><svg viewBox="0 0 54 38" aria-hidden="true">${d(41, 26, !!(on & 1))}${d(27, 12, !!(on & 2))}${d(13, 26, !!(on & 4))}</svg><span>${outs ? `${outs} 出局` : '無人出局'}，${names.length === 3 ? '滿壘' : names.length ? `${names.join('、')}壘有人` : '壘上無人'}</span></div><div class="vs">投手 <b>${e.pitcher}</b>　對　打者 <b>${p.batter}</b></div></div>`;
  };
  const address = () => { const u = new URLSearchParams(Object.fromEntries(q)); u.delete('t'); u.set('pa', String(pa.i)); if (mode === 'full') u.set('mode', 'full'); else u.delete('mode'); history.replaceState(null, '', `?${u}`); };
  /** Cut to a plate appearance behind its card. */
  const go = (p: PA, run = true) => { const quick = mode === 'full' && p.i === here().i + 1 && p.half === here().half && p.inn === here().inn; /* same half-inning: a short card */ curve.heading(p.i); drawCard(p); $('card').classList.add('on'); card = { to: p, len: quick ? 1.2 : 2.1, t: 0, loaded: false, warm: [] }; $<HTMLSelectElement>('hits').value = String(p.i); cue(); if (run) setPlaying(true); };
  /** Runs the card; false once the plate appearance may play. */
  const carding = (dt: number) => {
    if (!card) return false; card.t += dt;
    if (!card.loaded && card.t > COVER) { card.loaded = true; load(card.to); T = 0; address(); const w = ab.last.tContact; card.warm = [LIVE + 1, LIVE - 0.4, LIVE * 0.8, ...[w + 1.4, w + 0.6, w - 0.1].map((x) => ab.when(x)), 0.2].filter((x) => x >= 0); }
    else if (card.warm.length) { T = card.warm.pop()!; frame(0, true); T = 0; shot = ''; bugKey = pitchKey = ''; callKey = -1; } // everything it needs is on the graphics card before the lights go up
    if (card.loaded && !card.warm.length && card.t > card.len) { card = null; $('card').classList.remove('on'); cue(); return false; }
    return true;
  };
  const step = (dir: 1 | -1) => { if (dir < 0 && !card && T > 3) { T = 0; setPlaying(true); return; } const p = beside(dir, here().i); if (p) go(p); else if (dir < 0) { T = 0; setPlaying(true); } };
  for (const [id, dir] of [['prev', -1], ['next', 1]] as const) $(id).onclick = (e) => { step(dir); if (e.detail) (e.currentTarget as HTMLElement).blur(); }; // after a click, Space should pause, not skip again
  const alike = team(game.home).jersey === team(game.away).jersey, line = (n: string) => LINES[n] ?? (alike && n === game.away ? '#d9774a' : team(n).jersey);
  const curve = new Timeline($('curve'), { game, keys: reel, home: line(game.home), away: line(game.away), label: labelOf, pick: (p) => { if (playable(p)) go(p); } });
  for (const [id, n] of [['weHome', game.home], ['weAway', game.away]]) { $(id).textContent = n; $(id).style.setProperty('--t', line(n)); }
  const setMode = (m: typeof mode) => { mode = m; for (const b of $('mode').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.m === m)); };
  setMode(mode);
  for (const b of $('mode').querySelectorAll('button')) b.onclick = () => { // the full game starts from the top; the reel picks up at the next key moment
    if (b.dataset.m === mode) return; setMode(b.dataset.m as typeof mode); T = Math.min(T, until()); if (mode === 'full') go(shown[0]); else if (reel.includes(here())) { cue(); address(); } else go(beside(1, here().i) ?? reel[0]);
  };
  $('share').onclick = async () => { const u = new URL(location.href); u.searchParams.delete('t'); let ok = true; try { await navigator.clipboard.writeText(u.href); } catch { ok = false; } $('share').textContent = ok ? '已複製' : '請複製網址列'; setTimeout(() => ($('share').textContent = '複製連結'), 1800); };
  // --- sound: off until asked for
  const sound = new Sound(), hear = async () => { const b = $('sound'); b.setAttribute('aria-busy', 'true'); const on = await sound.toggle().catch(() => { say('這個瀏覽器無法播放聲音'); return false; }); b.removeAttribute('aria-busy'); b.textContent = on ? '有聲' : '靜音'; b.setAttribute('aria-pressed', String(on)); b.title = on ? '關閉聲音（M）' : '開啟聲音（M）'; };
  $('sound').onclick = (e) => { void hear(); if (e.detail) $('sound').blur(); };
  // --- quality: chosen by hand, or brought down when the machine cannot keep up
  const switchTo = (high: boolean, why?: string) => {
    const state = JSON.stringify({ pa: here().i, mode, T: card ? 0 : T, playing: playing || !!card, cam, why } satisfies Resume), kept = keep('localStorage', 'quality', high ? 'high' : 'low') && keep('sessionStorage', 'resume', state);
    const u = new URL(location.href); u.searchParams.delete('t'); u.searchParams.set('pa', String(here().i)); if (kept) u.searchParams.delete('q'); else { u.searchParams.set('q', high ? 'high' : 'low'); u.hash = `resume=${encodeURIComponent(state)}`; } location.replace(u); // nothing can be stored: the address carries the choice
  };
  $('quality').textContent = hq ? '高畫質' : '輕量'; $('quality').title = hq ? '改用輕量版（較順、較省電）' : '改用高畫質'; $('quality').setAttribute('aria-label', `畫質：${hq ? '高畫質' : '輕量'}，按下切換`); $('quality').onclick = () => switchTo(!hq);
  const say = (s: string) => { $('toast').textContent = s; $('toast').classList.add('on'); setTimeout(() => $('toast').classList.remove('on'), 5000); };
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
    if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && on.tagName !== 'SELECT') void hear(); if (on.id === 'curve') return;
    if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && !/INPUT|SELECT/.test(on.tagName)) step(e.code === 'ArrowRight' ? 1 : -1);
  });
  setPlaying(playing);

  const look = new THREE.Vector3(), pos = new THREE.Vector3(), bp = new THREE.Vector3(), rp = new THREE.Vector3(); const smooth = new THREE.Vector3();
  const pick = $<HTMLSelectElement>('hits'); const entry = (p: PA, told: boolean) => `${reel.includes(p) ? '★ ' : ''}${p.inn}${p.half ? '下' : '上'} ${p.batter}${told ? ` ${labelOf(p)}` : ''}`; pick.innerHTML = shown.map((p) => `<option value="${p.i}">${entry(p, true)}</option>`).join('');
  /** The menu keeps the result of the plate appearance on screen to itself until it has happened. */
  const spill = (told: boolean) => { for (const p of new Set([pa, here()])) { const o = pick.querySelector(`option[value="${p.i}"]`), s = entry(p, told && p === pa && !card); if (o && o.textContent !== s) o.textContent = s; } for (const o of pick.querySelectorAll('option')) { const i = Number(o.value); if (i !== pa.i && i !== here().i && hushed.delete(i)) o.textContent = entry(game.pas[i], true); } hushed.add(pa.i); hushed.add(here().i); };
  const hushed = new Set<number>();
  pick.onchange = () => { go(shown.find((p) => p.i === Number(pick.value))!); pick.blur(); };
  load(shown.find((p) => String(p.i) === String(resume?.pa ?? q.get('pa'))) ?? list()[0] ?? shown[0]); mark('cast'); cue();
  const portrait = () => Math.max(1, 1.25 / camera.aspect);
  function direct(play: Stage, t: number, replay: boolean, dt: number) {
    play.ballPos(t, bp); let fov = 30, name = '', follow = 0;
    const star = play.star(t), mode = cam === 'auto' ? play.view(t, replay) : cam;
    const dbg = (window as unknown as { __cam?: number[] }).__cam;
    if (import.meta.env.DEV && dbg) { camera.position.fromArray(dbg); camera.fov = dbg[6]; camera.updateProjectionMatrix(); camera.lookAt(dbg[3], dbg[4], dbg[5]); orbit.target.set(dbg[3], dbg[4], dbg[5]); return; }
    if (mode === 'free') { orbit.enabled = true; orbit.update(); return; }
    if (mode === 'tv') { const k = ss(0, play.tRelease, t); pos.set(7.6, 5.4, -66 + 2 * k); look.set(-0.15, 1.12, -4); fov = 7.6 - 0.7 * k; name = 'tv'; if (cam === 'tv' && t > play.tContact + 0.3) fov = play instanceof Play ? 24 : play.movers.some((m) => m.p === play.batter) ? 16 : fov; }
    else if (mode === 'fly' && play instanceof Play) {
      const k = play.follow(t), far = play.ball.pick.length(), sx = play.ball.pick.x > 6 ? -1 : 1, z = Math.min(1, far / 70);
      pos.set((4 - 5 * k) * sx, 5.5 + (play.ball.homer ? 3 : 5) * k, 11 - 16 * k * z); look.copy(bp).setY(bp.y * (play.ball.homer ? 0.55 : play.ball.caught ? 0.34 : 0.6) + 0.6); fov = play.ball.homer ? 50 - 22 * ss(0.45, 1, k) : 40 - 20 * k * z; name = 'fly'; follow = 9;
    }
    else if (mode === 'field' && play instanceof Play) { // close on the man under the ball, from the infield side
      const p = play.ball.pick, d = rp.set(-p.x, 0, -18 - p.z); if (d.length() < 9) d.set(0, 0, 1); d.normalize(); const s = p.z > -14 ? -7 : 4; /* near the plate, from the third-base side: the batter is on his way to first */ pos.set(p.x + d.x * 14 - d.z * s, 1.9, p.z + d.z * 14 + d.x * s); const y = THREE.MathUtils.clamp(bp.y, 1.1, 4.5); look.set(p.x, 0.75 + y * 0.42, p.z); fov = 17 + y * 2.2; name = 'field'; follow = 8;
    }
    else if (mode === 'home') { star.p.bonePos('Hips', rp); if (play instanceof Quiet && pa.bh === 'L' && !play.movers.some((m) => m.p === play.batter)) pos.set(4.6, 2.1, 8.6); else pos.set(9.6, 2.1, 6.4); /* round a left-hander still in the box */ look.copy(rp).setY(0.95); fov = THREE.MathUtils.clamp(2 * Math.atan(1.8 / rp.distanceTo(pos)) * 57.3, 8, 34); name = 'home'; follow = 12; }
    else if (mode === 'base') { // beyond the bag he is heading for, so he runs into the lens
      const b = BASES[star.to % 4], d = b.clone().sub(BASES[star.to - 1]).normalize(); star.p.bonePos('Hips', rp);
      pos.copy(b).addScaledVector(d, 9).add(rp.clone().set(-d.z, 0, d.x).multiplyScalar(3.2)).setY(2.2); look.copy(rp).setY(0.95); fov = THREE.MathUtils.clamp(2 * Math.atan(1.9 / rp.distanceTo(pos)) * 57.3, 9, 36); name = 'base' + star.to; follow = 12;
    }
    else if (mode === 'plate') { // batter, catcher and umpire from the infield grass
      const sx = pa.bh === 'L' ? 1 : -1, k = ss(play.tContact + 0.8, play.tEnd, t); pos.set(-1.5 * sx, 1.55, -6.6 + k * 0.7); look.set(0.2 * sx, 1.12, 0.4); fov = 27; name = 'plate';
    }
    else if (mode === 'catcher') { pos.set(0.55, 2.15, 6.6); look.set(0, 1.25, -12); fov = 34; name = 'catcher'; if (t > play.tContact) { look.lerp(bp, ss(play.tContact, play.tContact + 0.6, t)); } }
    else { const k = replay ? ss(play.tRelease, play.tContact + 0.6, t) : 0.5; const sx = pa.bh === 'L' ? -1 : 1; pos.set((4.9 - k * 0.5) * sx, 1.25, -3.1 + k * 0.7); look.set(-0.25 * sx, 1.08, -0.4); fov = 29; name = 'side'; }
    if (name !== shot || !follow || dt === 0) smooth.copy(look); else smooth.lerp(look, 1 - Math.exp(-follow * dt)); shot = name;
    camera.position.copy(pos); camera.fov = Math.min(75, fov * portrait()); camera.updateProjectionMatrix(); camera.lookAt(smooth); orbit.target.copy(smooth);
  }

  /** Behind a card or the loading screen, frames are drawn only to warm up: nothing may be read out from them. */
  const secret = () => !!card || !$('load').classList.contains('off');
  function frame(dt: number, hidden = false) {
    if (!hidden && card) { if (carding(playing ? dt : 0)) dt = 0; }
    if (playing && !card && !hidden) { const was = T; T += dt; if (T >= until()) { T = until(); const p = list().includes(pa) ? beside(1, pa.i) : undefined; if (p) go(p); else setPlaying(false); } if (was < 1.5 !== T < 1.5) cue(); }
    const { scene: play, t, replay, rate } = ab.at(T); if (play !== scene_) { ab.scenes.forEach((x) => { x.group.visible = x === play; }); scene_ = play; if (shot !== 'tv') shot = ''; } play.group.visible = true;
    play.update(t, camera); direct(play, t, replay, playing ? dt : 0); play.late(camera);
    play.setTags(shot.startsWith('base') || shot === 'home' ? 'run' : shot); if (replay || shot === 'side' || shot === 'plate') play.hideTags();
    const last = play === ab.last, n = replay ? 0 : play.scores.filter((x) => t > x).length, big = 0.3 + Math.min(0.7, Math.abs(pa.wpa) * 2.4);
    const cheer = replay ? 0 : Math.min(1, big * play.noise(t)), homeFans = (pa.wpa >= 0) === (pa.half === 1); stadium.update(replay || !last ? T : t, cheer, homeFans);
    if (!hidden) sound.frame(play, t, play.cues, { playing, card: !!card, replay, rate, cheer: card || replay ? 0 : Math.min(1, play.noise(t) / (play instanceof Quiet ? 0.8 : play.scores.length ? 1 : 0.6)) * (0.2 + 0.8 * Math.min(1, Math.abs(pa.wpa) / 0.4)), homeFans }, (x) => ab.due(T, play, replay, x));
    const f = orbit.target; const near = shot === 'side'; const s = near ? 4.5 : shot === 'tv' ? 13 : 26;
    const c = key.shadow.camera; if (c.right !== s) { c.left = c.bottom = -s; c.right = c.top = s; c.near = 1; c.far = 160; c.updateProjectionMatrix(); }
    const fx = shot === 'tv' ? 0 : f.x, fz = shot === 'tv' ? -9 : f.z; key.target.position.set(fx, 0, fz); key.position.set(fx + 22, 62, fz + 26);
    seek.value = String(Math.min(1, T / until())); if (!hidden) curve.move(card ? (card.loaded || card.to.i === pa.i ? card.to.i : pa.i + 0.999) : pa.i + Math.min(1, T / Math.max(LIVE, 0.1)) * 0.999);
    const landed = t > play.tContact - 0.03, told = play.told, i = ab.scenes.indexOf(play), before = ab.scenes.slice(0, Math.max(0, i)).reverse().find((x) => x.pitchEv.t === 'PITCH')?.pitchEv, ev = play.pitchEv, quiet = play instanceof Quiet, thrown = !quiet || !!play.pitch;
    $('pitch').classList.toggle('on', thrown && t > play.tRelease + 0.1 && (replay || !last || t < told + (quiet ? 0.2 : -0.6))); { // the caption is written when it is shown, not before: screen readers announce it the moment it is in the page
      const show = !replay && t > told && !secret(), k = show ? i : -1; if (k !== callKey) { callKey = k; if (show && calls[i]) $('call').innerHTML = calls[i]; } $('call').classList.toggle('on', show); } $('replayTag').classList.toggle('on', replay); spill(last && (replay || t > told));
    const pk = `${i}|${landed}`; if (thrown && pk !== pitchKey && !secret()) { pitchKey = pk; drawPitch(play, landed); }
    const st = ab.states[i], moved = !replay && t > (play instanceof Play ? play.still : last && !!pa.result ? Math.max(play.tContact + 1.5, told) : told), out = !replay && t > play.outAt, count = quiet && landed && thrown ? ev : before;
    const now: Now = { base: st.runs, runs: n, on: moved ? st.on1 : replay ? st.on0 : play.bases(t), b: Math.min(count?.b ?? 0, 4), s: Math.min(count?.s ?? 0, 3), outs: out ? st.outs1 : st.outs0, done: last && !replay && t > (quiet ? Math.min(told, play.tContact + 0.3) : isHit(pa) ? play.tContact + 1.5 : play.outAt) };
    const k = JSON.stringify(now); if (k !== bugKey) { bugKey = k; drawBug(now); }
    if (hq) composer.render(); else renderer.render(scene, camera);
  }
  // --- the first card doubles as the rest of the loading screen
  const autoplay = playing, shownAt = performance.now(); playing = false;
  if (autoplay) { drawCard(pa); $('card').classList.add('on'); $('load').classList.add('mini'); }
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
  setPlaying(autoplay); if (resume?.why === 'slow') say('畫面不夠順，已改用輕量版');
}
main().catch((e) => { console.error(e); (window as unknown as { __beat(over: boolean): void }).__beat(true); $('load').classList.remove('mini'); $('loadText').textContent = e instanceof NoGame ? '找不到這場比賽，請檢查網址。' : '載入失敗，請重新整理頁面。'; });
