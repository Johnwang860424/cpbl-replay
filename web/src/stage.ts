import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BASES, CATCHER, facingOf, FIRST, MOUND_H, moundHeight, PITCHER, PLATE_Z, SPOTS, spotOf, STRIKE, UMPIRE } from './diamond.ts';
import BAT from './bat.json';
import { batsLeft, throwsLeft } from './hands';
import { FONT } from './lettering';
import { codeOf, type Ev, type Game, type Leg, type PA } from './plan.ts';
import { BOX } from './outline';
import { NECK, Player, SIDES, type Kit, type Team } from './player';
import { pickDistinct } from './looks';
import { Run } from './run.ts';

/** Name and colour of each pitch type. The colours can be told apart side by side (but FS has that of FO, and EP that of KN), from the white of the ball and from the grass; the dark numbers on the marks have to stay readable on every one. */
export const PITCH: Record<string, [string, string]> = {
  FF: ['四縫線速球', '#ff4d4d'], SI: ['伸卡／二縫', '#ff9a3c'], FC: ['卡特球', '#ff85b8'], SL: ['滑球', '#f7d40f'], SW: ['橫掃球', '#b9b592'],
  CU: ['曲球', '#4cc3ff'], CH: ['變速球', '#46cc4e'], FO: ['指叉球', '#7de8df'], FS: ['快速指叉', '#7de8df'], KN: ['蝴蝶球', '#b48cff'], EP: ['小便球', '#b48cff'],
};
/** Extra acceleration (m/s2) from spin, for a right-hander: x toward first base is glove side. Gravity is added separately. */
const BREAK: Record<string, [number, number]> = { FF: [-3, 6.2], SI: [-6.5, 3.4], FC: [1.5, 4.4], SL: [4, 0.8], SW: [8, 0.6], CU: [4, -5.5], CH: [-5.5, 2.4], FO: [-2.5, 0.8], FS: [-2.5, 1.2], KN: [0, 1], EP: [0, 0] };
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const ss = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Angle folded into -PI..PI. */
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const BALL_R = 0.0368;
const RELEASE_F = 97;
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
export interface Teams { bat: Team; field: Team; crew: Team }
/** What the director should show. */
export type View = 'tv' | 'fly' | 'field' | 'home' | 'base' | 'plate' | 'side';

