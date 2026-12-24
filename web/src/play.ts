import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BASES, MOUND_H, SPOTS } from './diamond.ts';
import { moundHeight } from './field';
import { pickDistinct } from './looks';
import { covers, coverSpot, lastPitch, legsOf, planBall, walkOff, type BallPlan, type Ev, type Game, type Leg, type PA } from './plan.ts';
import { Player, type Kit, type Team } from './player';
import { basePath, leadOff, Run } from './run.ts';

export const PITCH: Record<string, [string, string]> = {
  FF: ['四縫線速球', '#ff4d4d'], SI: ['伸卡／二縫', '#ff9a3c'], FC: ['卡特球', '#c97b4a'], SL: ['滑球', '#ffd23c'], SW: ['橫掃球', '#e8c86a'],
  CU: ['曲球', '#4cc3ff'], CH: ['變速球', '#4fd18b'], FO: ['指叉球', '#3fb5a3'], FS: ['快速指叉', '#3fb5a3'], KN: ['蝴蝶球', '#b48cff'], EP: ['小便球', '#b48cff'],
};
/** Extra acceleration (m/s2) from spin, for a right-hander: x toward first base is glove side. Gravity is added separately. */
const BREAK: Record<string, [number, number]> = { FF: [-3, 6.2], SI: [-6.5, 3.4], FC: [1.5, 4.4], SL: [4, 0.8], SW: [8, 0.6], CU: [4, -5.5], CH: [-5.5, 2.4], FO: [-2.5, 0.8], FS: [-2.5, 1.2], KN: [0, 1], EP: [0, 0] };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const ss = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Angle folded into -PI..PI. */
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const PLATE_Z = -0.432, RELEASE_F = 97;
/** Swing clips: frame the barrel meets the ball, and frame the batter breaks into a run. */
const SWINGS = { hit_single: [63, 90], hit_double: [83, 110], hit_hr: [85, 150] } as const;
type Swing = keyof typeof SWINGS;
const BALL_R = 0.0368;

/** Keeps player models between plays: building one means drawing its shirt and cloning a skeleton. */
export class Squad {
  private pool = new Map<string, Player>(); private n = 0;
  constructor(private gltf: GLTF, private group: THREE.Group, private hq: boolean) {}
  get(team: Team, name: string, role: string, kit: Kit, num: string, mirror = false) {
    const k = [team.jersey, name, role, kit, mirror].join('|'); let p = this.pool.get(k);
    if (!p) { p = new Player(this.gltf, team, name, num, role, kit, this.hq, this.n++, mirror); this.pool.set(k, p); this.group.add(p.root); }
    p.root.visible = true; p.tagged = true; p.unpin(); return p;
  }
  hideAll() { this.pool.forEach((p) => { p.root.visible = false; p.tag.visible = false; }); }
}

interface Mover { p: Player; leg: Leg; run: Run | null; from: THREE.Vector3 }
export interface Shot { a: number; b: number; rate: number; replay: boolean }

export class Play {
  group = new THREE.Group(); players: Player[] = []; mates: { p: Player; run: Run }[] = [];
  readonly tRelease = 0.5 + (RELEASE_F - 1) / 60; tContact = 0; tEnd = 0; tLand = 0; tReach = 0;
  /** When each run crosses the plate, in order. */
  scores: number[] = [];
  readonly pitchEv: Ev; readonly ball: BallPlan; readonly walkoff: boolean;
  contact = V();
  /** Live action first, then the slow-motion second look. */
  shots: Shot[] = [];
  private pitcher: Player; private catcher: Player; private batter: Player; private ump: Player; private movers: Mover[] = []; private fielder: Player;
  private ballMesh: THREE.Mesh; private p0 = V(); private p1 = V(); private accel = V(); private v0 = V(); private hitV = V();
  private swing: Swing; private lean = 0; private dip = 0; private tSwing = 0; private tCut = 0; private home0 = V(); private cutFrame = 0;
  private chaseA = V(); private chaseDir = V(); private chaseV = 0; private chaseStart = 0; private pickAnim = true;
  private cover: { p: Player; run: Run; base: number }[] = []; private catchRun: Run | null = null; private umpRun: Run | null = null; private now = 0;
  private pitchTrail: THREE.Mesh; private hitTrail: THREE.Mesh; private zone = new THREE.Group(); private landing: THREE.Mesh; private loose: THREE.Mesh; private looseFrom = V(); private mitt = V(); private mittAt = V();

