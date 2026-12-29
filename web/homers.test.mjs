// Where home runs come down: on a row of the outfield's stands that can be seen from the field, without going through anything on the way. Made-up ones: over every place of the fence, near and far, hit high and hit low; and, last, the ones that the location codes of the game files give.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OUTFIELD, REAR, rowAt, reaches, TOWERS, wallAt, WALL } from './src/outline.ts';
import { flat } from './src/maths.ts';
import { inStands, planBall } from './src/plan.ts';

const [low, mid, club] = OUTFIELD, all = []; for (let deg = -44.5; deg <= 44.5; deg += 0.5) for (const far of [3.5, 5, 7, 9, 11, 13]) for (const hang of [3.6, 4.4]) all.push({ deg, far, hang });
const at = ({ deg, far }) => { const a = (deg * Math.PI) / 180, x = Math.sin(a), z = -Math.cos(a), wall = wallAt(x * 100, z * 100), { p, y } = inStands(flat(x, z), wall, far); return { x, z, wall, y, beyond: Math.hypot(p.x, p.z) - wall }; };
/** The way of a ball that takes `hang` seconds from `from` to `to`, as play.ts lets it fly: nothing but gravity acts on it. */
const flightOf = (from, to, hang) => (t) => { const k = t / hang; return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k + 4.905 * t * (hang - t), z: from.z + (to.z - from.z) * k }; };

test('every one lands on a row, with the wall behind it', () => {
  const on = [0, 0]; for (const h of all) { const s = at(h), p = [s.x * (s.wall + s.beyond), s.z * (s.wall + s.beyond)], t = [low, mid].find((d) => { const r = rowAt(d, ...p); return r && Math.abs(r.y - s.y) < 1e-9; }); assert.ok(t, `${h.deg} degrees, ${h.far} m: nothing at ${p}`); on[t === low ? 0 : 1]++; assert.ok(s.beyond > 0.8, `${s.beyond} m behind the wall at ${h.deg}`); }
  assert.ok(on[0] > 300 && on[1] > 300, `${on} on the lowest and the middle deck`);
});
test('none goes through the front of a deck, the roof over the club deck, a tower or the wall behind them', () => {
  const front = (t, x, z) => { let best = 1e9; for (let i = 0; i <= 400; i++) { const f = t.line.at(t.line.start + (i / 400) * (t.line.end - t.line.start)), d = (x - f.x) * f.nx + (z - f.z) * f.nz, side = Math.abs((x - f.x) * f.nz - (z - f.z) * f.nx); if (side < 0.4) best = Math.min(best, d); } return best; }; // how far behind the front of a deck
  for (const h of all) {
    const s = at(h), r = s.wall + s.beyond, land = { x: s.x * r, y: s.y + 0.6, z: s.z * r }, path = flightOf({ x: 0, y: 1, z: -0.4 }, land, h.hang);
    for (let t = h.hang - 1.2; t < h.hang - 0.02; t += 0.02) {
      const p = path(t), far = Math.hypot(p.x, p.z), what = `${h.deg} degrees, ${h.far} m, ${h.hang} s: at ${[p.x, p.y, p.z].map((v) => v.toFixed(1))}`;
      if (far > s.wall && far < s.wall + 1) assert.ok(p.y > WALL.fence + 0.1, `${what} it goes through the fence`);
      if (far < s.wall) continue;
      for (const t2 of [low, mid]) { const row = rowAt(t2, p.x, p.z); if (row && (t2 === mid || p.y < mid.front.bottom)) assert.ok(p.y > row.y || (t2 === mid && p.y < mid.front.bottom), `${what} it goes through a row`); }
      const m = front(mid, p.x, p.z), c = front(club, p.x, p.z); if (m > -0.05 && m < 0.4) assert.ok(p.y > mid.front.top + 0.1 || p.y < mid.front.bottom, `${what} it goes through the front of the middle deck`);
      if (c > 0 && c < 20) assert.ok(p.y < club.front.bottom, `${what} it goes through the club deck`);
      for (const [[[x0, z0], [x1, z1]], top] of [[TOWERS.low, TOWERS.tops[0]], [TOWERS.tall, TOWERS.tops[1]]]) { const k = (p.z - z0) / (z1 - z0); assert.ok(k < 0 || k > 1 || Math.abs(p.x) < x0 + k * (x1 - x0) || p.y < TOWERS.under || p.y > top, `${what} it goes into a tower`); }
      if (far > s.wall + 5) assert.ok(reaches({ x: p.x, z: p.z, nx: s.x, nz: s.z }, REAR) > 1, `${what} it goes into the wall behind the stands`);
    }
  }
});
test('the ones of the game files stop just above such a row, at most 13 m behind the wall', () => {
  for (const loc of ['7LHR', '7HR', '78HR', '8HR', '89HR', '9HR', '9LHR']) for (const traj of ['F', 'L']) for (let i = 0; i < 90; i += 3) {
    const { land, hang } = planBall({ i, result: 'HR', loc, traj, hard: 'H', events: [] }), row = [low, mid].map((t) => rowAt(t, land.x, land.z)).find((r) => r && Math.abs(land.y - r.y - 0.6) < 1e-9), beyond = Math.hypot(land.x, land.z) - wallAt(land.x, land.z);
    assert.ok(row, `${loc} #${i}: ${land.toArray()} is not just above a row`); assert.ok(beyond > 0.8 && beyond < 13 + 1e-6, `${loc} #${i}: ${beyond} m behind the wall`); assert.ok(hang > 3 && hang < 5);
  }
});
