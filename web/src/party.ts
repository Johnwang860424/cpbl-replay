import * as THREE from 'three';
import { ahead, easing, runPose, stopPose } from './footwork';
import { ss, V, wrap } from './maths';
import type { Player } from './player';
import { Run } from './run.ts';

/** A walk-off: team-mates pour out of the dugout and ring the man who scored. */
export class Party {
  readonly mates: { p: Player; run: Run }[] = [];
  /** `hero` is the first man home, `contact` when the pitch is hit or gets to the plate, `last` when the last run is in. */
  constructor(private hero: { p: Player; run: Run }, team: Player[], contact: number, last: number) {
    const end = hero.run.at(1e3); team.forEach((p, i) => {
        // far side of the ring first, each swinging round his own side so nobody crosses
        const a = [0, 1.02, -1.02, 2.04, -2.04][i], ring = (r: number, q: number) => end.clone().add(V(Math.cos(q) * r, 0, Math.sin(q) * r)), dir = a < 0 ? -1 : 1, way = [];
        for (let q = Math.PI - 0.35; q > Math.abs(a) + 0.5; q -= 0.6) way.push(ring(3 + (i % 3) * 0.35, dir * q));
        const run = new Run(new THREE.CatmullRomCurve3([V(-22, 0, 8.4 + dir * (0.8 + i * 0.35)), V(-10, 0, 5.6 + dir * (1.3 + i * 0.25)), ...way, ring(1.35, a)], false, 'centripetal'), 0, 7.4, 5, 1.6);
        run.start = Math.max(contact + 0.7 + i * 0.12, last + 1.15 + i * 0.22 - run.end); this.mates.push({ p, run }); // there to meet him, but not off the bench before the pitch is hit or at the plate
    });
  }
  /** The team-mates as they are at time t. */
  pose(t: number) {
    for (const { p, run } of this.mates) {
      p.root.visible = t > run.start; if (!p.root.visible) continue; if (t < run.end) { runPose(p, run, t); continue; }
      const c = this.hero.p.root.position; stopPose(p, run, t, 'victory', 1 + ((t - run.end) * 66) % 220); const y = Math.atan2(c.x - p.root.position.x, c.z - p.root.position.z), h = run.heading(run.end); p.root.rotation.y = h + wrap(y - h) * ss(run.end, run.end + 0.75, t);
    }
  }
  /** Eyes on the way while they run. */
  heed(t: number) { for (const { p, run } of this.mates) if (t > run.start) ahead(p, run, t, easing(run, t)); }
}
