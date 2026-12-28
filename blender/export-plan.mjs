// Dump the shared ground plan (web/src/outline.ts) for build_stadium.py.  node blender/export-plan.mjs <out.json>
import { writeFileSync } from 'node:fs';
const o = await import('../web/src/outline.ts');
const N = 288, a0 = o.EYE, span = 2 * Math.PI - 2 * o.EYE;
const ring = (from, len, n) => Array.from({ length: n + 1 }, (_, i) => { const a = from + (len * i) / n, f = o.frame(a); return [a, f.x, f.z, f.nx, f.nz]; });
writeFileSync(process.argv[2], JSON.stringify({ bowl: ring(a0, span, N), full: ring(0, 2 * Math.PI, 320), fence: ring(-Math.PI / 4, Math.PI / 2, 72), foul: ring(Math.PI / 4, 1.5 * Math.PI, 144),
  net: ring(2.25, 2 * Math.PI - 4.5, 40), dugouts: [2.52, -2.52].map((a) => [a, ...Object.values(o.frame(a))]), poles: [1, -1].map((s) => { const p = o.edge(s * Math.PI / 4); return [p.x, p.z]; }),
  tiers: o.TIERS, tread: o.TREAD, portal: o.PORTAL, aisles: o.aisles(), aisle: o.AISLE, cf: o.fenceR(0), wall: o.WALL, ground: o.GROUND, ribbon: o.RIBBON }));
console.log('seats', o.seating().length, 'aisles', o.aisles().length);
