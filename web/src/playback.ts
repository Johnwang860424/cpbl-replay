import type { AtBat } from './atbat';
import type { PA } from './plan.ts';

/** What plays: only the key plate appearances, or all of them. */
export type Mode = 'reel' | 'full';
/** Where playing stands: all it takes to go on from there. `pa` is the number of the plate appearance in the game, `T` seconds into what is shown of it. */
export interface State { pa: number; mode: Mode; T: number; playing: boolean }
/** Those who do what playing asks for, and show how it stands. */
export interface Stagehands {
  /** Puts a plate appearance on the field in place of the one before. */
  load(p: PA): AtBat;
  /** Draws the moment that is set, unseen behind the title card: what it needs is then on the graphics card before the lights go up. */
  warm(): void;
  /** A title card goes up for this plate appearance, or the one that is up comes down. */
  card(p: PA | null): void;
  /** Which one of how many it is, or whether there is a way forward and back, may have changed. */
  cue(): void;
  /** It plays, or it does not any more. */
  plays(on: boolean): void;
  /** The reel or the full game was chosen. */
  mode(m: Mode): void;
  /** Links have to lead to another plate appearance, or into the other mode. */
  address(): void;
}
/** Seconds until a title card covers everything. */
const COVER = 0.34;

/**
 * The one owner of what plays: the time, whether it runs, the reel or the full game, the title card and the plate appearance. Everybody else asks here for a
 * change, or reads.
 */
export class Playback {
  private T = 0; private playing = false; private m: Mode = 'reel'; private pa!: PA; private ab!: AtBat;
  /** The title card: for which plate appearance, how many seconds it stays and has been up, whether its plate appearance is on the field, and which moments of that are still to be drawn behind it. */
  private card: { to: PA; len: number; t: number; loaded: boolean; warm: number[] } | null = null;
  /** `reel`: the game's key plate appearances in order, joined by a card that also hides the loading; `shown`: all that can be played. */
  constructor(private reel: PA[], private shown: PA[], private hands: Stagehands) {}

  /** The plate appearance on the field, as the game has it and as it is played. */
  get now() { return this.pa; }
  get atBat() { return this.ab; }
  /** The plate appearance whose card is up, and otherwise the one on the field. */
  get here() { return this.card?.to ?? this.pa; }
  get time() { return this.T; }
  get mode() { return this.m; }
  get list() { return this.m === 'full' ? this.shown : this.reel; }
  /** Whether a card is up, and whether its plate appearance is on the field by now (without a card, it is). */
  get covered() { return !!this.card; }
  get arrived() { return !this.card || this.card.loaded || this.card.to.i === this.pa.i; }
  /** Whether time goes by on the field: it plays, and no card is up. */
  get rolling() { return this.playing && !this.card; }
  /** How far it is through what is shown of this plate appearance, 0-1. */
  get progress() { return Math.min(1, this.T / this.until); }
  /** In the full game only the key moments get their slow-motion replay. */
  private get until() { return this.m === 'full' && !this.reel.includes(this.pa) ? this.ab.live : this.ab.total; }
  /** The next plate appearance in the list one way or the other, if there is one. */
  beside(dir: 1 | -1, from = this.here.i) { return dir > 0 ? this.list.find((p) => p.i > from) : [...this.list].reverse().find((p) => p.i < from); }
  /** Whether there is a way forward, and back: to the one before, or, from 1.5 s on, to the top of this one. */
  get open() { return { next: !!this.beside(1), prev: !!this.beside(-1) || !(this.T < 1.5) }; }
  /** To pick up from later. */
  get state(): State { return { pa: this.here.i, mode: this.m, T: this.card ? 0 : this.T, playing: this.playing || !!this.card }; }

