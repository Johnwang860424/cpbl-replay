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
/** How high the wall is. Published: `fence`, between the foul poles and on to the corner just past each (also by ltsports.com.tw and sports.ltn.com.tw; the photos show 3.2). Photos: `foul`, round the rest, but see wallTop; `band`, the yellow along the top of the fence. Guessed: `thick`; `kerb`, how far behind its front the kerb ends that closes off the rows it cuts. */
export const WALL = { fence: 3.5, foul: 1.25, band: 0.28, thick: 0.42, kerb: 0.72 };
/** Photos, x and z on the first-base side: the corner a little past the pole, up to which the wall is as high as the fence, that wall from there toward home, and how high it is at some z: it climbs along the stands to that corner. */
const CORNER = [73.9, -67.6], FOUL = [[63.3, -56.9], [56.8, -50.2], [52.4, -44.3], [48.5, -38.5], [45.6, -34], [43, -30], [38.8, -23.2], [36.1, -16.9], [33.2, -10.9], [30, -4.8], [26.2, 1.3], [21.1, 6.5], [15.1, 11.4], [8.1, 16.3]];
const CLIMB = [[-35.5, WALL.foul], [-44.3, 2.3], [-50, 2.4], [CORNER[1], 6.2]];

/**
 * The edge of the field as one closed curve: the foot of the fence and of the wall in foul ground. The lowest deck of the outfield is set behind it along its normals; all others have lines of their own.
 * Angle a: 0 = centre field, +-PI/4 = foul poles, +-PI = behind home; between those it goes evenly along the wall.
 */
const outline = (() => {
  const at = ([x, z]: number[]) => new THREE.Vector3(x, 0, z), polar = ([deg, r]: number[]) => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)], other = ([x, z]: number[]) => [-x, z];
  const right = [...FENCE.between, [45, FENCE.line]].map(polar), line = (pts: number[][]) => new THREE.CatmullRomCurve3(pts.map(at), false, 'centripetal');
  const fence = line([...[...right, CORNER].map(other).reverse(), [0, -FENCE.centre], ...right, CORNER]), foul = line([CORNER, ...FOUL, [0, FENCE.back], ...FOUL.map(other).reverse(), other(CORNER)]);
  const M = 1600, f = fence.getLength() / 2, all = f + foul.getLength() / 2;
  const half = Array.from({ length: M / 2 + 1 }, (_, i) => { const s = (i / (M / 2)) * all; return s <= f ? fence.getPointAt(0.5 + s / f / 2) : foul.getPointAt((s - f) / (all - f) / 2); }), pts = [...half, ...half.slice(1, -1).reverse().map((p) => new THREE.Vector3(-p.x, 0, p.z))];
  let pole = 0; for (let i = 0; i < M / 2; i++) { const p = pts[i].x + pts[i].z, q = pts[i + 1].x + pts[i + 1].z; if (p < 0 && q >= 0) { pole = (i + p / (p - q)) / M; break; } } // where it crosses the foul line
  return { pts, pole, M, corner: f / all / 2 };
})();
/** Where on the edge the corner past the pole is, by the angle a of `frame`. */
export const CORNER_AT = Q + ((outline.corner - outline.pole) / (0.5 - outline.pole)) * (Math.PI - Q);
/** A point of a line and the way out there, away from the field: square to it, unless `through` was told otherwise. */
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
/** How high the foul poles are (photos), and what is painted on the fence (photos): how high the digits are and how far from the pole the middle of them is. */
export const POLE_H = 20.5, SIGN = { high: 0.55, off: 1.2 };

/** What a deck of the stands runs along: `at` gives its point for every place from `start` to `end`, in whatever measure suits the line. A closed one goes on over its end. */
export interface Line { start: number; end: number; closed: boolean; at(a: number): Frame }
/** The edge of the field itself, by the angle a of `frame`. */
export const EDGE: Line = { start: -Math.PI, end: Math.PI, closed: true, at: frame };
/**
 * A line round behind home and along both sides, or round centre field, through points x and z on the first-base side, the first of them right behind home or in centre field. A place on it is how many metres it is from there, less than none on the third-base side.
 * `slant`: a deck on it does not end square to it: over the last `over` metres the way out turns to [x, z]. Where that gets less than a metre further from the line, the rows are narrower: at the ends of the middle deck, by a third. Photos: that these decks end aslant; the numbers follow from where their backs end.
 */
