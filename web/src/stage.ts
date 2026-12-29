import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { ballMesh, sizeBall, trail } from './ball';
import { Catcher } from './catcher';
import { BASES, CATCHER, facingOf, FIRST, MOUND_H, moundHeight, PITCHER, SPOTS } from './diamond.ts';
import { DroppedBat } from './droppedbat';
import type { Pitch } from './flight';
import { ahead, easing, Footwork, readyPose, runPose, stopPose } from './footwork';
import { batsLeft, throwsLeft } from './hands';
import { pickDistinct } from './looks';
import { ss, V, wrap } from './maths';
import { NameTags } from './nametags';
import { Party } from './party';
import { RELEASE, releaseSpot } from './pitcher';
import { colorOf } from './pitchtypes';
import type { BallPlan, Ev, Game, Leg, PA } from './plan.ts';
import { NECK, Player, type Kit, type Team } from './player';
import { Run } from './run.ts';
import { StrikeZone, type Mark } from './strikezone';
import { Batting } from './swing';
import { Umpire } from './umpire';

export interface Teams { bat: Team; field: Team; crew: Team }
/** What the director should show. */
export type View = 'tv' | 'fly' | 'field' | 'home' | 'base' | 'plate' | 'side';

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

/** Everything the scenes of a plate appearance have in common: the nine, the batter, the zone, the ball. */
export abstract class Stage {
  group = new THREE.Group(); players: Player[] = []; movers: Mover[] = [];
  readonly tRelease = RELEASE; tContact = 0; tEnd = 0;
  /** When each man who comes home gets there, in order: on a pitch nobody hits (`Quiet`) also one who is put out at the plate. */
  scores: number[] = [];
  shots: Shot[] = []; walkoff = false; protected southpaw: boolean;
  /** How long the camera stays with a runner after he scores. */
  protected linger = 0.9;
  pitcher: Player; catcher: Player; batter: Player; ump: Player;
  /** Fielders who go to a base somebody may be going for: the scripts in tools/ read it as well. */
  protected cover: { p: Player; run: Run; base: number }[] = [];
  /** Fielders whose names are worth showing. */
  protected active: Player[] = [];
  protected ballMesh: THREE.Mesh; protected zone: StrikeZone; protected dot: THREE.Mesh | null = null; protected pitchTrail: THREE.Mesh | null = null;
  protected p0 = V(); protected now = 0; protected bn: Record<string, string>;
  /** The catcher and the umpire at work, the party after a walk-off, and the name tags; then what of them the scripts in tools/ read here. */
  protected receiving: Catcher; protected umpiring: Umpire; protected party: Party | null = null; private names = new NameTags(this.players);
  protected get mittAt() { return this.receiving.mitt; } protected get catchRun() { return this.receiving.run; } protected get umpRun() { return this.umpiring.run; } get mates() { return this.party?.mates ?? []; }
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
    this.batter = this.add(squad.get(teams.bat, pa.batter, '打者', 'bat', this.bn[pa.batter] ?? '', pa.bh === 'L')); this.batting = new Batting(this.batter, pa); this.receiving = new Catcher(this.catcher, this.feet);
    this.ump = this.add(squad.get(teams.crew, '', '', 'ump', '')); this.umpiring = new Umpire(this.ump, this.feet, this.batter.mirror);
    releaseSpot(this.pitcher, this.p0);

