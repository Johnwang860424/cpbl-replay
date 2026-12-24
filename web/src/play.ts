import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BASES, MOUND_H, MOUND_Z, moundHeight, zoneCenter } from './field';
import { pickDistinct } from './looks';
import { Player, type Team } from './player';

export interface Ev { t: string; code?: string; type?: string | null; kph?: number | null; x?: number | null; y?: number | null; moves: { n: string; t: string; out: boolean; run: boolean }[]; on0: (string | null)[] }
export interface PA { i: number; inn: number; half: 0 | 1; batter: string; bh: string; pitcher: string; ph: string; field: string[]; bases0: number; score0: [number, number]; score1: [number, number]; outs0: number; result: string; loc: string; traj: string; hard: string; homeWE: number; wpa: number; events: Ev[] }
export interface Game { away: string; home: string; awayScores: string[]; homeScores: string[]; numbers: { away: Record<string, string>; home: Record<string, string> }; pas: PA[] }

export const PITCH: Record<string, [string, string]> = {
  FF: ['四縫線速球', '#ff4d4d'], SI: ['伸卡／二縫', '#ff9a3c'], FC: ['卡特球', '#c97b4a'], SL: ['滑球', '#ffd23c'], SW: ['橫掃球', '#e8c86a'],
  CU: ['曲球', '#4cc3ff'], CH: ['變速球', '#4fd18b'], FO: ['指叉球', '#3fb5a3'], FS: ['快速指叉', '#3fb5a3'], KN: ['蝴蝶球', '#b48cff'], EP: ['小便球', '#b48cff'],
};
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const ss = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const PLATE_Z = -0.432, HOME = new THREE.Vector3(0, 0, -0.22);
const RELEASE_F = 97, CONTACT_F = 63, SWING_END_F = 118;
const SPOTS: [string, number, number][] = [ // position label, x, z
  ['投手', 0, MOUND_Z + 0.3], ['捕手', 0, 1.55], ['一壘手', 17, -24], ['二壘手', 11.5, -39], ['三壘手', -17.5, -23.5],
  ['游擊手', -10.5, -40], ['左外野手', -46, -78], ['中外野手', 0, -98], ['右外野手', 46, -78],
];

/**
 * Arc-length runner path: accelerates, optionally eases to a stop over the last `brake` metres,
 * and nudges stride length so a foot lands on every marked base.
 */
const PLANT = 0.0; // body centre relative to the base when the shoe is flat on it
const STRIDE = 2.96; // metres per 32-frame sprint cycle; a foot is planted every half cycle
class Run {
  len: number; private marks: { d: number; f: number }[] = [];
  constructor(public curve: THREE.Curve<THREE.Vector3>, public start: number, public vmax: number, public acc = 5, public brake = 0, touch: THREE.Vector3[] = []) {
    this.len = curve.getLength(); (curve as THREE.Curve<THREE.Vector3>).arcLengthDivisions = 800; curve.updateArcLengths(); this.len = curve.getLength();
    this.marks.push({ d: 0, f: 0 });
    for (const p of touch) {
      const d = this.nearest(p) + PLANT, last = this.marks[this.marks.length - 1], raw = last.f + ((d - last.d) / STRIDE) * 32;
      this.marks.push({ d, f: Math.round((raw - 13) / 16) * 16 + 13 }); // planted at frame 14 (left) or 30 (right)
    }
  }
  nearest(p: THREE.Vector3) { let best = 1e9, at = 0; for (let i = 0; i <= 2000; i++) { const q = this.curve.getPointAt(i / 2000), e = Math.hypot(q.x - p.x, q.z - p.z); if (e < best) { best = e; at = (i / 2000) * this.len; } } return at; }
  private raw(t: number) { const u = Math.max(0, t - this.start), ta = this.vmax / this.acc; return u < ta ? 0.5 * this.acc * u * u : 0.5 * this.acc * ta * ta + this.vmax * (u - ta); }
  private time(d: number) { const ta = this.vmax / this.acc, da = 0.5 * this.vmax * ta; return this.start + (d < da ? Math.sqrt((2 * d) / this.acc) : ta + (d - da) / this.vmax); }
  dist(t: number) { const r = this.raw(t), k = this.len - this.brake; return r <= k || !this.brake ? Math.min(r, this.len) : k + this.brake * (1 - Math.exp(-(r - k) / this.brake)); }
  /** Moment the runner passes a point on the path. */
  when(p: THREE.Vector3) { return this.time(this.nearest(p)); }
  get end() { return this.brake ? this.time(this.len - this.brake) + (this.brake * 1.5) / this.vmax : this.time(this.len); }
  frame(t: number) {
    const d = this.dist(t); let i = 0; while (i < this.marks.length - 2 && d > this.marks[i + 1].d) i++;
    const a = this.marks[i], b = this.marks[i + 1]; const f = !b || d > b.d ? (b ?? a).f + ((d - (b ?? a).d) / STRIDE) * 32 : a.f + ((d - a.d) / (b.d - a.d)) * (b.f - a.f);
    return 1 + (((f % 32) + 32) % 32);
  }
  at(t: number) { return this.curve.getPointAt(this.dist(t) / this.len); }
  heading(t: number) { const d = this.curve.getTangentAt(Math.min(1, this.dist(t) / this.len)); return Math.atan2(d.x, d.z); }
}