function through(points: number[][], slant?: { over: number; x: number; z: number }): Line {
  const v = ([x, z]: number[]) => new THREE.Vector3(x, 0, z), curve = new THREE.CatmullRomCurve3([...points.slice(1).reverse().map(([x, z]) => v([-x, z])), ...points.map(v)], false, 'centripetal'); curve.arcLengthDivisions = 2000;
  const back = points[0][1] < 0 ? -1 : 1, end = curve.getLength() / 2, M = Math.ceil(end * 4), pts = Array.from({ length: M + 1 }, (_, i) => curve.getPointAt(0.5 + i / M / 2)), get = (i: number) => (i < 0 ? new THREE.Vector3(-pts[-i].x, 0, pts[-i].z) : pts[Math.min(i, M)]);
  return { start: -end, end, closed: false, at(a) {
    const s = a < 0 ? -1 : 1, f = Math.min(1, Math.abs(a) / end) * M, i = Math.min(M - 1, Math.floor(f)), p = get(i).clone().lerp(get(i + 1), f - i), d = get(i + 16).clone().sub(get(i - 16)).normalize() /* over 8 m: what a wall does in short bends, the rows behind it do not */;
    const w = slant ? Math.max(0, 1 - (end - Math.abs(a)) / slant.over) : 0; return { x: s * p.x, z: p.z, nx: s * back * (-d.z + (slant ? (slant.x + d.z) * w : 0)), nz: back * (d.x + (slant ? (slant.z - d.x) * w : 0)) };
  } };
}

/** One deck of the stands. Its seats, steps, aisles, wells and strip of the baked light follow from here, and so does its front rail, but for the lowest of the infield, whose rail stands on the kerb behind the wall, and the lowest of the outfield, which has none. */
export interface Tier {
  /** What its front runs along, and between which places: on a closed line `to` may lie past the end of it. */
  line: Line; from: number; to: number;
  /** How far inside its ends the seats and the aisles stop, in the measure of the line. */
  free: { seats: number; aisles: number };
  /** Metres: how far behind the line its first row begins, how high that is, how deep a row is and how much higher the next one. */
  g: number; y: number; rows: number; tread: number; rise: number;
  /** Metres from one aisle to the next, AISLE.back behind the line; `middle`: one of them is in the middle of the deck, and not half that far to both sides of it. */
  every: number; middle?: boolean;
  /** Metres: how much of a row a seat takes, if not SEAT. */
  seat?: number;
  /** Its rows run on past the wall of the field, which cuts them off. */
  cut?: boolean;
  /** Its rows end at a wall that goes back along the side of it: at `x` where z is `z`, and `lean` further out for every metre toward home. */
  side?: { x: number; z: number; lean: number };
  /** Where some of its rows are left out: from one place on the line to another, on both sides if they are not round the middle, and from which row to which. `lean`: how much further along the line that is for every metre back; `once`: only there, not on the other side too. */
  holes?: { from: number; to: number; row0: number; row1: number; lean?: number; once?: boolean }[];
  /** How high the top and the bottom of its front are, if it hangs over another one. */
  front?: { top: number; bottom: number };
  /** At its front every aisle begins in a well, by which one comes in: how many rows it takes up, and half its width, in the measure of the line. */
  well?: { rows: number; half: number };
  /** The background for the batter: up to this far from its middle, in the measure of the line, its chairs are black and nobody sits in them. */
  dark?: number;
}
/** Metres: how much of a row a seat takes, unless its deck says otherwise. */
export const SEAT = 0.56;

