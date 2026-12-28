import * as THREE from 'three';
import { BASES, MOUND_Z } from './diamond.ts';
import { ss } from './maths';
import type { Stage } from './stage';

/** The director: puts the camera where a shot needs it, and the main light with its shadows over what it shows, and tells the scene which shot its name tags are to suit. Which shot it is, the scene says (`view`). */
export class Director {
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 600);
  /** The main light, which casts the shadows. */
  readonly sun: THREE.DirectionalLight;
  /** The shot on screen, by the scene's name for it; for `base` with the number of the base the runner is heading for. Empty after a cut. */
  private shot = '';
  /** Where the camera is to stand and look, and room to work out the ball's place and whatever else it takes. */
  private pos = new THREE.Vector3(); private look = new THREE.Vector3(); private bp = new THREE.Vector3(); private rp = new THREE.Vector3();
  /** Where it really looks: within a shot that follows the ball or a runner, smoothly after `look`. */
  private smooth = new THREE.Vector3();
  constructor(hq: boolean) { const sun = (this.sun = new THREE.DirectionalLight('#fff4e2', 2.9)); sun.castShadow = true; sun.shadow.mapSize.setScalar(hq ? 4096 : 1024); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012; sun.shadow.radius = 2.5; }
  /** An upright screen shows less at the sides, so the camera takes in more. */
  private get portrait() { return Math.max(1, 1.25 / this.camera.aspect); }
  /** Whatever comes next is cut to, not moved to. */
  cut() { this.shot = ''; }
  /** Another scene is on: a shot that follows does not glide over from the one of the same name in the scene before. The view from centre field, which follows nothing, just stays. */
  change() { if (this.shot !== 'tv') this.cut(); }
  /** Puts the camera where moment `t` of a scene, on its own clock, needs it. `dt`: the seconds played since the last picture, or 0 when nothing is playing: then it looks straight there. */
  film(play: Stage, t: number, replay: boolean, dt: number) {
    const { camera, look, pos, bp, rp, smooth } = this;
    play.ballPos(t, bp); let fov = 30, name = '', follow = 0;
    const star = play.star(t), mode = play.view(t, replay);
    const dbg = (window as unknown as { __cam?: number[] }).__cam;
    if (import.meta.env.DEV && dbg) { camera.position.fromArray(dbg); camera.fov = dbg[6]; camera.updateProjectionMatrix(); camera.lookAt(dbg[3], dbg[4], dbg[5]); smooth.set(dbg[3], dbg[4], dbg[5]); return; }
    if (mode === 'tv') { const k = ss(0, play.tRelease, t); pos.set(7.6, 5.4, -66 + 2 * k); look.set(-0.15, 1.12, -4); fov = 7.6 - 0.7 * k; name = 'tv'; }
    else if (mode === 'fly' && play.ball) {
      const k = play.follow(t), far = play.ball.pick.length(), sx = play.ball.pick.x > 6 ? -1 : 1, z = Math.min(1, far / 70);
      pos.set((4 - 5 * k) * sx, 5.5 + (play.ball.homer ? 3 : 5) * k, 11 - 16 * k * z); look.copy(bp).setY(bp.y * (play.ball.homer ? 0.55 : play.ball.caught ? 0.34 : 0.6) + 0.6); fov = play.ball.homer ? 50 - 22 * ss(0.45, 1, k) : 40 - 20 * k * z; name = 'fly'; follow = 9;
    }
    else if (mode === 'field' && play.ball) { // close on the man under the ball, from the side of the mound
      const p = play.ball.pick, d = rp.set(-p.x, 0, MOUND_Z - p.z); if (d.length() < 9) d.set(0, 0, 1); d.normalize(); const s = p.z > -14 ? -7 : 4; /* near the plate, from the third-base side: the batter is on his way to first */ pos.set(p.x + d.x * 14 - d.z * s, 1.9, p.z + d.z * 14 + d.x * s); const y = THREE.MathUtils.clamp(bp.y, 1.1, 4.5); look.set(p.x, 0.75 + y * 0.42, p.z); fov = 17 + y * 2.2; name = 'field'; follow = 8;
    }
    else if (mode === 'home') { star.p.bonePos('Hips', rp); if (play.pa.bh === 'L' && !play.movers.some((m) => m.p === play.batter)) pos.set(4.6, 2.1, 8.6); else pos.set(9.6, 2.1, 6.4); /* round a left-hander still in the box */ look.copy(rp).setY(0.95); fov = THREE.MathUtils.clamp(2 * Math.atan(1.8 / rp.distanceTo(pos)) * 57.3, 8, 34); name = 'home'; follow = 12; }
    else if (mode === 'base') { // beyond the bag he is heading for, so he runs into the lens
      const b = BASES[star.to % 4], d = b.clone().sub(BASES[star.to - 1]).normalize(); star.p.bonePos('Hips', rp);
      pos.copy(b).addScaledVector(d, 9).add(rp.clone().set(-d.z, 0, d.x).multiplyScalar(3.2)).setY(2.2); look.copy(rp).setY(0.95); fov = THREE.MathUtils.clamp(2 * Math.atan(1.9 / rp.distanceTo(pos)) * 57.3, 9, 36); name = 'base' + star.to; follow = 12;
    }
    else if (mode === 'plate') { // batter, catcher and umpire from the infield grass
      const sx = play.pa.bh === 'L' ? 1 : -1, k = ss(play.tContact + 0.8, play.tEnd, t); pos.set(-1.5 * sx, 1.55, -6.6 + k * 0.7); look.set(0.2 * sx, 1.12, 0.4); fov = 27; name = 'plate';
    }
    else { const k = ss(play.tRelease, play.tContact + 0.6, t), sx = play.pa.bh === 'L' ? -1 : 1; pos.set((4.9 - k * 0.5) * sx, 1.25, -3.1 + k * 0.7); look.set(-0.25 * sx, 1.08, -0.4); fov = 29; name = 'side'; }
    if (name !== this.shot || !follow || dt === 0) smooth.copy(look); else smooth.lerp(look, 1 - Math.exp(-follow * dt)); this.shot = name;
    camera.position.copy(pos); camera.fov = Math.min(75, fov * this.portrait); camera.updateProjectionMatrix(); camera.lookAt(smooth);
  }
  /** Tells the scene which shot its name tags are to suit, from the next picture on; in a replay and in the shot of the plate it hides them all at once. To be called after the scene's `late`, which puts them up again. */
  names(play: Stage, replay: boolean) { const { shot } = this; play.setTags(shot.startsWith('base') || shot === 'home' ? 'run' : shot); if (replay || shot === 'plate') play.hideTags(); }
  /** Bring the light over what the camera shows, with narrower and so sharper shadows in the close replay (`side`) and in the view from centre field (`tv`). */
  light() {
    const { shot, smooth, sun } = this;
    const near = shot === 'side'; const s = near ? 4.5 : shot === 'tv' ? 13 : 26;
    const c = sun.shadow.camera; if (c.right !== s) { c.left = c.bottom = -s; c.right = c.top = s; c.near = 1; c.far = 160; c.updateProjectionMatrix(); }
    const fx = shot === 'tv' ? 0 : smooth.x, fz = shot === 'tv' ? -9 : smooth.z; sun.target.position.set(fx, 0, fz); sun.position.set(fx + 22, 62, fz + 26);
  }
}
