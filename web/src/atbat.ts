import { finalEvent, inPlay, type Game, type PA } from './plan.ts';
import { Play } from './play';
import { Quiet } from './quiet';
import { PITCH, plateSpot, type Mark, type Shot, type Squad, type Stage, type Teams } from './stage';

/** A whole plate appearance: a scene per pitch, cut together. The last one is the outcome. */
export class AtBat {
  /** Score, outs and bases before and after each scene. */
  readonly states: { runs: number; outs0: number; outs1: number; on0: number; on1: number }[] = [];
  readonly scenes: Stage[] = []; readonly live: number; readonly total: number;
  private cuts: { scene: Stage; shot: Shot; at: number; len: number }[] = [];
  constructor(squad: Squad, game: Game, readonly pa: PA, teams: Teams, hq: boolean) {
    const marks: Mark[] = [], end = finalEvent(pa)!, stop = pa.events.indexOf(end), hit = inPlay(pa); let nine = pa.field;
    // who was in the field, pitch by pitch
    const seen = pa.events.slice(0, stop + 1).map((e) => { nine = e.field ?? nine; return { ...e, field: nine ?? undefined }; }).filter((e) => e.t === 'PITCH' || (e.t === 'BASE' && e.moves.length) || e.t === 'NO_PITCH');
    let k = seen.length - 1; if (seen[k]?.t === 'BASE' && pa.result) k = seen.map((e) => e.t).lastIndexOf('PITCH'); // the outcome is shown on the last pitch
    if (pa.result === 'IBB') k = seen.length - 1;
    const outs = (i: number) => pa.events[i].outs - pa.events[i].moves.filter((m) => m.out).length;
    seen.slice(0, k + 1).forEach((e, i) => {
      const last = i === k; this.scenes.push(last && hit ? new Play(squad, game, pa, teams, marks, hq) : new Quiet(squad, game, pa, teams, e, [...marks], hq, last));
      const src = pa.events.findIndex((q) => q.on0 === (last ? end : e).on0), later = pa.events.slice(src, stop).flatMap((q) => q.moves).filter((m) => m.run).length; // score0 counts the runs before the final event
      const mask = (b: (number | null)[]) => b.reduce<number>((m, x) => (x && x < 4 ? m | (1 << (x - 1)) : m), 0), ev = pa.events[src], gone = new Set(ev.moves.filter((m) => m.out).map((m) => m.n));
      this.states.push({ runs: pa.score0[pa.half] - later, outs0: outs(src), outs1: last ? pa.outs1 : ev.outs, on0: mask(ev.at), on1: last ? pa.bases1 : mask(ev.to.map((b, q) => (gone.has(ev.on0[q] ?? '') ? null : b))) });
      if (e.t === 'PITCH' && e.x != null && e.y != null) marks.push({ n: this.scenes.filter((x) => x.pitchEv.t === 'PITCH').length, at: plateSpot(e), color: PITCH[e.type ?? '']?.[1] ?? '#ffffff' });
    });
    if (k > 0 && hit) this.last.shots[0].a = this.last.tRelease - 1.25; // the wind-up has been seen
    let at = 0; for (const replay of [false, true]) for (const scene of this.scenes) for (const shot of scene.shots) if (shot.replay === replay) { const len = (shot.b - shot.a) / shot.rate; this.cuts.push({ scene, shot, at, len }); at += len; }
    this.total = at; this.live = this.cuts.find((c) => c.shot.replay)?.at ?? at;
  }
  get last() { return this.scenes[this.scenes.length - 1]; }
  /** Screen time -> scene and its own clock. */
  at(T: number) { const c = this.cuts.find((q) => T <= q.at + q.len) ?? this.cuts[this.cuts.length - 1]; return { scene: c.scene, t: Math.min(c.shot.b, c.shot.a + Math.max(0, T - c.at) * c.shot.rate), replay: c.shot.replay, rate: c.shot.rate }; }
  /** Screen time at which the last scene's clock first reads t. */
  when(t: number) { const c = this.cuts.filter((q) => q.scene === this.last && !q.shot.replay), hit = c.find((q) => t <= q.shot.b) ?? c[c.length - 1]; return hit.at + Math.max(0, Math.min(t, hit.shot.b) - hit.shot.a) / hit.shot.rate; }
  /** Seconds of screen time from T until a scene's clock reads t, live or in the replay, and how fast it runs then. The speed may change on the way. */
  due(T: number, scene: Stage, replay: boolean, t: number) { const c = this.cuts.find((q) => q.scene === scene && q.shot.replay === replay && t >= q.shot.a && t < q.shot.b); return c && { wait: c.at + (t - c.shot.a) / c.shot.rate - T, rate: c.shot.rate }; }
  dispose() { this.scenes.forEach((s) => s.dispose()); }
}