// The infield has the decks of the Taipei Dome. "Photos" are the two named above: points that both show were intersected, good to about 0.3 m, and 0.5 m up in the corners. "Guessed" is what neither shows.
/** Photos: the fronts of the four upper decks. Their parts behind home are in neither picture: guessed, but that the pictures were taken from the front of the middle one. */
const MID = through([[0, 36.3], [13, 34.2], [24, 30], [33.4, 23.6], [39.3, 18], [46, 8.4], [53.6, -4.2], [59.6, -15.5], [62.2, -23], [64.4, -30.4], [66.2, -43.7], [66.7, -50], [68, -56.4], [69.8, -62]], { over: 5.5, x: 1, z: -0.9 });
const CLUB = through([[0, 43.5], [13.1, 41.9], [23.4, 37.5], [31, 32.7], [44, 24.5], [55.2, 14], [59.9, 4.7], [62.9, -1.4], [66, -8.2], [68.6, -15.4]], { over: 6, x: 1.06, z: 0 });
const HIGH = through([[0, 52.5], [14, 51.5], [28, 48.2], [41.3, 39.5], [51, 29], [61.1, 13.5], [67.5, 3.4], [71.2, -2.3], [74.4, -8.2], [75.9, -13.6]], { over: 6, x: 1.05, z: 0 }), TOP = through([[0, 62], [20, 58.8], [36.1, 52.1], [44, 47], [53.3, 40.2], [58.9, 34.1], [65.1, 26.6], [70.4, 19.6], [75, 12.8]]);
/** Photos: the front of the lowest one. Behind home and past the dugouts it is the wall; then the wall turns away from the rows, which go on straight ahead and end where it cuts them off. */
const LOW = through([[0, FENCE.back], ...FOUL.slice(7).reverse(), [38.6, -24], [41.4, -34.5], [43.2, -46], [43.7, -56], [43.7, -68]]);
/** Photos: beside each dugout, on the side of home, a passage at the level of the field goes in under the stands; both by where they lie on LOW. `rows`: how many of the deck each takes up; `roof`: from how far behind the wall to how far, and how high it is; `lean` as in `holes`. Guessed: how thick the roof is. */
export const DUGOUT = { from: 16.4, to: 36, rows: 6, roof: { from: 3.1, to: 6.1, high: 1.55, thick: 0.3 } }, PASSAGE = { from: 10.2, to: 16.4, rows: 19, lean: -0.1 };
/** The walk behind the lowest deck, in infield and outfield. Photos: how high it is, and the columns along it, how far behind the deck and how thick (their radius). Guessed: `deep`, how deep it is in the infield, up to a wall of its own; in the outfield it goes back to the wall of the building. */
export const WALK = { high: 6.3, deep: 8, column: { behind: 0.9, radius: 0.55 } };
/** The rooms behind a glass front in the club deck behind home, by where they lie on CLUB. Photos: that they are there, behind its first rows. Guessed: from where to where, behind which row, and how high the glass is. */
export const ROOMS = { from: -45, to: 45, row: 3, glass: 2.6 };
/** What closes the building off behind the infield. Photos: the sides, from the last deck to the pole. Guessed: behind home; but it is 170 m wide inside, as published. */
export const HALL = through([[0, 76.4], [20, 74.4], [40, 68], [60, 56], [74.5, 40.5], [83.2, 24], [84.8, 8], [84.8, -10], [84.4, -25.7], [83.4, -42.5], [82.3, -58.9], [80.6, -74.6]]);
const ROWS = { free: { seats: 0.4, aisles: 6.5 } }, over = (line: Line) => ({ line, from: line.start, to: line.end, ...ROWS });
/** What that wall looks like from the field. Photos: the white band along it, from how high to how high. What is above that, see greyWall. */
export const HALL_FACE = { band: [21.6, 23] };
/** Published: how many seats each deck has (13,423, 9,209, 1,570 and, for the two highest together, 7,179); web/stands.test.mjs holds these against that. Photos: how high they are; along the sides, how deep and how steep the two lowest are and that the middle one has fewer rows by the poles; how far apart its aisles are. Guessed: how many rows the others have and how steep they are, the other aisles, and all of them behind home. */
export const INFIELD: Tier[] = [
  { ...over(LOW), g: 1.2, y: 1, rows: 40, tread: 0.82, rise: 0.126, every: 11, cut: true, holes: [{ from: PASSAGE.from, to: PASSAGE.to, row0: 0, row1: PASSAGE.rows, lean: PASSAGE.lean }, { from: DUGOUT.from - 1, to: DUGOUT.to, row0: 0, row1: DUGOUT.rows }] },
  { ...over(MID), g: 0.25, y: 11.3, rows: 18, tread: 0.82, rise: 0.36, every: 13, front: { top: 11.7, bottom: 10.5 }, holes: [{ from: 118, to: 140, row0: 14, row1: 18 }] },
  { ...over(CLUB), g: 0.25, y: 20.9, rows: 7, tread: 0.95, rise: 0.42, every: 13, front: { top: 21.2, bottom: 20.1 }, holes: [{ from: ROOMS.from, to: ROOMS.to, row0: ROOMS.row, row1: 7 }] },
  { ...over(HIGH), g: 0.25, y: 27.3, rows: 7, tread: 0.85, rise: 0.45, every: 13, front: { top: 27.6, bottom: 26.3 } },
  { ...over(TOP), g: 0.25, y: 33.9, rows: 13, tread: 0.82, rise: 0.52, every: 13, front: { top: 34.2, bottom: 33.1 } },
];
/** The LED ribbon, which takes up the front of the middle deck. Photos: how far it goes to each side of the middle behind home. */
export const RIBBON = { to: 24, high: INFIELD[1].front!.top - INFIELD[1].front!.bottom };
// The outfield has them too, measured the same way, each point as it is on both sides together: good to about 0.5 m, and 1 m along the fronts between them.
/** Photos: the wall behind the stands of the outfield, which goes on from where HALL ends: between the foot of the seams of the grey wall and the green posts, which were found 1 to 3 m apart though they stand in one row. Guessed: between the last seam (x 70) and that end; the towers stand in front of it there. */
export const REAR = through([[0, -143.4], [15.4, -141.8], [30.4, -138.2], [44.9, -132.7], [58.4, -125.4], [64.6, -120.7], [70.2, -115.7], [75.6, -108], [79.4, -98], [80.9, -86], [80.6, -74.6]]);
/** Photos: the fronts of the two decks over the lowest, which itself runs along the fence, up to the corners past the poles. */
const MID_OUT = through([[0, -127.5], [15.4, -126], [30, -122], [45, -115.1], [57, -106], [66, -98.4]]), CLUB_OUT = through([[0, -136.5], [16.5, -134.5], [37, -126.3], [50, -118.5], [61, -110], [70, -103]]);
const FENCE_LINE: Line = { start: -CORNER_AT, end: CORNER_AT, closed: false, at: frame }, EVEN = { every: 14.6, middle: true };
/** Published: how many seats each has (3,826, 5,034 and 334). Photos: how high they are, how many rows and how wide a seat, how far apart the aisles, the wall beside each, the wells, the black seats in centre field, and the way in for vehicles in right centre, up to the last two rows. Guessed: the rows of the club deck and their wide seats, which stand on a balcony before its rooms. */
export const OUTFIELD: Tier[] = [
  { line: FENCE_LINE, from: -CORNER_AT, to: CORNER_AT, free: { seats: 0.004, aisles: 0.08 }, g: 0.9, y: 2.8, rows: 12, tread: 0.8, rise: 0.24, ...EVEN, seat: 0.52, side: { x: 75.3, z: -80, lean: 0 }, dark: 0.115, holes: [{ from: 0.465, to: 0.557, row0: 0, row1: 10, once: true }] },
  { ...over(MID_OUT), g: 0.25, y: 9.6, rows: 19, tread: 0.77, rise: 0.455, ...EVEN, seat: 0.48, side: { x: 66, z: -98.4, lean: 0.08 }, dark: 14, front: { top: 9.9, bottom: 8.5 }, well: { rows: 5, half: 1.6 } },
  { ...over(CLUB_OUT), g: 0.3, y: 23.3, rows: 2, tread: 0.9, rise: 0.3, ...EVEN, seat: 0.8, front: { top: 23.6, bottom: 22.8 } },
];
/** Over the outfield's club deck. Photos: the white band along the front of the roof over it, from how high to how high. Guessed: how far behind the front of the deck that and the glass of its rooms are. */
export const TERRACE = { band: [26.3, 29], front: 0.3, glass: 3.2 };
/** What stands between infield and outfield behind each pole, x and z on the first-base side. Photos: the front of the low part, from the pole to the tall one, and that of the tall one; how high their undersides are, the edge of the floor on them and their tops; the blue columns below them (WALK.column says how thick). `wall`: the white wall from the tall one to the middle deck and back along the end of its rows, from which row on, and how far it goes up over the last (photos). */
export const TOWERS = { low: [[74.2, -74.8], [73.4, -82.8]], tall: [[73.8, -83.5], [71.1, -96.8]], under: 8.5, floor: 9.9, tops: [17.7, 26.7], wall: { row: 6, over: 0.4 }, columns: [[76.4, -76.5], [76.4, -91]] };
/** Photos: the steel frame of a lift between tower and middle deck on the third-base side, two of its corners, x and z, and how high it is. */
export const LIFT = { from: [-71.4, -97.3], to: [-68.1, -100.6], top: 29 };
/** Photos: the opening in the grey wall over each tower, black behind: between which z on REAR, and from where to where on the part that leans in, 0 at its bend and 1 at its top. */
export const OPENING = { from: -84, to: -97, low: 0.05, high: 0.5 };
/** Photos: the green posts behind the middle deck of the outfield: how far apart along REAR, how thick (their radius); guessed: how far before it. */
export const POSTS = { every: 7.8, before: 0.6, radius: 0.35 };
export const TIERS: Tier[] = [...INFIELD, ...OUTFIELD];