    this.ballMesh = ballMesh(); this.group.add(this.ballMesh);
    this.zone = new StrikeZone(marks); this.group.add(this.zone.group);
  }
  protected trail(...of: Parameters<typeof trail>) { const m = trail(...of); this.group.add(m); return m; }
  /** The way the pitch takes, and mark number `n` where it crosses the zone. */
  protected drawPitch(pitch: Pitch, n: number) { const color = colorOf(this.pitchEv.type); this.pitchTrail = this.trail(24, 0.017, (u) => pitch.pos(this.tRelease + u * pitch.time, V()), color, 0.75); this.dot = this.zone.mark({ n, at: pitch.end, color }, 1); }

  /** Bring this scene's cast on, sending off whoever else was there. */
  protected enter() { if (this.squad.on === this) return; this.squad.hideAll(); this.squad.on = this; for (const p of this.players) p.root.visible = true; }

  /** To be called first of all at every moment. */
  protected begin(t: number) { this.now = t; this.enter(); this.receiving.begin(); }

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
  /** Puts everybody and everything where they are at a moment. What depends on the camera waits for `late`. */
  abstract update(t: number): void;
  /** Once the camera has moved: name tags and the ball get the size they need to be seen from there. */
  late(camera: THREE.PerspectiveCamera) { sizeBall(this.ballMesh, camera); this.tags(camera); }
  abstract ballPos(t: number, o?: THREE.Vector3): THREE.Vector3;
  abstract view(t: number, replay: boolean): View;
  /** When to put up the caption, and how loud the crowd is (0-1) without counting the stakes. */
  abstract get told(): number;
  /** When the last out of the scene can be seen. */
  abstract get outAt(): number;
  abstract noise(t: number): number;

  /** The catcher in his crouch; the scripts in tools/ listen in here for when he gets up. */
  protected crouch(t: number, rise: number, still: boolean) { this.receiving.crouch(t, rise, still); }
  /** The catcher in his crouch, up from it at `rise`, or when he sets off if he has to clear the way, and then out of it, where he turns to `faces`, or stays as he came. */
  protected catching(t: number, rise: number, faces?: number) { const r = this.catchRun; if (!r || t < r.start) this.crouch(t, r?.start ?? rise, !!r); else this.receiving.leave(t, faces); }

  /** The fielders other than pitcher and catcher, from first base on. */
  protected get others() { return this.players.slice(FIRST, SPOTS.length); }
  /** The `i`th of `others`, from the moment he sets off to cover a base: he runs there, and turns to `faces` on his feet, or stays as he came. */
  protected covering(p: Player, i: number, run: Run, t: number, faces?: number) {
    const idle = (q: number) => p.loop('field_idle', q + i); if (t < run.end) return runPose(p, run, t, ['field_idle', idle(t)], 0.35, facingOf(FIRST + i));
    const h = run.heading(1e3); this.feet.rest(p, run.end, t, h, faces ?? h, (q) => stopPose(p, run, q, 'field_idle', idle(q)));
  }

  /** A walk-off, once everybody else is on his way: the team-mates who come out to meet the first man home. `last` is when the last run is in. */
  protected celebrate(last: number) {
    const hero = this.movers.find((m) => m.leg.to === 4 && !m.leg.out)!, taken = new Set(this.movers.map((m) => m.p.name)), { bn } = this;
    const team = pickDistinct(Object.keys(bn).filter((n) => !taken.has(n)), this.hq ? 5 : 2, [hero.p.name]).map((n) => { const p = this.add(this.squad.get(this.teams.bat, n, '', 'mate', bn[n])); p.tagged = false; return p; });
    this.party = new Party({ p: hero.p, run: hero.run! }, team, this.tContact, last);
  }
  protected cheering(t: number) { this.party?.pose(t); }
  /** Bases taken at time t, as a mask: each runner holds the last one he has touched. */
  bases(t: number) {
    return this.movers.reduce((m, { run, leg }) => { let b = leg.from; if (leg.out && t > this.outAt) return m; if (run && !leg.out) for (let k = b + 1; k <= leg.to; k++) if (t > (k === leg.to && k < 4 ? Math.min(run.when(BASES[k]), run.end - 0.6) : run.when(BASES[k % 4]))) b = k; return b > 0 && b < 4 ? m | (1 << (b - 1)) : m; }, 0);
  }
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
    else { const k = m.leg.from ? ss(run.start, run.start + 1, t) : 1; this.track(m, see, 0.85 * (1 - k)); ahead(p, run, t, w * k * easing(run, t)); }
  }
  /** The eyes of somebody on a lead, or just off it, on `see` (the ball, from the pitcher's hand on, when it is put in play, otherwise a point near home): over the shoulder it went past him on, however far round it gets, and straight ahead, as high as his neck lets him, at one that goes right over his head, or his head would snap from side to side. */
  private track(m: Mover, see: THREE.Vector3, w: number) {
    const { p } = m, o = p.bonePos('Head', V()), way = (to: THREE.Vector3, from = o) => Math.atan2(to.x - from.x, to.z - from.z), home = way(BASES[0]), stood = this.sideOn(m), yaw = p.root.rotation.y, far = Math.hypot(see.x - o.x, see.z - o.z);
    // once hit, the ball goes out from home in a nearly straight line, so seen from where he led off it stays within half a turn of home: that tells which way round, wherever he is now. Only one that moves about right behind him, off the wall or in a glove, or that passes between him and where he led off, could change sides
    const past = wrap(way(see, m.from) - way(BASES[0], m.from)), round = (wrap(home - stood) + past + wrap(way(see) - home - past) + wrap(stood - yaw)) * Math.min(1, Math.cos(Math.atan2(see.y - o.y, far)) / Math.cos(NECK.up)); // less of it the nearer it is to right above him or at his feet, once it is steeper than he can look up
    const a = yaw + THREE.MathUtils.clamp(round, -NECK.round - 0.6, NECK.round + 0.6) /* past what his neck can do, however his chest sways */, d = Math.max(far, 1); p.look(V(o.x + Math.sin(a) * d, see.y, o.z + Math.cos(a) * d), w);
  }

  /** Stand everybody at the height of the ground under him. To be done before the ball is put in anyone's glove. */
  protected footing() { const run = new Set(this.movers.map((m) => m.p)); for (const p of this.players) p.root.position.y = run.has(p) || p === this.pitcher ? moundHeight(p.root.position.x, p.root.position.z) : 0; }
  protected tags(pc: THREE.PerspectiveCamera) { this.names.place(pc); }
  /** Which names matter for the current shot. */
  setTags(shot: string) { this.names.choose(shot, { battery: [this.pitcher, this.batter, this.catcher], active: this.active, runners: this.movers.map((m) => m.p) }); }
  hideTags() { this.names.hide(); }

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
