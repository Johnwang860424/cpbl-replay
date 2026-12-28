import * as THREE from 'three';
import { BASES, PATH } from './diamond.ts';

/**
 * A run along a path: accelerates, eases to a stop over the last `brake` metres, and nudges
 * stride length so a foot lands on every base it touches.
 */
const STRIDE = 2.96, CYCLE = 32; // metres and frames of a sprint cycle; a foot is planted every half cycle
/** How many frames of the sprint clip go by in so many metres, and the frame that is after `f` of them. */
export const sprintFrames = (metres: number) => (metres / STRIDE) * CYCLE, sprintAt = (f: number) => 1 + (((f % CYCLE) + CYCLE) % CYCLE);
export class Run {
  // plain fields: node runs this file as it is for pipeline/check-plans.mjs
  curve: THREE.Curve<THREE.Vector3>; start: number; vmax: number; acc: number; brake: number; len: number; private marks: { d: number; f: number }[] = [];
  constructor(curve: THREE.Curve<THREE.Vector3>, start: number, vmax: number, acc = 5, brake = 0, touch: THREE.Vector3[] = []) {
    this.curve = curve; this.start = start; this.vmax = vmax; this.acc = acc;
    curve.arcLengthDivisions = 800; curve.updateArcLengths(); this.len = curve.getLength(); this.brake = Math.min(brake, this.len * 0.45);
    this.marks.push({ d: 0, f: 0 });
    for (const p of touch) { const d = this.nearest(p), last = this.marks[this.marks.length - 1], raw = last.f + sprintFrames(d - last.d); this.marks.push({ d, f: Math.round((raw - 13) / (CYCLE / 2)) * (CYCLE / 2) + 13 }); }
  }
  private found = new Map<string, number>();
  /** Distance along the path to its closest point to p. A long search, asked for every frame: remember the answers. */
  nearest(p: THREE.Vector3) { const k = `${p.x},${p.z}`; let d = this.found.get(k); if (d === undefined) { d = this.search(p); this.found.set(k, d); } return d; }
  private search(p: THREE.Vector3) { let best = 1e9, at = 0; for (let i = 0; i <= 2000; i++) { const q = this.curve.getPointAt(i / 2000), e = Math.hypot(q.x - p.x, q.z - p.z); if (e < best) { best = e; at = (i / 2000) * this.len; } } return at; }
  private raw(t: number) { const u = Math.max(0, t - this.start), ta = this.vmax / this.acc; return u < ta ? 0.5 * this.acc * u * u : 0.5 * this.acc * ta * ta + this.vmax * (u - ta); }
  private time(d: number) { const ta = this.vmax / this.acc, da = 0.5 * this.vmax * ta; return this.start + (d < da ? Math.sqrt((2 * d) / this.acc) : ta + (d - da) / this.vmax); }
  dist(t: number) { const r = this.raw(t), k = this.len - this.brake; return r <= k || !this.brake ? Math.min(r, this.len) : k + this.brake * (1 - Math.exp(-(r - k) / this.brake)); }
  /** Moment the runner passes a point on the path. */
  when(p: THREE.Vector3) { const d = this.nearest(p), k = this.len - this.brake; if (d <= k || !this.brake) return this.time(d); const u = Math.min(0.97, (d - k) / this.brake); return this.time(k - this.brake * Math.log(1 - u)); }
  get end() { return this.brake ? this.time(this.len + this.brake * 1.2) : this.time(this.len); }
  frame(t: number) {
    const d = this.dist(t); let i = 0; while (i < this.marks.length - 2 && d > this.marks[i + 1].d) i++;
    const a = this.marks[i], b = this.marks[i + 1]; const f = !b || d > b.d ? (b ?? a).f + sprintFrames(d - (b ?? a).d) : a.f + ((d - a.d) / Math.max(0.01, b.d - a.d)) * (b.f - a.f);
    return sprintAt(f);
  }
  at(t: number) { return this.curve.getPointAt(Math.min(1, this.dist(t) / this.len)); }
  heading(t: number) { const d = this.curve.getTangentAt(Math.min(1, this.dist(t) / this.len)); return Math.atan2(d.x, d.z); }
}

const V = (x: number, z: number) => new THREE.Vector3(x, 0, z), wrap = (b: number) => BASES[b % 4];
/** Outward (away from the infield) unit vector on the way from base b to b + 1. */
const outOf = (b: number) => { const a = wrap(b), c = wrap(b + 1), d = c.clone().sub(a).normalize(); return V(-d.z, d.x); };
export const leadOff = (b: number) => wrap(b).clone().lerp(wrap(b + 1), 0.14).addScaledVector(outOf(b), b === 2 ? 0.9 : 0.25);

/** Run to where a fly ball comes down, no faster than it takes to be there and still by `by`. Null if a step will do. */
export function campRun(from: THREE.Vector3, to: THREE.Vector3, start: number, by: number) {
  if (from.distanceTo(to) <= 2.2) return null; let run!: Run;
  for (let v = 3; v <= 8.6; v += 0.4) { run = new Run(new THREE.CatmullRomCurve3([from, from.clone().lerp(to, 0.5), to]), start, v, 6, 1.4); if (run.end < by - 0.3) break; }
  return run;
}

/**
 * Path round the bases. `head` is where the runner starts (plus any steps out of the box),
 * bases are rounded with a flare before the bag, and the last base is either held or run through.
 * `after` says where he goes once he has crossed the plate.
 */
export function basePath(head: THREE.Vector3[], from: number, to: number, stopShort = 0, after?: THREE.Vector3[]) {
  const pts = [...head], touch: THREE.Vector3[] = [];
  for (let b = from + 1; b <= to; b++) {
    const bag = wrap(b), prev = wrap(b - 1), last = b === to, out = outOf(b - 1), near = b === from + 1 ? 0 : 1;
    const along = (k: number, o: number) => prev.clone().lerp(bag, k).addScaledVector(out, o);
    if (near) pts.push(along(0.14, 0.5), along(0.4, 0.55));
    if (last && stopShort) { pts.push(along(1 - stopShort / PATH, 0.1)); break; }
    if (last) { if (near || from) pts.push(along(0.75, 0.25)); } else pts.push(along(0.55, near || from ? 0.8 : 0.9), along(0.82, 1.5));
    pts.push(bag.clone()); touch.push(bag);
    if (last && b === 4) pts.push(...(after ?? [V(1.35, 1.1), V(2.9, 2.5)]));
    if (last && b === 1) pts.push(bag.clone().add(V(4.4, -4.1)));
  }
  return { curve: new THREE.CatmullRomCurve3(pts, false, 'centripetal'), touch, brake: to === 4 ? 2.4 : to === 1 && !stopShort ? 3 : 2.4 };
}