/** The underside of the roof: how high it is at x and z, and its edge, |x / a|^n + |(z + 16) / b|^n = 1, squarer toward the outfield than behind home. Published: 74.5 m at its highest. Photos: everything else, by the prototype (#76), whose formula fitted both; `off`: how far below the middle of its tubes the grey wall ends, which at its lowest, at the sides, is then 39.5 m up, and 61 in centre field. */
export const ROOF = { a: 81.5, b: 115, z: -16, n: { out: 2.3, home: 1.5 }, off: 0.4 };
export const roofAt = (x: number, z: number) => 74.5 - 13.2 * ((z - ROOF.z) / ROOF.b) ** 2 - 35 * (x / 82) ** 2;
const RIM = Array.from({ length: 1440 }, (_, i) => { const a = (i / 1440) * 2 * Math.PI, s = Math.sin(a), c = Math.cos(a), k = 2 / (c > 0 ? ROOF.n.out : ROOF.n.home); return { x: Math.sign(s) * ROOF.a * Math.abs(s) ** k, z: ROOF.z - Math.sign(c) * ROOF.b * Math.abs(c) ** k }; });
/** The grey wall goes straight up from REAR, and from the last decks of the infield on from HALL, to a bend, and leans in from there to the edge of the roof. Photos: how high the bend is, by x on REAR; along the sides it is the top of the white band. */
const BEND = [[0, 52.5], [37.5, 51], [46, 49.5], [52, 47], [58.5, 43.9], [64.6, 39.4], [70.2, 35], [79.4, 26], [80.6, HALL_FACE.band[1]]];
/** Photos: `bow`, how much of the lean comes late (1: none, all of it at one slope), by eye. Guessed: that the wall begins to lean over `over` metres, from the z `from` on. */
export const LEAN = { from: -14, over: 18, bow: 1.5 };
/** That wall over a point of REAR or HALL: how high its bend and its top are, how far in it leans, and the way out there from its top. */
export function greyWall(f: Frame) {
  let near = RIM[0], best = Infinity; for (const p of RIM) { const d = Math.hypot(p.x - f.x, p.z - f.z); if (d < best) { best = d; near = p; } }
  const x = Math.abs(f.x), i = f.z > LEAN.from ? -1 : BEND.findIndex(([to]) => x <= to), [x0, y0] = BEND[Math.max(0, i - 1)], [x1, y1] = BEND[i < 0 ? BEND.length - 1 : i];
  const over = best * THREE.MathUtils.clamp((LEAN.from - f.z) / LEAN.over, 0, 1), l = over ? best : Math.hypot(f.nx, f.nz);
  return { bend: i <= 0 ? y1 : y0 + ((x - x0) / (x1 - x0)) * (y1 - y0), top: roofAt(near.x, near.z) - ROOF.off, over, nx: (over ? f.x - near.x : f.nx) / l, nz: (over ? f.z - near.z : f.nz) / l };
}

