import * as THREE from 'three';
import { PLATE_Z } from './diamond.ts';
import { plateSpot, type Pitch } from './flight';
import { ss, V } from './maths';
import { BOX } from './outline';
import { codeOf, type Ev, type PA } from './plan.ts';
import { SIDES, type Player } from './player';

/** Swing clips: frame the barrel meets the ball, and frame the batter breaks into a run. */
export const SWINGS = { hit_single: [63, 118], hit_double: [83, 110], hit_hr: [85, 150], swing_miss: [71, 400], bunt: [78, 100] } as const;
export type Swing = keyof typeof SWINGS;
/** A swing made to fit a pitch: how far he leans (radians) and dips, how far he bends his knees for a low one (metres), how far he goes for the ball with his arms and back, his hips and his front foot (metres toward the plate), and where and when bat and ball meet. */
export interface Swung { clip: Swing; lean: number; dip: number; squat: number; arms: number; hips: number; stride: number; at: THREE.Vector3; time: number }
/** How far a batter reaches from where he stands to the middle of the barrel, and how far from the middle of the plate he may stand (metres); then how far in front of its back corner, so that his front foot is behind the line, and where he stands if he never swings, or is hit by a pitch in the end, which has to get to him. */
const REACH = 0.82, STAND = [0.62, 1.2] as const, STAND_Z = -0.55, WATCHES = 0.87;
/** How much of what is missing his arms and back make up for, how far his hips go over his feet before the front one has to step, and how far they go at the most (metres). */
const ARMS = 0.12, SHIFT = 0.12, FAR = 0.32;
/** Whether the bat goes by a pitch, or touches it. */
const missed = (ev: Ev) => codeOf(ev)?.bat === 'miss', touched = (ev: Ev) => ['tip', 'foul', 'fair'].includes(codeOf(ev)?.bat ?? '');
/** Where the batter stands for the whole of a plate appearance: where the pitches he hits, or failing that the ones he misses, are the least trouble. */
function standFor(pa: PA) {
  const side = pa.bh === 'L' ? 1 : -1, seen = pa.events.filter((e) => e.t === 'PITCH' && e.x != null), hit = seen.filter(touched), xs = (hit.length ? hit : seen.filter(missed)).map((e) => plateSpot(e).x * side + REACH);
  return V((xs.length && pa.result !== 'HBP' ? THREE.MathUtils.clamp((Math.min(...xs) + Math.max(...xs)) / 2, ...STAND) : WATCHES) * side, 0, STAND_Z);
}
/** How far to lift each foot in every swing asked for so far: see `scuffs`. */
const SKIMS = new Map<Swing, number[][]>();

