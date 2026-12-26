import * as THREE from 'three';
import { BASES, MOUND_H, SPOTS } from './diamond.ts';
import { campSpot, covers, coverSpot, cutShort, lastPitch, legsOf, planBall, walkOff, type BallPlan, type Game, type Leg, type PA } from './plan.ts';
import { clearance } from './outline';
import type { Player } from './player';
import { basePath, campRun, leadOff, Run } from './run.ts';
import { BALL_R, Pitch, PITCH, ss, Stage, SWINGS, V, wrap, type Mark, type Squad, type Swing, type Teams, type View } from './stage';

/** Pace of the running pick-up clip (m/s and metres per frame), and the seconds taken to slow down to it. */
const SCOOP = 4.3, STEP = SCOOP / 60, SLOW = 0.4;

/** The ball is put in play: contact, the fielder, the runners, and a walk-off party if it comes to that. */
export class Play extends Stage {
  tLand = 0; tReach = 0;
  readonly ball: BallPlan; readonly pitch: Pitch; contact = V();
  private fielder: Player; private hitV = V();
  private swing: Swing; private lean = 0; private dip = 0; private tSwing = 0; private tCut = 0; private home0 = V(); private cutFrame = 0;
  private chaseA = V(); private chaseDir = V(); private chaseV = 0; private chaseStart = 0; private pickAnim = true; private chaseRamp = 0.8; private room = 9; private tStop = 1e9; private trot: Run | null = null;
  private cover: { p: Player; run: Run; base: number }[] = []; private catchRun: Run | null = null; private umpRun: Run | null = null;
  private glide: Run | null = null; private stand = V(); private tSet = 0; private catchAt = V(); private catchYaw = 0;
  private hitTrail: THREE.Mesh; private landing: THREE.Mesh; 

