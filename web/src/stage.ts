import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BASES, CATCHER, facingOf, FIRST, MOUND_H, moundHeight, PITCHER, PLATE_Z, SPOTS, spotOf, STRIKE, UMPIRE } from './diamond.ts';
import { batsLeft, throwsLeft } from './hands';
import { DroppedBat } from './droppedbat';
import { BALL_R, type Pitch } from './flight';
import { Footwork, gather, readyPose, runPose, stopPose } from './footwork';
import { FONT } from './lettering';
import { ss, V, wrap } from './maths';
import type { BallPlan, Ev, Game, Leg, PA } from './plan.ts';
import { NECK, Player, SIDES, type Kit, type Team } from './player';
import { pickDistinct } from './looks';
import { Run } from './run.ts';
import { Batting } from './swing';

const RELEASE_F = 97;
export interface Teams { bat: Team; field: Team; crew: Team }
/** What the director should show. */
export type View = 'tv' | 'fly' | 'field' | 'home' | 'base' | 'plate' | 'side';

/** The catcher, in metres: how low his mitt goes without getting into the ground, how near to the ball is near enough, and how much nearer not worth leaning farther; how far off it leaves him no choice but to step, if that gets him so much nearer; how far he steps at the most, and how far his hips come up for a high one. */
const LOWEST = 0.15, CLOSE = 0.01, WORTH = 0.05, STEP = 0.6, UP = 0.3;
/** A catcher who is not in his crouch. */
const STANDING = { squat: 0, out: 0, high: 0, bowed: 0 };

/** What each position wears, in the order of SPOTS: pitcher, catcher, first, second, third, short, left, centre, right. */
const KIT_AT: Kit[] = ['pitch', 'catch', 'first', 'infield', 'infield', 'infield', 'outfield', 'outfield', 'outfield'];

/** Keeps player models between plays: building one means drawing its shirt and cloning a skeleton. */
export class Squad {
  private pool = new Map<string, Player>();
  constructor(private gltf: GLTF, private group: THREE.Group, private hq: boolean) {}
  get(team: Team, name: string, role: string, kit: Kit, num: string, mirror = false) {
    const k = [team.jersey, name, role, kit, mirror].join('|'); let p = this.pool.get(k);
    if (!p) { p = new Player(this.gltf, team, name, num, role, kit, this.hq, [...k].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7), mirror); this.pool.set(k, p); this.group.add(p.root); }
    this.used.set(p, this.turn); p.root.visible = true; p.tagged = true; p.unpin(); return p;
  }
  private used = new Map<Player, number>(); private turn = 0;
  /** Call before casting a plate appearance; then `trim` lets go of players who have not been on for longest. */
  begin() { this.turn++; }
  trim() {
    const idle = [...this.pool].filter(([, p]) => this.used.get(p)! < this.turn).sort((a, b) => this.used.get(a[1])! - this.used.get(b[1])!);
    for (const [k, p] of idle.slice(0, Math.max(0, this.pool.size - (this.hq ? 60 : 26)))) { this.pool.delete(k); this.used.delete(p); p.dispose(); }
  }
  /** The scene currently on stage; scenes of one plate appearance share these players. */
  on: Stage | null = null;
  hideAll() { this.pool.forEach((p) => { p.root.visible = false; p.tag.visible = false; }); }
}

export interface Mover { p: Player; leg: Leg; run: Run | null; from: THREE.Vector3 }
export interface Shot { a: number; b: number; rate: number; replay: boolean }

/** A pitch already thrown in this plate appearance, for the marks left on the strike zone. */
export interface Mark { n: number; at: THREE.Vector3; color: string }

