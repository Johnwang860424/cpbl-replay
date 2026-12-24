import * as THREE from 'three';
import { BASES, SPOTS } from './diamond.ts';
import { legsOf, type Ev, type Game, type Leg, type PA } from './plan.ts';
import { basePath, leadOff, Run } from './run.ts';
import { BALL_R, Pitch, PITCH, ss, Stage, SWINGS, V, type Mark, type Squad, type Teams, type View } from './stage';

/** How the batter meets the pitch: watches it, misses, nicks it, fouls it off, is hit by it, or never sees one (intentional walk). */
type Deed = 'take' | 'miss' | 'tip' | 'foul' | 'hurt' | 'pass';
const deedOf = (ev: Ev, pa: PA, last: boolean): Deed => {
  if (last && pa.result === 'IBB') return 'pass';
  if (last && pa.result === 'HBP') return 'hurt';
  switch (ev.code) { case 'SW': case 'TRY_BUNT': return 'miss'; case 'FT': return 'tip'; case 'F': case 'FOUL_BUNT': return 'foul'; default: return 'take'; }
};
const rand = (n: number) => { const s = Math.sin(n * 91.7 + 13.1) * 43758.5453; return s - Math.floor(s); };

/** A pitch that is not put in play: either one on the way, or the one that ends the plate appearance. */
export class Quiet extends Stage {
  readonly pitch: Pitch | null; readonly deed: Deed; private swing: ReturnType<Stage['fit']> | null = null; private tSwing = 0; private stance = V();
  private away = V(); private catchRun: Run | null = null; private umpRun: Run | null = null; private loose: THREE.Mesh | null = null; private looseFrom = V(); private tGo = 1e9;

