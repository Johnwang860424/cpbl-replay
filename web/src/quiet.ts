import * as THREE from 'three';
import { BASES, facingOf, FIRST, PITCHER, PLATE_Z, SECOND, SHORT, SPOTS, spotOf, STRIKE, THIRD } from './diamond.ts';
import { codeOf, coverSpot, legsAt, legsOf, walkOff, type Ev, type Game, type Leg, type PA } from './plan.ts';
import { reveal, sizeBall } from './ball';
import { BALL_R, Pitch, TAKEN } from './flight';
import { readyPose, runAndStand, runPose, stopPose } from './footwork';
import { ss, V } from './maths';
import { pitching } from './pitcher';
import { PITCH } from './pitchtypes';
import { SIDES, type Player } from './player';
import { basePath, leadOff, Run } from './run.ts';
import type { Mark } from './strikezone';
import { Stage, type Squad, type Teams, type View } from './stage';

/** How the batter meets the pitch: watches it, misses, nicks it, fouls it off, is hit by it, or never sees one (intentional walk). */
type Deed = 'take' | 'miss' | 'tip' | 'foul' | 'hurt' | 'pass' | 'watch';
const deedOf = (ev: Ev, pa: PA, last: boolean): Deed => {
  if (ev.t === 'BASE') return 'watch'; // something happened on the bases, no pitch
  if (last && pa.result === 'IBB') return 'pass';
  if (last && pa.result === 'HBP') return 'hurt';
  const bat = codeOf(ev)?.bat; return !bat || bat === 'fair' ? 'take' : bat; // one put in play is shown by Play
};
/** His strike signal: the frame of his clip with the arm out to the side, on its way up to ring up a strikeout, and, in seconds after `tContact`, when the arm starts, is out, comes back and is down, and when the scene may end. */
const SIGNAL = { frame: 50, from: 0.2, out: 0.65, back: 0.85, down: 1.35, end: 1.4 };
const rand = (n: number) => { const s = Math.sin(n * 91.7 + 13.1) * 43758.5453; return s - Math.floor(s); };

/** A pitch that is not put in play: either one on the way, or the one that ends the plate appearance. */
export class Quiet extends Stage {
  readonly ball = undefined; readonly pitch: Pitch | null; readonly deed: Deed;
  private away = V(); private tGo = 1e9; private tDrop = 1e9;
  /** Whether the umpire signals a strike on this pitch. */
  private readonly signals: boolean;
  /** Runners who move on their own account: steals, pick-offs, wild pitches. */
  private ran: { leg: Leg; run: Run }[] = []; private cover: { p: Player; run: Run; base: number }[] = [];