/** A step: when the foot lifts, when it is down, and the moment for which it comes down in the right place under him. */
interface Step { up: number; down: number; land: number }
/** Where a foot (its ankle) stands, when it goes there, and how far it swings out to clear the other, the most of it `pass` (0-1) of the way. */
interface Foothold { up: number; down: number; at: THREE.Vector3; yaw: number; round: THREE.Vector3; pass: number }
/** A man's way on his feet: since when, which foot goes first, where each stands in turn, and how far he lets his hips down. */
interface Footwork { at: number; first: number; feet: Foothold[][]; low: number }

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
  protected add = (p: Player) => { this.players.push(p); return p; };

  /** A man already on base, wearing the helmet he bats in. */
  protected runner(leg: Leg) { const n = leg.name ?? ''; return this.add(this.squad.get(this.teams.bat, n, `${'一二三'[leg.from - 1]}壘跑者`, 'run', this.bn[n] ?? '', batsLeft(this.game, this.pa, n))); }

  constructor(protected squad: Squad, protected game: Game, readonly pa: PA, protected teams: Teams, readonly pitchEv: Ev, marks: Mark[], protected hq: boolean) {
    squad.on = null; squad.hideAll(); this.southpaw = (pitchEv.ph ?? pa.ph) === 'L';
    this.stance = standFor(pa); this.bn = pa.half ? game.numbers.home : game.numbers.away; const fn = pa.half ? game.numbers.away : game.numbers.home, names = pitchEv.field ?? pa.field ?? [];
    SPOTS.forEach(([role, x, z], i) => {
      const n = (i === PITCHER ? pitchEv.pitcher || pa.pitcher : names[i]) ?? '', p = this.add(squad.get(teams.field, n, role, KIT_AT[i], fn[n] ?? '', i === PITCHER ? this.southpaw : throwsLeft(n)));
      p.root.position.set(x, i === PITCHER ? MOUND_H : 0, z); p.root.rotation.y = facingOf(i);
    });
    this.pitcher = this.players[PITCHER]; this.catcher = this.players[CATCHER];
    this.batter = this.add(squad.get(teams.bat, pa.batter, '打者', 'bat', this.bn[pa.batter] ?? '', pa.bh === 'L'));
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

  /** How far the batter's head leans with his back around the moment the ball comes in, 1 being as far: held upright, the flap of his helmet would sit in his front shoulder. Upright again by `end`. */
  protected leaning(t: number, end = this.tContact + 0.6) { return 1.05 * ss(this.tContact - 0.2, this.tContact - 0.06, t) * (1 - ss(Math.min(this.tContact + 0.25, end - 0.17), end, t)); }
  /** To be called first of all at every moment. */
  protected begin(t: number) { this.now = t; this.enter(); this.crouched = STANDING; }
  /** Where the batter stands, at every pitch. */
  protected readonly stance: THREE.Vector3;
  /** World position of the barrel's sweet spot in the batter's current pose. */
  protected sweet() { const o = this.batter.bone('Bat'), at = o.getWorldPosition(V()), up = V().setFromMatrixColumn(o.matrixWorld, 1).normalize(); return at.addScaledVector(up, 0.7); }
  /** Fit a swing to a pitch from where he stands: the bat meets it where it crosses the way of the ball, `over` metres above it. */
  protected fit(clip: Swing, pitch: Pitch, over = 0): Swung {
    const b = this.batter, f = SWINGS[clip][0], side = b.mirror ? 1 : -1, r: Swung = { clip, lean: 0, dip: 0, squat: 0, arms: 0, hips: 0, stride: 0, at: V(), time: 0 }, pose = (lean: number, dip = 0) => { r.lean = lean; r.dip = dip; this.stroke(r, f, 1, 1); return this.sweet(); };
    r.time = pitch.arrive + pitch.beyond(pose(0).z - PLATE_Z); pitch.pos(r.time, r.at); const want = r.at.y + over, rises = pose(0.1).y > pose(-0.1).y;
    for (let k = 0; k < 4; k++) {
      let lo = -0.42, hi = 0.42; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (pose(m).y < want === rises) lo = m; else hi = m; } const lean = (lo + hi) / 2;
      const short = want - pose(lean).y, s = pose(lean, THREE.MathUtils.clamp(short, -0.2, 0.16)); if (k === 3) break; r.squat = THREE.MathUtils.clamp(r.squat - short - 0.2, 0, 0.3);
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

  /** The swing he takes, and when it starts. */
  protected swung: Swung | null = null; protected tSwing = 0;
  /** Take a swing: bat and ball meet at its time. */
  protected swings(r: Swung) { this.swung = r; this.tSwing = r.time - (SWINGS[r.clip][0] - 1) / 60; }
  /** The batter from his stance through his swing, which goes no farther than frame `last`. He is upright again by then, and `returns` is whether he also takes back the stride he took to reach the ball. */
  protected swinging(t: number, last: number, returns = false) {
    const r = this.swung!, cf = SWINGS[r.clip][0], sf = 1 + (t - this.tSwing) * 60, w = ss(cf - 21, cf - 3, sf) * (1 - ss(cf + 7, Math.min(cf + 27, last), sf)), step = ss(cf - 24, cf - 6, sf) * (returns ? 1 - ss(cf + 50, cf + 80, sf) : 1);
    return this.stroke(r, THREE.MathUtils.clamp(sf, 1, last), w, step, this.batter.loop('bat_idle', t), 1 - ss(this.tSwing - 0.05, this.tSwing + 0.2, t));
  }

  private static skims = new Map<Swing, number[][]>();
  /** How far to lift each foot at a frame of a swing (metres): the recorded ones have him skim the ground with a foot on its way. To be asked before he is posed. */
  private scuffs(clip: Swing, frame: number) {
    const b = this.batter, EVERY = 4, NEAR = 2, all = Stage.skims; let up = all.get(clip);
    if (!up) { // worked out once for each swing, with him anywhere: only how fast a foot goes counts
      const at = Array.from({ length: Math.ceil(b.frames(clip) / EVERY) + 1 }, (_, i) => { b.pose(clip, 1 + i * EVERY); return SIDES.map((s) => [b.bonePos(s + 'Foot'), b.bonePos(s + 'ToeBase')]); }), end = at.length - 1;
      const pace = at.map((_, i) => SIDES.map((_, j) => { const a = at[Math.max(0, i - NEAR)][j], c = at[Math.min(end, i + NEAR)][j]; return Math.min(...a.map((q, n) => Math.hypot(q.x - c[n].x, q.z - c[n].z))) / (2 * NEAR * EVERY); })); // a foot that only turns on its toes stays down
      all.set(clip, (up = pace.map((p) => p.map((v) => 0.04 * ss(0.001, 0.004, v)))));
    }
    const i = THREE.MathUtils.clamp((frame - 1) / EVERY, 0, up.length - 1), a = up[Math.floor(i)], c = up[Math.ceil(i)]; return a.map((v, j) => THREE.MathUtils.lerp(v, c[j], i % 1));
  }

  private drop: { mesh: THREE.Mesh; at: number; from: THREE.Vector3; q0: THREE.Quaternion; q1: THREE.Quaternion; drift: THREE.Vector3; axis: THREE.Vector3; spin: number; v: THREE.Vector3 } | null = null;
  /** Let go of the bat at time `at`. `pose` puts the batter as he is at a given moment; the bat keeps the turn and speed it had. */
  protected letGo(at: number, drift: THREE.Vector3, pose: (t: number) => void) {
    const held = (t: number) => { pose(t); this.batter.root.updateWorldMatrix(true, true); const m = this.batter.bone('Bat').matrixWorld, up = V().setFromMatrixColumn(m, 1).normalize(); return { up, from: V().setFromMatrixPosition(m).addScaledVector(up, 0.45) }; }, dt = 1 / 60, was = held(at - dt), { up, from } = held(at);
    const axis = was.up.clone().cross(up), spin = Math.min(9, was.up.angleTo(up) / dt), v = from.clone().sub(was.from).divideScalar(dt).clampLength(0, 3); if (axis.lengthSq() < 1e-10) axis.set(0, 1, 0); axis.normalize();
    const prof = BAT.map(([x, y]) => new THREE.Vector2(x, y)); // the outline Blender turns the one in his hands from
    const mesh = new THREE.Mesh(new THREE.LatheGeometry(prof, 18).translate(0, -0.45, 0), this.batter.wood.clone()); mesh.castShadow = true; this.group.add(mesh);
    const flat = V(up.x, 0, up.z); if (flat.lengthSq() < 0.02) flat.set(0.8, 0, 0.6);
    this.drop = { mesh, at, from, q0: new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), up), q1: new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), flat.normalize()), drift, axis, spin, v };
  }
  protected fallingBat(t: number) {
    const d = this.drop; if (!d) return; d.mesh.visible = t >= d.at; if (!d.mesh.visible) return;
    const fall = Math.sqrt(Math.max(0.05, d.from.y - 0.035) / 4.905), k = Math.min(1, (t - d.at) / fall), carry = 0.1 * (1 - Math.exp(-(t - d.at) / 0.1)); d.mesh.position.copy(d.from).addScaledVector(d.drift, k * k * (3 - 2 * k)).addScaledVector(d.v, carry); d.mesh.position.y = Math.max(0.035, d.from.y - (d.from.y - 0.035) * k * k); d.mesh.quaternion.setFromAxisAngle(d.axis, d.spin * carry).multiply(d.q0).slerp(d.q1, ss(0, 1, k));
  }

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
    const now = this.now, tc = (this.now = this.tContact) /* whatever moment is drawn first */, side = this.mittAt.x > -0.1 /* in front of his mitt as he holds it */ ? 1 : -1, miss = (k: number) => { this.after = k * side; this.crouch(tc, rise, still); return this.catcher.pocket(V()).distanceTo(this.mittAt); };
    const tries = (from: number, to: number) => { const l: [number, number][] = []; for (let k = from; k <= to; k += 0.125) { l.push([k, miss(k)]); if (l.at(-1)![1] < CLOSE) break; } return l; }, best = (l: [number, number][]) => Math.min(...l.map(([, off]) => off));
    let all = tries(0, 1); if (best(all) > WORTH) { const steps = tries(1.125, 2); if (best(steps) < best(all) - WORTH) all = [...all, ...steps]; }
    this.after = side * all.find(([, off]) => off < best(all) + CLOSE)![0]; this.now = now;
  }
  /** Catcher in his crouch (every one throws right-handed, and this counts on it): mitt up as a target, then onto the pitch. His feet stay where they are, but for a step to one he cannot get to otherwise. `rise` is when he stands. */
  protected crouch(t: number, rise: number, still: boolean) {
    if (this.after === null) this.goAfter(rise, still);
    const C = this.catcher, tc = this.tContact, at = this.mittAt, track = ss(this.tRelease + 0.1, tc - 0.03, t), back = Math.min(this.grab + 1.1, rise - 0.05), ups = Math.min(this.grab + 0.1, back - 0.3), low = 1 - ss(0.38, 0.82, at.y);
    const gone = track * (1 - ss(ups, back, t)); // how far his body has gone after it, 0-1
    const go = this.after!, side = Math.sign(go), lean = Math.min(1, Math.abs(go)), step = Math.abs(go) - lean;
    const late = Math.max(low * (this.holds ? 0.3 : 1) /* less so with a ball in the mitt: he holds that a while as it is */, side > 0 ? 0.9 * lean : 0), leave = THREE.MathUtils.lerp(this.grab, ups, late), hold = ss(0.7, 1.3, t) * (1 - ss(leave, THREE.MathUtils.lerp(this.grab + 0.35, back, late), t)); // and he keeps his arm out until he is up again, or it would come by his face
    this.crouched = { squat: 1 - ss(rise - 0.3, rise, t), out: track * hold, high: track * hold * ss(0.9, 1.2, at.y), bowed: low * gone };
    C.unpin(); C.root.position.copy(spotOf(CATCHER)); C.root.rotation.y = Math.PI; C.pose('catcher', 184 + Math.sin(t * 1.7) * 4, 'field_idle', still ? 1 : C.loop('field_idle', t), ss(rise - 0.7, rise, t)); this.gather(C, rise);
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
    const C = this.catcher, r = this.catchRun; if (!r || t < r.start) return this.crouch(t, r?.start ?? rise, !!r); if (t < r.end) return this.runPose(C, r, t, ['field_idle', 1], 0.35, Math.PI);
    const h = r.heading(r.end); this.rest(C, r.end, t, h, faces ?? h, (q) => this.stopPose(C, r, q, 'victory', 1));
  }
  /** The umpire behind the plate, at a frame of his clip and `up` (0-1) of the way to standing straight, or out of the way: `from` is how he stood as he set off, `faces` as for the catcher. */
  protected umpiring(t: number, frame: number, up: number, from: [string, number] = ['victory', 1], faces?: number) {
    const U = this.ump, r = this.umpRun; if (r && t >= r.end) { const h = r.heading(r.end); return this.rest(U, r.end, t, h, faces ?? h, (q) => this.stopPose(U, r, q, 'victory', 1)); }
    if (r && t >= r.start) return this.runPose(U, r, t, from, 0.35, Math.PI);
    U.unpin(); U.root.position.copy(this.umpireSpot); U.root.rotation.y = Math.PI; U.pose('umpire', frame, 'victory', 1, up); if (r) this.gather(U, r.start);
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
      p.root.visible = t > run.start; if (!p.root.visible) continue; if (t < run.end) { this.runPose(p, run, t); continue; }
      const c = this.movers.find((m) => m.leg.to === 4 && !m.leg.out)!.p.root.position; this.stopPose(p, run, t, 'victory', 1 + ((t - run.end) * 66) % 220); const y = Math.atan2(c.x - p.root.position.x, c.z - p.root.position.z), h = run.heading(run.end); p.root.rotation.y = h + wrap(y - h) * ss(run.end, run.end + 0.75, t);
    }
  }
  /** Eyes on the way he is running. */
  protected ahead(p: Player, run: Run, w = 1) { const h = run.heading(Math.min(this.now, run.end)), at = p.root.position; p.look(V(at.x + Math.sin(h) * 12, 1.35, at.z + Math.cos(h) * 12), 0.85 * w); }
  /** Bring the hips over the feet just before a run, so it starts without a hitch. */
  protected gather(p: Player, start: number) { const k = ss(start - 0.5, start, this.now); if (k > 0) p.pinHips(k); }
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
    const { p, run, leg } = m; this.readyPose(p, m.from, this.sideOn(m), p.loop('field_idle', t + leg.from), run?.start); if (!run && t > settleAt) p.root.position.lerp(BASES[leg.from], ss(settleAt, settleAt + 3.2, t) * 0.85);
  }

  /** `yaw0` is the way he faced before setting off; the turn is spread over the fade. */
  protected runPose(p: Player, run: Run, t: number, from?: [string, number], fade = 0.18, yaw0?: number) {
    const k = from ? ss(run.start, run.start + fade, t) : 1, h = run.heading(t); p.root.position.copy(run.at(t)); p.root.rotation.y = yaw0 === undefined ? h : yaw0 + wrap(h - yaw0) * k;
    p.pose('sprint', run.frame(t), from?.[0], from?.[1], 1 - k); p.pinHips();
  }
  /** Come to rest from a run. The sprint clip travels, so the hips stay pinned until it has faded out. */
  protected stopPose(p: Player, run: Run, t: number, stand: string, frame: number) {
    p.root.position.copy(run.at(t)); p.root.rotation.y = run.heading(t); p.pose(stand, frame, 'sprint', run.frame(t), 1 - ss(run.end, run.end + 0.35, t)); p.pinHips(1 - ss(run.end + 0.35, run.end + 1, t));
  }
  private steps = new Map<Player, Footwork>();
  /**
   * Come to rest at `at` and turn from one heading to another on his feet.
   * `pose` puts him as he would stand at a given moment, feet sliding; his heading is set here.
   */
  protected rest(p: Player, at: number, t: number, yaw0: number, yaw1: number, pose: (t: number) => void) {
    const d = wrap(yaw1 - yaw0), n = Math.abs(d) > 1.7 ? 4 : 2, all = n === 4 ? 1 : 0.6, until = at + 1.05, half = at + all / 2;
    this.onFeet(p, t, at, until, false, () => Array.from({ length: n }, (_, j) => ({ up: at + (j * all) / n, down: at + ((j + 1) * all) / n, land: j < n - 2 ? half : until })), (q) => { pose(q); p.root.rotation.y = yaw0 + d * ss(at, at + all, q); });
  }
  /** Go a step or two on his feet from `at` to `there`, and keep them where they are until `until`. `pose` as in `rest`, but with his heading, and easing (`ss`) from one place to the other. */
  protected shift(p: Player, t: number, at: number, there: number, until: number, pose: (t: number) => void) {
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
  private ankles(p: Player, { at, first, feet }: Footwork, t: number) {
    return feet.map((holds, i) => {
      const j = Math.max(0, holds.filter((h) => t >= h.up).length - 1), b = holds[j], a = holds[Math.max(0, j - 1)], k = j ? ss(b.up, b.down, t) : 0, low = holds.at(-1)!.at.y;
      const q = a.at.clone().lerp(b.at, k).addScaledVector(b.round, Math.sin(Math.PI * k ** (Math.log(0.5) / Math.log(b.pass)))); q.y = (j > 1 ? low : THREE.MathUtils.lerp(holds[0].at.y, low, i === first ? k : ss(at, at + 0.12, t))) + 0.09 * Math.sin(Math.PI * k);
      return { at: q, yaw: wrap(a.yaw + wrap(b.yaw - a.yaw) * k - p.root.rotation.y) };
    });
  }
  /** Stand ready, easing the hips over the feet just before a run so it starts without a hitch. */
  protected readyPose(p: Player, at: THREE.Vector3, yaw: number, frame: number, start = 1e9) {
    p.unpin(); p.root.position.copy(at); p.root.rotation.y = yaw; p.pose('field_idle', frame); this.gather(p, start);
  }
  /** Run, then settle into a standing pose. */
  protected runAndStand(p: Player, run: Run, t: number, from: [string, number], stand: string, frame: number, yaw0: number) {
    if (t < run.end) return this.runPose(p, run, t, from, 0.35, yaw0);
    this.stopPose(p, run, t, stand, frame);
  }

  /** The end of a run: celebrate a walk-off, otherwise stand on the bag. */
  protected settle(m: Mover, t: number) {
    const run = m.run!; this.stopPose(m.p, run, t, 'victory', this.winner(m) ? Math.min(225, 1 + (t - run.end) * 60) : 1);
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
