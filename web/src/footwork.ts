import * as THREE from 'three';
import { ss, V, wrap } from './maths';
import { SIDES, type Player } from './player';
import type { Run } from './run.ts';

/** A step: when the foot lifts, when it is down, and the moment for which it comes down in the right place under him. */
interface Step { up: number; down: number; land: number }
/** Where a foot (its ankle) stands, when it goes there, and how far it swings out to clear the other, the most of it `pass` (0-1) of the way. */
interface Foothold { up: number; down: number; at: THREE.Vector3; yaw: number; round: THREE.Vector3; pass: number }
/** A man's way on his feet: since when, which foot goes first, where each stands in turn, and how far he lets his hips down. */
interface Way { at: number; first: number; feet: Foothold[][]; low: number }

/** Bring the hips over the feet just before a run, so it starts without a hitch. */
export function gather(p: Player, t: number, start: number) { const k = ss(start - 0.5, start, t); if (k > 0) p.pinHips(k); }
/** `yaw0` is the way he faced before setting off; the turn is spread over the fade. */
export function runPose(p: Player, run: Run, t: number, from?: [string, number], fade = 0.18, yaw0?: number) {
  const k = from ? ss(run.start, run.start + fade, t) : 1, h = run.heading(t); p.root.position.copy(run.at(t)); p.root.rotation.y = yaw0 === undefined ? h : yaw0 + wrap(h - yaw0) * k;
  p.pose('sprint', run.frame(t), from?.[0], from?.[1], 1 - k); p.pinHips();
}
/** Come to rest from a run. The sprint clip travels, so the hips stay pinned until it has faded out. */
export function stopPose(p: Player, run: Run, t: number, stand: string, frame: number) {
  p.root.position.copy(run.at(t)); p.root.rotation.y = run.heading(t); p.pose(stand, frame, 'sprint', run.frame(t), 1 - ss(run.end, run.end + 0.35, t)); p.pinHips(1 - ss(run.end + 0.35, run.end + 1, t));
}
/** Stand ready, easing the hips over the feet just before a run so it starts without a hitch. */
export function readyPose(p: Player, at: THREE.Vector3, yaw: number, frame: number, t: number, start = 1e9) {
  p.unpin(); p.root.position.copy(at); p.root.rotation.y = yaw; p.pose('field_idle', frame); gather(p, t, start);
}
/** Eyes on the way he is running. */
export function ahead(p: Player, run: Run, t: number, w = 1) { const h = run.heading(Math.min(t, run.end)), at = p.root.position; p.look(V(at.x + Math.sin(h) * 12, 1.35, at.z + Math.cos(h) * 12), 0.85 * w); }
/** How much of his mind is still on the run, 0-1, as he pulls up to celebrate. */
export const easing = (run: Run, t: number) => 1 - ss(run.end, run.end + 0.4, t);