/** Everything the scenes of a plate appearance have in common: the nine, the batter, the zone, the ball. */
export abstract class Stage {
  group = new THREE.Group(); players: Player[] = []; movers: Mover[] = [];
  readonly tRelease = 0.5 + (RELEASE_F - 1) / 60; tContact = 0; tEnd = 0;
  /** When each man who comes home gets there, in order: on a pitch nobody hits (`Quiet`) also one who is put out at the plate. */
  scores: number[] = [];
  shots: Shot[] = []; walkoff = false; protected southpaw: boolean;
  /** How long the camera stays with a runner after he scores. */
  protected linger = 0.9;
  pitcher: Player; catcher: Player; batter: Player; ump: Player;
  /** Fielders whose names are worth showing. */
  protected active: Player[] = [];
  protected ballMesh: THREE.Mesh; protected zone = new THREE.Group(); protected dot: THREE.Mesh | null = null; protected pitchTrail: THREE.Mesh | null = null;
  protected p0 = V(); protected mittAt = V(); protected now = 0; protected bn: Record<string, string>;
  mates: { p: Player; run: Run }[] = [];
  /** The steps with which everybody comes to rest, turns or goes a little way, and the batter's swing; `swung` is here for the scripts in tools/ as well. */
  protected readonly feet = new Footwork(); protected readonly batting: Batting; protected get swung() { return this.batting.swung; }
  protected add = (p: Player) => { this.players.push(p); return p; };

  /** A man already on base, wearing the helmet he bats in. */
  protected runner(leg: Leg) { const n = leg.name ?? ''; return this.add(this.squad.get(this.teams.bat, n, `${'一二三'[leg.from - 1]}壘跑者`, 'run', this.bn[n] ?? '', batsLeft(this.game, this.pa, n))); }

