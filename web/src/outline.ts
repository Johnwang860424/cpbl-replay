import * as THREE from 'three';

/** Shared ground plan of the ballpark. Used by the web app and, through blender/export-plan.mjs, by Blender. */
const Q = Math.PI / 4, S = Math.SQRT1_2;

/** The batter's boxes: from the middle of the plate to the lines beside it, and from its back corner to the ones in front of and behind him (z, metres). */
export const BOX = { near: 0.37, far: 1.59, front: -1.13, back: 0.7 };

/** Width of the chalk lines, and how far to the side of home and in front of it the foul lines start. */
export const CHALK = 0.1, FOUL_START = 1.1;
/** The square of ground that is drawn, and lit by Blender: its corner toward left field, and its side. */
export const GROUND = { x0: -75, z0: -130, span: 150 };
/** Width of the warning track, and how high the wall is between the foul poles and round the rest. */
export const TRACK = 4.2, WALL = { fence: 2.6, foul: 1.5 };
/** Height of the LED ribbon on the front of the upper deck. */
export const RIBBON = 1.4;
/** From home to the wall along the foul lines and to centre field. */
export const FENCE = { line: 99, centre: 122 };
/** Outfield fence distance. */
export function fenceR(a: number) { return FENCE.line + (FENCE.centre - FENCE.line) * Math.pow(Math.max(0, Math.cos(a * 2)), 0.8 + 0.4 * Math.abs(a)); }

/**
 * Playing-area outline as one closed curve, offset along its normals so seating rows stay
 * parallel everywhere, including round the foul poles.
 * Angle a: 0 = centre field, +-PI/4 = foul poles, +-PI = behind home.
 */
const outline = (() => {
  const half: THREE.Vector3[] = [];
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * (Q - 0.03); half.push(new THREE.Vector3(Math.sin(a) * fenceR(a), 0, -Math.cos(a) * fenceR(a))); }
  for (const [d, off] of [[93, 3.2], [78, 6], [60, 10], [42, 14], [24, 17.5], [8, 19]]) half.push(new THREE.Vector3(d * S + off * S, 0, -d * S + off * S));
  half.push(new THREE.Vector3(8.5, 0, 17.6));
  const left = half.slice(1).reverse().map((p) => new THREE.Vector3(-p.x, 0, p.z));
  const curve = new THREE.CatmullRomCurve3([...half, new THREE.Vector3(0, 0, 19.2), ...left], true, 'centripetal');
  const M = 1600, pts = curve.getSpacedPoints(M);
  let pole = 0, best = 1e9; for (let i = 0; i < M / 2; i++) { const d = Math.hypot(pts[i].x - FENCE.line * S, pts[i].z + FENCE.line * S); if (d < best) { best = d; pole = i / M; } }
  return { pts, pole, M };
})();
/** Base point and outward unit normal at angle a. */
export function frame(a: number) {
  a = Math.atan2(Math.sin(a), Math.cos(a));
  const { pts, pole, M } = outline, t = Math.abs(a) <= Q ? (Math.abs(a) / Q) * pole : pole + ((Math.abs(a) - Q) / (Math.PI - Q)) * (0.5 - pole);
  const f = t * M, i = Math.floor(f), get = (k: number) => pts[((k % M) + M) % M];
  const p = get(i).clone().lerp(get(i + 1), f - i), d = get(i + 14).clone().sub(get(i - 14)).normalize(), s = a < 0 ? -1 : 1;
  return { x: s * p.x, z: p.z, nx: s * d.z, nz: -d.x };
}
/** How far a point on the field is from the wall, metres straight to it (less than none beyond it), and the way out through the wall there. */
export function clearance(x: number, z: number) {
  const { pts, M } = outline; let best = 1e9, i = 0; for (let k = 0; k < M; k++) { const d = (pts[k].x - x) ** 2 + (pts[k].z - z) ** 2; if (d < best) { best = d; i = k; } }
  const d = pts[(i + 1) % M].clone().sub(pts[(i + M - 1) % M]).normalize(), out = new THREE.Vector3(d.z, 0, -d.x);
  return { gap: (pts[i].x - x) * out.x + (pts[i].z - z) * out.z, out };
}
export function edge(a: number, grow = 0, y = 0) { const f = frame(a); return new THREE.Vector3(f.x + f.nx * grow, y, f.z + f.nz * grow); }

export interface Tier { g: number; y: number; rows: number; rise: number }
export const TREAD = 0.92, SEAT = 0.56;
export const TIERS: Tier[] = [{ g: 1.2, y: 2.5, rows: 24, rise: 0.42 }, { g: 20.3, y: 17.4, rows: 22, rise: 0.56 }];
/** Half-width of the seatless batter's-eye gap in centre field, radians. */
export const EYE = 0.115;
export const PORTAL = { row0: 12, row1: 16, half: 1.35 };

/** How far behind the wall the line is along which the aisles are spaced, and half the width of an aisle. */
export const AISLE = { back: 10, half: 0.6 };
/** Aisle bearings, about every 12 m; every third one in the lower deck has a tunnel. */
export function aisles() {
  const out: { a: number; x: number; z: number; nx: number; nz: number; portal: boolean }[] = []; let run = 5;
  for (let i = 1; i <= 800; i++) { const a = -Math.PI + (i / 400) * Math.PI, b = a - Math.PI / 400; if (a > Math.PI) break; run += edge(b, AISLE.back).distanceTo(edge(a, AISLE.back)); if (run > 12 && Math.abs(a) > EYE + 0.03) { run = 0; const f = frame(a), q = edge(a, AISLE.back); out.push({ a, x: q.x, z: q.z, nx: f.nx, nz: f.nz, portal: out.length % 3 === 1 }); } }
  return out;
}
export interface SeatSpot { p: THREE.Vector3; a: number; tier: number; row: number }
export function seating(): SeatSpot[] {
  const ways = aisles(), out: SeatSpot[] = [], N = 240;
  TIERS.forEach((t, tier) => {
    for (let row = 0; row < t.rows; row++) {
      let carry = 0; const g = t.g + row * TREAD + 0.5, y = t.y + row * t.rise;
      for (let i = 0; i < N; i++) {
        const a0 = -Math.PI + (i / N) * 2 * Math.PI, a1 = a0 + (2 * Math.PI) / N, p = edge(a0, g, y), q = edge(a1, g, y), L = p.distanceTo(q); let d = carry;
        for (; d < L; d += SEAT) {
          const a = a0 + ((a1 - a0) * d) / L; if (Math.abs(a) < EYE + 0.012) continue;
          const c = p.clone().lerp(q, d / L);
          if (ways.some((w) => { if (Math.abs(w.a - a) > 0.25) return false; const off = Math.abs((c.x - w.x) * w.nz - (c.z - w.z) * w.nx); return off < AISLE.half || (w.portal && tier === 0 && row >= PORTAL.row0 && row <= PORTAL.row1 && off < PORTAL.half + 0.25); })) continue;
          out.push({ p: c, a, tier, row });
        }
        carry = d - L;
      }
    }
  });
  return out;
}