  constructor(squad: Squad, game: Game, pa: PA, teams: Teams, ev: Ev, marks: Mark[], hq: boolean, readonly last: boolean) {
    super(squad, game, pa, teams, ev, marks, hq);
    const side = pa.bh === 'L' ? 1 : -1, deed = (this.deed = deedOf(ev, pa, last)), b = this.batter; this.linger = 9; this.walkoff = last && walkOff(pa); this.active = [];
    // --- the pitch
    const body = V(Math.max(0.62, Math.abs((ev.x ?? 0) * STRIKE.unit)) * side, THREE.MathUtils.clamp(STRIKE.middle + (ev.y ?? 40) * STRIKE.unit, 0.5, 1.4), this.batting.stance.z + 0.04);
    const pitch = (this.pitch = deed === 'pass' || deed === 'watch' ? null : new Pitch(ev, this.p0, this.tRelease, this.southpaw, deed === 'hurt' ? body : undefined));
    // --- the swing: over a low one that he misses, under a high one. A foul ball gets the swing that keeps his feet where they are
    if (deed === 'miss' || deed === 'tip') this.batting.take(this.batting.fit(codeOf(ev)?.bunt ? 'bunt' : 'swing_miss', pitch!, deed === 'tip' ? 0 : pitch!.end.y < 0.75 ? 0.2 : -0.2));
    else if (deed === 'foul') this.batting.take(this.batting.fit(codeOf(ev)?.bunt ? 'bunt' : 'hit_double', pitch!));
    this.tContact = this.swung?.time ?? pitch?.arrive ?? (deed === 'watch' ? 0.8 : 1.2); const tc = this.tContact, color = PITCH[ev.type ?? '']?.[1] ?? '#ffffff'; this.receiving.mitt.set(-0.05, 0.75, PLATE_Z + TAKEN);
    if (pitch) {
      if (deed !== 'hurt') pitch.pos(pitch.arrive + pitch.beyond(TAKEN), this.receiving.mitt);
      this.pitchTrail = this.trail(24, 0.017, (u) => pitch.pos(this.tRelease + u * pitch.time, V()), color, 0.75); this.dot = this.zone.mark({ n: marks.length + 1, at: pitch.end, color }, 1);
    }
    this.receiving.expects(this.tRelease, tc, tc + (deed === 'hurt' ? 0 : deed === 'foul' ? 0.15 : 0.5));
    if (deed === 'foul') { const k = rand(pa.i * 31 + marks.length), s = -side; this.away.copy(k < 0.5 ? V(s * (3 + 9 * k), 11 + 8 * k, 17) : V(s * (17 + 8 * k), 5 + 16 * (k - 0.5), -12 + 10 * (k - 0.5))); }
    if (deed === 'hurt') this.away.set(-0.9 * side, 1.1, -0.9);

    // --- runners: a lead while the count goes on, a trot to first (and on, if forced) after ball four
    const JOG = 4.8, legs = last ? legsOf(pa) : legsAt(ev), mine = legs.find((l) => l.from === 0), walks = last && !!mine; if (walks) { this.tGo = tc + (deed === 'hurt' ? 1.25 : 0.95); this.tDrop = this.tGo - 0.45; }
    legs.filter((l) => l.from).forEach((leg) => {
      const p = this.runner(leg), from = leadOff(leg.from); let run: Run | null = null;
      const off = leg.how && leg.how !== 'ADVANCE' ? (pitch ? this.tRelease - 0.25 : 0.7) : pitch ? tc + 0.35 : 0.9; // a thief goes with the pitcher, the others once they see a chance
      if (leg.to > leg.from) {
        const path = basePath([from], leg.from, leg.to, leg.out ? 1.6 : 0, this.walkoff ? undefined : [V(0.75, 0, 1.2), V(0.5, 0, 4)]), free = !walks || (!!leg.how && leg.how !== 'ADVANCE');
        run = free ? new Run(path.curve, off, 8.1, 5, path.brake, path.touch) : new Run(path.curve, this.tGo + 0.25, JOG, 3, path.brake, path.touch);
      } else if (leg.out) { const bag = BASES[leg.from]; run = new Run(new THREE.CatmullRomCurve3([from, from.clone().lerp(bag, 0.45), from.clone().lerp(bag, 0.85)]), off + 0.2, 4.5, 6, 1); } // picked off, diving back
      if (run && !(walks && (leg.how ?? 'ADVANCE') === 'ADVANCE')) this.ran.push({ leg, run });
      this.movers.push({ p, leg, from, run });
    });
    for (const { leg } of this.ran) { // somebody has to be at the base he is going for
      const base = leg.to % 4; if (!base || this.cover.some((c) => c.base === base)) continue; const who = base === 1 ? FIRST : base === 3 ? THIRD : pa.bh === 'L' ? SHORT : SECOND, p = this.players[who], a = spotOf(who), to = coverSpot(base, base === 2 ? Math.sign(a.x) : 0);
      this.cover.push({ p, base, run: new Run(new THREE.CatmullRomCurve3([a, a.clone().lerp(to, 0.5).add(V(base === 1 ? -2.4 : 0, 0, 0)), to]), this.ran[0].run.start + 0.15, 6.2, 5, 1.2) });
    }
    if (walks) {
      const from = this.batting.stance.clone(), path = basePath([from, from.clone().add(V(0.5, 0, -1.2)), from.clone().add(V(2.4, 0, -3.4)), from.clone().lerp(BASES[1], 0.5)], 0, 1);
      this.movers.push({ p: b, leg: mine!, from, run: new Run(path.curve, this.tGo, JOG, 3, path.brake, path.touch) });
      this.letGo(this.tDrop, V(0.2, 0, 0.35), (t) => this.bat(t - 1e-3));
    }
    this.scores = this.movers.filter((m) => m.leg.to === 4 && m.run).map((m) => m.run!.when(BASES[0]));
    if (this.scores.length) { this.receiving.clear(tc + 1.1); this.umpiring.clear(tc + (last ? 1.5 : 0.3)); }
    if (this.walkoff && this.scores.length) this.celebrate(this.scores[0]);
    this.signals = !!pitch && !!codeOf(ev)?.signal && !(last && pa.result) && !this.scores.length; // with a man coming home he gets out of the way instead
    // --- shots
    const over = this.ran.length ? Math.max(...this.ran.map((x) => (x.leg.to === 4 ? x.run.when(BASES[0]) + 1.4 : x.run.end + 0.7))) : 0;
    if (!last) { this.tEnd = Math.max(tc + (this.signals ? SIGNAL.end : 0.45), over); this.shots.push({ a: pitch ? this.tRelease - 0.32 : 0, b: this.tEnd, rate: 1, replay: false }); return; }
    this.tEnd = walks ? Math.max(...this.movers.filter((m) => m.run).map((m) => m.run!.when(BASES[m.leg.to % 4]) + 0.5), (this.scores[0] ?? 0) + (this.walkoff ? 4 : 1.6)) : Math.max(pa.result ? tc + 3.7 : this.signals ? tc + SIGNAL.end : 0, over + 0.6);
    this.shots.push({ a: marks.length && pitch ? this.tRelease - 1.25 : 0, b: this.tEnd, rate: 1, replay: false });
    if (pitch && pa.result && pa.result !== 'uBB') this.shots.push({ a: this.tRelease - 0.35, b: tc - 0.1, rate: 0.4, replay: true }, { a: tc - 0.1, b: tc + 0.16, rate: 0.12, replay: true }, { a: tc + 0.16, b: tc + 0.7, rate: 0.35, replay: true });
  }