  constructor(squad: Squad, game: Game, pa: PA, teams: Teams, marks: Mark[], hq: boolean) {
    super(squad, game, pa, teams, lastPitch(pa)!, marks, hq);
    this.ball = planBall(pa); this.walkoff = walkOff(pa); this.fielder = this.players[this.ball.fielder]; this.active = [this.fielder];
    const lefty = pa.bh === 'L', b = this.batter;
    const pitch = (this.pitch = new Pitch(this.pitchEv, this.p0, this.tRelease, this.southpaw)); this.tContact = pitch.arrive; this.grab = this.tContact + 0.15; this.contact.copy(pitch.end);
    pitch.pos(this.tContact + pitch.beyond(1.25), this.mittAt);

    // --- batter: choose the swing that needs the least adjusting, then stand him so the barrel meets the ball
    const options: Swing[] = pa.result === 'HR' ? ['hit_hr', 'hit_double'] : this.pitchEv.code === 'BUNT' ? ['bunt'] : pa.result === '1B' || this.ball.grounder ? ['hit_single'] : ['hit_double'];
    const best = options.map((c) => this.fit(c, this.contact)).sort((x, y) => Math.abs(x.lean) - Math.abs(y.lean))[0], { home } = this.fit(best.clip, this.contact);
    this.swing = best.clip; this.lean = best.lean; this.dip = best.dip; this.home0.copy(home); this.tSwing = this.tContact - (SWINGS[this.swing][0] - 1) / 60;

    // --- batted ball
    const B = this.ball, catcher = B.fielder === 1; this.tLand = this.tContact + B.hang; this.tReach = this.tContact + B.reach;
    if (B.caught) { // stand him behind the ball, facing the plate, and send the ball to where his glove will be
      const F = this.fielder, home = Math.hypot(B.land.x, B.land.z) > 4 ? B.land : V(0, 0, 5), yaw = Math.atan2(-home.x, -home.z), at = campSpot(B.land, B.fielder), from = F.root.position.clone().setY(0); this.catchYaw = catcher ? Math.PI : yaw;
      F.unpin(); F.root.position.copy(at); F.root.rotation.y = this.catchYaw; F.pose('catch_high', 24); F.pinHips(); F.pocket(this.catchAt); F.unpin(); F.root.position.copy(from);
      const start = this.tContact + (catcher ? 0.95 : 0.35); this.stand.copy(at);
      this.glide = campRun(from, at, start, this.tReach); if (!this.glide) this.tSet = this.setBy(start, from.distanceTo(at), 0.35);
    }
    this.hitV.copy(B.caught ? this.catchAt : B.land).sub(this.contact).divideScalar(B.hang); this.hitV.y = ((B.homer ? B.land.y : B.caught ? this.catchAt.y : BALL_R) - this.contact.y) / B.hang + 4.905 * B.hang;

    // --- batter breaks out of the box
    const full = this.swing === 'hit_single' && !lefty; // the single clip carries a right-hander out of the box by itself
    this.cutFrame = full ? 118 : SWINGS[this.swing][1]; this.tCut = this.tSwing + (this.cutFrame - 1) / 60;
    b.pose(this.swing, this.cutFrame); const hips = b.bonePos('Hips').setY(0); this.letGo(this.tCut, V(0.75, 0, 0.45), (t) => this.swinging(t));
    const legs = legsOf(pa), mine = legs[legs.length - 1], trot = B.homer;
    const steps = full ? [hips, hips.clone().add(V(2.2, 0, -0.9)), hips.clone().lerp(BASES[1], 0.5).add(V(0.7, 0, 0.7))] : [hips, hips.clone().add(V(0.35, 0, -1.1)), hips.clone().add(V(2.1, 0, -3.1)), hips.clone().lerp(BASES[1], 0.5).add(V(0.5, 0, 0.5))];
    const go = (leg: Leg, head: THREE.Vector3[], start: number, vmax: number) => { const n = legs.filter((l) => l.to === 4).indexOf(leg), path = basePath(head, leg.from, leg.to, leg.out ? 1.6 : 0, this.walkoff ? undefined : [V(0.75, 0, 1.2), V(0.5 - n * 1.3, 0, 4 + (n % 2) * 0.9)]); /* peel off behind the plate, clear of the next man */ return new Run(path.curve, start, trot ? 6 : vmax, trot ? 3 : 5, path.brake, path.touch); };
    this.movers.push({ p: b, leg: mine, from: hips, run: B.caught ? this.giveUp(hips) : go(mine, steps, this.tCut - 0.45, mine.to > 1 ? 7.9 : 7.3) });
    legs.slice(0, -1).forEach((leg, i) => {
      const p = this.runner(leg), tag = B.caught && leg.to > leg.from, from = tag ? BASES[leg.from].clone().lerp(leadOff(leg.from), 0.12) : leadOff(leg.from); // tags up on a fly
      this.movers.unshift({ p, leg, from, run: leg.to > leg.from ? go(leg, [from], tag ? this.tReach + 0.1 : this.tContact - 0.15 + i * 0.05, 8.1) : cutShort(pa, leg, legs) ? new Run(new THREE.CatmullRomCurve3([from, from.clone().lerp(BASES[(leg.from + 1) % 4], 0.35), from.clone().lerp(BASES[(leg.from + 1) % 4], 0.7)]), this.tContact - 0.1 + i * 0.05, 6.8, 5, 4) : null });
    });
    this.movers.sort((x, y) => y.leg.from - x.leg.from);
    this.scores = this.movers.filter((m) => m.leg.to === 4 && !m.leg.out).map((m) => m.run!.when(BASES[0])).sort((x, y) => x - y);

    // --- defence
    const f0 = this.fielder.root.position.clone(); if (B.fielder === 0) { this.pitcher.pose('pitch_b', this.pitchFrame(this.tContact + 0.35)); this.pitcher.bonePos('Hips', f0).setY(0); }
    this.chaseStart = this.tContact + (catcher ? 0.95 : 0.35); this.chaseA.copy(f0); this.chaseDir.copy(B.pick).sub(f0).setY(0);
    const far = this.chaseDir.length(); this.chaseDir.normalize(); this.pickAnim = !B.homer && far > 3.2; const sidle = V();
    /** Toward the side he wears his glove on. */ const gloveSide = () => V(this.chaseDir.z, 0, -this.chaseDir.x).multiplyScalar(this.fielder.mirror ? -1 : 1);
    if (this.pickAnim) { const glove = gloveSide(); if (B.fielder > 1) this.chaseA.addScaledVector(glove, -0.3); this.chaseDir.copy(B.pick).addScaledVector(glove, -0.3).sub(this.chaseA).setY(0).normalize(); }
    if (!this.pickAnim && !B.homer && far < 0.8) { // straight at him: he stays facing the plate, and shifts until it comes to his glove side
      this.chaseDir.set(-f0.x, 0, -f0.z).normalize(); const glove = gloveSide(); sidle.copy(glove).multiplyScalar(B.pick.clone().sub(f0).dot(glove) - 0.25);
    }
    const gap = this.pickAnim ? Math.max(0.1, B.pick.distanceTo(this.chaseA) - 0.5) : B.pick.clone().sub(f0).setY(0).dot(this.chaseDir) - 0.8 /* backs away from one hit right at him */, span = this.tReach - this.chaseStart;
    if (this.pickAnim) { // slows to the pace of the pick-up over the last steps
      this.chaseRamp = Math.min(0.8, Math.max(0.2, span - SLOW)); this.chaseV = Math.min(8.2, (gap - (SLOW * SCOOP) / 2) / Math.max(0.3, span - this.chaseRamp / 2 - SLOW / 2)); if (this.chaseV < SCOOP) this.chaseV = gap / Math.max(0.5, span - this.chaseRamp / 2);
      const at = V(); for (this.room = 0.4; this.room < 6; this.room += 0.2) { at.copy(this.chaseA).addScaledVector(this.chaseDir, gap + this.room); if (clearance(at.x, at.z).gap < 1) break; } // and pulls up before the wall, which is farther than this from where he picks the ball up
    }
    if (B.homer) { const to = this.chaseA.clone().addScaledVector(this.chaseDir, Math.max(1, far - 0.5)); for (let v = 5; v <= 8.2; v += 0.4) { this.trot = new Run(new THREE.CatmullRomCurve3([this.chaseA.clone(), this.chaseA.clone().lerp(to, 0.5), to]), this.chaseStart, v, 5, 2.6); if (this.trot.end < this.tReach) break; } }
    else if (this.pickAnim) this.pursue(this.tReach); // sets when he pulls up, and how low he has to get
    else if (!B.caught) { this.stand.copy(f0).setY(0).addScaledVector(this.chaseDir, gap).add(sidle); this.tSet = this.setBy(this.chaseStart, this.stand.distanceTo(f0) + (B.fielder ? 0 : 0.9) /* his feet come from the end of his pitch */, 0.3); this.sidestep(this.tReach); }
    for (const [who, base] of covers(B)) {
      const p = this.players[who], a = p.root.position.clone(), to = coverSpot(base, B.cut ? Math.sign(a.x) : 0); if (a.distanceTo(to) < 1.5) continue;
      this.cover.push({ p, base, run: new Run(new THREE.CatmullRomCurve3([a, a.clone().lerp(to, 0.5).add(V(base === 1 && pa.bases0 & 1 ? -2.4 : 0, 0, 0)), to]), this.tContact + 0.45, 5.6, 4, 1.2) });
    }
    if (this.scores.length && !catcher) this.catchRun = new Run(new THREE.CatmullRomCurve3([V(0, 0, 1.55), V(1.9, 0, 0.9), V(4.5, 0, -2.9)], false, 'centripetal'), this.tContact + 0.75, 3.6, 3.5, 0.9); // clear the baseline
    if (this.scores.length || (catcher && B.caught)) { const ux = lefty ? 0.42 : -0.42; const q = catcher && B.pick.x < 0 ? -1 : 1; this.umpRun = new Run(new THREE.CatmullRomCurve3([V(ux, 0, 2.5), V(-1.9 * q, 0, 2.3), V(-3.4 * q, 0, 0.9)], false, 'centripetal'), this.tContact + (catcher ? 0.6 : 1.15), 3, 3.5, 0.9); }

    const last = this.scores[this.scores.length - 1] ?? 0, arrive = Math.max(...this.movers.filter((m) => m.run).map((m) => m.run!.end));
    if (this.walkoff) this.party(last);
    // --- what to show. A home-run trot is cut from first base to the last ninety feet.
    const R0 = this.tRelease - 0.35, RC = this.tContact - 0.1, R1 = this.tContact + 0.16, R2 = this.tContact + 0.75;
    if (trot) { this.tEnd = last + 2.2; const cut = this.tLand + 2.6, back = Math.max(cut, last - 4.2); this.shots.push({ a: 0, b: cut, rate: 1, replay: false }, { a: back, b: this.tEnd, rate: 1, replay: false }); }
    else if (B.caught) { const more = this.movers.filter((m) => m.run && m.p !== b).map((m) => m.run!.end); this.tEnd = this.walkoff ? last + 3.4 : Math.max(this.tReach + 2.4, ...more.map((x) => x + 0.9)); this.shots.push({ a: 0, b: this.tEnd, rate: 1, replay: false }); }
    else { this.tEnd = this.walkoff ? last + 3.4 : Math.max(arrive + 0.9, this.tReach + 1.3); this.shots.push({ a: 0, b: this.tEnd, rate: 1, replay: false }); }
    this.shots.push({ a: R0, b: RC, rate: 0.4, replay: true }, { a: RC, b: R1, rate: 0.09, replay: true }, { a: R1, b: R2, rate: 0.35, replay: true });

    // --- overlays
    const color = PITCH[this.pitchEv.type ?? '']?.[1] ?? '#ffffff';
    this.pitchTrail = this.tube(24, 0.017, (u) => pitch.pos(this.tRelease + u * pitch.time, V()), color, 0.75);
    this.hitTrail = this.tube(40, 0.034, (u) => this.hitPos(this.tContact + u * B.hang, V()), '#ffe9a8', 0.5);
    this.dot = this.mark({ n: marks.length + 1, at: pitch.end, color }, 1);
    const glow = document.createElement('canvas'); glow.width = glow.height = 256; { const g = glow.getContext('2d')!, k = g.createRadialGradient(128, 128, 10, 128, 128, 126); k.addColorStop(0, 'rgba(255,220,110,.5)'); k.addColorStop(0.75, 'rgba(255,215,90,.22)'); k.addColorStop(0.93, 'rgba(255,215,90,.75)'); k.addColorStop(1, 'rgba(255,215,90,0)'); g.fillStyle = k; g.fillRect(0, 0, 256, 256); }
    const spot = B.zone, size = spot.length() > 45 ? 13 : 6; this.landing = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(glow), transparent: true, opacity: 0, depthWrite: false })); this.landing.position.copy(spot).setY(0.03); this.landing.visible = !B.homer; this.group.add(this.landing);
  }

  /** On a caught ball the batter pulls up on his way to first, well clear of whoever is under it. */
  private giveUp(hips: THREE.Vector3) {
    const line = [hips, hips.clone().add(V(0.35, 0, -1.1)), hips.clone().add(V(1.7, 0, -2.7))], from = line[2], to = BASES[1].clone().add(V(0.6, 0, 0.6)); let f = THREE.MathUtils.clamp((this.ball.hang - 1) * 0.2, 0.12, 0.75);
    for (; f > 0.05; f -= 0.05) { let near = 9; for (let k = 0; k <= f + 0.001; k += 0.05) near = Math.min(near, from.clone().lerp(to, k).distanceTo(this.stand)); if (near > 2.8) break; }
    return new Run(new THREE.CatmullRomCurve3([...line, from.clone().lerp(to, Math.max(f, 0.05))], false, 'centripetal'), this.tCut - 0.45, 5.6, 5, 2.4);
  }

  private hitPos(t: number, o: THREE.Vector3) {
    const B = this.ball, u = t - this.tContact;
    if (u <= B.hang + 1e-6) { o.copy(this.contact).addScaledVector(this.hitV, u); o.y -= 4.905 * u * u; return o; }
    if (B.homer) return o.copy(B.land); if (B.caught) return o.copy(this.catchAt);
    const k = Math.min(1, (u - B.hang) / Math.max(0.05, B.rest - B.hang)), e = 1 - (1 - k) ** (B.cut ? 1.12 : 1.6); // hops, then rolls out
    if (B.wall && e < 0.6) o.copy(B.land).lerp(B.wall, e / 0.6); else if (B.wall) o.copy(B.wall).lerp(B.pick, (e - 0.6) / 0.4); else o.copy(B.land).lerp(B.pick, e);
    const d = B.pick.distanceTo(B.land); o.y = BALL_R + Math.abs(Math.sin(k * Math.PI * Math.max(2.2, d / 9))) * (B.grounder ? 0.35 : 0.75) * (1 - k) ** 1.6; return o;
  }
  ballPos(t: number, o = V()) {
    if (t < this.tRelease) return this.pitcher.bonePos('RightHandMiddle3', o);
    if (t < this.tContact) return this.pitch.pos(t, o);
    if (this.ball.homer) return this.hitPos(t, o); if (t >= this.tReach) return this.fielder.pocket(o);
    return this.ball.caught || t < this.tReach - 0.17 ? this.hitPos(t, o) : this.lastHop(t, o);
  }
  /** The end of a ball along the ground: up over the fingertips and in from the open side, round the front of the glove if it comes from behind him. */
  private lastHop(t: number, o: THREE.Vector3) {
    const F = this.fielder, from = this.tReach - 0.17, near = this.tReach - 0.05, mouth = F.mouth(V()); if (t >= near) return o.copy(mouth).lerp(F.pocket(V()), (t - near) / 0.05);
    const y = F.root.rotation.y, ahead = V(Math.sin(y), 0, Math.cos(y)), left = V(ahead.z, 0, -ahead.x), k = ((t - from) / (near - from)) ** 2; this.hitPos(t, o); // late, or a hard one would be hurried
    const round = mouth.clone().addScaledVector(ahead, 0.25).addScaledVector(left, THREE.MathUtils.clamp(o.clone().sub(mouth).dot(left), -0.45, 0.45)); return o.lerp(round, k).lerp(round.lerp(mouth, k), k);
  }

  update(t: number, camera: THREE.Camera) {
    this.now = t; this.enter();
    const { batter: b, catcher: C, fielder: F, ball: B, tContact: tc } = this, idle = (p: Player, k = 0) => p.loop('field_idle', t + k);
    this.pitching(t);
    // fielders who are not involved turn with the ball
    const covering = new Map(this.cover.map((c) => [c.p, c]));
    this.players.slice(2, 9).forEach((p, i) => {
      if (p === F) return; const c = covering.get(p), [, x, z] = SPOTS[i + 2];
      if (c && t >= c.run.start) { if (t < c.run.end) this.runAndStand(p, c.run, t, ['field_idle', idle(p, i)], 'field_idle', idle(p, i), Math.atan2(-x, -z)); else { const e = c.run.at(1e3); /* turns to where the ball ends up, not after it: his way round must not change */ this.rest(p, c.run.end, t, c.run.heading(1e3), Math.atan2(B.pick.x - e.x, B.pick.z - e.z), (q) => this.stopPose(p, c.run, q, 'field_idle', p.loop('field_idle', q + i))); } return; }
      this.readyPose(p, V(x, 0, z), 0, c ? idle(p, i) : p.loop('field_idle', t * (0.8 + i * 0.05) + i * 0.7), c?.run.start);
      const base = Math.atan2(-x, -z), last = wrap(Math.atan2(B.pick.x - x, B.pick.z - z) - base); // the body turns steadily to where the ball ends up; the head does the tracking
      p.root.rotation.y = c ? base : base + last * ss(tc + 0.25 + i * 0.05, tc + 1.3 + i * 0.06, t);
    });
    // catcher: hold the crouch, present the mitt, then stand (and clear the baseline when a run is coming)
    if (F === C) { if (t < this.chaseStart) this.crouch(t, this.chaseStart, true); }
    else if (!this.catchRun || t < this.catchRun.start) this.crouch(t, this.catchRun?.start ?? tc + 1, !!this.catchRun);
    else if (t < this.catchRun.end) this.runPose(C, this.catchRun, t, ['field_idle', 1], 0.35, Math.PI);
    else { const r = this.catchRun, h = r.heading(r.end); this.rest(C, r.end, t, h, Math.atan2(-1, 0.05), (q) => this.stopPose(C, r, q, 'victory', 1)); }
    const U = this.ump, ur = this.umpRun;
    if (ur && t >= ur.start) { if (t < ur.end) this.runPose(U, ur, t, ['victory', 1], 0.35, Math.PI); else { const h = ur.heading(ur.end); this.rest(U, ur.end, t, h, Math.PI / 2, (q) => this.stopPose(U, ur, q, 'victory', 1)); } }
    else { U.unpin(); U.root.position.set(b.mirror ? 0.42 : -0.42, 0, 2.5); U.root.rotation.y = Math.PI; } if (!ur || t < ur.start) U.pose('umpire', 1 + (Math.sin(t * 0.9) + 1) * 6, 'victory', 1, ur ? ss(ur.start - 0.6, ur.start - 0.05, t) : ss(tc + 0.4, tc + 1.1, t)); if (ur && t < ur.start) this.gather(U, ur.start);

    if (B.caught) this.camp(t); else this.chase(t);
    // batter: stance, swing, out of the box
    const bm = this.movers.find((m) => m.p === b)!, br = bm.run!;
    if (t < this.tCut) {
      this.swinging(t);
    } else if (t < br.end) {
      const at = Math.max(br.start, t - 0.45 + 0.45 * ss(this.tCut, this.tCut + 0.8, t)), k = ss(this.tCut, this.tCut + 0.32, t); this.runPose(b, br, at);
      if (k < 1) { b.root.rotation.y = Math.PI + wrap(br.heading(at) - Math.PI) * k; b.pose('sprint', br.frame(at), this.swing, this.cutFrame, 1 - k); b.pinHips(); }
    } else this.settle(bm, t);
    b.show('BatMesh', t < this.tCut);
    // other runners
    for (const m of this.movers) {
      if (m.p === b) continue; const { p, run, leg } = m;
      if (!run || t < run.start) this.waiting(m, t, tc + 0.8);
      else if (t < run.end) { const to = BASES[(leg.from + 1) % 4]; this.runPose(p, run, t, ['field_idle', idle(p, leg.from)], 0.35, Math.atan2(to.x - m.from.x, to.z - m.from.z) - Math.PI / 2); } else this.settle(m, t);
    }
    this.cheering(t);
    this.footing(); this.props(t, camera as THREE.PerspectiveCamera); this.heads(t); this.tags(camera as THREE.PerspectiveCamera);
  }

  /** The batter from his stance through the swing. */
  private swinging(t: number) {
    const b = this.batter, sf = 1 + (t - this.tSwing) * 60, cf = SWINGS[this.swing][0], w = ss(cf - 21, cf - 3, sf) * (1 - ss(cf + 7, Math.min(cf + 27, this.cutFrame), sf));
    b.unpin(); b.root.rotation.y = Math.PI; b.root.position.copy(this.home0); b.pose(this.swing, Math.max(1, sf), 'bat_idle', b.loop('bat_idle', t), 1 - ss(this.tSwing - 0.05, this.tSwing + 0.2, t)); b.lean(this.lean * w, this.dip * w);
  }

  /** When he is set after a step or two over `far` metres: `spare` seconds before he has the ball, sooner if that is a stroll, a little later if he has to be quick. */
  private setBy(start: number, far: number, spare: number) { const all = this.tReach - start; return start + Math.min(Math.max(all - spare, Math.min(all - 0.1, far / 2.2)), 0.4 + far / 1.7); }
  /** Get under a fly ball and catch it. */
  private camp(t: number) { const g = this.glide; if (g && t >= g.end) this.rest(this.fielder, g.end, t, this.catchYaw, this.catchYaw, (q) => this.under(q)); else this.under(t); }
  private under(t: number) {
    const { fielder: F, glide: g } = this, [, x, z] = SPOTS[this.ball.fielder], idle = this.stanceFrame(t), who = this.ball.fielder, base = this.facing, { f, up } = this.reaching(t);
    const before: [string, number] = who ? ['field_idle', idle] : ['pitch_b', this.pitchFrame(t)];
    if (t < this.chaseStart) { if (who > 1) this.readyPose(F, V(x, 0, z), base, idle, this.chaseStart); return; }
    if (g && t < g.end) {
      this.runPose(F, g, t, before, 0.55, base); const k = ss(g.end - 0.55, g.end, t), h = F.root.rotation.y; F.root.rotation.y = h + wrap(this.catchYaw - h) * k;
      if (k > 0) { F.pose('sprint', g.frame(t), 'field_idle', idle, k); if (up > 0) F.blendTo('catch_high', f, up * k); /* arms already on the way up as he arrives */ F.pinHips(); } return;
    }
    if (g) this.camped(t); else this.shift(F, t, this.chaseStart, this.tSet, this.tReach + 1, (q) => this.camped(q));
  }
  /** Where he waits for a fly ball, or on the step or two there. */
  private camped(t: number) {
    const { fielder: F, glide: g } = this, [, x, z] = SPOTS[this.ball.fielder], idle = this.stanceFrame(t), k = g ? 1 : ss(this.chaseStart, this.tSet, t), { f, up } = this.reaching(t);
    F.unpin(); if (g) F.root.position.copy(g.at(t)).lerp(this.stand, ss(g.end, g.end + 0.3, t)); else F.root.position.set(x, 0, z).lerp(this.stand, k); F.root.rotation.y = this.facing + wrap(this.catchYaw - this.facing) * k;
    if (!this.ball.fielder && t < this.chaseStart + 0.6) F.pose('pitch_b', this.pitchFrame(t), 'field_idle', idle, ss(this.chaseStart, this.chaseStart + 0.6, t)); else F.pose('field_idle', idle, 'catch_high', f, up); F.pinHips();
  }
  /** Frame of the overhead catch, and how far his arms are up for it. */
  private reaching(t: number) { return { f: THREE.MathUtils.clamp(24 + (t - this.tReach) * 60, 1, 76), up: ss(this.tReach - 0.75, this.tReach - 0.3, t) }; }
  /** Frame of his ready stance. The catcher gets up into the first one, and goes on from there. */
  private stanceFrame(t: number) { return this.fielder.loop('field_idle', this.ball.fielder === 1 ? Math.max(0, t - this.chaseStart) : t); }
  private get chaseYaw() { return Math.atan2(this.chaseDir.x, this.chaseDir.z); }
  /** The way he faces before the ball is hit. */
  private get facing() { const [, x, z] = SPOTS[this.ball.fielder]; return this.ball.fielder === 1 ? Math.PI : this.ball.fielder ? Math.atan2(-x, -z) : 0; }

  private chase(t: number) {
    const F = this.fielder, r = this.trot;
    if (r && t >= this.chaseStart) { // a home run: he goes back to the wall, slows down and pulls up
      const base = Math.atan2(-this.chaseA.x, -this.chaseA.z), h = r.heading(1e3); if (t < r.end) this.runPose(F, r, t, ['field_idle', F.loop('field_idle', t)], 0.6, base); else this.rest(F, r.end, t, h, h, (q) => this.stopPose(F, r, q, 'field_idle', F.loop('field_idle', q))); return;
    }
    if (!this.pickAnim) return this.sidestep(t); const want = this.chaseYaw; if (t >= this.tStop) this.rest(F, this.tStop, t, want, want, (q) => this.pursue(q)); else this.pursue(t);
  }
  /** A ground ball a step or two away: he goes there on his feet, then bends down to it. */
  private sidestep(t: number) {
    const F = this.fielder, { chaseStart: start, tReach: tr } = this; if (t < start) return this.poised(t);
    const turn = wrap(this.chaseYaw - this.facing);
    this.shift(F, t, start, this.tSet, tr + 1, (q) => {
      F.unpin(); F.root.position.copy(this.chaseA).lerp(this.stand, ss(start, this.tSet, q)); F.root.rotation.y = this.facing + turn * ss(start, Math.min(this.tSet, start + Math.max(0.5, 0.65 * (this.tSet - start))), q);
      const idle = this.stanceFrame(q); if (F === this.pitcher && q < start + 0.4) F.pose('pitch_b', this.pitchFrame(q), 'field_idle', idle, ss(start, start + 0.4, q)); else F.pose('field_idle', idle);
      F.blendTo('scoop', 40, this.bent(q)); F.pinHips();
    });
    this.down(this.bent(t));
  }
  private bent(t: number) { return ss(-0.45, 0, t - this.tReach) * (1 - ss(0.15, 0.7, t - this.tReach)); }
  /** Waiting for the ball to be hit, or finishing his pitch. */
  private poised(t: number) {
    const F = this.fielder; if (F === this.catcher) return; if (F !== this.pitcher) return this.readyPose(F, this.chaseA, this.facing, F.loop('field_idle', t), this.chaseStart);
    const [, x, z] = SPOTS[0]; F.unpin(); F.root.position.set(x, MOUND_H, z); F.root.rotation.y = 0;
  }
  private pursue(t: number) {
    if (t < this.chaseStart) return this.poised(t); const { fielder: F, tReach: tr, facing: base } = this, idle = F.loop('field_idle', t), pitching = F === this.pitcher, pf = this.pitchFrame(t);
    const u = t - this.chaseStart, ramp = this.chaseRamp, v = this.chaseV, span = tr - this.chaseStart, c = Math.min(v, SCOOP), late = (q: number) => Math.max(0, q - span + SLOW), cruise = (q: number) => (q < ramp ? (v * q * q) / (2 * ramp) : v * (q - ramp / 2)) - ((v - c) * late(q) ** 2) / (2 * SLOW), D = cruise(span), past = Math.max(0, t - tr);
    // after the pick-up: the clip's own steps, then a couple of shorter ones to a stop
    const ease = Math.min(1.3, this.room), steps = Math.min(40 * STEP, this.room - ease), pace = Math.max(0.1, c), tb = steps / pace, turn = wrap(this.chaseYaw - base); const gone = past < tb ? past * c : steps + ease * (1 - Math.exp((-(past - tb) * pace) / ease)), dist = past > 0 ? D + gone : cruise(u); this.tStop = tr + (steps < 40 * STEP ? Math.max(0.42, tb + ease / pace) : tb + (1.3 * ease) / pace);
    F.root.position.copy(this.chaseA).addScaledVector(this.chaseDir, dist); F.root.rotation.y = base + turn * ss(0, 0.5, u);
    const stride = 1 + ((dist / 5.92) * 64) % 32, short = steps < 40 * STEP, pick = past > 0 && !short ? 25 + gone / STEP : 25 + (t - tr) * 60;
    if (pick < 1) F.pose('sprint', stride, pitching ? 'pitch_b' : 'field_idle', pitching ? pf : idle, 1 - ss(0, 0.3, u));
    else if (pick < 11) F.pose('sprint', stride, 'run_pickup', pick, pick / 11);
    else if (short) F.pose('run_pickup', Math.min(73, pick), 'field_idle', idle, ss(50, 85, pick)); // no room to run on: the whole pick-up, nearly on the spot
    else { const run = 1 + ((((25 + (gone - 40 * STEP) / 0.0925) % 32) + 32) % 32), k = ss(tb + (1.3 * ease) / c, tb + (1.3 * ease) / c + 0.45, past); if (past <= 0 || past < tb) F.pose('run_pickup', pick, 'sprint', run, ss(steps - 6 * STEP, steps, gone)); else F.pose('sprint', run, 'field_idle', idle, k); }
    F.pinHips(); this.down(ss(3, 23, pick) * (1 - ss(26, 48, pick)));
  }
  /** Glove to the ground, `w` of the way. How low that takes is found once, for the moment he has the ball: found anew on the way there, it would change by the frame. */
  private down(w: number) { this.depth = this.fielder.scoop(this.ball.pick, w, this.depth); }
  private depth?: number;

  private props(t: number, pc: THREE.PerspectiveCamera) {
    const tc = this.tContact, B = this.ball, m = this.ballMesh; this.fallingBat(t);
    this.ballPos(t, m.position); m.visible = t > 0.4 && t < (B.homer ? this.tLand + 0.4 : this.tEnd);
    this.sizeBall(pc);
    this.reveal(this.pitchTrail!, (t - this.tRelease) / (tc - this.tRelease)); if (t > tc + 2) this.pitchTrail!.visible = false;
    this.reveal(this.hitTrail, (t - tc) / B.hang, 0.4); (this.hitTrail.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - ss(this.tLand + 0.6, this.tLand + 1.8, t));
    this.zone.visible = t > 0.9 && t < tc + 1.2; this.dot!.visible = t > tc - 0.03;
    const at = tc + (B.grounder ? B.rest : B.hang); (this.landing.material as THREE.MeshBasicMaterial).opacity = 0.5 * ss(tc + Math.min(0.4, B.hang * 0.5), tc + Math.min(1, B.hang), t) * (1 - ss(at + 1.2, at + 2.6, t));
  }

  private heads(t: number) {
    const tc = this.tContact, b = this.batter, bp = this.ballPos(this.ball.homer ? t : Math.min(t, this.tReach + 0.3), V()), done = this.walkoff && t > this.scores[this.scores.length - 1], see = done ? V(1, 1.4, 1) : bp;
    if (this.fielder !== this.pitcher) this.pitcher.look(t < tc ? V(0, 1.1, 0) : bp, t < this.tRelease ? 0.9 : ss(this.tRelease + 0.25, this.tRelease + 0.6, t) * 0.9);
    if (t < this.tCut) { // he keeps his head down a moment, then finds the ball
      const end = this.tCut, lean = this.leaning(t, Math.min(tc + 0.6, end)); b.look(t < tc ? bp : this.contact, 0.92 * (1 - ss(tc + 0.02, tc + 0.16, t)), lean);
      b.look(bp, 0.92 * ss(tc + 0.05, tc + 0.25, t) * (1 - ss(this.ball.homer ? end - 0.25 : Math.min(tc + 0.35, end - 0.17), end, t)), lean); // and has let go of it by the time he runs
    }
    this.catcher.look(bp, 0.9); this.ump.look(t < tc + 0.8 || !done ? bp : V(0, 0.6, 0), 0.85);
    this.players.slice(2, 9).forEach((p) => { if (p !== this.fielder || this.ball.caught || t < this.chaseStart || t > this.tReach + 0.7) p.look(p === this.fielder && (!this.ball.caught || t > this.tReach + 0.5) ? V(0, 1.5, 0) : see, 0.9); });
    for (const m of this.movers) { const { p, run } = m; if (p === b && t < this.tCut) continue; if (!run || t < run.start || t > run.end) p.look(see, 0.85 * this.watching(m, t)); else this.ahead(p, run, p === b ? ss(this.tCut, this.tCut + 0.25, t) : 1); }
    for (const { p, run } of this.mates) if (t > run.start && t < run.end) this.ahead(p, run);
    if (this.catchRun && t > this.catchRun.start && t < this.catchRun.end) this.ahead(this.catcher, this.catchRun);
  }

  /** When the camera is done with the ball: once it is fielded, or sooner if somebody is about to score. */
  private get seen() { const B = this.ball, s = B.homer ? this.tLand + 0.9 : Math.max(this.tContact + 1.6, this.tReach + (B.cut ? (this.put.length ? 0.1 : 0.35) : -0.15)); return B.homer || B.caught || !this.scores.length ? s : Math.min(s, Math.max(this.tLand + 0.25, this.scores[0] - 1.1)); }
  /** Runners put out on the way to a base, in the order it happens. */
  private get put() { return this.ball.caught ? [] : this.movers.filter((m) => m.leg.out && m.run).sort((a, b) => a.run!.end - b.run!.end); }
  /** How far the camera has got through following the ball, 0-1. */
  follow(t: number) { return ss(this.tContact, this.seen, t); }
  view(t: number, replay: boolean): View {
    if (this.ball.caught && !replay && t > this.tContact + 0.28) {
      const go = this.movers.some((m) => m.run && m.p !== this.batter);
      return t < (this.ball.pick.z > -6 ? this.tContact + 1.1 : this.tReach - Math.min(1.3, this.ball.hang * 0.45)) ? 'fly' : t < this.tReach + (go ? 0.6 : 99) ? 'field' : this.star(t).to === 4 ? 'home' : 'base';
    }
    return replay ? 'side' : t < this.tContact + 0.28 ? 'tv' : t < this.seen ? 'fly' : this.star(t).to === 4 ? 'home' : 'base';
  }
  star(t: number) { if (!this.scores.some((x) => t < x + 0.9)) { const m = this.put.find((q) => t < q.run!.end) ?? this.put[this.put.length - 1]; if (m) return { p: m.p, to: m.leg.to }; } const all = this.movers; this.movers = all.filter((m) => (m.p !== this.batter || !this.ball.caught) && (m.p === this.batter || m.leg.to > m.leg.from)); try { return super.star(t); } finally { this.movers = all; } } // an out is the story, unless a run is coming in; nobody follows a man caught in the air
  /** When everybody is where he is going. */
  get still() { return Math.max(this.tContact + 1.5, ...this.movers.filter((m) => m.run && m.leg.to !== m.leg.from).map((m) => (m.leg.to === 4 && !m.leg.out ? m.run!.when(BASES[0]) : m.run!.end - 0.6))); }
  /** When the last out of the play can be seen. */
  get outAt() { return this.ball.caught ? this.tReach + 0.3 : Math.max(this.tReach + 0.2, ...this.movers.filter((m) => m.leg.out && m.run).map((m) => m.run!.end - 0.6)); }
  get told() { const n = this.scores.length, B = this.ball; if (B.caught || this.movers.some((m) => m.leg.out)) return Math.max(this.outAt, n ? this.scores[n - 1] - 0.2 : 0); return n ? this.scores[n - 1] - 0.2 : Math.max(this.tReach, this.tContact + 2); }
  noise(t: number) { const last = this.scores[this.scores.length - 1]; return (0.6 * ss(this.tContact, this.tContact + 0.7, t) + (last ? 0.4 * ss(last - 0.6, last + 0.2, t) : 0)) * (last ? 1 : 1 - ss(this.tReach + 1, this.tReach + 3, t)); }
}
