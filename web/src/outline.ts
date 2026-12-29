import * as THREE from 'three';

/** Shared ground plan of the ballpark. Used by the web app and, through blender/export-plan.mjs, by Blender. */
const Q = Math.PI / 4;

/** The batter's boxes: from the middle of the plate to the lines beside it, and from its back corner to the ones in front of and behind him (z, metres). */
export const BOX = { near: 0.37, far: 1.59, front: -1.13, back: 0.7 };

/** Width of the chalk lines, and how far to the side of home and in front of it the foul lines start. */
export const CHALK = 0.1, FOUL_START = 1.1;
/** The square of ground that is drawn, and lit by Blender: its corner toward left field, and its side. */
export const GROUND = { x0: -78, z0: -128, span: 156 };

// The field is the one of the Taipei Dome as it was in November 2023 (docs/adr/0001-dome-after-photos-of-2023.md). "Published" is what the Chinese Wikipedia gives
// (臺北大巨蛋, read on 2026-12-29), with whoever else says the same. "Photos" is what was read off two by the Taipei City Government on Wikimedia Commons,
// Interior_of_Taipei_Dome_20231118_01.jpg and _02.jpg (licence: Attribution), good to about 0.3 m on the ground and 0.6 m at the fence and the tops of the poles; tools/photo.js holds the page against them.
/** From home to the wall. Published: `line`, along the foul lines (335 feet), and `centre`, to centre field (400 feet), both also by the WBSC and ltsports.com.tw; `back`, behind home (60 feet), by nobody else. Photos: `between`, how far it is at a bearing, in degrees from centre field. */
export const FENCE = { line: 102.11, centre: 121.92, back: 18.29, between: [[12, 120.1], [22, 116.7], [32, 111.3], [39, 106.6]] };
/** Metres as they are painted on the fence. */
export const inFeet = (metres: number) => Math.round(metres / 0.3048);
/** How high the wall is. Published: `fence`, between the foul poles and on to the corner just past each (also by ltsports.com.tw and sports.ltn.com.tw; the photos show 3.2). Photos: `foul`, round the rest, but see wallTop; `band`, the yellow along the top of the fence. */
export const WALL = { fence: 3.5, foul: 1.25, band: 0.28 };
/** Photos, x and z on the first-base side: the corner a little past the pole, up to which the wall is as high as the fence, that wall from there toward home, and how high it is at some z: it climbs along the stands to that corner. */
const CORNER = [73.9, -67.6], FOUL = [[63.3, -56.9], [56.8, -50.2], [52.4, -44.3], [48.5, -38.5], [45.6, -34], [43, -30], [38.8, -23.2], [36.1, -16.9], [33.2, -10.9], [30, -4.8], [26.2, 1.3], [21.1, 6.5], [15.1, 11.4], [8.1, 16.3]];
const CLIMB = [[-35.5, WALL.foul], [-44.3, 2.3], [-50, 2.4], [CORNER[1], 6.2]];

/**
 * The edge of the field as one closed curve: the foot of the fence and of the wall in foul ground. Stands are set behind it along its normals.
 * Angle a: 0 = centre field, +-PI/4 = foul poles, +-PI = behind home; between those it goes evenly along the wall.
 */
