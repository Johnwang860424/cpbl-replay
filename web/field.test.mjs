// That the field is the one of the Taipei Dome: the published distances, and what two photos of November 2023 show of the wall round it, the turf, the foul poles and the white lines.
// Every number here comes from outside the code: published ones as src/outline.ts names their sources, the others read off the photos, two to four times each.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearance, edge, FENCE, inFeet, LINES, POLE_H, turfEdge, wallAt, wallTop } from './src/outline.ts';

const AT_POLE = Math.PI / 4, HOME = Math.PI, far = (p) => Math.hypot(p.x, p.z), near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} instead of ${b}`);

test('the fence is as far from home as published: 335 feet down the lines, 400 to centre field, and the wall behind home 60', () => {
  near(far(edge(0)), 121.92, 0.02, 'centre field'); near(far(edge(HOME)), 18.29, 0.02, 'behind home');
  for (const s of [-1, 1]) { const p = edge(s * AT_POLE); near(far(p), 102.11, 0.02, 'pole'); near(Math.abs(p.x), -p.z, 0.02, 'the pole stands on the foul line'); }
  assert.equal(inFeet(FENCE.line), 335); assert.equal(inFeet(FENCE.centre), 400);
});
test('the wall in foul ground runs where the photos show it, and climbs along the stands to the corner by the pole', () => {
  // the foot of it, and how high it is there: none of these is in the list the curve is made of
  for (const [x, z, high] of [[40.7, -26.4, 1.25], [45, -33, 1.25], [50.9, -42.7, 2.1], [51.7, -43.5, 2.2], [69.9, -63.5, 5.3]]) for (const s of [-1, 1]) {
    near(clearance(s * x, z).gap, 0, 0.6, `the wall at ${s * x}, ${z}`);
    let a = AT_POLE; for (let k = AT_POLE; k < HOME; k += 0.002) if (far({ x: edge(k).x - x, z: edge(k).z - z }) < far({ x: edge(a).x - x, z: edge(a).z - z })) a = k;
    near(wallTop(s * a), high, 0.35, `its height at ${s * x}, ${z}`);
  }
  near(wallTop(HOME), 1.25, 1e-9, 'behind home'); for (const a of [0, 0.4, -0.7, AT_POLE, -AT_POLE]) near(wallTop(a), 3.5, 1e-9, `the fence at ${a}`);
});
test('the edge is the same on both sides, never crosses itself and turns no way back', () => {
  const N = 720, ring = Array.from({ length: N }, (_, i) => edge(-HOME + (i / N) * 2 * HOME)); let turned = 0;
  for (let i = 0; i < N; i++) {
    const p = ring[i], q = ring[(i + 1) % N], r = ring[(i + 2) % N], m = ring[(N - i) % N]; near(p.x, -m.x, 0.02, 'left and right'); near(p.z, m.z, 0.02, 'left and right');
    const turn = Math.atan2((q.x - p.x) * (r.z - q.z) - (q.z - p.z) * (r.x - q.x), (q.x - p.x) * (r.x - q.x) + (q.z - p.z) * (r.z - q.z)); assert.ok(Math.abs(turn) < 1.3, `a turn of ${turn} at ${q.x}, ${q.z}`); turned += turn;
  }
  near(Math.abs(turned), 2 * Math.PI, 1e-6, 'once round');
});
test('the distance to the wall toward a point is where a ball that way first meets it', () => {
  near(wallAt(0, -50), 121.92, 0.05, 'centre'); near(wallAt(0, 3), 18.29, 0.05, 'straight back'); near(wallAt(30, -30), 102.11, 0.1, 'along the line');
  for (let deg = -180; deg < 180; deg += 0.7) { const a = (deg * Math.PI) / 180, r = wallAt(Math.sin(a), -Math.cos(a)); near(clearance(r * Math.sin(a), -r * Math.cos(a)).gap, 0, 0.1, `on the wall at ${deg} degrees`); for (let k = 5; k < r - 0.2; k += 3) assert.ok(clearance(k * Math.sin(a), -k * Math.cos(a)).gap > 0, `on the field at ${k} m, ${deg} degrees`); }
});
test('the turf ends where the photos show it, and leaves a warning track all round', () => {
  const ring = turfEdge(), M = ring.length, off = (x, z) => Math.min(...ring.map((p, i) => { const q = ring[(i + 1) % M], dx = q.x - p.x, dz = q.z - p.z, k = Math.min(1, Math.max(0, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz))); return Math.hypot(p.x + k * dx - x, p.z + k * dz - z); }));
  for (const [x, z] of [[39.3, -33.4], [35.4, -26.9], [44.3, -41.8], [58, -58], [66.4, -69.1], [65.7, -73.5], [63.2, -79.1], [59.5, -83.5]]) for (const s of [-1, 1]) near(off(s * x, z), 0, 0.6, `the edge at ${s * x}, ${z}`); // none of these is in the list the edge is made of
  for (const { x, z } of ring) { const { gap } = clearance(x, z); assert.ok(gap > 4.2 && gap < 8, `a track of ${gap} m at ${x}, ${z}`); }
});
test('the fence bulges in the alleys as in the photos, the poles are as high, and the white arc runs as far out', () => {
  // each the middle of what both photos show, on both sides of the field: the foot of the fence, the tops of the poles (20.2 and 20.6 m), and the arc, seen best from first base
  for (const [x, z] of [[14.9, -120.1], [35, -112.8], [51.1, -102], [63.9, -87.9]]) for (const s of [-1, 1]) near(clearance(s * x, z).gap, 0, 0.8, `the fence at ${s * x}, ${z}`);
  near(POLE_H, 20.4, 0.4, 'top of the poles'); near(LINES.arc, 29.3, 0.5, 'the arc, from the mound');
});