  /** Opens at the plate appearance with this number, or else where the list begins, and `T` seconds into it. No time goes by before `start`. */
  begin({ pa, mode, T }: { pa: string; mode: Mode; T: number }) { this.T = T; this.setMode(mode); this.put(this.shown.find((p) => String(p.i) === pa) ?? this.list[0] ?? this.shown[0]); }
  /** The page has loaded: from here on it plays, if `playing`, and the first title card, which came up while it was loading, stays for `stay` seconds more. */
  start(playing: boolean, stay: number) { if (playing) this.card = { to: this.pa, len: stay, t: 0, loaded: true, warm: [] }; this.play(playing); }
  /** Puts a plate appearance on the field at once, without a card. The scripts in tools/ do so too. */
  put(p: PA) { this.pa = p; this.ab = this.hands.load(p); }
  /** Goes to a moment, `T` seconds into this plate appearance: to have it drawn while the page loads. */
  visit(T: number) { this.T = T; }

  /** `dt` seconds go by. Says how many of them count for the camera: none behind a card that was up already, or when nothing plays (any more). The picture in which the next card goes up still counts. */
  run(dt: number) {
    if (this.carding(this.playing ? dt : 0)) return 0;
    if (!this.playing) return 0; const was = this.T; this.T += dt; if (this.T >= this.until) { this.T = this.until; const p = this.list.includes(this.pa) ? this.beside(1, this.pa.i) : undefined; if (p) this.go(p); else this.play(false); }
    if (was < 1.5 !== this.T < 1.5) this.hands.cue(); return this.playing ? dt : 0;
  }
  /** Runs the card; false when none is up, or not any more, and the plate appearance may play. */
  private carding(dt: number) {
    const card = this.card; if (!card) return false; card.t += dt;
    if (!card.loaded && card.t > COVER) { card.loaded = true; this.put(card.to); this.T = 0; this.hands.address(); const { ab } = this, { live } = ab, w = ab.last.tContact; card.warm = [live + 1, live - 0.4, live * 0.8, ...[w + 1.4, w + 0.6, w - 0.1].map((x) => ab.when(x)), 0.2].filter((x) => x >= 0); }
    else if (card.warm.length) { this.T = card.warm.pop()!; this.hands.warm(); this.T = 0; }
    if (card.loaded && !card.warm.length && card.t > card.len) { this.card = null; this.hands.card(null); this.hands.cue(); return false; }
    return true;
  }

  /** Cut to a plate appearance behind its card. */
  go(p: PA) { const { here } = this, quick = this.m === 'full' && p.i === here.i + 1 && p.half === here.half && p.inn === here.inn; /* same half-inning: a short card */ this.card = { to: p, len: quick ? 1.2 : 2.1, t: 0, loaded: false, warm: [] }; this.hands.card(p); this.hands.cue(); this.play(true); }
  step(dir: 1 | -1) { if (dir < 0 && !this.card && this.T > 3) return this.again(); const p = this.beside(dir); if (p) this.go(p); else if (dir < 0) this.again(); }
  /** Plays this one from the top. */
  private again() { this.T = 0; this.play(true); }
  toggle() { if (!this.card && this.T >= this.until) { const l = this.list; if (this.pa === l[l.length - 1]) return this.go(l[0]); this.T = 0; } this.play(!this.playing); }
  private play(on: boolean) { this.playing = on; this.hands.plays(on); }
  /** Goes so far through this plate appearance (0-1), and stops there. */
  seek(k: number) { if (this.card) return; this.T = k * this.until; this.play(false); this.hands.cue(); }
  /** The full game starts from the top; the reel picks up at the next key moment. */
  change(m: Mode) {
    if (m === this.m) return; this.setMode(m); this.T = Math.min(this.T, this.until);
    if (m === 'full') this.go(this.shown[0]); else if (this.reel.includes(this.here)) { this.hands.cue(); this.hands.address(); } else this.go(this.beside(1) ?? this.reel[0]);
  }
  private setMode(m: Mode) { this.m = m; this.hands.mode(m); }
}