const outline = (() => {
  const at = ([x, z]: number[]) => new THREE.Vector3(x, 0, z), polar = ([deg, r]: number[]) => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)], other = ([x, z]: number[]) => [-x, z];
  const right = [...FENCE.between, [45, FENCE.line]].map(polar), line = (pts: number[][]) => new THREE.CatmullRomCurve3(pts.map(at), false, 'centripetal');
  const fence = line([...[...right, CORNER].map(other).reverse(), [0, -FENCE.centre], ...right, CORNER]), foul = line([CORNER, ...FOUL, [0, FENCE.back], ...FOUL.map(other).reverse(), other(CORNER)]);
  const M = 1600, f = fence.getLength() / 2, all = f + foul.getLength() / 2;
  const half = Array.from({ length: M / 2 + 1 }, (_, i) => { const s = (i / (M / 2)) * all; return s <= f ? fence.getPointAt(0.5 + s / f / 2) : foul.getPointAt((s - f) / (all - f) / 2); }), pts = [...half, ...half.slice(1, -1).reverse().map((p) => new THREE.Vector3(-p.x, 0, p.z))];
  let pole = 0; for (let i = 0; i < M / 2; i++) { const p = pts[i].x + pts[i].z, q = pts[i + 1].x + pts[i + 1].z; if (p < 0 && q >= 0) { pole = (i + p / (p - q)) / M; break; } } // where it crosses the foul line
  return { pts, pole, M };
})();
/** Height of the LED ribbon on the front of the upper deck. */
export const RIBBON = 1.4;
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
/** How far the wall is from home toward a point on the field: where that line first meets it. */
export function wallAt(x: number, z: number) {
  const { pts, M } = outline, l = Math.hypot(x, z), side = (p: THREE.Vector3) => (p.x * z - p.z * x) / l; let r = Infinity;
  for (let i = 0; i < M; i++) { const p = pts[i], q = pts[(i + 1) % M], a = side(p), b = side(q); if (a > 0 === b > 0) continue; const k = a / (a - b), d = ((p.x + (q.x - p.x) * k) * x + (p.z + (q.z - p.z) * k) * z) / l; if (d > 0 && d < r) r = d; }
  return r;
}
/** How high the wall is at angle a. */
export function wallTop(a: number) {
  const { z } = frame(a); if (z <= CORNER[1]) return WALL.fence;
  const i = CLIMB.findIndex(([from]) => z >= from); if (i === 0) return WALL.foul;
  const [z1, h1] = CLIMB[i - 1], [z0, h0] = CLIMB[i]; return h0 + ((z - z0) / (z1 - z0)) * (h1 - h0);
}
/** The point `grow` metres out from a point of a line, `y` metres up. */
const behind = (f: Frame, grow: number, y = 0) => new THREE.Vector3(f.x + f.nx * grow, y, f.z + f.nz * grow);
export function edge(a: number, grow = 0, y = 0) { return behind(frame(a), grow, y); }

/** Photos: how wide the warning track is along the fence, and where the turf ends in foul ground, x and z on the first-base side: from behind home to the foul line, which it follows from there on to its corner by the pole. */
const TRACK = 5.6, TURF = [[0, 11], [7, 9.8], [13.2, 6.3], [17.8, 0.8], [21.3, -4.6], [24.5, -9.4], [27.5, -14.1], [30.5, -18.9], [33.7, -24.1], [37.2, -30], [41.7, -37.3], [47.9, -47.9]], TURF_CORNER = [66.5, -66.5];
/** Round the turf, from its middle behind home and back there. What lies between it and the wall is the warning track. */
export function turfEdge() {
  const foul = new THREE.CatmullRomCurve3([...TURF.slice(1).map(([x, z]) => new THREE.Vector3(-x, 0, z)).reverse(), ...TURF.map(([x, z]) => new THREE.Vector3(x, 0, z))], false, 'centripetal').getPoints(TURF.length * 16);
  const right = [...foul.slice(foul.length >> 1), new THREE.Vector3(TURF_CORNER[0], 0, TURF_CORNER[1]), ...Array.from({ length: 81 }, (_, i) => edge(Q * (1 - i / 80), -TRACK))];
  return [...right, ...right.slice(1, -1).reverse().map((p) => new THREE.Vector3(-p.x, 0, p.z))];
}
/** The other white lines, of the sizes in the rule book, which the photos agree with but for `coach.off` and where those boxes begin and end: that is off the photos. `arc`: how far from the mound the one round the infield is. `coach`: the boxes beside first and third, how far from the foul line, how deep, and from where to where along it, counted from home. `lane`: the runner's, how far outside the line to first, and from where to where along it. */
export const LINES = { arc: 28.96, coach: { off: 4.7, deep: 3.05, from: 21.9, to: 27.9 }, lane: { off: 0.91, from: 13.72, to: 27.43 } };
/** Photos: where the middle of the dugout on the first-base side is, by the angle a of `frame`. */
export const DUGOUT = 2.55;
/** How high the foul poles are (photos), and what is painted on the fence (photos): how high the digits are and how far from the pole the middle of them is. */
export const POLE_H = 20.5, SIGN = { high: 0.55, off: 1.2 };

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
/** Metres: how deep a row is in the decks of this dome (plan.ts goes by it for home runs that come down in the lowest one), and how much of a row a seat takes. */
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