  constructor(protected squad: Squad, protected game: Game, readonly pa: PA, protected teams: Teams, readonly pitchEv: Ev, marks: Mark[], protected hq: boolean) {
    squad.on = null; squad.hideAll(); this.southpaw = (pitchEv.ph ?? pa.ph) === 'L';
    this.bn = pa.half ? game.numbers.home : game.numbers.away; const fn = pa.half ? game.numbers.away : game.numbers.home, names = pitchEv.field ?? pa.field ?? [];
    SPOTS.forEach(([role, x, z], i) => {
      const n = (i === PITCHER ? pitchEv.pitcher || pa.pitcher : names[i]) ?? '', p = this.add(squad.get(teams.field, n, role, KIT_AT[i], fn[n] ?? '', i === PITCHER ? this.southpaw : throwsLeft(n)));
      p.root.position.set(x, i === PITCHER ? MOUND_H : 0, z); p.root.rotation.y = facingOf(i);
    });
    this.pitcher = this.players[PITCHER]; this.catcher = this.players[CATCHER];
    this.batter = this.add(squad.get(teams.bat, pa.batter, '打者', 'bat', this.bn[pa.batter] ?? '', pa.bh === 'L')); this.batting = new Batting(this.batter, pa);
    this.ump = this.add(squad.get(teams.crew, '', '', 'ump', '')); this.ump.tagged = false;
    this.pitcher.pose('pitch_b', RELEASE_F); this.pitcher.bonePos('RightHandMiddle3', this.p0);

    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 20, 14), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, emissive: '#ffffff', emissiveIntensity: 0.25 })); this.ballMesh.castShadow = true; this.group.add(this.ballMesh);
    const line = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }), thin = line.clone(); thin.opacity = 0.3;
    const bar = (w: number, h: number, x: number, y: number, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.position.set(x, y, 0); this.zone.add(o); };
    const { wide, high } = STRIKE; for (const k of [-1, 1]) { bar(wide, 0.01, 0, (k * high) / 2, line); bar(0.01, high, (k * wide) / 2, 0, line); bar(wide, 0.005, 0, (k * high) / 6, thin); bar(0.005, high, (k * wide) / 6, 0, thin); }
    this.zone.position.set(0, STRIKE.middle, PLATE_Z); this.group.add(this.zone); marks.forEach((m) => this.mark(m, 0.62));
  }
  protected mark(m: Mark, opacity: number) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 96; const g = cv.getContext('2d')!; g.fillStyle = m.color; g.beginPath(); g.arc(48, 48, 44, 0, 7); g.fill(); g.lineWidth = 5; g.strokeStyle = '#ffffff'; g.stroke();
    g.fillStyle = '#10141c'; g.font = `800 54px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(m.n), 48, 51);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; const o = new THREE.Mesh(new THREE.PlaneGeometry(0.082, 0.082).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
    o.position.set(m.at.x, m.at.y - STRIKE.middle, -0.003 * m.n); this.zone.add(o); return o;
  }
  protected tube(n: number, r: number, f: (u: number) => THREE.Vector3, col: string, op: number) { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: n }, (_, i) => f(i / (n - 1)))), n * 2, r, 8), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false })); this.group.add(m); return m; }
  /** Show the part of a trail between k - tail and k. */
  protected reveal(o: THREE.Mesh, k: number, tail = 9) { const n = o.geometry.index!.count / 48, a = Math.floor(n * THREE.MathUtils.clamp(k - tail, 0, 1)), e = Math.floor(n * THREE.MathUtils.clamp(k, 0, 1)); o.visible = e > a; o.geometry.setDrawRange(a * 48, (e - a) * 48); }
  protected sizeBall(pc: THREE.PerspectiveCamera) { const m = this.ballMesh; m.scale.setScalar(Math.max(1, (m.position.distanceTo(pc.position) * Math.tan((pc.fov * Math.PI) / 360) * 0.0052) / BALL_R)); } // never less across than 0.52 % of the height of the picture: 2 px at 360, 6 at 1080

  /** Bring this scene's cast on, sending off whoever else was there. */
  protected enter() { if (this.squad.on === this) return; this.squad.hideAll(); this.squad.on = this; for (const p of this.players) p.root.visible = true; }

  /** To be called first of all at every moment. */
  protected begin(t: number) { this.now = t; this.enter(); this.crouched = STANDING; }

  /** The bat he has let go of, or will. */
  private dropped: DroppedBat | null = null;
  protected letGo(at: number, drift: THREE.Vector3, pose: (t: number) => void) { this.dropped = new DroppedBat(this.batter, at, drift, pose); this.group.add(this.dropped.mesh); }
  protected fallingBat(t: number) { this.dropped?.fall(t); }

  // What every kind of scene has to say for itself, so that nobody has to ask which kind it is.
  /** The ball that is hit into play, or undefined: the scripts in tools/ go by that too. */
  abstract readonly ball: BallPlan | undefined;
  /** The pitch of this scene, or null when none is thrown. */
  abstract readonly pitch: Pitch | null;
  /** From when on the scoreboard shows the bases as the scene leaves them, which can be before a man who walks has got there; 1e9 if it never has to. */
  abstract get still(): number;
  /** From when on the board may tell how the plate appearance ended, if it ends in this scene. */
  abstract get known(): number;
  /** How far the camera has got through following the ball that is hit into play, 0-1: 0 where there is none. */
  follow(_t: number) { return 0; }
  abstract update(t: number, camera: THREE.Camera): void;
  /** Once the camera has moved: name tags and the ball keep their size on screen. */
  late(camera: THREE.PerspectiveCamera) { this.sizeBall(camera); this.tags(camera); }
  abstract ballPos(t: number, o?: THREE.Vector3): THREE.Vector3;
  abstract view(t: number, replay: boolean): View;
  /** When to put up the caption, and how loud the crowd is (0-1) without counting the stakes. */
  abstract get told(): number;
  /** When the last out of the scene can be seen. */
  abstract get outAt(): number;
  abstract noise(t: number): number;

  protected pitchFrame(t: number) { return Math.min(237, 1 + Math.max(0, t - 0.5) * 60); }
  /** The pitcher on the rubber: his delivery, and how he stands after it. The scenes of a plate appearance share their players, and one in which he goes after the ball leaves him where that took him: so he is put back every time. */
  protected pitching(t: number) { const P = this.pitcher; P.unpin(); P.root.position.copy(spotOf(PITCHER)).setY(MOUND_H); P.root.rotation.y = facingOf(PITCHER); P.pose('pitch_b', this.pitchFrame(t), 'field_idle', P.loop('field_idle', t), ss(3.6, 4.3, t)); }
  /** How far the catcher is down in his crouch, has his arm out, and up beside his face, and is bent over for a low one, 0-1: nothing of it unless he is in his crouch. */
  private crouched = STANDING;
  /** The catcher's eyes on something: his head out of the way of his own shoulder when he reaches up, and of his arm when it brings a ball home, and, while he is down, no higher than the back of his mask lets him. */
  protected watch(at: THREE.Vector3) {
    const C = this.catcher, { squat, out, high, bowed } = this.crouched, passing = high * (1 - ss(this.tContact - 0.1, this.tContact, this.now)) /* while his arm goes by his face */, head = C.bonePos('Head', V()), to = at.clone(), far = Math.hypot(at.x - head.x, at.z - head.z); to.x = Math.max(to.x, head.x - THREE.MathUtils.lerp(4, 0.2, out) * far) + 0.45 * far * passing; to.y = Math.min(to.y + 0.25 * far * passing, head.y + THREE.MathUtils.lerp(0.7, 0.3 - 0.53 * bowed, squat) * far); C.look(to, 0.9, 0.35 * squat * (1 - high), 0.4 * high + (this.now > this.grab && this.holds ? 0.15 * Math.sin(Math.PI * out) : 0)); // 4 and 0.7 are as good as no limit: look() itself turns a head no farther
  }
  /** How far the catcher goes after this pitch, with first base on the + side: up to 1 he leans, and beyond that he steps out as well. Nothing until it has been worked out. */
  private after: number | null = null;
  /** The least he has to lean, or, if that leaves him well short, to step, for his mitt to get as near to the pitch as it can: tried out at the moment it is there. */
  private goAfter(rise: number, still: boolean) {
    this.mittAt.y = Math.max(this.mittAt.y, LOWEST);
    const tc = this.tContact /* whatever moment is drawn first */, side = this.mittAt.x > -0.1 /* in front of his mitt as he holds it */ ? 1 : -1, miss = (k: number) => { this.after = k * side; this.crouch(tc, rise, still); return this.catcher.pocket(V()).distanceTo(this.mittAt); };
    const tries = (from: number, to: number) => { const l: [number, number][] = []; for (let k = from; k <= to; k += 0.125) { l.push([k, miss(k)]); if (l.at(-1)![1] < CLOSE) break; } return l; }, best = (l: [number, number][]) => Math.min(...l.map(([, off]) => off));
    let all = tries(0, 1); if (best(all) > WORTH) { const steps = tries(1.125, 2); if (best(steps) < best(all) - WORTH) all = [...all, ...steps]; }
    this.after = side * all.find(([, off]) => off < best(all) + CLOSE)![0];
  }
  /** Catcher in his crouch (every one throws right-handed, and this counts on it): mitt up as a target, then onto the pitch. His feet stay where they are, but for a step to one he cannot get to otherwise. `rise` is when he stands. */
  protected crouch(t: number, rise: number, still: boolean) {
    if (this.after === null) this.goAfter(rise, still);
    const C = this.catcher, tc = this.tContact, at = this.mittAt, track = ss(this.tRelease + 0.1, tc - 0.03, t), back = Math.min(this.grab + 1.1, rise - 0.05), ups = Math.min(this.grab + 0.1, back - 0.3), low = 1 - ss(0.38, 0.82, at.y);
    const gone = track * (1 - ss(ups, back, t)); // how far his body has gone after it, 0-1
    const go = this.after!, side = Math.sign(go), lean = Math.min(1, Math.abs(go)), step = Math.abs(go) - lean;
    const late = Math.max(low * (this.holds ? 0.3 : 1) /* less so with a ball in the mitt: he holds that a while as it is */, side > 0 ? 0.9 * lean : 0), leave = THREE.MathUtils.lerp(this.grab, ups, late), hold = ss(0.7, 1.3, t) * (1 - ss(leave, THREE.MathUtils.lerp(this.grab + 0.35, back, late), t)); // and he keeps his arm out until he is up again, or it would come by his face
    this.crouched = { squat: 1 - ss(rise - 0.3, rise, t), out: track * hold, high: track * hold * ss(0.9, 1.2, at.y), bowed: low * gone };
    C.unpin(); C.root.position.copy(spotOf(CATCHER)); C.root.rotation.y = Math.PI; C.pose('catcher', 184 + Math.sin(t * 1.7) * 4, 'field_idle', still ? 1 : C.loop('field_idle', t), ss(rise - 0.7, rise, t)); gather(C, t, rise);
    const feet = SIDES.map((k) => C.bonePos(k + 'Foot', V())), lead = side > 0 ? 1 : 0;
    if (step) { // out in one go, and back in one as he comes up, off the ground both ways
      const [out, home] = [[this.tRelease + 0.1, tc - 0.05], [THREE.MathUtils.lerp(ups, back, 0.25), THREE.MathUtils.lerp(ups, back, 0.9)]].map(([a, b]) => THREE.MathUtils.clamp((t - a) / (b - a), 0, 1)); // lifts it before it goes, and sets it down after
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

  /** The fielders other than pitcher and catcher, from first base on. */
  protected get others() { return this.players.slice(FIRST, SPOTS.length); }

  /** When catcher and umpire get out of the way of a man coming home, or the umpire of a catcher going for a fly ball, and how they go. */
  protected catchRun: Run | null = null; protected umpRun: Run | null = null;
  protected clearCatcher(start: number) { this.catchRun = new Run(new THREE.CatmullRomCurve3([spotOf(CATCHER), V(1.9, 0, 0.9), V(4.5, 0, -2.9)], false, 'centripetal'), start, 3.6, 3.5, 0.9); }
  /** `way`: 1 toward third base, -1 toward first. */
  protected clearUmpire(start: number, way = 1) { this.umpRun = new Run(new THREE.CatmullRomCurve3([this.umpireSpot, V(-1.9 * way, 0, 2.3), V(-3.4 * way, 0, 0.9)], false, 'centripetal'), start, 3, 3.5, 0.9); }
  private get umpireSpot() { return V(this.batter.mirror ? UMPIRE.off : -UMPIRE.off, 0, UMPIRE.z); }
  /** The catcher in his crouch, up from it at `rise`, or when he sets off if he has to clear the way, and then out of it, where he turns to `faces`, or stays as he came. */
  protected catching(t: number, rise: number, faces?: number) {
    const C = this.catcher, r = this.catchRun; if (!r || t < r.start) return this.crouch(t, r?.start ?? rise, !!r); if (t < r.end) return runPose(C, r, t, ['field_idle', 1], 0.35, Math.PI);
    const h = r.heading(r.end); this.feet.rest(C, r.end, t, h, faces ?? h, (q) => stopPose(C, r, q, 'victory', 1));
  }
  /** The umpire behind the plate, at a frame of his clip and `up` (0-1) of the way to standing straight, or out of the way: `from` is how he stood as he set off, `faces` as for the catcher. */
  protected umpiring(t: number, frame: number, up: number, from: [string, number] = ['victory', 1], faces?: number) {
    const U = this.ump, r = this.umpRun; if (r && t >= r.end) { const h = r.heading(r.end); return this.feet.rest(U, r.end, t, h, faces ?? h, (q) => stopPose(U, r, q, 'victory', 1)); }
    if (r && t >= r.start) return runPose(U, r, t, from, 0.35, Math.PI);
    U.unpin(); U.root.position.copy(this.umpireSpot); U.root.rotation.y = Math.PI; U.pose('umpire', frame, 'victory', 1, up); if (r) gather(U, t, r.start);
  }

  /** A walk-off: team-mates pour out of the dugout and ring the man who scored at `last`. */
  protected party(last: number) {
    const hero = this.movers.find((m) => m.leg.to === 4 && !m.leg.out)!, end = hero.run!.at(1e3), taken = new Set(this.movers.map((m) => m.p.name)), { bn } = this;
    pickDistinct(Object.keys(bn).filter((n) => !taken.has(n)), this.hq ? 5 : 2, [hero.p.name]).forEach((n, i) => {
      const p = this.add(this.squad.get(this.teams.bat, n, '', 'fan', bn[n])); p.show('Hair', false); p.show('Cap', true); p.tagged = false;
      // far side of the ring first, each swinging round his own side so nobody crosses
      const a = [0, 1.02, -1.02, 2.04, -2.04][i], ring = (r: number, q: number) => end.clone().add(V(Math.cos(q) * r, 0, Math.sin(q) * r)), dir = a < 0 ? -1 : 1, way = [];
      for (let q = Math.PI - 0.35; q > Math.abs(a) + 0.5; q -= 0.6) way.push(ring(3 + (i % 3) * 0.35, dir * q));
      const run = new Run(new THREE.CatmullRomCurve3([V(-22, 0, 8.4 + dir * (0.8 + i * 0.35)), V(-10, 0, 5.6 + dir * (1.3 + i * 0.25)), ...way, ring(1.35, a)], false, 'centripetal'), 0, 7.4, 5, 1.6);
      run.start = Math.max(this.tContact + 0.7 + i * 0.12, last + 1.15 + i * 0.22 - run.end); this.mates.push({ p, run }); // there to meet him, but not off the bench before the ball is hit
    });
  }
  protected cheering(t: number) {
    for (const { p, run } of this.mates) {
      p.root.visible = t > run.start; if (!p.root.visible) continue; if (t < run.end) { runPose(p, run, t); continue; }
      const c = this.movers.find((m) => m.leg.to === 4 && !m.leg.out)!.p.root.position; stopPose(p, run, t, 'victory', 1 + ((t - run.end) * 66) % 220); const y = Math.atan2(c.x - p.root.position.x, c.z - p.root.position.z), h = run.heading(run.end); p.root.rotation.y = h + wrap(y - h) * ss(run.end, run.end + 0.75, t);
    }
  }
  /** Eyes on the way he is running. */
  protected ahead(p: Player, run: Run, w = 1) { const h = run.heading(Math.min(this.now, run.end)), at = p.root.position; p.look(V(at.x + Math.sin(h) * 12, 1.35, at.z + Math.cos(h) * 12), 0.85 * w); }
  /** Bases taken at time t, as a mask: each runner holds the last one he has touched. */
  bases(t: number) {
    return this.movers.reduce((m, { run, leg }) => { let b = leg.from; if (leg.out ? t > this.outAt : false) return m; if (run && !leg.out) for (let k = b + 1; k <= leg.to; k++) if (t > (k === leg.to && k < 4 ? Math.min(run.when(BASES[k]), run.end - 0.6) : run.when(BASES[k % 4]))) b = k; return b > 0 && b < 4 ? m | (1 << (b - 1)) : m; }, 0);
  }
  /** Until when the catcher holds the mitt where the pitch came in (a low one, or one he leans to his right for, he holds until he is up again). */
  protected grab = 0;
  /** Whether the pitch stays in his mitt. */
  private get holds() { return this.grab > this.tContact + 0.3; }
  /** The way a runner stands off his base: side-on to the next one, facing the infield. */
  protected sideOn({ from, leg }: Mover) { const to = BASES[(leg.from + 1) % 4]; return Math.atan2(to.x - from.x, to.z - from.z) + Math.PI / 2; }
  /** Runners who have not set off: a lead, then back to the bag. */
  protected waiting(m: Mover, t: number, settleAt: number) {
    const { p, run, leg } = m; readyPose(p, m.from, this.sideOn(m), p.loop('field_idle', t + leg.from), t, run?.start); if (!run && t > settleAt) p.root.position.lerp(BASES[leg.from], ss(settleAt, settleAt + 3.2, t) * 0.85);
  }


  /** The end of a run: celebrate a walk-off, otherwise stand on the bag. */
  protected settle(m: Mover, t: number) {
    const run = m.run!; stopPose(m.p, run, t, 'victory', this.winner(m) ? Math.min(225, 1 + (t - run.end) * 60) : 1);
  }
  /** Whether a run of his ends in a celebration. */
  private winner(m: Mover) { return this.walkoff && !m.leg.out; }
  /** A runner's eyes: up the line while he runs, `w` of the way, otherwise on `see`, which somebody coming off a base lets go of bit by bit in the first second of his run. If he celebrates at the end of it his head goes with his arms, or they would go through the brim of his helmet. */
  protected eyes(m: Mover, t: number, see: THREE.Vector3, w = 1) {
    const { p, run } = m; if (!run || t < run.start) this.track(m, see, 0.85); else if (t > run.end && !this.winner(m)) p.look(see, 0.85);
    else { const k = m.leg.from ? ss(run.start, run.start + 1, t) : 1; this.track(m, see, 0.85 * (1 - k)); this.ahead(p, run, w * k * this.easing(run, t)); }
  }
  /** The eyes of somebody on a lead, or just off it, on `see` (the ball, from the pitcher's hand on, when it is put in play, otherwise a point near home): over the shoulder it went past him on, however far round it gets, and straight ahead, as high as his neck lets him, at one that goes right over his head, or his head would snap from side to side. */
  private track(m: Mover, see: THREE.Vector3, w: number) {
    const { p } = m, o = p.bonePos('Head', V()), way = (to: THREE.Vector3, from = o) => Math.atan2(to.x - from.x, to.z - from.z), home = way(BASES[0]), stood = this.sideOn(m), yaw = p.root.rotation.y, far = Math.hypot(see.x - o.x, see.z - o.z);
    // once hit, the ball goes out from home in a nearly straight line, so seen from where he led off it stays within half a turn of home: that tells which way round, wherever he is now. Only one that moves about right behind him, off the wall or in a glove, or that passes between him and where he led off, could change sides
    const past = wrap(way(see, m.from) - way(BASES[0], m.from)), round = (wrap(home - stood) + past + wrap(way(see) - home - past) + wrap(stood - yaw)) * Math.min(1, Math.cos(Math.atan2(see.y - o.y, far)) / Math.cos(NECK.up)); // less of it the nearer it is to right above him or at his feet, once it is steeper than he can look up
    const a = yaw + THREE.MathUtils.clamp(round, -NECK.round - 0.6, NECK.round + 0.6) /* past what his neck can do, however his chest sways */, d = Math.max(far, 1); p.look(V(o.x + Math.sin(a) * d, see.y, o.z + Math.cos(a) * d), w);
  }
  /** How much of his mind is still on the run, 0-1, as he pulls up to celebrate. */
  protected easing(run: Run, t: number) { return 1 - ss(run.end, run.end + 0.4, t); }

  /** Stand everybody at the height of the ground under him. To be done before the ball is put in anyone's glove. */
  protected footing() { const run = new Set(this.movers.map((m) => m.p)); for (const p of this.players) p.root.position.y = run.has(p) || p === this.pitcher ? moundHeight(p.root.position.x, p.root.position.z) : 0; }
  protected tags(pc: THREE.PerspectiveCamera) {
    for (const p of this.players) {
      const head = p.bonePos('HeadTop_End'), d = head.distanceTo(pc.position), k = pc.fov / 30; p.tag.visible = p.tagged && !!p.name && d > 7 && (!this.only || this.only.has(p));
      p.root.worldToLocal(head); p.tag.position.set(head.x, head.y + 0.1 + d * k * 0.0085, head.z); p.tag.scale.set(0.12 * k, 0.03 * k, 1).multiplyScalar(0.62);
    }
  }
  protected only: Set<Player> | null = null;
  /** Which names matter for the current shot. */
  setTags(shot: string) { const r = this.movers.map((m) => m.p); this.only = shot === 'tv' ? new Set([this.pitcher, this.batter, this.catcher]) : shot === 'fly' || shot === 'field' ? new Set([...this.active, ...r]) : shot === 'run' ? new Set(r) : null; }
  hideTags() { for (const p of this.players) p.tag.visible = false; }

  /** Runner worth watching at time t, of those given: the next one to score, else whoever is still going furthest. */
  star(t: number, movers = this.movers): { p: Player; to: number } {
    const live = movers.filter((m) => m.run && !(m.leg.to === 4 && t > m.run.when(BASES[0]) + (this.walkoff ? 99 : this.linger)));
    const scoring = live.filter((m) => m.leg.to === 4).sort((x, y) => x.run!.when(BASES[0]) - y.run!.when(BASES[0]))[0], m = scoring ?? live.sort((x, y) => y.leg.to - x.leg.to || y.leg.from - x.leg.from).find((q) => t < q.run!.end + 0.6) ?? movers.find((q) => q.p === this.batter);
    return m ? { p: m.p, to: m.leg.to } : { p: this.batter, to: 1 };
  }
  dispose() { this.squad.on = null; this.squad.hideAll(); this.group.removeFromParent(); this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); const q = m.material as THREE.MeshBasicMaterial; q.map?.dispose(); q.dispose(); } }); }
  /** Names of everyone who has scored by time t, in the order they crossed the plate. */
  scored(t: number) { return this.movers.filter((m) => m.leg.to === 4 && !m.leg.out && m.run).map((m) => ({ n: m.p.name, at: m.run!.when(BASES[0]) })).filter((x) => t > x.at).sort((x, y) => x.at - y.at).map((x) => x.n); }
  /** Names of everyone who scores, in order. */
  get scorers() { return this.movers.filter((m) => m.leg.to === 4 && !m.leg.out).map((m) => m.p.name); }
}