  ballPos(t: number, o = V()) {
    const p = this.pitch, tc = this.tContact; if (!p) return this.pitcher.pocket(o);
    if (t < this.tRelease) return this.pitcher.bonePos('RightHandMiddle3', o);
    if (this.deed === 'foul' || this.deed === 'hurt') {
      if (t < tc) return p.pos(t, o); const u = t - tc; o.copy(this.swung?.at ?? p.end).addScaledVector(this.away, u); o.y -= 4.905 * u * u;
      if (this.deed === 'hurt') { const fall = (this.away.y + Math.sqrt(this.away.y ** 2 + 19.62 * (p.end.y - BALL_R))) / 9.81; if (u > fall) o.copy(p.end).addScaledVector(this.away, fall + 0.5 * (1 - Math.exp(-(u - fall) * 2))).setY(BALL_R); }
      return o;
    }
    const got = p.arrive + p.beyond(TAKEN); if (t < got) return p.pos(t, o); // then it is in the mitt
    this.catcher.pocket(o); const k = (t - got) / 0.07; return k < 1 ? o.lerp(p.pos(got, V()), 1 - k) : o;
  }

  update(t: number, camera: THREE.Camera) {
    this.begin(t); const tc = this.tContact, b = this.batter, pc = camera as THREE.PerspectiveCamera, k0 = this.pitch ? t : 0;
    pitching(this.pitcher, k0);
    this.others.forEach((p, i) => {
      const [, x, z] = SPOTS[FIRST + i], faces = facingOf(FIRST + i), c = this.cover.find((q) => q.p === p), idle = p.loop('field_idle', t + i); if (c) { if (t >= c.run.end) this.feet.rest(p, c.run.end, t, c.run.heading(1e3), c.run.heading(1e3), (q) => stopPose(p, c.run, q, 'field_idle', p.loop('field_idle', q + i))); else if (t >= c.run.start) runAndStand(p, c.run, t, ['field_idle', idle], 'field_idle', idle, faces); else readyPose(p, V(x, 0, z), faces, idle, t, c.run.start); return; }
      readyPose(p, V(x, 0, z), faces, p.loop('field_idle', t * (0.8 + i * 0.05) + i * 0.7), t); });
    this.catching(t, this.last && this.pa.result !== 'SO' ? tc + 1.7 : 1e3);
    // umpire: signals a strike, rings up a strikeout
    const out = this.last && this.pa.result === 'SO', arm = this.signals ? ss(tc + SIGNAL.from, tc + SIGNAL.out, t) * (1 - ss(tc + SIGNAL.back, tc + SIGNAL.down, t)) : 0, f = THREE.MathUtils.lerp(1 + (Math.sin(t * 0.9) + 1) * 6, SIGNAL.frame, arm), rises = tc + (this.signals ? SIGNAL.down : 0.8), call = THREE.MathUtils.clamp(13 + (t - tc - 0.3) * 60, 13, 157);
    this.umpiring.pose(t, out && t > tc + 0.3 ? call : f, this.last && !out ? ss(rises, rises + 0.7, t) : 0, this.last && !out ? undefined : ['umpire', out ? call : f]);

    this.bat(t);
    for (const m of this.movers) {
      if (m.p === b) continue; const { p, run, leg } = m;
      if (!run || t < run.start) this.waiting(m, t, this.last ? tc + 1 : 1e3); else if (t < run.end) runPose(p, run, t, ['field_idle', p.loop('field_idle', t + leg.from)], 0.35, this.sideOn(m)); else this.settle(m, t);
    }
    this.cheering(t);
    // ball, marks
    this.footing(); this.ballPos(t, this.ballMesh.position); this.ballMesh.visible = !!this.pitch && t > 0.4 && t < tc + (this.deed === 'foul' ? 1.1 : this.deed === 'hurt' ? 9 : 1.5); sizeBall(this.ballMesh, pc);
    if (this.pitchTrail) reveal(this.pitchTrail, (t - this.tRelease) / (tc - this.tRelease)); if (this.pitchTrail && t > tc + 0.85) this.pitchTrail.visible = false; if (this.dot) this.dot.visible = t > tc - 0.03;
    this.zone.group.visible = !!this.pitch && t > 0.9 && t < tc + (this.last || this.ran.length ? 0.85 : 9);
    this.fallingBat(t);
    this.heads(t); this.tags(pc);
  }

