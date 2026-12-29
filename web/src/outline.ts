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
/** A point of a line and the way out there, square to it: away from the field. */
export interface Frame { x: number; z: number; nx: number; nz: number }
/** Base point and outward unit normal at angle a. */
export function frame(a: number): Frame {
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
/** The point `grow` metres out from a point of a line, `y` metres up. */
const behind = (f: Frame, grow: number, y = 0) => new THREE.Vector3(f.x + f.nx * grow, y, f.z + f.nz * grow);
export function edge(a: number, grow = 0, y = 0) { return behind(frame(a), grow, y); }

/** What a deck of the stands runs along: `at` gives its point for every place from `start` to `end`, in whatever measure suits the line. A closed one goes on over its end. */
export interface Line { start: number; end: number; closed: boolean; at(a: number): Frame }
/** The edge of the field itself, by the angle a of `frame`. */
export const EDGE: Line = { start: -Math.PI, end: Math.PI, closed: true, at: frame };

/** Half-width of the seatless batter's-eye gap in centre field, radians. */
export const EYE = 0.115;
/** One deck of the stands. Its seats, steps, aisles, tunnels and strip of the baked light follow from here, and so does the front rail of every deck but the lowest, whose rail stands on the ledge behind the wall. */
export interface Tier {
  /** What its front runs along, and between which places: on a closed line `to` may lie past the end of it. */
  line: Line; from: number; to: number;
  /** How far inside its ends the seats and the aisles stop, in the measure of the line. */
  free: { seats: number; aisles: number };
  /** Metres: how far behind the line its front is, how high its first row is, how deep a row is and how much higher the next one. */
  g: number; y: number; rows: number; tread: number; rise: number;
  /** The rows that the tunnels of every third aisle take up, and half the width of a tunnel. */
  portal?: { row0: number; row1: number; half: number };
}
/** Metres: how deep a row is in the decks of this dome (plan.ts goes by it for home runs, which come down in the lowest one), and how much of a row a seat takes. */
export const TREAD = 0.92, SEAT = 0.56;
const BOWL = { line: EDGE, from: EYE, to: 2 * Math.PI - EYE, free: { seats: 0.012, aisles: 0.03 }, tread: TREAD };
export const TIERS: Tier[] = [{ ...BOWL, g: 1.2, y: 2.5, rows: 24, rise: 0.42, portal: { row0: 12, row1: 16, half: 1.35 } }, { ...BOWL, g: 20.3, y: 17.4, rows: 22, rise: 0.56 }];
/** A place on the line of a deck, told so that it lies between its ends if the deck goes there. */
const onto = (t: Tier, a: number) => (t.line.closed && a < t.from ? a + t.line.end - t.line.start : a);
const within = (t: Tier, a: number, free: number) => { const b = onto(t, a); return b >= t.from + free && b <= t.to - free; };
/** How far along a deck a place on its line is: 0 at one end, 1 at the other. */
export function share(t: Tier, a: number) { return (onto(t, a) - t.from) / (t.to - t.from); }

/** How far behind the line of a deck its aisles are spaced, and half the width of an aisle. */
export const AISLE = { back: 10, half: 0.6 };
export interface Aisle extends Frame { a: number; portal: boolean }
/** The aisles of a deck, about every 12 m: where each crosses the line they are spaced along, and the way up it. Every third one has a tunnel, if the deck has any. */
export function aisles(t: Tier): Aisle[] {
  const ways: Aisle[] = [], { start, end, at } = t.line, N = 800; let run = 5, before = behind(at(start), AISLE.back);
  for (let i = 1; i <= N; i++) { const a = start + (i / N) * (end - start), f = at(a), q = behind(f, AISLE.back); run += before.distanceTo(q); before = q; if (run > 12 && within(t, a, t.free.aisles)) { run = 0; ways.push({ a, x: q.x, z: q.z, nx: f.nx, nz: f.nz, portal: !!t.portal && ways.length % 3 === 1 }); } }
  return ways;
}
/** `a` is the place on the line of its deck, `tier` which deck of the list that is. */
export interface SeatSpot { p: THREE.Vector3; a: number; tier: number; row: number }
export function seating(tiers = TIERS): SeatSpot[] {
  const spots: SeatSpot[] = [], N = 240;
  tiers.forEach((t, tier) => {
    const ways = aisles(t), { start, end, at } = t.line, step = (end - start) / N, pieces = Array.from({ length: N }, (_, i) => { const a0 = start + (i / N) * (end - start); return { a0, f0: at(a0), f1: at(a0 + step) }; });
    for (let row = 0; row < t.rows; row++) {
      let carry = 0; const g = t.g + row * t.tread + 0.5, y = t.y + row * t.rise, tunnel = t.portal && row >= t.portal.row0 && row <= t.portal.row1 ? t.portal.half + 0.25 : 0;
      for (const { a0, f0, f1 } of pieces) {
        const p = behind(f0, g, y), q = behind(f1, g, y), L = p.distanceTo(q); let d = carry;
        for (; d < L; d += SEAT) {
          const a = a0 + (step * d) / L; if (!within(t, a, t.free.seats)) continue;
          const c = p.clone().lerp(q, d / L);
          if (ways.some((w) => { const x = c.x - w.x, z = c.z - w.z, off = Math.abs(x * w.nz - z * w.nx); return off < Math.max(AISLE.half, w.portal ? tunnel : 0) && x * w.nx + z * w.nz > -AISLE.back; /* not the far side of the field */ })) continue;
          spots.push({ p: c, a, tier, row });
        }
        carry = d - L;
      }
    }
  });
  return spots;
}
