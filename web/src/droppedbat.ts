import * as THREE from 'three';
import BAT from './bat.json';
import { ss, V } from './maths';
import type { Player } from './player';

/** The bat once he lets go of it: a copy of the one in his hands, which for a moment keeps the turn and speed it had, and comes to lie on the ground. */
export class DroppedBat {
  readonly mesh: THREE.Mesh;
  /** Its middle and how it points as he lets go, and how it lies in the end; then how it was turning (radians a second) and going (m/s). */
  private from: THREE.Vector3; private q0: THREE.Quaternion; private q1: THREE.Quaternion; private axis: THREE.Vector3; private spin: number; private v: THREE.Vector3;
  /** Let go at time `at`, and carried off by `drift` on its way down. `pose` puts the batter as he is at a given moment. */
  constructor(batter: Player, private at: number, private drift: THREE.Vector3, pose: (t: number) => void) {
    const held = (t: number) => { pose(t); batter.root.updateWorldMatrix(true, true); const m = batter.bone('Bat').matrixWorld, up = V().setFromMatrixColumn(m, 1).normalize(); return { up, from: V().setFromMatrixPosition(m).addScaledVector(up, 0.45) }; }, dt = 1 / 60, was = held(at - dt), { up, from } = held(at);
    const axis = (this.axis = was.up.clone().cross(up)); this.spin = Math.min(9, was.up.angleTo(up) / dt); this.v = from.clone().sub(was.from).divideScalar(dt).clampLength(0, 3); if (axis.lengthSq() < 1e-10) axis.set(0, 1, 0); axis.normalize();
    const prof = BAT.map(([x, y]) => new THREE.Vector2(x, y)); // the outline Blender turns the one in his hands from
    this.mesh = new THREE.Mesh(new THREE.LatheGeometry(prof, 18).translate(0, -0.45, 0), batter.wood.clone()); this.mesh.castShadow = true;
    const flat = V(up.x, 0, up.z); if (flat.lengthSq() < 0.02) flat.set(0.8, 0, 0.6);
    this.from = from; this.q0 = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), up); this.q1 = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), flat.normalize());
  }
  /** Where it is at time t; not to be seen before he lets go. */
  fall(t: number) {
    this.mesh.visible = t >= this.at; if (!this.mesh.visible) return;
    const fall = Math.sqrt(Math.max(0.05, this.from.y - 0.035) / 4.905), k = Math.min(1, (t - this.at) / fall), carry = 0.1 * (1 - Math.exp(-(t - this.at) / 0.1)); this.mesh.position.copy(this.from).addScaledVector(this.drift, ss(0, 1, k)).addScaledVector(this.v, carry); this.mesh.position.y = Math.max(0.035, this.from.y - (this.from.y - 0.035) * k * k); this.mesh.quaternion.setFromAxisAngle(this.axis, this.spin * carry).multiply(this.q0).slerp(this.q1, ss(0, 1, k));
  }
}
