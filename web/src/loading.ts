import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loadGlow } from './glow';
import type { Game } from './plan.ts';
import { hq } from './quality';
import { loadStadium } from './stadium';

const $ = (id: string) => document.getElementById(id)!;
/** Marks a step of loading, to be measured (README.md). */
export const mark = (n: string) => performance.mark(`load:${n}`);
/** Lets the page paint. */
export const breathe = () => new Promise((f) => setTimeout(f));
/** Something arrived: index.html says so when nothing has for a while. `over`: nothing more is to come. */
const beat = (over = false) => { (window as unknown as { __beat(over: boolean): void }).__beat(over); };
let percent = 0;
/** How far the bar is, 0-1. */
export const bar = (k: number) => { percent = Math.round(k * 100); $('bar').style.width = `${percent}%`; };
/** What is going on now. */
export const doing = (s: string) => { $('loadText').textContent = s; };
/** Whether the loading screen is still up. */
export const loading = () => !$('load').classList.contains('off');
/** Makes the loading screen a small bar under the first title card, which covers the page from there on. */
export const small = () => $('load').classList.add('mini');
/** It is over: takes the loading screen away. */
export const loaded = () => { mark('ready'); $('load').classList.add('off'); };

class NoGame extends Error {}
/** Says why nothing comes. */
export function failed(e: unknown) { console.error(e); beat(true); $('load').classList.remove('mini'); doing(e instanceof NoGame ? '找不到這場比賽，請檢查網址。' : '載入失敗，請重新整理頁面。'); }

/** Everything that has to be downloaded, with the bar going by the bytes. */
export async function files(id: string | null) {
  const sizes: Record<string, [number, number]> = { player: [0, hq ? 5.26e6 : 2.80e6], stadium: [0, hq ? 3.54e6 : 3.22e6] };
  const got = (k: string) => (e: ProgressEvent) => { beat(); sizes[k] = [e.loaded, e.lengthComputable ? e.total : Math.max(sizes[k][1], e.loaded)]; const v = Object.values(sizes); bar(0.6 * v.reduce((a, x) => a + x[0], 0) / v.reduce((a, x) => a + x[1], 0)); };
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [game, gltf, dome, mask, glow] = await Promise.all([
    fetch(`games/${(id ?? 'CPBL-2026-TaiwanSeries-G4').replace(/[^\w-]/g, '')}.json`).then((r) => { if (!r.ok || !/json/.test(r.headers.get('content-type') ?? '')) throw new NoGame(); return r.json() as Promise<Game>; }),
    loader.loadAsync(`models/player${hq ? '' : '-lite'}.glb`, got('player')),
    loadStadium(loader, `models/stadium${hq ? '' : '-lite'}.glb`, got('stadium')),
    new THREE.TextureLoader().loadAsync('models/facemask.webp'),
    loadGlow(),
    document.fonts.ready,
  ]);
  beat(true); doing('搭建球場中…'); bar(0.62); await breathe();
  mark('files'); mask.flipY = false; mask.anisotropy = 4; gltf.userData.mask = mask; return { game, gltf, dome, glow };
}

/** Waits until the graphics card has compiled every program asked for, or for 20 s. */
export async function programs(renderer: THREE.WebGLRenderer) {
  for (const t0 = performance.now(); performance.now() - t0 < 20000; ) { const all = renderer.info.programs ?? [], ok = all.filter((p) => (p as unknown as { isReady(): boolean }).isReady()).length; bar(0.75 + 0.05 * (ok / Math.max(1, all.length))); if (ok === all.length) break; await new Promise((f) => setTimeout(f, 15)); }
}
/** Draws each of these moments once, with nothing left out for being out of sight, so that little is left to upload in the middle of a play. */
export async function visit(scene: THREE.Scene, moments: number[], draw: (T: number) => void) {
  const culled: THREE.Object3D[] = []; scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
  for (const x of moments) { draw(x); bar(percent / 100 + 0.03); await breathe(); }
  culled.forEach((o) => { o.frustumCulled = true; });
}
/** Waits until everything asked for is drawn, or for 8 s: the graphics card may still be taking in textures. */
export async function settled(renderer: THREE.WebGLRenderer) {
  const gl = renderer.getContext() as WebGL2RenderingContext, fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!; gl.flush();
  for (const t0 = performance.now(); performance.now() - t0 < 8000 && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED; ) await new Promise((f) => setTimeout(f, 15)); gl.deleteSync(fence);
}
