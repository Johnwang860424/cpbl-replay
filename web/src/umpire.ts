import * as THREE from 'three';
import { UMPIRE } from './diamond.ts';
import { gather, runPose, stopPose, type Footwork } from './footwork';
import { V } from './maths';
import type { Player } from './player';
import { Run } from './run.ts';

/** The umpire: behind the plate, or out of the way of a man coming home or a catcher going for a fly ball. */
export class Umpire {
  /** How he gets out of the way, if he has to. */
  run: Run | null = null;
  /** `lefty`: the batter bats from the left side, so he looks over the catcher's other shoulder. */
  constructor(private p: Player, private feet: Footwork, private lefty: boolean) {}
  private get spot() { return V(this.lefty ? UMPIRE.off : -UMPIRE.off, 0, UMPIRE.z); }
  /** `way`: 1 toward third base, -1 toward first. */
  clear(start: number, way = 1) { this.run = new Run(new THREE.CatmullRomCurve3([this.spot, V(-1.9 * way, 0, 2.3), V(-3.4 * way, 0, 0.9)], false, 'centripetal'), start, 3, 3.5, 0.9); }
  /** Behind the plate, at a frame of his clip and `up` (0-1) of the way to standing straight, or out of the way: `from` is how he stood as he set off, and at the end he turns to `faces`, or stays as he came. */
  pose(t: number, frame: number, up: number, from: [string, number] = ['victory', 1], faces?: number) {
    const U = this.p, r = this.run; if (r && t >= r.end) { const h = r.heading(r.end); return this.feet.rest(U, r.end, t, h, faces ?? h, (q) => stopPose(U, r, q, 'victory', 1)); }
    if (r && t >= r.start) return runPose(U, r, t, from, 0.35, Math.PI);
    U.unpin(); U.root.position.copy(this.spot); U.root.rotation.y = Math.PI; U.pose('umpire', frame, 'victory', 1, up); if (r) gather(U, t, r.start);
  }
}
