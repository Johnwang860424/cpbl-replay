import * as THREE from 'three';

/**
 * What shiny things at the plate reflect: the dome, captured and blurred for each roughness by tools/envmap.js.
 * The file holds levels 2 to 5 of three.js's 256 px prefiltered cube, six faces each, as shared-exponent bytes.
 */
const SIZE = 256, FIRST = 2, LAST = 5;
export async function loadGlow() {
  const r = await fetch('glow.bin'), bytes = new Uint8Array(await r.arrayBuffer()); let size = 0; for (let l = FIRST; l <= LAST; l++) size += 24 * (SIZE >> l) ** 2;
  if (!r.ok || bytes.length !== size) throw new Error('glow.bin is missing or cut short');
  const levels: Uint16Array<ArrayBuffer>[][] = []; let at = 0;
  const half = THREE.DataUtils.toHalfFloat, one = half(1);
  for (let l = FIRST; l <= LAST; l++) {
    const n = SIZE >> l; levels[l] = Array.from({ length: 6 }, () => {
      const o = new Uint16Array(n * n * 4); for (let i = 0; i < o.length; i += 4, at += 4) { const k = bytes[at + 3] ? 2 ** (bytes[at + 3] - 136) : 0; for (let c = 0; c < 3; c++) o[i + c] = half((bytes[at + c] + 0.5) * k); o[i + 3] = one; } return o;
    });
  }
  // nothing here is glossy enough to look at the first two levels; they only have to be there
  const grow = (src: Uint16Array, n: number, k: number) => { const m = n * k, o = new Uint16Array(m * m * 4); for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { const i = (y * m + x) * 4, j = (Math.floor(y / k) * n + Math.floor(x / k)) * 4; o[i] = src[j]; o[i + 1] = src[j + 1]; o[i + 2] = src[j + 2]; o[i + 3] = one; } return o; };
  levels[1] = levels[FIRST].map((f) => grow(f, SIZE >> FIRST, 2)); levels[0] = levels[FIRST].map((f) => grow(f, SIZE >> FIRST, 4)); levels[LAST + 1] = levels[LAST].map((f) => f.slice(0, 64)); // one more keeps three.js's count of levels right
  const faces = (l: number) => levels[l].map((d) => { const n = SIZE >> l, t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat, THREE.HalfFloatType); return t; });
  const cube = new THREE.CubeTexture(faces(0) as unknown as HTMLImageElement[]); cube.format = THREE.RGBAFormat; cube.type = THREE.HalfFloatType; cube.flipY = false; cube.generateMipmaps = false; cube.minFilter = THREE.LinearMipmapLinearFilter; cube.magFilter = THREE.LinearFilter;
  cube.mipmaps = levels.slice(1).map((_, i) => new THREE.CubeTexture(faces(i + 1) as unknown as HTMLImageElement[])) as unknown as typeof cube.mipmaps;
  (cube as unknown as { isPMREMTexture: boolean }).isPMREMTexture = true; cube.needsUpdate = true; return cube;
}
