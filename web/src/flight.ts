import * as THREE from 'three';
import { PLATE_Z, STRIKE } from './diamond.ts';
import { V } from './maths';
import type { Ev } from './plan.ts';

/** Radius of the ball, in metres. */
export const BALL_R = 0.0368;
/** Extra acceleration (m/s2) from spin, for a right-hander: x toward first base is glove side. Gravity is added separately. */
const BREAK: Record<string, [number, number]> = { FF: [-3, 6.2], SI: [-6.5, 3.4], FC: [1.5, 4.4], SL: [4, 0.8], SW: [8, 0.6], CU: [4, -5.5], CH: [-5.5, 2.4], FO: [-2.5, 0.8], FS: [-2.5, 1.2], KN: [0, 1], EP: [0, 0] };

/** Where a pitch crossed the front of the plate. The data can put it below ground; the ball cannot go there. */
export const plateSpot = (ev: Ev, o = V()) => o.set(-(ev.x ?? 0) * STRIKE.unit, Math.max(0.12, STRIKE.middle + (ev.y ?? 0) * STRIKE.unit), PLATE_Z);
/** How far behind the front of the plate the catcher takes a pitch, in metres. */
export const TAKEN = 1.45;
/** Flight of one pitch, from the hand to the recorded location at the front of the plate. */
export class Pitch {
  readonly end = V(); readonly time: number; private accel = V(); private v0 = V();
  constructor(readonly ev: Ev, private from: THREE.Vector3, readonly release: number, lefty: boolean, at?: THREE.Vector3) {
    if (at) this.end.copy(at); else plateSpot(ev, this.end);
    this.time = (this.end.z - from.z) / (((ev.kph ?? 136) / 3.6) * 0.95); const [bx, by] = BREAK[ev.type ?? ''] ?? BREAK.FF;
    this.accel.set(lefty ? -bx : bx, -9.81 + by, 0); this.v0.copy(this.end).sub(from).addScaledVector(this.accel, -0.5 * this.time ** 2).divideScalar(this.time);
  }
  get arrive() { return this.release + this.time; }
  pos(t: number, o: THREE.Vector3) { const u = t - this.release; o.copy(this.from).addScaledVector(this.v0, u).addScaledVector(this.accel, 0.5 * u * u); if (o.y < BALL_R) o.y = BALL_R + (BALL_R - o.y) * 0.55; return o; } // skips off the dirt
  /** Seconds after the plate when it has travelled dz further back. */
  beyond(dz: number) { return dz / this.v0.z; }
}