  constructor(squad: Squad, game: Game, pa: PA, teams: Teams, ev: Ev, marks: Mark[], hq: boolean, readonly last: boolean) {
    super(squad, game, pa, teams, ev, marks, hq);
    const side = pa.bh === 'L' ? 1 : -1, deed = (this.deed = deedOf(ev, pa, last)), b = this.batter; this.linger = 9; this.stance.set(0.87 * side, 0, -0.76); this.active = [];
    // --- the pitch
    const body = V(Math.max(0.62, Math.abs((ev.x ?? 0) * 0.005)) * side, THREE.MathUtils.clamp(0.762 + (ev.y ?? 40) * 0.005, 0.5, 1.4), -0.72);
    const pitch = (this.pitch = deed === 'pass' ? null : new Pitch(ev, this.p0, this.tRelease, pa.ph === 'L', deed === 'hurt' ? body : undefined));
    this.tContact = pitch?.arrive ?? 1.2; const tc = this.tContact, color = PITCH[ev.type ?? '']?.[1] ?? '#ffffff'; this.mittAt.set(0, 0.75, 0.9);
    if (pitch) {
      if (deed !== 'hurt') { pitch.pos(tc + pitch.beyond(1.25), this.mittAt); this.mittAt.y = Math.max(0.12, this.mittAt.y - 0.13); this.mittAt.x = THREE.MathUtils.clamp(this.mittAt.x, -0.95, 0.95); }
      this.pitchTrail = this.tube(24, 0.017, (u) => pitch.pos(this.tRelease + u * pitch.time, V()), color, 0.75); this.dot = this.mark({ n: marks.length + 1, at: pitch.end, color }, 1);
    }
    this.grab = deed === 'foul' || deed === 'hurt' ? tc : tc + 0.5;
    // --- the swing
    if (deed === 'miss' || deed === 'tip') {
      const low = pitch!.end.y < 0.75, target = pitch!.end.clone(); if (deed === 'miss') target.y += low ? 0.17 : -0.17; // over a low one, under a high one
      this.swing = this.fit('swing_miss', target);
    } else if (deed === 'foul') this.swing = this.fit('hit_single', pitch!.end);
    if (this.swing) this.tSwing = tc - (SWINGS[this.swing.clip][0] - 1) / 60;
    if (deed === 'foul') { const k = rand(pa.i * 31 + marks.length), s = rand(pa.i * 17 + marks.length * 5) > 0.5 ? 1 : -1; this.away.copy(k < 0.5 ? V(s * (3 + 9 * k), 11 + 8 * k, 17) : V(s * (17 + 8 * k), 5 + 16 * (k - 0.5), -12 + 10 * (k - 0.5))); }
    if (deed === 'hurt') this.away.set(-0.9 * side, 1.1, -0.9);

    // --- runners: a lead while the count goes on, a trot to first (and on, if forced) after ball four
    const legs = legsOf(pa), mine = legs.find((l) => l.from === 0), walks = last && !!mine; if (walks) this.tGo = tc + (deed === 'hurt' ? 1.25 : 0.85);
    legs.filter((l) => l.from).forEach((l) => {
      const leg: Leg = last ? l : { ...l, to: l.from, out: false }, n = leg.name ?? '', p = this.add(squad.get(teams.bat, n, `${'一二三'[leg.from - 1]}壘跑者`, 'run', this.bn[n] ?? '')), from = leadOff(leg.from); let run: Run | null = null;
      if (leg.to > leg.from) { const path = basePath([from], leg.from, leg.to, 0, [V(0.75, 0, 1.2), V(0.5, 0, 4)]); run = new Run(path.curve, this.tGo + 0.25, 3.6, 3, path.brake, path.touch); }
      this.movers.push({ p, leg, from, run });
    });
    if (walks) {
      const from = this.stance.clone(), path = basePath([from, from.clone().add(V(0.5, 0, -1.2)), from.clone().add(V(2.4, 0, -3.4)), from.clone().lerp(BASES[1], 0.5)], 0, 1);
      this.movers.push({ p: b, leg: mine!, from, run: new Run(path.curve, this.tGo, 3.6, 3, path.brake, path.touch) });
      const prof = [[0, 0], [0.025, 0.004], [0.014, 0.026], [0.013, 0.26], [0.025, 0.55], [0.033, 0.78], [0.024, 0.853], [0, 0.856]].map(([x, y]) => new THREE.Vector2(x, y));
      this.loose = new THREE.Mesh(new THREE.LatheGeometry(prof, 18).translate(0, -0.45, 0), new THREE.MeshStandardMaterial({ color: '#c79a62', roughness: 0.4 })); this.loose.castShadow = true; this.group.add(this.loose);
      b.unpin(); b.root.rotation.y = Math.PI; b.root.position.copy(this.stance); b.pose('bat_idle', 1); this.looseFrom.copy(b.bonePos('LeftHand'));
    }
    this.scores = this.movers.filter((m) => m.leg.to === 4 && m.run).map((m) => m.run!.when(BASES[0]));
    if (this.scores.length) {
      this.catchRun = new Run(new THREE.CatmullRomCurve3([V(0, 0, 1.55), V(1.9, 0, 0.9), V(4.5, 0, -2.9)], false, 'centripetal'), tc + 1.1, 3.6, 3.5, 0.9);
      this.umpRun = new Run(new THREE.CatmullRomCurve3([V(0.42 * side, 0, 2.5), V(-1.9, 0, 2.3), V(-3.4, 0, 0.9)], false, 'centripetal'), tc + 1.3, 3, 3.5, 0.9);
    }
    // --- shots
    if (!last) { this.tEnd = tc + 0.45; this.shots.push({ a: this.tRelease - 0.32, b: this.tEnd, rate: 1, replay: false }); return; }
    this.tEnd = walks ? Math.max(this.tGo + 3.6, (this.scores[0] ?? 0) + 1.6) : tc + 3.7;
    this.shots.push({ a: marks.length && pitch ? this.tRelease - 1.25 : 0, b: this.tEnd, rate: 1, replay: false });
    if (pitch && pa.result !== 'uBB') this.shots.push({ a: this.tRelease - 0.35, b: tc - 0.1, rate: 0.4, replay: true }, { a: tc - 0.1, b: tc + 0.16, rate: 0.12, replay: true }, { a: tc + 0.16, b: tc + 0.7, rate: 0.35, replay: true });
  }