/** A place on the line of a deck, told so that it lies between its ends if the deck goes there. */
const onto = (t: Tier, a: number) => (t.line.closed && a < t.from ? a + t.line.end - t.line.start : a);
/** How far along a deck a place on its line is: 0 at one end, 1 at the other. */
export function share(t: Tier, a: number) { return (onto(t, a) - t.from) / (t.to - t.from); }
const wells = new WeakMap<Tier, number[]>();
/** Between which places a deck has its row `row`, looked at `g` metres behind its line and, where the wall of the field cuts it off, at least `clear` metres behind that. From a wall at its side it keeps `clear` less the thickness of the wall of the field. */
export function spans(t: Tier, row: number, g: number, clear = 0): [number, number][] {
  const off = (a: number) => { const p = behind(t.line.at(a), g); return (!!t.cut && clearance(p.x, p.z).gap > -clear) || (!!t.side && Math.abs(p.x) > t.side.x + (p.z - t.side.z) * t.side.lean - Math.max(0, clear - WALL.thick)); }, mid = (t.from + t.to) / 2;
  const reach = (end: number) => { if (!off(end)) return end; let a = mid, b = end; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (off(m)) b = m; else a = m; } return a; }; // a wall cuts a row once on each side
  let out: [number, number][] = [[reach(t.from), reach(t.to)]]; const without = (a: number, b: number) => { out = out.flatMap(([p, q]) => ([[p, Math.min(q, a)], [Math.max(p, b), q]] as [number, number][]).filter(([x, y]) => y > x)); };
  for (const h of t.holes ?? []) { if (row < h.row0 || row >= h.row1) continue; const k = (h.lean ?? 0) * g, there = [h.from + k, h.to + k]; without(there[0], there[1]); if (h.from >= mid && !h.once) without(2 * mid - there[1], 2 * mid - there[0]); }
  if (t.well && row < t.well.rows) { let ways = wells.get(t); if (!ways) wells.set(t, (ways = aisles(t).map((w) => w.a))); for (const a of ways) without(a - t.well.half, a + t.well.half); }
  return out;
}

