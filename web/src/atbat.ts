import { finalEvent, isHit, type Ev, type Game, type PA } from './plan.ts';
import { Play } from './play';
import { Quiet } from './quiet';
import { PITCH, V, type Mark, type Shot, type Squad, type Stage, type Teams } from './stage';

/** A whole plate appearance: a scene per pitch, cut together. The last one is the outcome. */
export class AtBat {
  readonly scenes: Stage[] = []; readonly live: number; readonly total: number;
  private cuts: { scene: Stage; shot: Shot; at: number; len: number }[] = [];
  constructor(squad: Squad, game: Game, readonly pa: PA, teams: Teams, hq: boolean) {
    const pitches = pa.events.filter((e) => e.t === 'PITCH'), marks: Mark[] = [], free = pa.result === 'IBB', lead = free ? pitches : pitches.slice(0, -1);
    const note = (e: Ev) => { if (e.x != null && e.y != null) marks.push({ n: marks.length + 1, at: V(-e.x * 0.005, 0.762 + e.y * 0.005), color: PITCH[e.type ?? '']?.[1] ?? '#ffffff' }); };
    for (const e of lead) { this.scenes.push(new Quiet(squad, game, pa, teams, e, [...marks], hq, false)); note(e); }
    this.scenes.push(isHit(pa) ? new Play(squad, game, pa, teams, marks, hq) : new Quiet(squad, game, pa, teams, free ? finalEvent(pa)! : pitches[pitches.length - 1], marks, hq, true));
    if (lead.length && isHit(pa)) this.last.shots[0].a = this.last.tRelease - 1.25; // the wind-up has been seen
    let at = 0; for (const replay of [false, true]) for (const scene of this.scenes) for (const shot of scene.shots) if (shot.replay === replay) { const len = (shot.b - shot.a) / shot.rate; this.cuts.push({ scene, shot, at, len }); at += len; }
    this.total = at; this.live = this.cuts.find((c) => c.shot.replay)?.at ?? at;
  }
  get last() { return this.scenes[this.scenes.length - 1]; }
  /** Screen time -> scene and its own clock. */
  at(T: number) { const c = this.cuts.find((q) => T <= q.at + q.len) ?? this.cuts[this.cuts.length - 1]; return { scene: c.scene, t: Math.min(c.shot.b, c.shot.a + Math.max(0, T - c.at) * c.shot.rate), replay: c.shot.replay }; }
  /** Screen time at which the last scene's clock first reads t. */
  when(t: number) { const c = this.cuts.filter((q) => q.scene === this.last && !q.shot.replay), hit = c.find((q) => t <= q.shot.b) ?? c[c.length - 1]; return hit.at + Math.max(0, Math.min(t, hit.shot.b) - hit.shot.a) / hit.shot.rate; }
  dispose() { this.scenes.forEach((s) => s.dispose()); }
}