  ballPos(t: number, o = V()) {
    const p = this.pitch, tc = this.tContact; if (!p) return this.pitcher.bonePos('LeftHand', o);
    if (t < this.tRelease) return this.pitcher.bonePos('RightHandMiddle3', o);
    if (this.deed === 'foul' || this.deed === 'hurt') {
      if (t < tc) return p.pos(t, o); const u = t - tc; o.copy(p.end).addScaledVector(this.away, u); o.y -= 4.905 * u * u;
      if (this.deed === 'hurt') { const fall = (this.away.y + Math.sqrt(this.away.y ** 2 + 19.62 * (p.end.y - BALL_R))) / 9.81; if (u > fall) o.copy(p.end).addScaledVector(this.away, fall + 0.5 * (1 - Math.exp(-(u - fall) * 2))).setY(BALL_R); }
      return o;
    }
    const got = tc + p.beyond(1.28); if (t < got) return p.pos(t, o); // then it is in the mitt
    this.catcher.bonePos('LeftHand', o); const f = this.catcher.bonePos('LeftHandMiddle1', this.mitt); o.lerp(f, 1.6).add(V(0, 0.03, -0.035)); const k = (t - got) / 0.07; return k < 1 ? o.lerp(p.pos(t, V()), 1 - k) : o;
  }

  update(t: number, camera: THREE.Camera) {
    this.now = t; this.enter(); const tc = this.tContact, b = this.batter, U = this.ump, pc = camera as THREE.PerspectiveCamera, k0 = this.pitch ? t : 0;
    this.pitching(k0);
    this.players.slice(2, 9).forEach((p, i) => { const [, x, z] = SPOTS[i + 2]; this.readyPose(p, V(x, 0, z), Math.atan2(-x, -z), p.loop('field_idle', t * (0.8 + i * 0.05) + i * 0.7)); });
    if (!this.catchRun || t < this.catchRun.start) this.crouch(t, this.catchRun?.start ?? (this.last && this.pa.result !== 'SO' ? tc + 1.7 : 1e3), !!this.catchRun);
    else if (t < this.catchRun.end) this.runPose(this.catcher, this.catchRun, t, ['field_idle', 1], 0.35, Math.PI); else this.stopPose(this.catcher, this.catchRun, t, 'victory', 1);
    // umpire: rings up a strikeout
    const ur = this.umpRun, out = this.last && this.pa.result === 'SO', f = 1 + (Math.sin(t * 0.9) + 1) * 6, call = THREE.MathUtils.clamp(13 + (t - tc - 0.3) * 60, 13, 157);
    if (ur && t >= ur.start) { if (t < ur.end) this.runPose(U, ur, t, ['victory', 1], 0.35, Math.PI); else this.stopPose(U, ur, t, 'victory', 1); }
    else { U.unpin(); U.root.position.set(b.mirror ? 0.42 : -0.42, 0, 2.5); U.root.rotation.y = Math.PI; U.pose('umpire', out && t > tc + 0.3 ? call : f, 'victory', 1, this.last && !out ? ss(tc + 0.8, tc + 1.5, t) : 0); }

    this.bat(t);
    for (const m of this.movers) {
      if (m.p === b) continue; const { p, run, leg } = m;
      if (!run || t < run.start) this.waiting(m, t, this.last ? tc + 1 : 1e3); else if (t < run.end) this.runPose(p, run, t, ['field_idle', p.loop('field_idle', t + leg.from)], 0.35, this.waitingYaw(m)); else this.settle(m, t);
    }
    // ball, marks
    this.ballPos(t, this.ballMesh.position); this.ballMesh.visible = !!this.pitch && t > 0.4 && t < tc + (this.deed === 'foul' ? 1.1 : this.deed === 'hurt' ? 9 : 1.5); this.sizeBall(pc);
    if (this.pitchTrail) this.reveal(this.pitchTrail, (t - this.tRelease) / (tc - this.tRelease)); if (this.pitchTrail && t > tc + 0.85) this.pitchTrail.visible = false; if (this.dot) this.dot.visible = t > tc - 0.03;
    this.zone.visible = !!this.pitch && t > 0.9 && t < tc + (this.last ? 0.85 : 9);
    if (this.loose) { const L = this.loose, k = THREE.MathUtils.clamp((t - this.tGo) / 0.45, 0, 1); L.visible = t >= this.tGo; L.position.set(this.looseFrom.x + 0.25 * k, Math.max(0.035, this.looseFrom.y * (1 - k * k)), this.looseFrom.z + 0.45 * k); L.rotation.set(0.3 + k * 1.27, 0.5 + k * 1.1, 0.4 * (1 - k)); }
    this.heads(t); this.tags(pc);
  }

  private waitingYaw(m: { from: THREE.Vector3; leg: Leg }) { const to = BASES[(m.leg.from + 1) % 4]; return Math.atan2(to.x - m.from.x, to.z - m.from.z) - Math.PI / 2; }