/** Standing somebody still, turning him or moving him a step or two, on his feet: one is planted while the other goes. It keeps for each man of a scene the steps it has laid out for him. */
export class Footwork {
  private steps = new Map<Player, Way>();
  /**
   * Come to rest at `at` and turn from one heading to another on his feet.
   * `pose` puts him as he would stand at a given moment, feet sliding; his heading is set here.
   */
  rest(p: Player, at: number, t: number, yaw0: number, yaw1: number, pose: (t: number) => void) {
    const d = wrap(yaw1 - yaw0), n = Math.abs(d) > 1.7 ? 4 : 2, all = n === 4 ? 1 : 0.6, until = at + 1.05, half = at + all / 2;
    this.onFeet(p, t, at, until, false, () => Array.from({ length: n }, (_, j) => ({ up: at + (j * all) / n, down: at + ((j + 1) * all) / n, land: j < n - 2 ? half : until })), (q) => { pose(q); p.root.rotation.y = yaw0 + d * ss(at, at + all, q); });
  }
  /** Run out of somebody's way from behind the plate, and then turn to `faces`, or stay as he came. `from` is how he stood as he set off. */
  clear(p: Player, run: Run, t: number, from: [string, number], faces?: number) {
    if (t < run.end) return runPose(p, run, t, from, 0.35, Math.PI);
    const h = run.heading(run.end); this.rest(p, run.end, t, h, faces ?? h, (q) => stopPose(p, run, q, 'victory', 1));
  }
  /** Go a step or two on his feet from `at` to `there`, and keep them where they are until `until`. `pose` as in `rest`, but with his heading, and easing (`ss`) from one place to the other. */
  shift(p: Player, t: number, at: number, there: number, until: number, pose: (t: number) => void) {
    this.onFeet(p, t, at, until, true, (far, turn) => { // strides of the same length: the first and the last foot goes only half as far as the others, and in less time, but the first has his turn to make as well
      const n = Math.max(2, Math.ceil(Math.max(far / 0.55, Math.abs(turn) / 0.9)) + 1), when = (k: number) => at + (there - at) * k, mark = (j: number) => (n === 2 ? j / 2 : j === n ? 1 : j ? (j - 0.1) / (n - 0.5) : 0), inverse = (k: number) => 0.5 - Math.sin(Math.asin(1 - 2 * k) / 3);
      return Array.from({ length: n }, (_, j) => ({ up: when(mark(j)), down: when(mark(j + 1)), land: j < n - 2 ? when(inverse((j + 1) / (n - 1))) : until }));
    }, pose);
  }
  /**
   * Move a man on his feet: from `at` on they take turns, one planted while the other goes. `going` is whether he goes anywhere, or only turns. `plan` lays out the steps for so many metres and radians. `pose` puts him as he is at a given moment, feet sliding.
   */
  private onFeet(p: Player, t: number, at: number, until: number, going: boolean, plan: (far: number, turn: number) => Step[], pose: (t: number) => void) {
    if (t >= until) return pose(t);
    let s = this.steps.get(p);
    if (!s || s.at !== at) {
      const stand = (q: number) => { pose(q); return { c: p.root.position.clone(), yaw: p.root.rotation.y, feet: SIDES.map((k) => p.bonePos(k + 'Foot', V())) }; };
      const from = stand(at), end = stand(until), go = end.c.clone().sub(from.c).setY(0), ahead = V(Math.sin(end.yaw), 0, Math.cos(end.yaw));
      // the foot on the side he goes to leads; after a run, the one in the air comes down first
      const first = going && go.length() > 0.2 ? (end.feet[0].clone().sub(end.feet[1]).dot(go) > 0 ? 0 : 1) : from.feet[0].y > from.feet[1].y ? 0 : 1;
      const feet: Foothold[][] = from.feet.map((q) => [{ up: at, down: at, at: q, yaw: from.yaw, round: V(), pass: 0.5 }]);
      const steps = plan(go.length(), wrap(end.yaw - from.yaw)); steps.forEach(({ up, down, land }, j) => {
        const i = (first + j) % 2, b = land < until ? stand(land) : end, spot = end.feet[i].clone().sub(end.c).applyAxisAngle(V(0, 1, 0), wrap(b.yaw - end.yaw)).add(going ? b.c : end.c);
        // round the planted foot, not through it
        const a = feet[i].at(-1)!.at, other = feet[1 - i].at(-1)!.at, way = new THREE.Line3(a.clone().setY(0), spot.clone().setY(0)), pass = way.closestPointToPointParameter(other.clone().setY(0), true), near = way.at(pass, V()).sub(other).setY(0), gap = near.length();
        feet[i].push({ up, down, at: spot, yaw: b.yaw, round: (gap > 0.02 ? near.divideScalar(gap) : ahead.clone()).multiplyScalar(going ? Math.max(0, 0.3 - gap) : 0), pass: THREE.MathUtils.clamp(pass, 0.2, 0.8) });
      });
      s = { at, first, feet, low: 0 }; this.steps.set(p, s); const last = steps.at(-1)!.down;
      if (going) for (let q = at; q < last; q += 1 / 30) { pose(q); s.low = THREE.MathUtils.clamp(p.short(this.ankles(p, s, q).map((f) => f.at)), s.low, 0.18); } // one depth for the whole way, or he would bob
    }
    pose(t); const w = ss(at, at + 0.15, t) * (1 - ss(until - 0.2, until, t)), up = s.feet.flat().reduce((m, f) => Math.max(m, f.down), at);
    if (going) p.sink(s.low * ss(at, at + 0.25, t) * (1 - ss(up - 0.1, up + 0.2, t)));
    this.ankles(p, s, t).forEach((f, i) => p.place(SIDES[i], f.at, f.yaw, w));
  }
  /** Where each ankle is at a moment on the way, and how far the foot is turned from the way he faces. */
  private ankles(p: Player, { at, first, feet }: Way, t: number) {
    return feet.map((holds, i) => {
      const j = Math.max(0, holds.filter((h) => t >= h.up).length - 1), b = holds[j], a = holds[Math.max(0, j - 1)], k = j ? ss(b.up, b.down, t) : 0, low = holds.at(-1)!.at.y;
      const q = a.at.clone().lerp(b.at, k).addScaledVector(b.round, Math.sin(Math.PI * k ** (Math.log(0.5) / Math.log(b.pass)))); q.y = (j > 1 ? low : THREE.MathUtils.lerp(holds[0].at.y, low, i === first ? k : ss(at, at + 0.12, t))) + 0.09 * Math.sin(Math.PI * k);
      return { at: q, yaw: wrap(a.yaw + wrap(b.yaw - a.yaw) * k - p.root.rotation.y) };
    });
  }
}
