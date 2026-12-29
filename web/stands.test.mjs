// That the stands are the ones of the Taipei Dome: as many seats as published, where two photos of November 2023 show them, none in the way of another, all inside the building.
// The numbers of seats are published, as src/outline.ts names the source. The points are ones that both photos show, intersected. Those along the back of the two lowest decks, the corners of the passage and the
// heights of rows and walk are in no list there, so they test the shape; the fronts, the ends of the decks and the wall of the building were made from the same points, so those tests only notice when somebody changes them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aisles, clearance, DUGOUT, greyWall, HALL, INFIELD, LIFT, OUTFIELD, PASSAGE, POSTS, REAR, RIBBON, roofAt, seating, spans, TERRACE, TIERS, TOWERS, WALK, WALL } from './src/outline.ts';

const seats = seating(), of = (t) => seats.filter((s) => TIERS[s.tier] === t), [low, mid, club, high, top] = INFIELD, [out, over, rooms] = OUTFIELD, near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} instead of ${b}`);
const at = (t, a, g) => { const f = t.line.at(a); return [f.x + f.nx * g, f.z + f.nz * g]; };
/** How far a point is in plan from the line `g` metres behind the front of a deck. */
const offLine = (t, g, [x, z]) => { let best = 1e9; for (let a = t.from; a <= t.to; a += 0.1) { const [p, q] = at(t, a, g); best = Math.min(best, Math.hypot(p - x, q - z)); } return best; };
/** How high somebody sitting there reaches, and how much room he wants to his sides. */
const TALL = 1.4, ROOM = 1;

test('every deck has as many seats as published, give or take a tenth', () => {
  for (const [what, decks, want] of [['lowest', [low], 13423], ['middle', [mid], 9209], ['club', [club], 1570], ['two highest', [high, top], 7179], ['lowest of the outfield', [out], 3826], ['middle of the outfield', [over], 5034], ['club of the outfield', [rooms], 334]]) { const n = decks.reduce((sum, t) => sum + of(t).length, 0); assert.ok(Math.abs(n / want - 1) < 0.1, `${what}: ${n} seats instead of ${want}`); }
});
test('the decks are where the photos show them', () => {
  const back = (t) => t.g + t.rows * t.tread;
  for (const p of [[77, -56], [76.8, -42.4], [73.5, -26.6], [69.9, -13.4], [65.4, 0.3]]) near(offLine(low, back(low), p), 0, 1.7, `the blue columns stand along its back, one at ${p}`);
  for (const p of [[81.1, -41.8], [79.6, -27.7]]) near(offLine(mid, back(mid) - 0.6, p), 0, 1.7, `the last row of the middle deck at ${p}`);
  for (const p of [[82.2, -58.9], [83.1, -50.9], [83.3, -42.5], [83.9, -34.2]]) { let best = 1e9; for (let a = 0; a <= HALL.end; a += 0.1) { const f = HALL.at(a); best = Math.min(best, Math.hypot(f.x - p[0], f.z - p[1])); } near(best, 0, 1, `the wall behind the middle deck at ${p}`); }
  for (const [t, p] of [[club, [68.6, -15.45]], [high, [75.8, -13.7]], [mid, [69.9, -61.8]]]) { const [x, z] = at(t, t.to, 0); assert.ok(Math.hypot(x - p[0], z - p[1]) < 1, `an end at ${x}, ${z} instead of ${p}`); }
  // how high: the fronts, and people or seats at some places farther back, less how high those reach
  near(mid.front.bottom, 10.5, 0.4, 'front of the middle deck'); near(club.front.top, 21.2, 0.3, 'front of the club deck'); near(high.front.top, 27.6, 0.3, 'front of the first of the highest'); near(top.front.top, 34.2, 0.4, 'front of the second');
  assert.ok(of(mid).every(({ p, row }) => p.z > -55 || row < mid.holes[0].row0), 'the middle deck has fewer rows by the poles');
  for (const t of [mid, club, high, top]) assert.ok(t.y < t.front.top && t.y > t.front.top - 0.6, `a first row at ${t.y} behind a front of ${t.front.top}`);
  near(mid.y + (mid.rows - 1) * mid.rise, 17.3, 0.6, 'last row of the middle deck'); near(WALK.high, 6.4, 0.3, 'the walk behind the lowest'); const last = low.y + (low.rows - 1) * low.rise; assert.ok(last < WALK.high && last > WALK.high - 0.8, `the last row of the lowest deck is at ${last}, the walk behind it at ${WALK.high}`);
});
test('the fronts of the upper decks run where the photos show them, the dugout is as low, and the ribbon ends there too', () => {
  // points along the fronts, x and z, mirrored to the first-base side where they were read behind third; how high the club deck's last row is and how steep the two highest are is guessed, and held here so that nobody changes it unawares
  near((club.rows - 1) * club.rise + club.y, 23.5, 0.4, 'last row of the club deck'); for (const t of [high, top]) assert.ok(t.rise / t.tread > 0.5 && t.rise / t.tread < 0.66, `a slope of ${t.rise / t.tread}`);
  for (const [t, p] of [[high, [55, 23.4]], [high, [63.4, 10.7]], [top, [48.3, 44.7]], [high, [39.6, 39.5]], [top, [40.1, 49.5]], [top, [58.9, 34.1]], [club, [44.7, 24.8]], [club, [62.1, 0.6]]]) near(offLine(t, 0, p), 0, 1.6, `a front at ${p}`);
  near(DUGOUT.roof.high, 1.6, 0.3, 'roof of the dugout'); const row = low.y + DUGOUT.rows * low.rise; assert.ok(row > DUGOUT.roof.high && row < DUGOUT.roof.high + 0.4, `the first row behind the roof is at ${row}`); assert.ok(low.g + DUGOUT.rows * low.tread >= DUGOUT.roof.to - 0.05, 'no row over the roof');
  const f = mid.line.at(RIBBON.to); assert.ok(Math.hypot(f.x - 23.3, f.z - 30.3) < 1, `the ribbon ends at ${f.x}, ${f.z}`);
});
test('the decks of the outfield are where the photos show them', () => {
  // points read off both photos and on both sides, x and z
  for (const p of [[64.9, -97.9], [49.9, -111.4], [38.6, -119.7], [15.3, -125]]) near(offLine(over, 0, p), 0, 1.3, `the front of the middle deck at ${p}`);
  for (const p of [[69, -103], [54.5, -115.2], [36, -126.8], [15, -134.7]]) near(offLine(rooms, 0, p), 0, 1.3, `the front of the club deck at ${p}`);
  near(over.front.bottom, 8.5, 0.3, 'under the middle deck'); near(rooms.front.bottom, 22.8, 0.3, 'under the club deck'); near(TERRACE.band[1], 29, 0.3, 'top of the white band'); near(TERRACE.band[0], 26.4, 0.3, 'foot of it');
  near(out.y + (out.rows - 1) * out.rise, 5.6, 0.4, 'last row of the lowest'); near(out.g + out.rows * out.tread, 10.6, 0.7, 'the columns stand right behind it'); assert.ok(out.y < WALL.fence && out.y + 1.3 > WALL.fence, 'whoever sits in its first row sees over the fence');
  near(over.y + (over.rows - 1) * over.rise, 17.8, 0.4, 'last row of the middle deck'); near(over.g + over.rows * over.tread, 15, 0.7, 'its depth, up to the green posts');
  for (const [x, z] of [[59.7, -101.5], [49.9, -111.7], [38.6, -120], [26.2, -124.4]]) for (const s of [-1, 1]) assert.ok(aisles(over).some((w) => { const f = over.line.at(w.a); return Math.hypot(f.x - s * x, f.z - z) < 2; }), `a well in its front at ${s * x}, ${z}`);
  const gap = out.holes[0]; for (const [a, x, z] of [[gap.from, 50.8, -102.8], [gap.to, 58.3, -95]]) { const f = out.line.at(a); assert.ok(Math.hypot(f.x - x, f.z - z) < 1, `the way in for vehicles at ${f.x}, ${f.z}`); }
  assert.ok(!of(out).some(({ a, row }) => a > gap.from && a < gap.to && row < gap.row1) && of(out).some(({ a }) => a < -gap.from && a > -gap.to), 'only in right field');
  for (const { p } of [...of(out), ...of(over)]) for (const c of TOWERS.columns) assert.ok(Math.hypot(Math.abs(p.x) - c[0], p.z - c[1]) > WALK.column.radius + 0.4, `a seat in a column at ${p.x}, ${p.z}`);
  for (const [p, x, z] of [[TOWERS.low[0], 74.2, -74.8], [TOWERS.tall[1], 71.1, -96.8], [LIFT.to, -68.1, -100.6]]) assert.ok(Math.hypot(p[0] - x, p[1] - z) < 0.5); near(TOWERS.tops[0], 17.7, 0.3, 'the low tower'); near(TOWERS.tops[1], 26.7, 0.3, 'the tall one'); near(POSTS.every, 7.8, 0.2, 'from post to post');
});
test('the black seats are the ones in centre field behind the pitcher, and only they', () => {
  for (const t of [out, over]) { const dark = of(t).filter((s) => s.dark), x = Math.max(...dark.map(({ p }) => Math.abs(p.x))); assert.ok(x > 12 && x < 17, `up to ${x} m to both sides`); assert.ok(of(t).every((s) => s.dark || Math.abs(s.p.x) > 11)); }
  assert.ok(seats.every((s) => !s.dark || s.tier === TIERS.indexOf(out) || s.tier === TIERS.indexOf(over)));
});
test('the grey wall goes up to the edge of the roof: 39.5 m where that is lowest, 61 in centre field', () => {
  const walls = [REAR, HALL].flatMap((l) => Array.from({ length: 201 }, (_, i) => l.at(l.start + (i / 200) * (l.end - l.start)))).filter((f) => f.z < -14).map((f) => ({ f, ...greyWall(f) })), top = walls.map((w) => w.top);
  near(Math.min(...top), 39.5, 0.5, 'lowest'); near(greyWall(REAR.at(0)).top, 61, 0.5, 'centre field'); near(roofAt(0, -16), 74.5, 1e-9, 'the highest of the roof, as published');
  for (const w of walls) assert.ok(w.bend < w.top - 5 && w.over >= 0 && w.over < 18, `at ${w.f.x}, ${w.f.z}: bend ${w.bend}, top ${w.top}, ${w.over} m in`);
  for (const [x, z, bend] of [[64.4, -119.6, 39.4], [51.5, -127.7, 47], [37.5, -133.9, 51.7]]) { let best; for (let a = 0; a < REAR.end; a += 0.2) { const f = REAR.at(a), d = Math.hypot(f.x - x, f.z - z); if (!best || d < best.d) best = { d, f }; } assert.ok(best.d < 2, `its foot at ${x}`); near(greyWall(best.f).bend, bend, 1.5, `its bend at ${x}`); }
  const [a, b] = [REAR.at(REAR.end), HALL.at(HALL.end)]; assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.01, 'it goes on where the infield ends'); near(greyWall(a).top, greyWall(b).top, 0.01, 'as high'); near(greyWall(a).over, greyWall(b).over, 0.01, 'leaning in as far');
});
test('the passage beside a dugout is as in the photos: where it ends, and how high the rows are there', () => {
  const g = low.g + PASSAGE.rows * low.tread, row = low.y + PASSAGE.rows * low.rise; near(row, 3.3, 0.3, 'top of its wall at the far end');
  for (const [a, p] of [[PASSAGE.from, [16, 29.9]], [PASSAGE.to, [23.3, 27]]]) { const [x, z] = at(low, a + PASSAGE.lean * g, g); assert.ok(Math.hypot(x - p[0], z - p[1]) < 1.6, `a corner at ${x}, ${z} instead of ${p}`); }
  for (const [a, p] of [[DUGOUT.from, [15.6, 15.1]], [DUGOUT.to, [32.2, -0.6]]]) { const [x, z] = at(low, a, DUGOUT.roof.from); assert.ok(Math.hypot(x - p[0], z - p[1]) < 1.6, `a corner of the roof at ${x}, ${z} instead of ${p}`); }
  const [ax, az, bx, bz] = [12.5, 13.6, 19.6, 28.4]; // along the middle of the passage
  for (const { p } of of(low)) { const x = Math.abs(p.x), k = ((x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2); if (k > 0 && k < 1) assert.ok(Math.hypot(ax + k * (bx - ax) - x, az + k * (bz - az) - p.z) > 2.2, `a seat in the passage at ${p.x}, ${p.z}`); }
  for (const { p, a, row } of of(low)) if (Math.abs(a) > PASSAGE.to && Math.abs(a) < DUGOUT.to) assert.ok(row >= DUGOUT.rows, `a seat in the dugout at ${p.x}, ${p.z}`);
});
test('nobody sits in the way of another deck, and there is room above every head', () => {
  const cell = (x, z) => `${Math.floor(x / ROOM)} ${Math.floor(z / ROOM)}`, map = new Map(); for (const s of seats) { const k = cell(s.p.x, s.p.z); map.get(k)?.push(s) ?? map.set(k, [s]); }
  let above = 0; for (const s of seats) for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) for (const o of map.get(cell(s.p.x + dx * ROOM, s.p.z + dz * ROOM)) ?? []) {
    if (o.tier === s.tier || Math.hypot(o.p.x - s.p.x, o.p.z - s.p.z) > ROOM || o.p.y < s.p.y) continue; above++;
    const under = TIERS[o.tier].front?.bottom ?? o.p.y - 1; assert.ok(s.p.y + TALL < under, `a seat of deck ${s.tier} at ${s.p.toArray().map((v) => v.toFixed(1))}, ${under} m is the underside of deck ${o.tier}`);
  }
  assert.ok(above > 1000, 'some decks do hang over others');
});
test('all of them sit inside the building and behind the wall of the field', () => {
  const ring = [HALL, REAR].flatMap((l, k) => Array.from({ length: 400 }, (_, i) => l.at((k ? -1 : 1) * (l.start + (i / 399) * (l.end - l.start))))), inside = (x, z) => { let odd = false; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; if (p.z > z !== q.z > z && x < p.x + ((z - p.z) / (q.z - p.z)) * (q.x - p.x)) odd = !odd; }); return odd; };
  assert.ok(Math.max(...ring.map((p) => p.x)) <= 85.05, 'it is 170 m wide inside, as published');
  for (const { p, tier } of seats) { assert.ok(inside(p.x, p.z), `a seat outside at ${p.x}, ${p.z}`); assert.ok(clearance(p.x, p.z).gap < -1 + 1e-6, `a seat at ${p.x}, ${p.z}, on the field`); }
});
test('every seat stands on its own row, clear of what is left out of it', () => {
  const known = new Map(), edge = (t, row, k) => { const id = `${TIERS.indexOf(t)} ${row} ${k}`; return known.get(id) ?? known.set(id, spans(t, row, t.g + (row + k) * t.tread, WALL.thick)).get(id); };
  for (const { p, a, tier, row } of seats) {
    const t = TIERS[tier]; near(p.y, t.y + row * t.rise, 1e-9, 'its height');
    for (const k of [0, 1]) assert.ok(edge(t, row, k).some(([from, to]) => a > from && a < to), `nothing under the seat at ${p.x}, ${p.z}`);
  }
  for (const t of TIERS) { const ways = aisles(t); assert.ok(ways.length > 10); ways.forEach((w, i) => near(w.a, -ways[ways.length - 1 - i].a, 1e-6, 'aisles left and right')); }
});