  private bat(t: number) {
    const b = this.batter, tc = this.tContact, idle = b.loop('bat_idle', t), run = this.movers.find((m) => m.p === b)?.run; b.show('BatMesh', t < this.tGo);
    if (run && t >= run.start) { if (t < run.end) this.runPose(b, run, t, ['victory', 1], 0.45, Math.PI); else this.settle(this.movers.find((m) => m.p === b)!, t); return; }
    b.unpin(); b.root.rotation.y = Math.PI; b.root.position.copy(this.stance);
    if (this.swing) {
      const { clip, lean, dip, home } = this.swing, cf = SWINGS[clip][0], sf = 1 + (t - this.tSwing) * 60, w = ss(cf - 21, cf - 3, sf) * (1 - ss(cf + 7, cf + 27, sf));
      b.root.position.lerp(home, ss(cf - 34, cf - 4, sf) * (1 - ss(cf + 25, cf + 80, sf))); b.pose(clip, THREE.MathUtils.clamp(sf, 1, clip === 'hit_single' ? 96 : 330), 'bat_idle', idle, 1 - ss(this.tSwing - 0.05, this.tSwing + 0.2, t)); b.lean(lean * w, dip * w); return;
    }
    if (!this.pitch) { b.pose('bat_idle', idle); if (this.tGo < 1e8) this.easeOff(t); return; }
    // takes a short stride as the ball comes, then settles back
    const k = ss(tc - 0.7, tc - 0.12, t) * (1 - ss(tc + 0.25, tc + 0.95, t)); b.pose('hit_single', 1 + 36 * k, 'bat_idle', idle, 1 - k);
    if (this.deed === 'hurt') { const h = ss(tc - 0.12, tc + 0.05, t) * (1 - ss(tc + 0.35, tc + 1, t)); b.lean(-0.3 * h * this.back, -0.05 * h); }
    if (this.tGo < 1e8) this.easeOff(t);
  }
  /** Sign that tips him away from the plate. */
  private back = 1;
  /** Straighten up just before trotting to first, so the run starts from a standing pose. */
  private easeOff(t: number) { const k = ss(this.tGo - 0.35, this.tGo, t); if (k > 0) { this.batter.blendTo('victory', 1, k); this.batter.pinHips(k); } }

  private heads(t: number) {
    const tc = this.tContact, bp = this.ballPos(t, V()), out = this.last && this.pa.result === 'SO', b = this.batter;
    this.pitcher.look(t < tc ? V(0, 1.1, 0) : bp, t < this.tRelease ? 0.9 : ss(this.tRelease + 0.25, this.tRelease + 0.6, t) * 0.9);
    if (t < tc + 0.1 || this.deed === 'foul' || this.deed === 'hurt') { if (t < this.tGo) b.look(t < tc + 0.7 ? bp : V(0, 1.3, -8), 0.9); } else if (out) b.look(V(b.root.position.x * 0.4, 0.3, -2.2), 0.8 * ss(tc + 0.9, tc + 1.5, t)); else if (t < this.tGo) b.look(V(10, 1.4, -10), 0.9 * ss(tc + 0.2, tc + 0.6, t));
    this.catcher.look(t < tc + 0.7 ? bp : V(0, 1.6, -18), 0.9); this.ump.look(t < tc + 0.5 ? bp : V(0, 1.3, -6), 0.85);
    this.players.slice(2, 9).forEach((p) => p.look(t < tc ? V(0, 1, 0) : bp, 0.85));
    for (const { p, run } of this.movers) { if (p === b && (!run || t < run.start)) continue; if (run && t > run.start && t < run.end) { const h = run.heading(t), at = p.root.position; p.look(V(at.x + Math.sin(h) * 12, 1.35, at.z + Math.cos(h) * 12), 0.85); } else p.look(V(0, 1.2, -4), 0.85); }
  }

  view(t: number, replay: boolean): View {
    if (replay) return 'side'; if (!this.last || t < this.tContact + 0.85) return 'tv';
    if (this.movers.some((m) => m.p === this.batter)) return t < this.tGo + 0.5 ? 'plate' : this.scores.length ? 'home' : 'base'; return 'plate';
  }
  get told() { return this.last ? this.tContact + 1 : 1e9; }
  noise(t: number) { const tc = this.tContact; return this.last ? 0.8 * ss(tc + 0.1, tc + 0.7, t) * (1 - ss(tc + 2.6, tc + 3.8, t)) : 0; }
}