/** How high the rows of a deck are `g` metres behind its line, from nosing to nosing: at that height or a little below it there is a row. */
export function slope(t: Tier, g: number) { return t.y + Math.max(0, (g - t.g) / t.tread) * t.rise; }
/** How far a point is behind the line of a deck. */
export function depth(t: Tier, x: number, z: number) { const { start, end, at } = t.line; let best = 1e9; for (let i = 0; i <= 800; i++) { const f = at(start + (i / 800) * (end - start)); best = Math.min(best, Math.hypot(f.x - x, f.z - z)); } return best; }
const lines = new WeakMap<Line, { a: number; f: Frame }[]>();
/** The row of a deck at a point, how high it is there, or null if it has none there. */
export function rowAt(t: Tier, x: number, z: number) {
  const { start, end, at } = t.line, N = 800, side = (f: Frame) => (x - f.x) * f.nz - (z - f.z) * f.nx; let on = lines.get(t.line); if (!on) lines.set(t.line, (on = Array.from({ length: N + 1 }, (_, i) => { const a = start + (i / N) * (end - start); return { a, f: at(a) }; }))); let { a, f } = on[0], s = side(f);
  for (let i = 1; i <= N; i++) {
    const { a: b, f: q } = on[i], u = side(q), k = s / (s - u);
    if (s > 0 !== u > 0) { const g = ((x - f.x) * f.nx + (z - f.z) * f.nz) / (f.nx ** 2 + f.nz ** 2), row = Math.floor((g - t.g) / t.tread), place = a + (b - a) * k; if (row >= 0 && row < t.rows && spans(t, row, g, WALL.thick).some(([from, to]) => place > from && place < to)) return { row, y: t.y + row * t.rise }; }
    a = b; f = q; s = u;
  }
  return null;
}
/** How far behind a point of a deck's line the building ends. */
export function hallBehind(f: Frame) { return Math.min(...[HALL, REAR].map((wall) => reaches(f, wall))); }
/** How far it is from a point of a line, the way out from there, to another line. */
export function reaches(f: Frame, { start, end, at }: Line) {
  const N = 400; let best = Infinity, p = at(start);
  for (let i = 1; i <= N; i++) { const q = at(start + (i / N) * (end - start)), ex = q.x - p.x, ez = q.z - p.z, det = f.nz * ex - f.nx * ez, g = (ex * (p.z - f.z) - ez * (p.x - f.x)) / det, k = (f.nx * (p.z - f.z) - f.nz * (p.x - f.x)) / det; if (g > 0 && k >= 0 && k <= 1) best = Math.min(best, g); p = q; }
  return best;
}