  /** The catcher's name would cover the umpire's arm: it goes as the arm starts, and is back with the next pitch. */
  protected tags(pc: THREE.PerspectiveCamera) { super.tags(pc); if (this.signals && this.now > this.tContact + SIGNAL.from) this.catcher.tag.visible = false; }

  private bat(t: number) {
    const b = this.batter, tc = this.tContact, idle = b.loop('bat_idle', t), run = this.movers.find((m) => m.p === b)?.run; b.show('BatMesh', t < this.tDrop);
    if (run && t >= run.start) { if (t < run.end) runPose(b, run, t, ['victory', 1], 0.45, Math.PI); else this.settle(this.movers.find((m) => m.p === b)!, t); return; }
    const aside = () => { if (this.scores.length && !run && !b.mirror) b.root.position.lerp(V(-2.6, 0, 0), ss(tc + 0.45, tc + 1.5, t)); }; // out of the way of a man coming home
    if (this.swung) { const { clip } = this.swung; this.batting.pose(t, clip === 'swing_miss' ? 330 : clip === 'bunt' ? 96 : 118, true); aside(); return; }
    b.unpin(); b.root.rotation.y = Math.PI; b.root.position.copy(this.batting.stance); aside();
    if (!this.pitch) { b.pose('bat_idle', idle); if (this.tGo < 1e8) this.easeOff(t); return; }
    // takes a short stride as the ball comes, then settles back; any longer, and his hands and bat come up to the helmet of a man looking down at a low pitch
    const k = ss(tc - 0.7, tc - 0.12, t) * (1 - ss(tc + 0.25, tc + 0.95, t)); b.pose('hit_single', 1 + 12 * k, 'bat_idle', idle, 1 - k);
    if (this.deed === 'hurt') { const h = ss(tc - 0.12, tc + 0.05, t) * (1 - ss(tc + 0.35, tc + 1, t)); b.lean(-0.42 * h, -0.07 * h); /* away from the plate */ }
    if (this.tGo < 1e8) this.easeOff(t); else if (this.last && this.pa.result === 'SO') { const feet = SIDES.map((s) => b.bonePos(s + 'Foot')); b.blendTo('bunt', 60, ss(tc + 0.8, tc + 1.4, t)); b.blendTo('swing_miss', Math.min(320, 205 + Math.max(0, t - tc - 1) * 30), ss(tc + 1.3, tc + 2.1, t)); if (t > tc + 0.8) SIDES.forEach((s, i) => b.place(s, feet[i], 0, ss(tc + 0.8, tc + 1.2, t))); } // called out: the bat comes down, in front of him, or it would go through his helmet
  }
  /** Straighten up just before trotting to first, so the run starts from a standing pose. */
  private easeOff(t: number) { const k = ss(this.tDrop, this.tGo, t); if (k > 0) { this.batter.blendTo('victory', 1, k); this.batter.pinHips(k); } }

