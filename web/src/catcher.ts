import * as THREE from 'three';
import { CATCHER, spotOf } from './diamond.ts';
import { ahead, gather, runPose, stopPose, type Footwork } from './footwork';
import { ss, V } from './maths';
import { SIDES, type Player } from './player';
import { Run } from './run.ts';

/** The catcher, in metres: how low his mitt goes without getting into the ground, how near to the ball is near enough, and how much nearer not worth leaning farther; how far off it leaves him no choice but to step, if that gets him so much nearer; how far he steps at the most, and how far his hips come up for a high one. */
const LOWEST = 0.15, CLOSE = 0.01, WORTH = 0.05, STEP = 0.6, UP = 0.3;
/** A catcher who is not in his crouch. */
const STANDING = { squat: 0, out: 0, high: 0, bowed: 0 };

/** The catcher: in his crouch, on his way to a pitch, and out of the way of a man coming home. */
export class Catcher {
  /** Where he takes the pitch: to be placed before he is posed for the first time. No lower than his mitt goes, once he has gone after it. */
  readonly mitt = V();
  /** When the ball leaves the pitcher's hand, when it is hit or gets to the plate, and until when he holds the mitt where it came in (for a low one, or one he leans to his right for, until he is up again). */
  private release = 0; private contact = 0; private grab = 0;
  /** How he gets out of the way of a man coming home, if one is coming. */
  run: Run | null = null;
  constructor(private p: Player, private feet: Footwork) {}
  /** The times of the pitch, in seconds on the scene's clock: to be said before he is posed for the first time. */
  expects(release: number, contact: number, grab: number) { this.release = release; this.contact = contact; this.grab = grab; }
  /** Whether the pitch stays in his mitt. */
  private get holds() { return this.grab > this.contact + 0.3; }
  /** To be called at every moment, before he is posed: standing, unless he is put in his crouch. */
  begin() { this.crouched = STANDING; }
  /** How far the catcher is down in his crouch, has his arm out, and up beside his face, and is bent over for a low one, 0-1: nothing of it unless he is in his crouch. */
  private crouched = STANDING;
  /** The catcher's eyes on something: his head out of the way of his own shoulder when he reaches up, and of his arm when it brings a ball home, and, while he is down, no higher than the back of his mask lets him. */
  watch(at: THREE.Vector3, t: number) {
    const C = this.p, { squat, out, high, bowed } = this.crouched, passing = high * (1 - ss(this.contact - 0.1, this.contact, t)) /* while his arm goes by his face */, head = C.bonePos('Head', V()), to = at.clone(), far = Math.hypot(at.x - head.x, at.z - head.z); to.x = Math.max(to.x, head.x - THREE.MathUtils.lerp(4, 0.2, out) * far) + 0.45 * far * passing; to.y = Math.min(to.y + 0.25 * far * passing, head.y + THREE.MathUtils.lerp(0.7, 0.3 - 0.53 * bowed, squat) * far); C.look(to, 0.9, 0.35 * squat * (1 - high), 0.4 * high + (t > this.grab && this.holds ? 0.15 * Math.sin(Math.PI * out) : 0)); // 4 and 0.7 are as good as no limit: look() itself turns a head no farther
  }
  /** How far the catcher goes after this pitch, with first base on the + side: up to 1 he leans, and beyond that he steps out as well. Nothing until it has been worked out. */
  private after: number | null = null;
  /** The least he has to lean, or, if that leaves him well short, to step, for his mitt to get as near to the pitch as it can: tried out at the moment it is there. */
  private goAfter(rise: number, still: boolean) {
    this.mitt.y = Math.max(this.mitt.y, LOWEST);
    const tc = this.contact /* whatever moment is drawn first */, side = this.mitt.x > -0.1 /* in front of his mitt as he holds it */ ? 1 : -1, miss = (k: number) => { this.after = k * side; this.crouch(tc, rise, still); return this.p.pocket(V()).distanceTo(this.mitt); };
    const tries = (from: number, to: number) => { const l: [number, number][] = []; for (let k = from; k <= to; k += 0.125) { l.push([k, miss(k)]); if (l.at(-1)![1] < CLOSE) break; } return l; }, best = (l: [number, number][]) => Math.min(...l.map(([, off]) => off));
    let all = tries(0, 1); if (best(all) > WORTH) { const steps = tries(1.125, 2); if (best(steps) < best(all) - WORTH) all = [...all, ...steps]; }
    this.after = side * all.find(([, off]) => off < best(all) + CLOSE)![0];
  }
  /** Catcher in his crouch (every one throws right-handed, and this counts on it): mitt up as a target, then onto the pitch. His feet stay where they are, but for a step to one he cannot get to otherwise. `rise` is when he stands. */
  crouch(t: number, rise: number, still: boolean) {
    if (this.after === null) this.goAfter(rise, still);
    const C = this.p, tc = this.contact, at = this.mitt, track = ss(this.release + 0.1, tc - 0.03, t), back = Math.min(this.grab + 1.1, rise - 0.05), ups = Math.min(this.grab + 0.1, back - 0.3), low = 1 - ss(0.38, 0.82, at.y);
    const gone = track * (1 - ss(ups, back, t)); // how far his body has gone after it, 0-1
    const go = this.after!, side = Math.sign(go), lean = Math.min(1, Math.abs(go)), step = Math.abs(go) - lean;
    const late = Math.max(low * (this.holds ? 0.3 : 1) /* less so with a ball in the mitt: he holds that a while as it is */, side > 0 ? 0.9 * lean : 0), leave = THREE.MathUtils.lerp(this.grab, ups, late), hold = ss(0.7, 1.3, t) * (1 - ss(leave, THREE.MathUtils.lerp(this.grab + 0.35, back, late), t)); // and he keeps his arm out until he is up again, or it would come by his face
    this.crouched = { squat: 1 - ss(rise - 0.3, rise, t), out: track * hold, high: track * hold * ss(0.9, 1.2, at.y), bowed: low * gone };
    C.unpin(); C.root.position.copy(spotOf(CATCHER)); C.root.rotation.y = Math.PI; C.pose('catcher', 184 + Math.sin(t * 1.7) * 4, 'field_idle', still ? 1 : C.loop('field_idle', t), ss(rise - 0.7, rise, t)); gather(C, t, rise);
    const feet = SIDES.map((k) => C.bonePos(k + 'Foot', V())), lead = side > 0 ? 1 : 0;
    if (step) { // out in one go, and back in one as he comes up, off the ground both ways
      const [out, home] = [[this.release + 0.1, tc - 0.05], [THREE.MathUtils.lerp(ups, back, 0.25), THREE.MathUtils.lerp(ups, back, 0.9)]].map(([a, b]) => THREE.MathUtils.clamp((t - a) / (b - a), 0, 1)); // lifts it before it goes, and sets it down after
      feet[lead].x += side * STEP * step * (ss(0.15, 0.85, out) - ss(0.15, 0.85, home)); feet[lead].y += 0.08 * (Math.sin(Math.PI * out) + Math.sin(Math.PI * home));
    }
    C.sink(-UP * ss(0.95, 1.4, at.y) * gone); C.sway((side * (0.22 * lean + 0.36 * step)) * gone + 0.15 * this.crouched.high * (side < 0 ? 1 - lean : 1) /* his arm clear of his face, unless he leans that way himself */); SIDES.forEach((k, i) => C.place(k, feet[i], 0));
    C.bow((0.85 * low + 0.1 * lean + (side > 0 ? 0.3 * lean * (1 - ss(0.2, 0.45, at.y)) : 0)) * gone, side * (0.45 * lean + 0.35 * step) * gone, side > 0 ? -0.8 * lean * gone : 0);
    // above the knees the mitt points up and takes the ball over the wrist; below, it turns over
    // one at his shoe-tops he takes with the mitt sideways, clear of the ground, and then lifts; either way he turns it up again before his arm comes home, or his hand would snap round
    const deep = 1 - ss(0.2, 0.42, at.y), righted = ss(Math.max(tc + 0.02, leave - 0.3), leave + 0.08, t), pick = at.clone().setY(at.y + 0.2 * deep * ss(tc + 0.05, tc + 0.3, t));
    const wrist = pick.clone(), up = V(-0.25, 1, 0).lerp(V(-0.3, -1, -0.25).lerp(V(-1, -0.4, -0.25), deep), low * track * (1 - righted)); wrist.x += 0.1; wrist.y += THREE.MathUtils.lerp(-0.13, 0.13, low); wrist.lerp(V(-0.08, 0.62, 0.92), 1 - track); if (side > 0) wrist.z -= lean * (0.15 * Math.sin(Math.PI * track) + (t > tc ? 0.2 * Math.sin(Math.PI * hold) : 0)); // round his mask, not through it, there and back
    if (hold >= 0.001) C.partly(hold, () => { for (let i = 0; i < 4; i++) { // then nudge the wrist until the pocket itself is where the ball will be
      if (i) wrist.addScaledVector(C.pocket(V()).sub(pick).clampLength(0, 0.3), -track); C.reach('Left', wrist, 1); C.palm('Left', V(0, 0.05, -1), up, 1); if (track < 0.01) break;
    } });
  }

  clear(start: number) { this.run = new Run(new THREE.CatmullRomCurve3([spotOf(CATCHER), V(1.9, 0, 0.9), V(4.5, 0, -2.9)], false, 'centripetal'), start, 3.6, 3.5, 0.9); }
  /** Out of the way from the moment he sets off, and then turned to `faces`, or as he came. */
  leave(t: number, faces?: number) {
    const C = this.p, r = this.run!; if (t < r.end) return runPose(C, r, t, ['field_idle', 1], 0.35, Math.PI);
    const h = r.heading(r.end); this.feet.rest(C, r.end, t, h, faces ?? h, (q) => stopPose(C, r, q, 'victory', 1));
  }
  /** Eyes on his way while he runs. */
  heed(t: number) { const r = this.run; if (r && t > r.start && t < r.end) ahead(this.p, r, t); }
}