/** The batter at bat: where he stands, and the swing he takes, made to fit the pitch. */
export class Batting {
  /** Where he stands, at every pitch. */
  readonly stance: THREE.Vector3;
  /** The swing he takes, and when it starts. */
  swung: Swung | null = null; tSwing = 0;
  constructor(private batter: Player, pa: PA) { this.stance = standFor(pa); }
  /** How far the batter's head leans with his back around the moment the ball comes in (`met`), 1 being as far: held upright, the flap of his helmet would sit in his front shoulder. Upright again by `end`. */
  leaning(t: number, met: number, end = met + 0.6) { return 1.05 * ss(met - 0.2, met - 0.06, t) * (1 - ss(Math.min(met + 0.25, end - 0.17), end, t)); }
  /** World position of the barrel's sweet spot in the batter's current pose. */
  private sweet() { const o = this.batter.bone('Bat'), at = o.getWorldPosition(V()), up = V().setFromMatrixColumn(o.matrixWorld, 1).normalize(); return at.addScaledVector(up, 0.7); }
  /** Fit a swing to a pitch from where he stands: the bat meets it where it crosses the way of the ball, `over` metres above it. */
  fit(clip: Swing, pitch: Pitch, over = 0): Swung {
    const b = this.batter, f = SWINGS[clip][0], side = b.mirror ? 1 : -1, r: Swung = { clip, lean: 0, dip: 0, squat: 0, arms: 0, hips: 0, stride: 0, at: V(), time: 0 }, barrel = (lean: number, dip = 0) => { r.lean = lean; r.dip = dip; this.stroke(r, f, 1, 1); return this.sweet(); };
    r.time = pitch.arrive + pitch.beyond(barrel(0).z - PLATE_Z); pitch.pos(r.time, r.at); const want = r.at.y + over, rises = barrel(0.1).y > barrel(-0.1).y;
    for (let k = 0; k < 4; k++) {
      let lo = -0.42, hi = 0.42; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (barrel(m).y < want === rises) lo = m; else hi = m; } const lean = (lo + hi) / 2;
      const short = want - barrel(lean).y, s = barrel(lean, THREE.MathUtils.clamp(short, -0.2, 0.16)); if (k === 3) break; r.squat = THREE.MathUtils.clamp(r.squat - short - 0.2, 0, 0.3);
      const far = THREE.MathUtils.clamp(r.arms + r.hips + (s.x - r.at.x) * side, -ARMS - FAR, ARMS + FAR); r.arms = THREE.MathUtils.clamp(far, -ARMS / 2, ARMS); r.hips = far - r.arms; r.stride = Math.sign(r.hips) * Math.max(0, Math.abs(r.hips) - SHIFT);
    }
    return r;
  }
  /** Pose the batter at a frame of his swing, `w` (0-1) of the way to the ball, with the front foot `step` of the way through its stride, `k` of him still waiting at frame `idle` of his stance. His feet stay where the swing has them, and in the box until he leaves it. Says how far that is from where they were, for each. */
  private stroke(r: Swung, frame: number, w: number, step: number, idle = 1, k = 0) {
    const b = this.batter, side = b.mirror ? 1 : -1, lifts = this.scuffs(r.clip, frame), stay = r.clip === 'hit_single' ? 1 - ss(74, 88, frame) : 1; /* that one walks him out of the box by itself */ b.unpin(); b.root.rotation.y = Math.PI; b.root.position.copy(this.stance); b.pose(r.clip, frame, 'bat_idle', idle, k);
    const were = SIDES.map((s) => b.bonePos(s + 'Foot')), feet = were.map((q) => q.clone()), high = Math.max(0, b.short(were)); feet[0].x -= side * r.stride * step * stay; feet[0].y += 0.25 * Math.abs(r.stride) * Math.sin(Math.PI * step); lifts.forEach((up, i) => { feet[i].y += up * (1 - k); });
    for (const q of feet) q.x = THREE.MathUtils.lerp(q.x, side * THREE.MathUtils.clamp(q.x * side, BOX.near, BOX.far), stay);
    b.root.position.x -= side * r.hips * w; b.sink(r.squat * w + THREE.MathUtils.clamp(b.short(feet) - high - r.squat * w, 0, 0.2)); SIDES.forEach((s, i) => b.place(s, feet[i], 0));
    b.lean(r.lean * w, r.dip * w); b.stretch(r.arms * w); return feet.map((q, i) => q.sub(were[i]));
  }

  /** Take a swing: bat and ball meet at its time. */
  take(r: Swung) { this.swung = r; this.tSwing = r.time - (SWINGS[r.clip][0] - 1) / 60; }
  /** The batter from his stance through his swing, which goes no farther than frame `last`. He is upright again by then, and `returns` is whether he also takes back the stride he took to reach the ball. */
  pose(t: number, last: number, returns = false) {
    const r = this.swung!, cf = SWINGS[r.clip][0], sf = 1 + (t - this.tSwing) * 60, w = ss(cf - 21, cf - 3, sf) * (1 - ss(cf + 7, Math.min(cf + 27, last), sf)), step = ss(cf - 24, cf - 6, sf) * (returns ? 1 - ss(cf + 50, cf + 80, sf) : 1);
    return this.stroke(r, THREE.MathUtils.clamp(sf, 1, last), w, step, this.batter.loop('bat_idle', t), 1 - ss(this.tSwing - 0.05, this.tSwing + 0.2, t));
  }

  /** How far to lift each foot at a frame of a swing (metres): the recorded ones have him skim the ground with a foot on its way. To be asked before he is posed. */
  private scuffs(clip: Swing, frame: number) {
    const b = this.batter, EVERY = 4, NEAR = 2, all = SKIMS; let up = all.get(clip);
    if (!up) { // worked out once for each swing, with him anywhere: only how fast a foot goes counts
      const at = Array.from({ length: Math.ceil(b.frames(clip) / EVERY) + 1 }, (_, i) => { b.pose(clip, 1 + i * EVERY); return SIDES.map((s) => [b.bonePos(s + 'Foot'), b.bonePos(s + 'ToeBase')]); }), end = at.length - 1;
      const pace = at.map((_, i) => SIDES.map((_, j) => { const a = at[Math.max(0, i - NEAR)][j], c = at[Math.min(end, i + NEAR)][j]; return Math.min(...a.map((q, n) => Math.hypot(q.x - c[n].x, q.z - c[n].z))) / (2 * NEAR * EVERY); })); // a foot that only turns on its toes stays down
      all.set(clip, (up = pace.map((p) => p.map((v) => 0.04 * ss(0.001, 0.004, v)))));
    }
    const i = THREE.MathUtils.clamp((frame - 1) / EVERY, 0, up.length - 1), a = up[Math.floor(i)], c = up[Math.ceil(i)]; return a.map((v, j) => THREE.MathUtils.lerp(v, c[j], i % 1));
  }
}
