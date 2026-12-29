// Dump the shared ground plan (web/src/outline.ts) for build_stadium.py.  node blender/export-plan.mjs <out.json>
import { writeFileSync } from 'node:fs';
const o = await import('../web/src/outline.ts'), Q = Math.PI / 4, CLEAR = 0.42; // the last: how thick the wall round the field is
/** `n` + 1 points of a line, the edge of the field unless told otherwise, evenly spaced in its own measure: [place, x, z, way out x, z, more], where `more` depends on what they are for. */
const ring = (from, len, n, line = o.EDGE, more = () => 0) => Array.from({ length: n + 1 }, (_, i) => { const a = from + (len * i) / n, f = line.at(a); return [a, f.x, f.z, f.nx, f.nz, more(a, f)]; });
const deck = (t, inside) => ({ ...t, line: undefined, inside, ring: ring(t.from, t.to - t.from, 132, t.line, (a, f) => (inside ? o.hallBehind(f) : 0)) /* more: how far behind there the building ends */, aisles: o.aisles(t),
  // where each row goes, along its front and along its back; the first of a deck at the wall begins right behind that
  rows: Array.from({ length: t.rows }, (_, r) => [0, 1].map((k) => o.spans(t, r, t.g + (r + k) * t.tread, CLEAR))), start: t.cut ? o.spans(t, 0, CLEAR + 0.03, CLEAR) : null });
const [low] = o.INFIELD, onLow = (p) => o.slope(low, o.depth(low, p.x, p.z));
const pole = [1, -1].map((s) => o.edge(s * Q)), corner = ring(o.WING, 0.2, 200).reduce((p, q) => (Math.abs(q[1]) > Math.abs(p[1]) ? q : p))[0]; // the corner past the pole is where the field is widest
writeFileSync(process.argv[2], JSON.stringify({ infield: o.INFIELD.map((t) => deck(t, true)), outfield: o.OUTFIELD.map((t) => deck(t, false)), wing: o.WING, corner,
  fence: ring(-Q, 2 * Q, 72), foul: ring(Q, 1.5 * Math.PI, 144, o.EDGE, (a) => o.wallTop(a)), /* more: how high the wall is there */ ledge: ring(-o.WING, 2 * o.WING, 74),
  curb: ring(corner, 2 * Math.PI - 2 * corner, 200, o.EDGE, (a) => [o.wallTop(a), onLow(o.edge(a, 0.72))]), // more: that, and how high the rows behind it are
  hall: ring(o.HALL.start, o.HALL.end - o.HALL.start, 200, o.HALL), walk: o.WALK, dugout: o.DUGOUT, passage: o.PASSAGE, ribbonAt: ring(o.RIBBON.to, -2 * o.RIBBON.to, 48, o.INFIELD[1].line) /* from left to right as it is read */, ribbon: o.RIBBON.high,
  net: ring(2.25, 2 * Math.PI - 4.5, 40), poles: pole.map((p) => [p.x, p.z]), aisle: o.AISLE, cf: o.FENCE.centre, wall: o.WALL, poleHigh: o.POLE_H, ground: o.GROUND }));
console.log('seats', o.TIERS.map((t, i) => o.seating().filter((s) => s.tier === i).length).join(' + '), 'aisles', o.TIERS.map((t) => o.aisles(t).length).join(' + '), 'corner', corner);