export class Play {
  group = new THREE.Group();
  players: Player[] = [];
  tRelease = 0.5 + (RELEASE_F - 1) / 60; tContact = 0; tLand = 0; tField = 0; tScore = 0; tEnd = 0;
  contact = V(); land = V(); scooped = V();
  readonly pitchEv: Ev;
  private pitcher: Player; private catcher: Player; private batter: Player; private runner: Player; private lf: Player;
  private ball: THREE.Mesh; private p0 = V(); private p1 = V(); private accel = V(); private v0 = V(); private flight = 0;
  private hitV = V(); private lean = 0; private batRun!: Run; private catchRun!: Run; private secondRun: Run; private lfA = V(); private lfDir = V(); private lfStart = 0; private lfV = 0; private ump: Player; private mates: { p: Player; run: Run }[] = [];
  private pitchTrail!: THREE.Mesh; private hitTrail!: THREE.Mesh; private zone: THREE.Group; private landing: THREE.Mesh; private loose: THREE.Mesh; private looseFrom = V();
  private readonly tSwing: number;

  constructor(gltf: GLTF, game: Game, public pa: PA, teams: { bat: Team; field: Team }, hq: boolean) {
    this.pitchEv = pa.events[pa.events.length - 1];
    const bn = pa.half ? game.numbers.home : game.numbers.away, fn = pa.half ? game.numbers.away : game.numbers.home;
    const mk = (team: Team, n: string, role: string, kit: ConstructorParameters<typeof Player>[5], num: string, seed: number) => {
      const p = new Player(gltf, team, n, num ?? '', role, kit, hq, seed); this.players.push(p); this.group.add(p.root); return p;
    };
    SPOTS.forEach(([role, x, z], i) => {
      const n = pa.field[i], p = mk(teams.field, n, role, i === 0 ? 'pitch' : i === 1 ? 'catch' : 'field', fn[n], i * 3 + 1);
      p.root.position.set(x, i ? 0 : MOUND_H, z); p.root.rotation.y = i === 1 ? Math.PI : i === 0 ? 0 : Math.atan2(-x, -z);
    });
    [this.pitcher, this.catcher] = this.players; this.lf = this.players[6];
    this.batter = mk(teams.bat, pa.batter, '打者', 'bat', bn[pa.batter], 5);
    const rn = this.pitchEv.on0[0]!; this.runner = mk(teams.bat, rn, '二壘跑者', 'run', bn[rn], 8);

    const crew: Team = { name: '  ', jersey: '#1d2128', trim: '#0e1014', ink: '#1d2128', pants: '#5d6269', cap: '#0e1014' };
    this.ump = mk(crew, '', '', 'ump', '', 4); this.ump.root.position.set(-0.42, 0, 2.5); this.ump.root.rotation.y = Math.PI; this.ump.tagged = false;
    // team-mates who pour out of the dugout
    const bench = pickDistinct(Object.keys(bn).filter((n) => n !== pa.batter && n !== rn), hq ? 5 : 2, [rn]);
    bench.forEach((n, i) => { const p = mk(teams.bat, n, '', 'fan', bn[n], i * 4 + 6); p.show('Hair', false); p.show('Cap', true); p.tagged = false; this.mates.push({ p, run: null! }); });

    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.0368, 20, 14), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, emissive: '#ffffff', emissiveIntensity: 0.25 }));
    this.ball.castShadow = true; this.group.add(this.ball);

    // --- pitch: hand position at release -> recorded plate location. Pitcher's right is -X.
    this.pitcher.pose('pitch_b', RELEASE_F);
    this.pitcher.bonePos('RightHandMiddle3', this.p0);
    this.p1.set(-(this.pitchEv.x ?? 0) * 0.005, 0.762 + (this.pitchEv.y ?? 0) * 0.005, PLATE_Z);
    const kph = this.pitchEv.kph ?? 140; this.flight = (this.p1.z - this.p0.z) / ((kph / 3.6) * 0.95);
    const arm = pa.ph === 'R' ? -1 : 1; // four-seamer: ride plus slight arm-side run
    this.accel.set(arm * 3.2, -9.81 + 6.2, 0);
    this.v0.copy(this.p1).sub(this.p0).addScaledVector(this.accel, -0.5 * this.flight ** 2).divideScalar(this.flight);
    this.tContact = this.tRelease + this.flight;
    this.pitchPos(this.tContact, this.contact);
    this.pitchPos(this.tRelease + this.flight + 1.25 / this.v0.z, this.mittAt);
    this.mittAt.y -= 0.13; // wrist sits below the pocket
    this.tSwing = this.tContact - (CONTACT_F - 1) / 60;

    // --- batter: stand him so the barrel really meets the ball
    const side = pa.bh === 'R' ? -1 : 1, b = this.batter;
    b.root.rotation.y = Math.PI; b.root.position.set(side, 0, 0);
    const sweet = () => { const o = b.bone('Bat'), q = o.getWorldQuaternion(new THREE.Quaternion()); return o.getWorldPosition(V()).add(V(0, 1, 0).applyQuaternion(q).multiplyScalar(0.7)); };
    let lo = -0.5, hi = 0.5;
    for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; b.pose('hit_single', CONTACT_F); b.lean(V(0, 0, 1), mid); if (sweet().y < this.contact.y) lo = mid; else hi = mid; }
    this.lean = (lo + hi) / 2;
    b.pose('hit_single', CONTACT_F); b.lean(V(0, 0, 1), this.lean);
    const s = sweet(); b.root.position.x += this.contact.x - s.x; b.root.position.z += this.contact.z - s.z;

    // --- batted ball
    this.land.copy(zoneCenter(pa.loc));
    const r = this.land.length(), hang = pa.traj === 'L' ? r / 36 : pa.traj === 'G' ? r / 30 : 3 + r / 60;
    this.tLand = this.tContact + hang;
    this.hitV.copy(this.land).sub(this.contact).divideScalar(hang); this.hitV.y = (0.0368 - this.contact.y) / hang + 4.905 * hang;
    this.scooped.copy(this.land).add(this.land.clone().normalize().multiplyScalar(9)).add(V(-1.5, 0, 0)).setY(0);
    this.tField = this.tLand + 1.0;

    // --- runners
    b.pose('hit_single', SWING_END_F); const hips = b.bonePos('Hips').setY(0);
    const first = BASES[1], past = first.clone().add(V(4.4, 0, -4.1));
    const toFirst = new THREE.CatmullRomCurve3([hips, hips.clone().add(V(2.2, 0, -0.9)), hips.clone().lerp(first, 0.5).add(V(0.7, 0, 0.7)), first, past], false, 'centripetal');
    this.batRun = new Run(toFirst, this.tSwing + (SWING_END_F - 1) / 60 - 0.45, 7.3, 5, 3, [first]);
    // the catcher clears the baseline: up the first-base side, well off the runner's path
    this.catchRun = new Run(new THREE.CatmullRomCurve3([V(0, 0, 1.55), V(1.7, 0, 0.9), V(3.1, 0, -1.6)], false, 'centripetal'), this.tContact + 0.75, 3.2, 3.5, 0.9);
    this.looseFrom.copy(b.bonePos('LeftHand'));
    const lead = BASES[2].clone().lerp(BASES[3], 0.15).add(V(-0.5, 0, -0.8));
    const B3 = BASES[3], toward = (k: number, out: number) => B3.clone().lerp(HOME, k).add(V(-out, 0, out)); // out = metres into foul ground
    this.secondRun = new Run(new THREE.CatmullRomCurve3([lead, BASES[2].clone().lerp(B3, 0.5).add(V(-0.9, 0, -0.9)), BASES[2].clone().lerp(B3, 0.82).add(V(-1.1, 0, -1.1)), B3, toward(0.14, 0.5), toward(0.4, 0.42), toward(0.75, 0.2), HOME, V(1.35, 0, 1.1), V(2.9, 0, 2.5)], false, 'centripetal'), this.tContact - 0.15, 8.1, 4.5, 2.4, [B3, HOME]);
    // left fielder charges and gloves the ball on the run: hand is ~0.36 left / 0.2 ahead of the hips at that frame
    this.lfA.copy(this.lf.root.position); this.lfDir.copy(this.scooped).sub(this.lfA).setY(0).normalize();
    const left = V(this.lfDir.z, 0, -this.lfDir.x); this.lfA.addScaledVector(left, -0.3); this.lfDir.copy(this.scooped).addScaledVector(left, -0.3).sub(this.lfA).normalize();
    this.lf.root.position.copy(this.lfA);
    this.lfStart = this.tContact + 0.35; this.lfV = (this.scooped.distanceTo(this.lfA) - 0.2) / (this.tField - this.lfStart - 0.4);
    this.tScore = this.secondRun.when(HOME); this.tEnd = this.tScore + 3.4;
    const homeEnd = this.secondRun.at(1e3);
    this.mates.forEach((m, i) => { const a = 2.2 + i * 1.02, from = V(-24 + i * 1.6, 0, 9 + (i % 2) * 1.4), to = homeEnd.clone().add(V(Math.cos(a) * 1.25, 0, Math.sin(a) * 1.1)); m.run = new Run(new THREE.QuadraticBezierCurve3(from, V(-9, 0, 6.5 + i * 0.5), to), this.tScore - 3.5 + i * 0.2, 7.6, 5); });

    // --- overlays
    const color = PITCH[this.pitchEv.type ?? '']?.[1] ?? '#ffffff';
    const tube = (n: number, r: number, f: (u: number) => THREE.Vector3, col: string, op: number) => {
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: n }, (_, i) => f(i / (n - 1)))), n * 2, r, 8), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false }));
      this.group.add(m); return m;
    };
    this.pitchTrail = tube(24, 0.017, (u) => this.pitchPos(this.tRelease + u * (this.tContact - this.tRelease), V()), color, 0.75);
    this.hitTrail = tube(40, 0.034, (u) => this.hitPos(this.tContact + u * (this.tLand - this.tContact), V()), '#ffe9a8', 0.5);
    this.zone = new THREE.Group();
    const line = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false }), thin = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.3, depthWrite: false });
    const bar = (w: number, h: number, x: number, y: number, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); (o.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide; o.position.set(x, y, 0); this.zone.add(o); };
    for (const k of [-1, 1]) { bar(0.508, 0.01, 0, k * 0.305, line); bar(0.01, 0.61, k * 0.254, 0, line); bar(0.508, 0.005, 0, k * 0.1017, thin); bar(0.005, 0.61, k * 0.0847, 0, thin); }
    const dot = new THREE.Mesh(new THREE.RingGeometry(0.03, 0.043, 32), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, depthWrite: false })); dot.name = 'dot';
    dot.position.set(this.p1.x, this.p1.y - 0.762, 0.002); this.zone.add(dot); this.zone.position.set(0, 0.762, PLATE_Z); this.group.add(this.zone);
    const glow = document.createElement('canvas'); glow.width = glow.height = 256; { const g = glow.getContext('2d')!, k = g.createRadialGradient(128, 128, 10, 128, 128, 126); k.addColorStop(0, 'rgba(255,220,110,.5)'); k.addColorStop(0.75, 'rgba(255,215,90,.22)'); k.addColorStop(0.93, 'rgba(255,215,90,.75)'); k.addColorStop(1, 'rgba(255,215,90,0)'); g.fillStyle = k; g.fillRect(0, 0, 256, 256); }
    this.landing = new THREE.Mesh(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(glow), transparent: true, opacity: 0, depthWrite: false }));
    this.landing.position.copy(this.land).setY(0.03); this.group.add(this.landing);
    const prof = [[0, 0], [0.025, 0.004], [0.014, 0.026], [0.013, 0.26], [0.025, 0.55], [0.033, 0.78], [0.024, 0.853], [0, 0.856]].map(([x, y]) => new THREE.Vector2(x, y));
    this.loose = new THREE.Mesh(new THREE.LatheGeometry(prof, 18).translate(0, -0.45, 0), new THREE.MeshStandardMaterial({ color: '#c79a62', roughness: 0.4 })); this.loose.castShadow = true; this.group.add(this.loose);
  }

  private pitchPos(t: number, o: THREE.Vector3) { const u = t - this.tRelease; return o.copy(this.p0).addScaledVector(this.v0, u).addScaledVector(this.accel, 0.5 * u * u); }
  private hitPos(t: number, o: THREE.Vector3) {
    const u = t - this.tContact, hang = this.tLand - this.tContact;
    if (u <= hang) { o.copy(this.contact).addScaledVector(this.hitV, u); o.y -= 4.905 * u * u; return o; }
    const k = Math.min(1, (t - this.tLand) / (this.tField - this.tLand)); // hops, then rolls into the glove
    o.copy(this.land).lerp(this.scooped, 1 - (1 - k) ** 1.6); o.y = 0.0368 + Math.abs(Math.sin(k * Math.PI * 2.2)) * 0.75 * (1 - k) ** 1.6; return o;
  }
  ballPos(t: number, o = V()) {
    if (t < this.tRelease) return this.pitcher.bonePos('RightHandMiddle3', o);
    if (t < this.tContact) return this.pitchPos(t, o);
    if (t < this.tField) return this.hitPos(t, o);
    return this.lf.bonePos('LeftHand', o);
  }

  private runPose(p: Player, run: Run, t: number, from?: [string, number], fade = 0.18) {
    const f = run.frame(t), k = from ? ss(run.start, run.start + fade, t) : 1;
    p.root.position.copy(run.at(t)); p.root.rotation.y = run.heading(t);
    p.pose('sprint', f, from?.[0], from?.[1], 1 - k); p.pinHips();
  }

  update(t: number, camera: THREE.Camera) {
    const { batter: b, pitcher: P, catcher: C, runner: R, lf } = this;
    // pitcher
    const pf = 1 + Math.max(0, t - 0.5) * 60; P.pose('pitch_b', Math.min(237, pf), 'field_idle', P.loop('field_idle', t), ss(3.6, 4.3, t));
    // fielders
    this.players.slice(2, 9).forEach((p, i) => {
      if (p === lf) return;
      p.pose('field_idle', p.loop('field_idle', t * (0.8 + i * 0.05) + i * 0.7));
      const base = Math.atan2(-p.root.position.x, -p.root.position.z), bp = this.ballPos(Math.min(Math.max(t, this.tContact), this.tField));
      const to = Math.atan2(bp.x - p.root.position.x, bp.z - p.root.position.z), d = Math.atan2(Math.sin(to - base), Math.cos(to - base));
      p.root.rotation.y = base + d * ss(this.tContact + 0.25 + i * 0.05, this.tContact + 1.1 + i * 0.06, t);
    });
    // catcher: hold the crouch, present the mitt, then clear out of the runner's way
    {
      const run = this.catchRun;
      if (t < run.start) {
        C.unpin(); C.root.position.set(0, 0, 1.55); C.root.rotation.y = Math.PI; C.pose('catcher', 184 + Math.sin(t * 1.7) * 4, 'field_idle', 1, ss(this.tContact + 0.3, run.start, t));
        const track = ss(this.tRelease + 0.1, this.tContact - 0.03, t), hold = ss(0.7, 1.3, t) * (1 - ss(this.tContact + 0.15, this.tContact + 0.5, t));
        C.reach('Left', this.mitt.set(-0.08, 0.62, 0.92).lerp(this.mittAt, track), hold); C.palm('Left', V(0, 0.05, -1), V(-0.25, 1, 0), hold);
      } else if (t < run.end) { this.runPose(C, run, t, ['field_idle', 1], 0.35); }
      else { C.unpin(); C.root.position.copy(run.at(t)); C.root.rotation.y = run.heading(run.end) + (Math.atan2(-1, 0.05) - run.heading(run.end)) * ss(run.end, run.end + 0.6, t); C.pose('sprint', run.frame(t), 'victory', 1, ss(run.end - 0.1, run.end + 0.35, t)); }
    }
    this.ump.pose('umpire', 1 + (Math.sin(t * 0.9) + 1) * 6, 'victory', 1, ss(this.tContact + 0.4, this.tContact + 1.1, t));
    // left fielder
    if (t < this.lfStart) { lf.unpin(); lf.root.position.copy(this.lfA); lf.root.rotation.y = Math.atan2(46, 78); lf.pose('field_idle', lf.loop('field_idle', t)); }
    else {
      const u = t - this.lfStart, D = this.lfV * (this.tField - this.lfStart - 0.4) , ramp = 0.8, cruise = (x: number) => (x < ramp ? (this.lfV * x * x) / (2 * ramp) : this.lfV * (x - ramp / 2));
      const past = Math.max(0, t - this.tField), dist = past > 0 ? D + 3.4 * (1 - Math.exp((-past * this.lfV) / 3.4)) : cruise(u);
      const pick = 25 + (t - this.tField) * 60, face = Math.atan2(this.lfDir.x, this.lfDir.z);
      lf.root.position.copy(this.lfA).addScaledVector(this.lfDir, dist); lf.root.rotation.y = face;
      if (pick < 1) { const k = ss(0, 0.2, u); lf.pose('sprint', 1 + ((dist / 5.92) * 64) % 32, 'field_idle', lf.loop('field_idle', t), 1 - k); }
      else if (pick < 11) lf.pose('sprint', 1 + ((dist / 5.92) * 64) % 32, 'run_pickup', pick, pick / 11);
      else lf.pose('run_pickup', Math.min(73, pick), 'field_idle', lf.loop('field_idle', t), ss(55, 90, pick));
      lf.pinHips();
      lf.reach('Left', this.mitt.copy(this.scooped).setY(0.13), ss(12, 24, pick) * (1 - ss(26, 34, pick)));
    }
    // batter
    const tRun = this.batRun.start + 0.45, sf = 1 + (t - this.tSwing) * 60;
    if (t < tRun) {
      b.unpin(); b.root.rotation.y = Math.PI; b.root.position.copy(this.batHome ??= b.root.position.clone());
      b.pose('hit_single', Math.max(1, sf), 'bat_idle', b.loop('bat_idle', t), 1 - ss(this.tSwing - 0.05, this.tSwing + 0.2, t));
      b.lean(V(0, 0, 1), this.lean * ss(42, 60, sf) * (1 - ss(70, 98, sf)));
    } else if (t < this.batRun.end) {
      const shifted = t - 0.45 + 0.45 * ss(tRun, tRun + 0.8, t); this.runPose(b, this.batRun, Math.max(this.batRun.start, shifted), undefined);
      const k = ss(tRun, tRun + 0.22, t); if (k < 1) { b.pose('sprint', this.batRun.frame(shifted), 'hit_single', SWING_END_F, 1 - k); b.pinHips(); }
    } else { b.unpin(); b.root.position.copy(this.batRun.at(t)); b.pose('victory', Math.min(225, 1 + (t - this.batRun.end) * 60), 'sprint', this.batRun.frame(t), 1 - ss(this.batRun.end, this.batRun.end + 0.3, t)); }
    b.show('BatMesh', t < tRun);
    // runner from second
    if (t < this.secondRun.start) { R.unpin(); R.root.position.copy(this.secondRun.at(0)); R.root.rotation.y = 0.25; R.pose('field_idle', R.loop('field_idle', t + 1)); }
    else if (t < this.secondRun.end) this.runPose(R, this.secondRun, t, ['field_idle', R.loop('field_idle', t + 1)], 0.3);
    else { R.unpin(); R.root.position.copy(this.secondRun.at(t)); R.pose('victory', Math.min(225, 1 + (t - this.secondRun.end) * 60), 'sprint', this.secondRun.frame(t), 1 - ss(this.secondRun.end, this.secondRun.end + 0.3, t)); }
    for (const { p, run } of this.mates) {
      p.root.visible = t > run.start; if (!p.root.visible) continue;
      if (t < run.end) this.runPose(p, run, t);
      else { p.unpin(); p.root.position.copy(run.at(1e3)); const c = R.root.position; p.root.rotation.y = Math.atan2(c.x - p.root.position.x, c.z - p.root.position.z); p.pose('victory', 1 + ((t - run.end) * 66) % 220); }
    }
    // loose bat
    this.loose.visible = t >= tRun;
    if (this.loose.visible) { const u = Math.min(0.5, t - tRun), k = u / 0.5; this.loose.position.set(this.looseFrom.x + 0.9 * k, Math.max(0.035, this.looseFrom.y * (1 - k * k)), this.looseFrom.z + 0.5 * k); this.loose.rotation.set(0.3 + k * 1.27, k * 1.6, 0.4 * (1 - k)); }
    // ball + overlays
    this.ballPos(t, this.ball.position); this.ball.visible = t > 0.4;
    if (t >= this.tField) this.ball.visible = false;
    const far = this.ball.position.distanceTo(camera.position), pc = camera as THREE.PerspectiveCamera;
    this.ball.scale.setScalar(Math.max(1, (far * Math.tan((pc.fov * Math.PI) / 360) * 0.0052) / 0.0368)); // never smaller than ~3 px
    const reveal = (m: THREE.Mesh, k: number, tail = 9) => { const n = m.geometry.index!.count / 48, a = Math.floor(n * THREE.MathUtils.clamp(k - tail, 0, 1)), e = Math.floor(n * THREE.MathUtils.clamp(k, 0, 1)); m.visible = e > a; m.geometry.setDrawRange(a * 48, (e - a) * 48); };
    reveal(this.pitchTrail, (t - this.tRelease) / (this.tContact - this.tRelease));
    if (t > this.tContact + 2) this.pitchTrail.visible = false;
    reveal(this.hitTrail, (t - this.tContact) / (this.tLand - this.tContact), 0.4);
    (this.hitTrail.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - ss(this.tLand + 0.6, this.tLand + 1.8, t));
    this.zone.visible = t > 0.9 && t < this.tContact + 1.2; this.zone.getObjectByName('dot')!.visible = t > this.tContact - 0.03;
    const lm = this.landing.material as THREE.MeshBasicMaterial; lm.opacity = 0.5 * ss(this.tContact + 0.4, this.tContact + 1, t) * (1 - ss(this.tLand + 1.2, this.tLand + 2.6, t));
    // heads
    const bp = this.ballPos(Math.min(t, this.tField + 0.3), V()), mid = V(0, 1.1, 0), live = t < this.tScore;
    P.look(t < this.tContact ? mid : bp, t < this.tRelease ? 0.9 : ss(this.tRelease + 0.25, this.tRelease + 0.6, t) * 0.9);
    if (t < this.tSwing + 0.55 || t < this.tContact) b.look(this.ballPos(Math.min(t, this.tContact), V()), 0.92);
    else if (t < tRun) b.look(bp, 0.92 * (1 - ss(this.tContact + 0.35, this.tContact + 0.7, t)));
    C.look(bp, 0.9); this.ump.look(t < this.tContact + 0.8 || !live ? bp : V(0, 0.6, 0), 0.85);
    this.players.slice(2, 9).forEach((p) => { if (p !== lf || t < this.lfStart || t > this.tField + 0.7) p.look(live ? bp : V(1, 1.4, 1), 0.9); });
    for (const [p, run] of [[b, this.batRun], [R, this.secondRun], [C, this.catchRun], ...this.mates.map((m) => [m.p, m.run])] as [Player, Run][]) {
      if (t < run.start + (p === b ? 0.45 : 0)) { if (p === R) p.look(bp, 0.9); continue; }
      const h = run.heading(Math.min(t, run.end)), at = p.root.position; if (t < run.end) p.look(V(at.x + Math.sin(h) * 12, 1.35, at.z + Math.cos(h) * 12), 0.85);
    }
    if (t > this.tField + 0.7) lf.look(V(0, 1.5, 0), 0.8 * ss(this.tField + 0.7, this.tField + 1.2, t));
    // tags ride just above the head
    for (const p of this.players) {
      p.root.position.y = p === P ? MOUND_H : p === b || p === R ? moundHeight(p.root.position.x, p.root.position.z) : 0;
      const head = p.bonePos('HeadTop_End'), d = head.distanceTo(camera.position), k = pc.fov / 30; p.tag.visible = p.tagged && d > 7 && (!this.only || this.only.has(p));
      p.root.worldToLocal(head); p.tag.position.set(head.x, head.y + 0.1 + d * k * 0.0085, head.z); p.tag.scale.set(0.12 * k, 0.03 * k, 1).multiplyScalar(0.62);
    }
  }
  private only: Set<Player> | null = null;
  /** Which names matter for the current shot. */
  setTags(shot: string) { this.only = shot === 'tv' ? new Set([this.pitcher, this.batter, this.catcher]) : shot === 'fly' ? new Set([this.lf, this.runner, this.batter]) : shot === 'home' ? new Set([this.runner]) : null; }
  private batHome?: THREE.Vector3; private mitt = V(); private mittAt = V();
  focusRunner(o: THREE.Vector3) { return this.runner.bonePos('Hips', o); }
  hideTags() { for (const p of this.players) p.tag.visible = false; }
}
