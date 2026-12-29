// Dump the shared ground plan (web/src/outline.ts) for build_stadium.py.  node blender/export-plan.mjs <out.json>
import { writeFileSync } from 'node:fs';
const o = await import('../web/src/outline.ts'), Q = Math.PI / 4, START = o.WALL.thick + 0.03; // the last: how far behind the line of a deck that the wall cuts off its first strip begins
/** `n` + 1 points of a line, the edge of the field unless told otherwise, evenly spaced in its own measure: [place, x, z, way out x, z, more], where `more` depends on what they are for. */
const ring = (from, len, n, line = o.EDGE, more = () => 0) => Array.from({ length: n + 1 }, (_, i) => { const a = from + (len * i) / n, f = line.at(a); return [a, f.x, f.z, f.nx, f.nz, more(a, f)]; });
const deck = (t, inside) => ({ ...t, line: undefined, inside, ring: ring(t.from, t.to - t.from, 132, t.line, (a, f) => o.hallBehind(f)) /* more: how far behind there the building ends */, aisles: o.aisles(t),
  // where each row goes, along its front and along its back; a deck that the wall cuts off starts with a strip right behind that
  rows: Array.from({ length: t.rows }, (_, r) => [0, 1].map((k) => o.spans(t, r, t.g + (r + k) * t.tread, o.WALL.thick))), start: t.cut ? { g: START, spans: o.spans(t, 0, START, o.WALL.thick) } : null });
/** The walk behind the lowest deck of the outfield, as a ring along the fence: over the last 0.1 of its measure (guessed) it turns to lie beside the infield's, square to the side but for a twentieth. More: how far behind the fence it begins, where the rows end, how high they are there, and where the building ends. */
const [out] = o.OUTFIELD, BACK = out.g + out.rows * out.tread, walkOut = ring(out.from, out.to - out.from, 200, out.line).map(([a, x, z, nx, nz]) => {
  const s = Math.sign(x) || 1, w = Math.max(0, 1 - (out.to - Math.abs(a)) / 0.1); [nx, nz] = [nx + (s - nx) * w, nz + (-0.05 - nz) * w]; const l = Math.hypot(nx, nz), f = { x, z, nx: nx / l, nz: nz / l };
  const g = Math.min(BACK, f.nx * s > 0.01 ? (out.side.x - s * x) / (f.nx * s) : BACK); return [a, x, z, f.nx, f.nz, [g, o.slope(out, g), o.hallBehind(f)]];
});
/** The grey wall over one of the walls of the building. The way out is the one from the edge of the roof. More: how high its bend and its top are, and how far in it leans. */
const grey = (line) => ring(line.start, line.end - line.start, 200, line).map(([a, x, z, nx, nz]) => { const w = o.greyWall({ x, z, nx, nz }); return [a, x, z, w.nx, w.nz, [w.bend, w.top, w.over]]; });
const posts = Math.floor(o.REAR.end / o.POSTS.every), [low] = o.INFIELD, onLow = (p) => o.slope(low, o.depth(low, p.x, p.z));
const pole = [1, -1].map((s) => o.edge(s * Q)), seats = o.seating();
writeFileSync(process.argv[2], JSON.stringify({ infield: o.INFIELD.map((t) => deck(t, true)), outfield: o.OUTFIELD.map((t) => deck(t, false)),
  fence: ring(-Q, 2 * Q, 72), foul: ring(Q, 1.5 * Math.PI, 144, o.EDGE, (a) => o.wallTop(a)), /* more: how high the wall is there */
  curb: ring(o.CORNER_AT, 2 * Math.PI - 2 * o.CORNER_AT, 200, o.EDGE, (a) => [o.wallTop(a), onLow(o.edge(a, o.WALL.kerb))]), // more: that, and how high the rows behind it are
  hall: ring(o.HALL.start, o.HALL.end - o.HALL.start, 200, o.HALL), rear: ring(o.REAR.start, 2 * o.REAR.end, 160, o.REAR), grey: [grey(o.REAR), grey(o.HALL)], lean: o.LEAN, face: o.HALL_FACE, walkOut, terrace: o.TERRACE, towers: o.TOWERS, lift: o.LIFT, opening: o.OPENING, posts: { ...o.POSTS, at: ring(-posts * o.POSTS.every, 2 * posts * o.POSTS.every, 2 * posts, o.REAR) }, walk: o.WALK, rooms: o.ROOMS, dugout: o.DUGOUT, passage: o.PASSAGE, ribbonAt: ring(o.RIBBON.to, -2 * o.RIBBON.to, 48, o.INFIELD[1].line) /* from left to right as it is read */, ribbon: o.RIBBON.high,
  net: ring(2.25, 2 * Math.PI - 4.5, 40), poles: pole.map((p) => [p.x, p.z]), aisle: o.AISLE, wall: o.WALL, poleHigh: o.POLE_H, ground: o.GROUND }));
console.log('seats', o.TIERS.map((t, i) => seats.filter((s) => s.tier === i).length).join(' + '), 'aisles', o.TIERS.map((t) => o.aisles(t).length).join(' + '));