  constructor(private squad: Squad, game: Game, public pa: PA, teams: { bat: Team; field: Team; crew: Team }, hq: boolean) {
    squad.hideAll();
    this.pitchEv = lastPitch(pa)!; this.ball = planBall(pa); this.walkoff = walkOff(pa);
    const bn = pa.half ? game.numbers.home : game.numbers.away, fn = pa.half ? game.numbers.away : game.numbers.home, names = this.pitchEv.field ?? pa.field ?? [];
    const add = (p: Player) => { this.players.push(p); return p; };
    SPOTS.forEach(([role, x, z], i) => {
      const n = (i === 0 ? pa.pitcher : names[i]) ?? '', p = add(squad.get(teams.field, n, role, i === 0 ? 'pitch' : i === 1 ? 'catch' : 'field', fn[n] ?? '', i === 0 && pa.ph === 'L'));
      p.root.position.set(x, i ? 0 : MOUND_H, z); p.root.rotation.y = i === 1 ? Math.PI : i === 0 ? 0 : Math.atan2(-x, -z);
    });
    [this.pitcher, this.catcher] = this.players; this.fielder = this.players[this.ball.fielder];
    const lefty = pa.bh === 'L', b = (this.batter = add(squad.get(teams.bat, pa.batter, '打者', 'bat', bn[pa.batter] ?? '', lefty)));
    this.ump = add(squad.get(teams.crew, '', '', 'ump', '')); this.ump.tagged = false;

    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 20, 14), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, emissive: '#ffffff', emissiveIntensity: 0.25 })); this.ballMesh.castShadow = true; this.group.add(this.ballMesh);

    // --- pitch: hand position at release -> recorded plate location. Pitcher's right is -X.
    this.pitcher.pose('pitch_b', RELEASE_F); this.pitcher.bonePos('RightHandMiddle3', this.p0);
    this.p1.set(-(this.pitchEv.x ?? 0) * 0.005, Math.max(0.12, 0.762 + (this.pitchEv.y ?? 0) * 0.005), PLATE_Z);
    const kph = this.pitchEv.kph ?? 136, flight = (this.p1.z - this.p0.z) / ((kph / 3.6) * 0.95), [bx, by] = BREAK[this.pitchEv.type ?? ''] ?? BREAK.FF;
    this.accel.set(pa.ph === 'L' ? -bx : bx, -9.81 + by, 0);
    this.v0.copy(this.p1).sub(this.p0).addScaledVector(this.accel, -0.5 * flight ** 2).divideScalar(flight);
    this.tContact = this.tRelease + flight; this.pitchPos(this.tContact, this.contact);
    this.pitchPos(this.tContact + 1.25 / this.v0.z, this.mittAt); this.mittAt.y -= 0.13; // wrist sits below the pocket

    // --- batter: choose the swing that needs the least adjusting, then stand him so the barrel meets the ball
    b.root.rotation.y = Math.PI; b.root.position.set(lefty ? 1 : -1, 0, 0);
    const sweet = () => { const o = b.bone('Bat'), at = o.getWorldPosition(V()), up = V().setFromMatrixColumn(o.matrixWorld, 1).normalize(); return at.addScaledVector(up, 0.7); };
    const fit = (clip: Swing) => { let lo = -0.42, hi = 0.42; for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; b.pose(clip, SWINGS[clip][0]); b.lean(m); if (sweet().y < this.contact.y === this.rises) lo = m; else hi = m; } return (lo + hi) / 2; };
    b.pose('hit_single', 63); b.lean(0.1); const y1 = sweet().y; b.pose('hit_single', 63); b.lean(-0.1); this.rises = y1 > sweet().y;
    const options: Swing[] = pa.result === 'HR' ? ['hit_hr', 'hit_double'] : pa.result === '1B' ? ['hit_single'] : ['hit_double'];
    this.swing = options.map((c) => [Math.abs(fit(c)), c] as const).sort((x, y) => x[0] - y[0])[0][1]; this.lean = fit(this.swing);
    b.pose(this.swing, SWINGS[this.swing][0]); b.lean(this.lean); this.dip = THREE.MathUtils.clamp(this.contact.y - sweet().y, -0.2, 0.16);
    b.pose(this.swing, SWINGS[this.swing][0]); b.lean(this.lean, this.dip); const s = sweet(); b.root.position.x += this.contact.x - s.x; b.root.position.z += this.contact.z - s.z; this.home0.copy(b.root.position);
    this.tSwing = this.tContact - (SWINGS[this.swing][0] - 1) / 60;

    // --- batted ball
    const B = this.ball; this.tLand = this.tContact + B.hang; this.tReach = this.tContact + B.reach;
    this.hitV.copy(B.land).sub(this.contact).divideScalar(B.hang); this.hitV.y = ((B.homer ? B.land.y : BALL_R) - this.contact.y) / B.hang + 4.905 * B.hang;

    // --- batter breaks out of the box
    const full = this.swing === 'hit_single' && !lefty; // the single clip carries a right-hander out of the box by itself
    this.cutFrame = full ? 118 : SWINGS[this.swing][1]; this.tCut = this.tSwing + (this.cutFrame - 1) / 60;
    b.pose(this.swing, this.cutFrame); const hips = b.bonePos('Hips').setY(0); this.looseFrom.copy(b.bonePos('LeftHand'));
    const legs = legsOf(pa), mine = legs[legs.length - 1], trot = B.homer;
    const steps = full ? [hips, hips.clone().add(V(2.2, 0, -0.9)), hips.clone().lerp(BASES[1], 0.5).add(V(0.7, 0, 0.7))] : [hips, hips.clone().add(V(0.35, 0, -1.1)), hips.clone().add(V(2.1, 0, -3.1)), hips.clone().lerp(BASES[1], 0.5).add(V(0.5, 0, 0.5))];
    const go = (leg: Leg, head: THREE.Vector3[], start: number, vmax: number) => { const n = legs.filter((l) => l.to === 4).indexOf(leg), path = basePath(head, leg.from, leg.to, leg.out ? 1.6 : 0, this.walkoff ? undefined : [V(0.75, 0, 1.2), V(0.5 - n * 1.3, 0, 4 + (n % 2) * 0.9)]); /* peel off behind the plate, clear of the next man */ return new Run(path.curve, start, trot ? 6 : vmax, trot ? 3 : 5, path.brake, path.touch); };
    this.movers.push({ p: b, leg: mine, from: hips, run: go(mine, steps, this.tCut - 0.45, mine.to > 1 ? 7.9 : 7.3) });
    legs.slice(0, -1).forEach((leg, i) => {
      const n = leg.name ?? '', p = add(squad.get(teams.bat, n, `${'一二三'[leg.from - 1]}壘跑者`, 'run', bn[n] ?? '')), from = leadOff(leg.from);
      this.movers.unshift({ p, leg, from, run: leg.to > leg.from ? go(leg, [from], this.tContact - 0.15 + i * 0.05, 8.1) : null });
    });
    this.movers.sort((x, y) => y.leg.from - x.leg.from);
    this.scores = this.movers.filter((m) => m.leg.to === 4 && !m.leg.out).map((m) => m.run!.when(BASES[0])).sort((x, y) => x - y);

    // --- defence
    const f0 = this.fielder.root.position.clone(); if (B.fielder === 0) { this.pitcher.pose('pitch_b', Math.min(237, 1 + (this.tContact + 0.35 - 0.5) * 60)); this.pitcher.bonePos('Hips', f0).setY(0); }
    this.chaseStart = this.tContact + 0.35; this.chaseA.copy(f0); this.chaseDir.copy(B.pick).sub(f0).setY(0);
    const far = this.chaseDir.length(); this.chaseDir.normalize(); this.pickAnim = !B.homer && far > 3.2;
    if (this.pickAnim) { const left = V(this.chaseDir.z, 0, -this.chaseDir.x); if (B.fielder) this.chaseA.addScaledVector(left, -0.3); this.chaseDir.copy(B.pick).addScaledVector(left, -0.3).sub(this.chaseA).setY(0).normalize(); }
    this.chaseV = Math.min(7.6, Math.max(0.1, B.pick.distanceTo(this.chaseA) - (this.pickAnim ? 0.2 : 0.45)) / Math.max(0.5, this.tReach - this.chaseStart - 0.4));
    for (const [who, base] of covers(B)) {
      const p = this.players[who], a = p.root.position.clone(), to = coverSpot(base); if (a.distanceTo(to) < 1.5) continue;
      this.cover.push({ p, base, run: new Run(new THREE.CatmullRomCurve3([a, a.clone().lerp(to, 0.5), to]), this.tContact + 0.45, 5.6, 4, 1.2) });
    }
    if (this.scores.length) this.catchRun = new Run(new THREE.CatmullRomCurve3([V(0, 0, 1.55), V(1.9, 0, 0.9), V(4.5, 0, -2.9)], false, 'centripetal'), this.tContact + 0.75, 3.6, 3.5, 0.9); // clear the baseline
    if (this.scores.length) { const ux = lefty ? 0.42 : -0.42; this.umpRun = new Run(new THREE.CatmullRomCurve3([V(ux, 0, 2.5), V(-1.9, 0, 2.3), V(-3.4, 0, 0.9)], false, 'centripetal'), this.tContact + 1.15, 3, 3.5, 0.9); }

    // --- walk-off: team-mates pour out of the dugout
    const last = this.scores[this.scores.length - 1] ?? 0, arrive = Math.max(...this.movers.filter((m) => m.run).map((m) => m.run!.end));
    if (this.walkoff) {
      const hero = this.movers.find((m) => m.leg.to === 4)!, end = hero.run!.at(1e3), taken = new Set(this.movers.map((m) => m.p.name));
      pickDistinct(Object.keys(bn).filter((n) => !taken.has(n)), hq ? 5 : 2, [hero.p.name]).forEach((n, i) => {
        const p = add(squad.get(teams.bat, n, '', 'fan', bn[n])); p.show('Hair', false); p.show('Cap', true); p.tagged = false;
        // far side of the ring first, each swinging round his own side so nobody crosses
        const a = [0, 1.02, -1.02, 2.04, -2.04][i], ring = (r: number, q: number) => end.clone().add(V(Math.cos(q) * r, 0, Math.sin(q) * r)), dir = a < 0 ? -1 : 1, way = [];
        for (let q = Math.PI - 0.35; q > Math.abs(a) + 0.5; q -= 0.6) way.push(ring(3 + (i % 3) * 0.35, dir * q));
        this.mates.push({ p, run: new Run(new THREE.CatmullRomCurve3([V(-22, 0, 8.4 + dir * (0.8 + i * 0.35)), V(-10, 0, 5.6 + dir * (1.3 + i * 0.25)), ...way, ring(1.35, a)], false, 'centripetal'), last - 3.1 + i * 0.32, 7.4, 5, 1.6) });
      });
    }
    // --- what to show. A home-run trot is cut from first base to the last ninety feet.
    const R0 = this.tRelease - 0.35, RC = this.tContact - 0.1, R1 = this.tContact + 0.16, R2 = this.tContact + 0.75;
    if (trot) { this.tEnd = last + 2.2; const cut = this.tLand + 2.6, back = Math.max(cut, last - 4.2); this.shots.push({ a: 0, b: cut, rate: 1, replay: false }, { a: back, b: this.tEnd, rate: 1, replay: false }); }
    else { this.tEnd = this.walkoff ? last + 3.4 : Math.max(arrive + 0.9, this.tReach + 1.3); this.shots.push({ a: 0, b: this.tEnd, rate: 1, replay: false }); }
    this.shots.push({ a: R0, b: RC, rate: 0.4, replay: true }, { a: RC, b: R1, rate: 0.09, replay: true }, { a: R1, b: R2, rate: 0.35, replay: true });

    // --- overlays
    const color = PITCH[this.pitchEv.type ?? '']?.[1] ?? '#ffffff';
    const tube = (n: number, r: number, f: (u: number) => THREE.Vector3, col: string, op: number) => { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: n }, (_, i) => f(i / (n - 1)))), n * 2, r, 8), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false })); this.group.add(m); return m; };
    this.pitchTrail = tube(24, 0.017, (u) => this.pitchPos(this.tRelease + u * flight, V()), color, 0.75);
    this.hitTrail = tube(40, 0.034, (u) => this.hitPos(this.tContact + u * B.hang, V()), '#ffe9a8', 0.5);
    const line = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }), thin = line.clone(); thin.opacity = 0.3;
    const bar = (w: number, h: number, x: number, y: number, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.position.set(x, y, 0); this.zone.add(o); };
    for (const k of [-1, 1]) { bar(0.508, 0.01, 0, k * 0.305, line); bar(0.01, 0.61, k * 0.254, 0, line); bar(0.508, 0.005, 0, k * 0.1017, thin); bar(0.005, 0.61, k * 0.0847, 0, thin); }
    const dot = new THREE.Mesh(new THREE.RingGeometry(0.03, 0.043, 32), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, depthWrite: false })); dot.name = 'dot'; dot.position.set(this.p1.x, this.p1.y - 0.762, 0.002);
    this.zone.add(dot); this.zone.position.set(0, 0.762, PLATE_Z); this.group.add(this.zone);
    const glow = document.createElement('canvas'); glow.width = glow.height = 256; { const g = glow.getContext('2d')!, k = g.createRadialGradient(128, 128, 10, 128, 128, 126); k.addColorStop(0, 'rgba(255,220,110,.5)'); k.addColorStop(0.75, 'rgba(255,215,90,.22)'); k.addColorStop(0.93, 'rgba(255,215,90,.75)'); k.addColorStop(1, 'rgba(255,215,90,0)'); g.fillStyle = k; g.fillRect(0, 0, 256, 256); }
    const spot = B.grounder ? B.pick : B.land, size = spot.length() > 45 ? 13 : 6; this.landing = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(glow), transparent: true, opacity: 0, depthWrite: false })); this.landing.position.copy(spot).setY(0.03); this.landing.visible = !B.homer; this.group.add(this.landing);
    const prof = [[0, 0], [0.025, 0.004], [0.014, 0.026], [0.013, 0.26], [0.025, 0.55], [0.033, 0.78], [0.024, 0.853], [0, 0.856]].map(([x, y]) => new THREE.Vector2(x, y));
    this.loose = new THREE.Mesh(new THREE.LatheGeometry(prof, 18).translate(0, -0.45, 0), new THREE.MeshStandardMaterial({ color: '#c79a62', roughness: 0.4 })); this.loose.castShadow = true; this.group.add(this.loose);
  }
  private rises = true;

  private pitchPos(t: number, o: THREE.Vector3) { const u = t - this.tRelease; return o.copy(this.p0).addScaledVector(this.v0, u).addScaledVector(this.accel, 0.5 * u * u); }
  private hitPos(t: number, o: THREE.Vector3) {
    const B = this.ball, u = t - this.tContact;
    if (u <= B.hang) { o.copy(this.contact).addScaledVector(this.hitV, u); o.y -= 4.905 * u * u; return o; }
    if (B.homer) return o.copy(B.land);
    const k = Math.min(1, (u - B.hang) / Math.max(0.05, B.rest - B.hang)), e = 1 - (1 - k) ** 1.6; // hops, then rolls out
    if (B.wall && e < 0.6) o.copy(B.land).lerp(B.wall, e / 0.6); else if (B.wall) o.copy(B.wall).lerp(B.pick, (e - 0.6) / 0.4); else o.copy(B.land).lerp(B.pick, e);
    const d = B.pick.distanceTo(B.land); o.y = BALL_R + Math.abs(Math.sin(k * Math.PI * Math.max(2.2, d / 9))) * (B.grounder ? 0.35 : 0.75) * (1 - k) ** 1.6; return o;
  }
  ballPos(t: number, o = V()) {
    if (t < this.tRelease) return this.pitcher.bonePos('RightHandMiddle3', o);
    if (t < this.tContact) return this.pitchPos(t, o);
    if (t < this.tReach || this.ball.homer) return this.hitPos(t, o);
    return this.fielder.bonePos('LeftHand', o);
  }

  /** `yaw0` is the way he faced before setting off; the turn is spread over the fade. */
  private runPose(p: Player, run: Run, t: number, from?: [string, number], fade = 0.18, yaw0?: number) {
    const k = from ? ss(run.start, run.start + fade, t) : 1, h = run.heading(t); p.root.position.copy(run.at(t)); p.root.rotation.y = yaw0 === undefined ? h : yaw0 + wrap(h - yaw0) * k;
    p.pose('sprint', run.frame(t), from?.[0], from?.[1], 1 - k); p.pinHips();
  }
  /** Come to rest from a run. The sprint clip travels, so the hips stay pinned until it has faded out. */
  private stopPose(p: Player, run: Run, t: number, stand: string, frame: number) {
    p.root.position.copy(run.at(t)); p.pose(stand, frame, 'sprint', run.frame(t), 1 - ss(run.end, run.end + 0.35, t)); p.pinHips(1 - ss(run.end + 0.35, run.end + 1, t));
  }
  /** Stand ready, easing the hips over the feet just before a run so it starts without a hitch. */
  private readyPose(p: Player, at: THREE.Vector3, yaw: number, frame: number, start = 1e9) {
    p.unpin(); p.root.position.copy(at); p.root.rotation.y = yaw; p.pose('field_idle', frame); const k = ss(start - 0.5, start, this.now); if (k > 0) p.pinHips(k);
  }
  /** Run, then settle into a standing pose. */
  private runAndStand(p: Player, run: Run, t: number, from: [string, number], stand: string, frame: number, yaw0: number) {
    if (t < run.end) return this.runPose(p, run, t, from, 0.35, yaw0);
    this.stopPose(p, run, t, stand, frame);
  }

  update(t: number, camera: THREE.Camera) {
    this.now = t;
    const { batter: b, pitcher: P, catcher: C, fielder: F, ball: B, tContact: tc, tReach: tr } = this, idle = (p: Player, k = 0) => p.loop('field_idle', t + k);
    P.pose('pitch_b', Math.min(237, 1 + Math.max(0, t - 0.5) * 60), 'field_idle', idle(P), ss(3.6, 4.3, t));
    // fielders who are not involved turn with the ball
    const covering = new Map(this.cover.map((c) => [c.p, c]));
    this.players.slice(2, 9).forEach((p, i) => {
      if (p === F) return; const c = covering.get(p), [, x, z] = SPOTS[i + 2], bp = this.ballPos(THREE.MathUtils.clamp(t, tc, Math.max(tc, tr)));
      if (c && t >= c.run.start) { this.runAndStand(p, c.run, t, ['field_idle', idle(p, i)], 'field_idle', idle(p, i), Math.atan2(-x, -z)); if (t > c.run.end) { const w = Math.atan2(bp.x - p.root.position.x, bp.z - p.root.position.z), h = c.run.heading(1e3), d = Math.atan2(Math.sin(w - h), Math.cos(w - h)); p.root.rotation.y = h + d * ss(c.run.end, c.run.end + 0.6, t); } return; }
      this.readyPose(p, V(x, 0, z), 0, c ? idle(p, i) : p.loop('field_idle', t * (0.8 + i * 0.05) + i * 0.7), c?.run.start);
      const base = Math.atan2(-x, -z), last = wrap(Math.atan2(B.pick.x - x, B.pick.z - z) - base); // the body turns steadily to where the ball ends up; the head does the tracking
      p.root.rotation.y = c ? base : base + last * ss(tc + 0.25 + i * 0.05, tc + 1.3 + i * 0.06, t);
    });
    // catcher: hold the crouch, present the mitt, then stand (and clear the baseline when a run is coming)
    const up = this.catchRun?.start ?? tc + 1;
    if (t < up || !this.catchRun) {
      C.unpin(); C.root.position.set(0, 0, 1.55); C.root.rotation.y = Math.PI; C.pose('catcher', 184 + Math.sin(t * 1.7) * 4, 'field_idle', this.catchRun ? 1 : idle(C), ss(tc + 0.3, up, t));
      const track = ss(this.tRelease + 0.1, tc - 0.03, t), hold = ss(0.7, 1.3, t) * (1 - ss(tc + 0.15, tc + 0.5, t));
      C.reach('Left', this.mitt.set(-0.08, 0.62, 0.92).lerp(this.mittAt, track), hold); C.palm('Left', V(0, 0.05, -1), V(-0.25, 1, 0), hold);
    } else if (t < this.catchRun.end) this.runPose(C, this.catchRun, t, ['field_idle', 1], 0.35, Math.PI);
    else { const r = this.catchRun, h = r.heading(r.end); this.stopPose(C, r, t, 'victory', 1); C.root.rotation.y = h + wrap(Math.atan2(-1, 0.05) - h) * ss(r.end, r.end + 0.6, t); }
    const U = this.ump, ur = this.umpRun;
    if (ur && t >= ur.start) { if (t < ur.end) this.runPose(U, ur, t, ['victory', 1], 0.35, Math.PI); else { const h = ur.heading(ur.end); this.stopPose(U, ur, t, 'victory', 1); U.root.rotation.y = h + wrap(Math.PI / 2 - h) * ss(ur.end, ur.end + 0.6, t); } }
    else { U.unpin(); U.root.position.set(b.mirror ? 0.42 : -0.42, 0, 2.5); U.root.rotation.y = Math.PI; } if (!ur || t < ur.start) U.pose('umpire', 1 + (Math.sin(t * 0.9) + 1) * 6, 'victory', 1, ss(tc + 0.4, tc + 1.1, t));

    this.chase(t);
    // batter: stance, swing, out of the box
    const bm = this.movers.find((m) => m.p === b)!, br = bm.run!, sf = 1 + (t - this.tSwing) * 60, cf = SWINGS[this.swing][0];
    if (t < this.tCut) {
      b.unpin(); b.root.rotation.y = Math.PI; b.root.position.copy(this.home0); b.pose(this.swing, Math.max(1, sf), 'bat_idle', b.loop('bat_idle', t), 1 - ss(this.tSwing - 0.05, this.tSwing + 0.2, t));
      const w = ss(cf - 21, cf - 3, sf) * (1 - ss(cf + 7, cf + 27, sf)); b.lean(this.lean * w, this.dip * w);
    } else if (t < br.end) {
      const at = Math.max(br.start, t - 0.45 + 0.45 * ss(this.tCut, this.tCut + 0.8, t)), k = ss(this.tCut, this.tCut + 0.32, t); this.runPose(b, br, at);
      if (k < 1) { b.root.rotation.y = Math.PI + wrap(br.heading(at) - Math.PI) * k; b.pose('sprint', br.frame(at), this.swing, this.cutFrame, 1 - k); b.pinHips(); }
    } else this.settle(bm, t);
    b.show('BatMesh', t < this.tCut);
    // other runners
    for (const m of this.movers) {
      if (m.p === b) continue; const { p, run, leg } = m, to = BASES[(leg.from + 1) % 4], face = Math.atan2(to.x - m.from.x, to.z - m.from.z) - Math.PI / 2; // side-on, watching the pitcher
      if (!run || t < run.start) { this.readyPose(p, m.from, face, idle(p, leg.from), run?.start); if (!run && t > tc + 0.8) p.root.position.lerp(BASES[leg.from], ss(tc + 0.8, tc + 2.2, t) * 0.85); }
      else if (t < run.end) this.runPose(p, run, t, ['field_idle', idle(p, leg.from)], 0.35, face); else this.settle(m, t);
    }
    for (const { p, run } of this.mates) {
      p.root.visible = t > run.start; if (!p.root.visible) continue;
      if (t < run.end) this.runPose(p, run, t); else { const c = this.movers.find((m) => m.leg.to === 4)!.p.root.position; p.root.rotation.y = Math.atan2(c.x - p.root.position.x, c.z - p.root.position.z); this.stopPose(p, run, t, 'victory', 1 + ((t - run.end) * 66) % 220); const y = Math.atan2(c.x - p.root.position.x, c.z - p.root.position.z), h = run.heading(run.end); p.root.rotation.y = h + wrap(y - h) * ss(run.end, run.end + 0.75, t); }
    }
    this.props(t, camera as THREE.PerspectiveCamera); this.heads(t); this.tags(camera as THREE.PerspectiveCamera);
  }

  /** The end of a run: celebrate a walk-off, otherwise stand on the bag. */
  private settle(m: Mover, t: number) {
    const run = m.run!, party = this.walkoff && !m.leg.out; this.stopPose(m.p, run, t, 'victory', party ? Math.min(225, 1 + (t - run.end) * 60) : 1);
  }

  private chase(t: number) {
    const { fielder: F, ball: B, tReach: tr } = this, [, x, z] = SPOTS[B.fielder], idle = F.loop('field_idle', t), base = Math.atan2(-x, -z);
    const pitching = B.fielder === 0, pf = Math.min(237, 1 + Math.max(0, t - 0.5) * 60);
    if (t < this.chaseStart) { if (pitching) { F.unpin(); F.root.position.set(x, MOUND_H, z); F.root.rotation.y = 0; } else this.readyPose(F, this.chaseA, base, idle, this.chaseStart); return; }
    const u = t - this.chaseStart, ramp = 0.8, v = this.chaseV, cruise = (q: number) => (q < ramp ? (v * q * q) / (2 * ramp) : v * (q - ramp / 2)), span = tr - this.chaseStart, D = cruise(span), past = Math.max(0, t - tr);
    const coast = this.pickAnim ? 3.4 : 0.3, want = Math.atan2(this.chaseDir.x, this.chaseDir.z), turn = Math.atan2(Math.sin(want - base), Math.cos(want - base)); let dist = past > 0 ? D + coast * (1 - Math.exp((-past * v) / coast)) : cruise(u);
    if (B.homer) dist = Math.min(dist, B.pick.distanceTo(this.chaseA) - 0.5);
    F.root.position.copy(this.chaseA).addScaledVector(this.chaseDir, dist); F.root.rotation.y = base + turn * ss(0, 0.5, u);
    const stride = 1 + ((dist / 5.92) * 64) % 32, pick = 25 + (t - tr) * 60;
    if (B.homer) { const stop = ss(span - 0.5, span + 0.1, u); F.pose('sprint', stride, 'field_idle', idle, Math.max(1 - ss(0, 0.2, u), stop)); F.pinHips(); return; }
    if (!this.pickAnim) { // a step or two: bend down to it
      const k = ss(-0.45, 0, t - tr) * (1 - ss(0.15, 0.7, t - tr)); F.pose('field_idle', idle, 'scoop', 40, k); F.pinHips(); F.reach('Left', this.mitt.copy(B.pick).setY(0.13), k); return;
    }
    if (pick < 1) F.pose('sprint', stride, pitching ? 'pitch_b' : 'field_idle', pitching ? pf : idle, 1 - ss(0, 0.3, u));
    else if (pick < 11) F.pose('sprint', stride, 'run_pickup', pick, pick / 11);
    else F.pose('run_pickup', Math.min(73, pick), 'field_idle', idle, ss(55, 90, pick));
    F.pinHips(); F.reach('Left', this.mitt.copy(B.pick).setY(0.13), ss(12, 24, pick) * (1 - ss(26, 34, pick)));
  }

  private props(t: number, pc: THREE.PerspectiveCamera) {
    const tc = this.tContact, B = this.ball, m = this.ballMesh; this.loose.visible = t >= this.tCut;
    if (this.loose.visible) { const s = this.batter.mirror ? -1 : 1, k = Math.min(0.5, t - this.tCut) / 0.5; this.loose.position.set(this.looseFrom.x + 0.9 * k * (s > 0 ? 1 : 0.6), Math.max(0.035, this.looseFrom.y * (1 - k * k)), this.looseFrom.z + 0.5 * k); this.loose.rotation.set(0.3 + k * 1.27, k * 1.6 * s, 0.4 * (1 - k)); }
    this.ballPos(t, m.position); m.visible = t > 0.4 && t < (B.homer ? this.tLand + 0.4 : this.tReach);
    m.scale.setScalar(Math.max(1, (m.position.distanceTo(pc.position) * Math.tan((pc.fov * Math.PI) / 360) * 0.0052) / BALL_R)); // never smaller than ~3 px
    const reveal = (o: THREE.Mesh, k: number, tail = 9) => { const n = o.geometry.index!.count / 48, a = Math.floor(n * THREE.MathUtils.clamp(k - tail, 0, 1)), e = Math.floor(n * THREE.MathUtils.clamp(k, 0, 1)); o.visible = e > a; o.geometry.setDrawRange(a * 48, (e - a) * 48); };
    reveal(this.pitchTrail, (t - this.tRelease) / (tc - this.tRelease)); if (t > tc + 2) this.pitchTrail.visible = false;
    reveal(this.hitTrail, (t - tc) / B.hang, 0.4); (this.hitTrail.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - ss(this.tLand + 0.6, this.tLand + 1.8, t));
    this.zone.visible = t > 0.9 && t < tc + 1.2; this.zone.getObjectByName('dot')!.visible = t > tc - 0.03;
    const at = tc + (B.grounder ? B.rest : B.hang); (this.landing.material as THREE.MeshBasicMaterial).opacity = 0.5 * ss(tc + Math.min(0.4, B.hang * 0.5), tc + Math.min(1, B.hang), t) * (1 - ss(at + 1.2, at + 2.6, t));
  }

  private heads(t: number) {
    const tc = this.tContact, b = this.batter, bp = this.ballPos(this.ball.homer ? t : Math.min(t, this.tReach + 0.3), V()), done = this.walkoff && t > this.scores[this.scores.length - 1], see = done ? V(1, 1.4, 1) : bp;
    if (this.fielder !== this.pitcher) this.pitcher.look(t < tc ? V(0, 1.1, 0) : bp, t < this.tRelease ? 0.9 : ss(this.tRelease + 0.25, this.tRelease + 0.6, t) * 0.9);
    if (t < tc) b.look(bp, 0.92); else if (t < this.tCut) b.look(bp, 0.92 * (this.ball.homer ? 1 : 1 - ss(tc + 0.35, tc + 0.7, t)));
    this.catcher.look(bp, 0.9); this.ump.look(t < tc + 0.8 || !done ? bp : V(0, 0.6, 0), 0.85);
    this.players.slice(2, 9).forEach((p) => { if (p !== this.fielder || t < this.chaseStart || t > this.tReach + 0.7) p.look(p === this.fielder ? V(0, 1.5, 0) : see, 0.9); });
    const ahead = (p: Player, run: Run) => { const h = run.heading(Math.min(t, run.end)), at = p.root.position; p.look(V(at.x + Math.sin(h) * 12, 1.35, at.z + Math.cos(h) * 12), 0.85); };
    for (const { p, run } of this.movers) { if (p === b && t < this.tCut) continue; if (!run || t < run.start || t > run.end) p.look(see, 0.85); else ahead(p, run); }
    for (const { p, run } of this.mates) if (t > run.start && t < run.end) ahead(p, run);
    if (this.catchRun && t > this.catchRun.start && t < this.catchRun.end) ahead(this.catcher, this.catchRun);
  }

  private tags(pc: THREE.PerspectiveCamera) {
    const run = new Set(this.movers.map((m) => m.p));
    for (const p of this.players) {
      p.root.position.y = run.has(p) || p === this.pitcher ? moundHeight(p.root.position.x, p.root.position.z) : 0;
      const head = p.bonePos('HeadTop_End'), d = head.distanceTo(pc.position), k = pc.fov / 30; p.tag.visible = p.tagged && !!p.name && d > 7 && (!this.only || this.only.has(p));
      p.root.worldToLocal(head); p.tag.position.set(head.x, head.y + 0.1 + d * k * 0.0085, head.z); p.tag.scale.set(0.12 * k, 0.03 * k, 1).multiplyScalar(0.62);
    }
  }
  private only: Set<Player> | null = null;
  /** Which names matter for the current shot. */
  setTags(shot: string) { const r = this.movers.map((m) => m.p); this.only = shot === 'tv' ? new Set([this.pitcher, this.batter, this.catcher]) : shot === 'fly' ? new Set([this.fielder, ...r]) : shot === 'run' ? new Set(r) : null; }
  hideTags() { for (const p of this.players) p.tag.visible = false; }

  /** Runner worth watching at time t: the next one to score, else whoever is still going furthest. */
  star(t: number): { p: Player; to: number } {
    const live = this.movers.filter((m) => m.run && !(m.leg.to === 4 && t > m.run.when(BASES[0]) + (this.walkoff ? 99 : 0.9)));
    const scoring = live.filter((m) => m.leg.to === 4).sort((x, y) => x.run!.when(BASES[0]) - y.run!.when(BASES[0]))[0], m = scoring ?? live.sort((x, y) => y.leg.to - x.leg.to || y.leg.from - x.leg.from).find((q) => t < q.run!.end + 0.6) ?? this.movers.find((q) => q.p === this.batter)!;
    return { p: m.p, to: m.leg.to };
  }
  dispose() { this.squad.hideAll(); this.group.removeFromParent(); this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); const q = m.material as THREE.MeshBasicMaterial; q.map?.dispose(); q.dispose(); } }); }
  /** Names of everyone who scores, in order. */
  get scorers() { return this.movers.filter((m) => m.leg.to === 4 && !m.leg.out).map((m) => m.p.name); }
}