/** How far behind the line of a deck its aisles are spaced, and half the width of an aisle. */
export const AISLE = { back: 10, half: 0.6 };
export interface Aisle extends Frame { a: number }
/** The aisles of a deck, evenly to both sides of its middle: where each crosses the line they are spaced along, and the way up it, one metre long. */
export function aisles(t: Tier): Aisle[] {
  const { start, end, at } = t.line, N = 800, step = (end - start) / N, mid = (t.from + t.to) / 2, ways: Aisle[] = [];
  const put = (a: number) => { const f = at(a), q = behind(f, AISLE.back), l = Math.hypot(f.nx, f.nz); ways.push({ a, x: q.x, z: q.z, nx: f.nx / l, nz: f.nz / l }); }; if (t.middle) put(mid);
  for (const side of [-1, 1]) {
    let run = t.middle ? 0 : t.every / 2, before = behind(at(mid), AISLE.back);
    for (let a = mid + side * step; a >= t.from + t.free.aisles && a <= t.to - t.free.aisles; a += side * step) { const q = behind(at(a), AISLE.back); run += before.distanceTo(q); before = q; if (run > t.every) { run = 0; put(a); } }
  }
  return ways.sort((p, q) => p.a - q.a);
}
/** `a` is the place on the line of its deck, `tier` which deck of the list that is; `dark`: one of the black ones that stay empty. */
export interface SeatSpot { p: THREE.Vector3; a: number; tier: number; row: number; dark: boolean }
export function seating(tiers = TIERS): SeatSpot[] {
  const spots: SeatSpot[] = [], N = 240;
  tiers.forEach((t, tier) => {
    const ways = aisles(t), { at } = t.line, seat = t.seat ?? SEAT, mid = (t.from + t.to) / 2, step = (t.to - t.from) / N, pieces = Array.from({ length: N }, (_, i) => { const a0 = t.from + i * step; return { a0, f0: at(a0), f1: at(a0 + step) }; });
    for (let row = 0; row < t.rows; row++) {
      let carry = 0; const g = t.g + row * t.tread + 0.5, y = t.y + row * t.rise, there = spans(t, row, g, 1.1);
      for (const { a0, f0, f1 } of pieces) {
        const p = behind(f0, g, y), q = behind(f1, g, y), L = p.distanceTo(q); let d = carry;
        for (; d < L; d += seat) {
          const a = a0 + (step * d) / L; if (!there.some(([from, to]) => a >= from + t.free.seats && a <= to - t.free.seats)) continue;
          const c = p.clone().lerp(q, d / L);
          if (ways.some((w) => { const x = c.x - w.x, z = c.z - w.z, off = Math.abs(x * w.nz - z * w.nx); return off < AISLE.half && x * w.nx + z * w.nz > -AISLE.back; /* not the far side of the field */ })) continue;
          spots.push({ p: c, a, tier, row, dark: !!t.dark && Math.abs(a - mid) < t.dark });
        }
        carry = d - L;
      }
    }
  });
  return spots;
}