  private heads(t: number) {
    const tc = this.tContact, bp = this.ballPos(t, V()), out = this.last && this.pa.result === 'SO', b = this.batter;
    this.pitcher.look(t < tc ? V(0, 1.1, 0) : bp, t < this.tRelease ? 0.9 : ss(this.tRelease + 0.25, this.tRelease + 0.6, t) * 0.9);
    const after = this.deed === 'foul' || this.deed === 'hurt'; // he goes on looking where the ball went
    if (t < this.tGo) b.look(t < tc + 0.7 ? bp : V(0, 1.3, -8), (this.swung || this.deed === 'hurt' ? 0.9 : 0.8) * (after ? 1 : 1 - ss(tc + 0.08, tc + 0.2, t)), this.deed === 'hurt' ? 0 : this.batting.leaning(t, tc) * (this.swung ? 1 : 0.65) /* he bends less for one he lets go */);
    if (!after) { if (out) b.look(V(b.root.position.x * 0.4, 0.3, -2.2), 0.8 * ss(tc + 0.9, tc + 1.5, t)); else if (t < this.tGo) b.look(V(10, 1.4, -10), 0.9 * ss(tc + 0.2, tc + 0.6, t)); }
    { /* never at a point inside his own mitt */ const c = bp.clone(); c.z = Math.min(c.z, 0.3); this.receiving.watch(c.lerp(spotOf(PITCHER).setY(1.6), ss(tc + 0.55, tc + 1.2, t) /* not at once, or his head would snap round */), t); }
    this.ump.look(this.signals ? bp.clone().lerp(V(0, 1.3, -6), ss(tc + SIGNAL.from, tc + SIGNAL.out, t)) : t < tc + 0.5 ? bp : V(0, 1.3, -6), 0.85); // his eyes come up with his arm
    this.others.forEach((p) => p.look(t < tc ? V(0, 1, 0) : bp, 0.85));
    for (const m of this.movers) if (m.p !== b || (m.run && t >= m.run.start)) this.eyes(m, t, V(0, 1.2, -4));
  }

  view(t: number, replay: boolean): View {
    if (!replay && this.ran.length && t > this.tContact + (this.last && this.pa.result ? 1.5 : 0.3)) return this.star(t).to === 4 ? 'home' : 'base';
    if (replay) return 'side'; if (!this.last || t < this.tContact + 0.85) return 'tv';
    if (this.movers.some((m) => m.p === this.batter)) return t < this.tGo + 0.5 ? 'plate' : this.scores.length ? 'home' : 'base'; return 'plate';
  }
  star(t: number) { const s = super.star(t); if (s.p !== this.batter || !this.ran.length || this.movers.some((m) => m.p === s.p)) return s; const l = this.ran.reduce((a, b) => (b.run.end > a.run.end ? b : a)).leg, m = this.movers.find((q) => q.leg === l)!; return { p: m.p, to: l.to }; } // stay with him, not the batter
  private get landed() { return this.ran.length ? Math.max(...this.ran.map((x) => x.leg.to === 4 ? x.run.when(BASES[0]) : x.run.end - 0.5)) : 0; }
  get told() { return this.last ? Math.max(this.pa.result ? this.tContact + 1 : 0, this.landed, (this.scores[0] ?? 0) - 0.2) : this.ran.length ? this.landed : 1e9; }
  get still() { return this.last && this.pa.result ? Math.max(this.tContact + 1.5, this.told) : this.told; }
  get known() { return Math.min(this.told, this.tContact + 0.3); }
  get outAt() { return Math.max(this.last && this.pa.result === 'SO' ? this.tContact + 0.3 : 0, ...this.ran.filter((x) => x.leg.out).map((x) => x.run.end - 0.5)) || 1e9; }
  noise(t: number) { const tc = this.tContact, l = this.landed; if (l) return 0.7 * ss(tc, l, t) * (1 - ss(l + 0.8, l + 2, t)); return this.last ? 0.8 * ss(tc + 0.1, tc + 0.7, t) * (1 - ss(tc + 2.6, tc + 3.8, t)) : 0; }
}
