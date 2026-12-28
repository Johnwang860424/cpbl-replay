import * as THREE from 'three';
import salts from './look-salts.json' with { type: 'json' };

/**
 * A generic, invented appearance for each player, fixed by name so it is the same every time.
 * Deliberately random: it is not, and must not be read as, a likeness of the real person.
 */
export interface Look { skin: string; hair: string; beard: number; stache: number; goatee: number; brow: number; scalp: number; sideburn: number; height: number; shape: Record<string, number> }

function hash(s: string) { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0)!; h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed: number) { let a = seed || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const SKIN = ['#ffffff', '#fff3e8', '#fbe6d4', '#f4d8c0', '#ecc9ad', '#e2bb9c'];
const HAIR = ['#0d0b0a', '#14100d', '#1d1510', '#2a1c13'];
/** `salt` comes from look-salts.json (pipeline/assign-looks.mjs), which keeps team-mates apart. */
export function lookFor(name: string, salt = 0): Look {
  const r = rng(hash(`look:${salt}:${name}`)), pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)], span = (a: number, b: number) => a + (b - a) * r();
  const style = r(); // facial hair: two draws in five are clean-shaven, but only one player in five, as the salts are chosen to tell team-mates apart
  const [beard, stache, goatee] = style < 0.4 ? [0, 0, 0] : style < 0.58 ? [span(0.16, 0.34), 0.25, 0.25] : style < 0.7 ? [0.1, span(0.7, 0.95), 0] : style < 0.84 ? [0.14, 0.8, 0.9] : style < 0.92 ? [0.08, 0.1, 0.9] : [span(0.62, 0.85), 0.8, 0.8];
  return {
    skin: pick(SKIN), hair: pick(HAIR), beard, stache, goatee, brow: span(-0.75, 0.9), scalp: pick([0, 0, 0.35, 0.6]), sideburn: pick([0, 0.5, 0.85]), height: span(0.955, 1.045),
    shape: { JawWide: span(-0.7, 1), ChinLong: span(-0.6, 1), NoseWide: span(-0.4, 1), NoseFlat: span(-0.3, 1), CheekFull: span(-0.5, 1), LipsFull: span(-0.3, 1), Bulk: r() < 0.25 ? span(0.7, 1.2) : span(-0.55, 0.6) },
  };
}

/** The look a player always has. */
export const playerLook = (name: string) => lookFor(name, (salts as Record<string, number>)[name]);

/** Brown, dark brown, black, raw hide. */
const LEATHERS = ['#8a4f26', '#55301c', '#26221f', '#b9854a'];
/** The leather of a player's glove: his own, wherever he plays. */
export const gloveLeather = (name: string) => LEATHERS[hash(`glove:${name}`) % LEATHERS.length];

const tone = (h: string) => { const n = parseInt(h.slice(1), 16); return ((n >> 16) + ((n >> 8) & 255) + (n & 255)) / 765; };
/** How different two looks read at a glance: skin and facial hair first, then brows, height and build. Height counts for little: it does not show in a close-up, or when they stand apart. */
export function lookDistance(a: Look, b: Look) {
  const s = (k: string) => a.shape[k] - b.shape[k];
  return Math.hypot(6 * (tone(a.skin) - tone(b.skin)), 1.5 * (a.stache - b.stache), 1.5 * (a.goatee - b.goatee), 1.7 * (a.beard - b.beard), 0.45 * (a.brow - b.brow), 4 * (a.height - b.height), 0.3 * s('Bulk'), 0.15 * s('JawWide'), 0.12 * s('CheekFull'));
}
/** Pick `n` names that look least like each other and like `with_`. */
export function pickDistinct(names: string[], n: number, with_: string[]) {
  const got = [...with_], pool = [...names].sort();
  while (got.length < n + with_.length && pool.length) {
    let best = -1, at = 0;
    pool.forEach((p, i) => { const d = Math.min(...got.map((g) => lookDistance(playerLook(p), playerLook(g)))); if (d > best) { best = d; at = i; } });
    got.push(pool.splice(at, 1)[0]);
  }
  return got.slice(with_.length);
}

/** Skin material: tone, brows and facial hair are mixed in the shader, so every player shares the same textures. */
export function skinMaterial(src: THREE.MeshStandardMaterial, mask: THREE.Texture, look: Look, normal: boolean) {
  const m = new THREE.MeshStandardMaterial({ map: src.map, normalMap: normal ? src.normalMap : null, roughness: 0.6 }); m.name = 'skin'; m.userData.tone = look.skin;
  const U = { mask: { value: mask }, tone: { value: new THREE.Color(look.skin) }, hair: { value: new THREE.Color(look.hair) }, face: { value: new THREE.Vector3(look.beard, look.stache, look.goatee) }, head: { value: new THREE.Vector3(look.brow, look.scalp, look.sideburn) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    // the lamps that cast no shadow shine through the head and leave a pale streak on the far side of the nose: skin takes little of their gloss
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= 0.3;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D mask; uniform vec3 tone, hair, face, head;
      float grain(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec4 h = fract(sin(vec4(dot(i, vec2(12.99, 78.23)), dot(i + vec2(1, 0), vec2(12.99, 78.23)), dot(i + vec2(0, 1), vec2(12.99, 78.23)), dot(i + 1.0, vec2(12.99, 78.23)))) * 43758.5); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 f = texture2D(mask, vec2(vMapUv.x * 0.5, vMapUv.y)).rgb, h = texture2D(mask, vec2(vMapUv.x * 0.5 + 0.5, vMapUv.y)).rgb;
        float eyes = step(0.80, vMapUv.y) * step(0.62, vMapUv.x);
        vec3 bare = vec3(0.62, 0.40, 0.29);                                  // average forehead colour of the source
        float n = grain(vMapUv * vec2(520.0, 230.0)), fine = grain(vMapUv * 900.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(bare, vec3(0.10, 0.075, 0.06), 0.45) * (0.8 + 0.4 * fine), h.g * head.y);   // clipped sides
        diffuseColor.rgb = mix(diffuseColor.rgb, bare, h.r * max(0.0, -head.x) * 0.8);                                          // thinner brows
        vec3 skin = diffuseColor.rgb * mix(tone, vec3(1.0), max(eyes, h.g * (1.0 - head.y)));
        float a = max(max(f.r * face.x, f.g * face.y), f.b * face.z), full = smoothstep(0.35, 0.8, a);
        a *= mix(0.55 + 0.75 * fine, 0.72 + 0.4 * n, full);
        a = max(a, max(h.r * max(0.0, head.x) * (0.6 + 0.4 * n), h.b * head.z * (0.55 + 0.5 * fine)));
        skin *= mix(1.0, 0.7, eyes);
        diffuseColor.rgb = mix(skin, hair, clamp(a, 0.0, 0.94) * (1.0 - eyes));
      }`);
  };
  return m;
}
