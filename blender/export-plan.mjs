// Dump the shared ground plan (web/src/outline.ts) for build_stadium.py.  node blender/export-plan.mjs <out.json>
import { writeFileSync } from 'node:fs';
const o = await import('../web/src/outline.ts');
/** Points of a line, the edge of the field unless told otherwise, evenly spaced in its own measure: [place, x, z, way out x, z], and for the edge of the field how high the wall is there. */
const ring = (from, len, n, line = o.EDGE) => Array.from({ length: n + 1 }, (_, i) => { const a = from + (len * i) / n, f = line.at(a); return [a, f.x, f.z, f.nx, f.nz, ...(line === o.EDGE ? [o.wallTop(a)] : [])]; });
const tiers = o.TIERS.map((t) => ({ ...t, line: undefined, ring: ring(t.from, t.to - t.from, 288, t.line), aisles: o.aisles(t) }));
writeFileSync(process.argv[2], JSON.stringify({ tiers, full: ring(0, 2 * Math.PI, 320), fence: ring(-Math.PI / 4, Math.PI / 2, 72), foul: ring(Math.PI / 4, 1.5 * Math.PI, 144),
  net: ring(2.25, 2 * Math.PI - 4.5, 40), dugouts: [o.DUGOUT, -o.DUGOUT].map((a) => [a, ...Object.values(o.frame(a))]), poles: [1, -1].map((s) => { const p = o.edge(s * Math.PI / 4); return [p.x, p.z]; }),
  aisle: o.AISLE, cf: o.FENCE.centre, wall: o.WALL, poleHigh: o.POLE_H, ground: o.GROUND, ribbon: o.RIBBON }));
console.log('seats', o.seating().length, 'aisles', tiers.map((t) => t.aisles.length).join(' + '));
