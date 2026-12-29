// That every deck of the stands has a shape, ends and heights of its own: seats, aisles and the places in the baked light come from its entry in the list alone.
// The decks here are made up, so that where things belong can be worked out by hand; the ones of the site are in TIERS (src/outline.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aisles, seating, share } from './src/outline.ts';

const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} instead of ${b}`);
/** Along z = 50 from x = -100 to 100, looking at home: a place on it is its x. Seats only from 20 to 60. */
const straight = { line: { start: -100, end: 100, closed: false, at: (x) => ({ x, z: 50, nx: 0, nz: 1 }) }, from: 20, to: 60, free: { seats: 0, aisles: 1 }, g: 2, y: 10, rows: 3, tread: 1, rise: 0.5, every: 12 };
/** Round home, 80 m from it: a place on it is the bearing in degrees, 0 toward centre field. From 90 round behind home to 270. */
const round = { line: { start: -180, end: 180, closed: true, at: (d) => { const a = (d * Math.PI) / 180, x = Math.sin(a), z = -Math.cos(a); return { x: 80 * x, z: 80 * z, nx: x, nz: z }; } }, from: 90, to: 270, free: { seats: 1, aisles: 3 }, g: 0, y: 3, rows: 2, tread: 0.8, rise: 0.4, every: 12, portal: { row0: 0, row1: 0, half: 2 } };
const seats = seating([straight, round]), of = (tier) => seats.filter((s) => s.tier === tier);

test('a straight deck has its seats in straight rows, between its ends and nowhere else', () => {
  const s = of(0); assert.ok(s.length > 150, `${s.length} seats`);
  for (const { p, row } of s) { near(p.z, 50 + 2 + row + 0.5, 'z'); near(p.y, 10 + row / 2, 'height'); assert.ok(p.x >= 20 && p.x <= 60, `x ${p.x}`); }
  assert.ok(Math.min(...s.map(({ p }) => p.x)) < 22.2 && Math.max(...s.map(({ p }) => p.x)) > 57.8, 'it reaches both its ends, but for an aisle there'); assert.deepEqual([...new Set(s.map((x) => x.row))], [0, 1, 2]);
});
test('a round deck beside it keeps to its own curve, and goes on over the seam of its closed line', () => {
  const s = of(1); assert.ok(s.length > 700, `${s.length} seats`);
  for (const { p, row } of s) { const r = Math.hypot(p.x, p.z), want = 80 + row * 0.8 + 0.5; assert.ok(r <= want + 1e-9 && r > want - 0.02, `${r} m from home in row ${row}`) /* a row is made of short straight pieces */; near(p.y, 3 + row * 0.4, 'height'); assert.ok(p.z > 0, 'only behind home'); }
  assert.deepEqual([...new Set(s.map((x) => x.row))], [0, 1]); for (const { a } of s) { const d = (a + 360) % 360; assert.ok(d >= 91 && d <= 269, `a seat at ${d} degrees, in the part to be left free at the ends`); }
  assert.ok(s.some(({ p }) => p.x < -70) && s.some(({ p }) => p.x > 70) && s.some(({ p }) => Math.abs(p.x) < 5), 'both sides and the middle');
});
test('every deck has aisles of its own, square to its front and free of seats', () => {
  for (const [tier, t] of [straight, round].entries()) {
    const ways = aisles(t); assert.ok(ways.length > 1, `${ways.length} aisles`);
    for (const w of ways) { const inside = share(t, w.a); assert.ok(inside > 0 && inside < 1, `an aisle at ${w.a}`); for (const { p, row } of of(tier)) { const off = Math.abs((p.x - w.x) * w.nz - (p.z - w.z) * w.nx), beside = (p.x - w.x) * w.nx + (p.z - w.z) * w.nz > -12; if (beside) assert.ok(off >= (t.portal && w.portal && row === 0 ? 2 : 0.6), `a seat ${off} m from the middle of an aisle`); } }
  }
  assert.ok(aisles(straight).every((w) => !w.portal), 'no tunnels where the list has none'); assert.ok(aisles(round).some((w) => w.portal));
});
test('an aisle leaves the seats on the far side of the field alone', () => {
  const all = { ...round, from: 0, to: 360, rows: 1 }, there = seating([all]);
  assert.ok(aisles(all).some((w) => there.some(({ p }) => Math.abs((p.x - w.x) * w.nz - (p.z - w.z) * w.nx) < 0.3 && (p.x - w.x) * w.nx + (p.z - w.z) * w.nz < -100)), 'nobody sits straight across from any aisle');
});
test('a place on a deck is told as a share of the way from one end to the other, which is how its strip of light is laid out', () => {
  near(share(straight, 20), 0, 'start'); near(share(straight, 30), 0.25, 'a quarter'); near(share(straight, 60), 1, 'end');
  near(share(round, 90), 0, 'start'); near(share(round, 180), 0.5, 'behind home'); near(share(round, -180), 0.5, 'behind home, told the other way'); near(share(round, -135), 0.75, 'over the seam');
  for (const s of seats) { const u = share([straight, round][s.tier], s.a); assert.ok(u >= 0 && u <= 1, `a seat at ${u}`); }
});
