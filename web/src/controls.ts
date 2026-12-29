import { loading } from './loading';
import type { Panels } from './panels';
import { labelOf, playable, type Game, type PA } from './plan.ts';
import type { Mode, Playback } from './playback';
import { lineOf } from './teams';
import { Timeline } from './timeline';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Buttons, keys, menu, progress bar and win probability curve: they ask `Playback` for what a viewer wants, and show how it stands. The page's address follows, too. (The button for the quality is in quality.ts.) */
export class Controls {
  private curve: Timeline;
  /** `query` is what the address asked for when the page was opened. */
  constructor(game: Game, reel: PA[], shown: PA[], private playback: Playback, private panels: Panels, private query: URLSearchParams) {
    // after a click, Space should pause, not skip again
    for (const [id, dir] of [['prev', -1], ['next', 1]] as const) $(id).onclick = (e) => { playback.step(dir); if (e.detail) (e.currentTarget as HTMLElement).blur(); };
    this.curve = new Timeline($('curve'), { game, keys: reel, home: lineOf(game.home, game), away: lineOf(game.away, game), label: labelOf, pick: (p) => { if (playable(p)) playback.go(p); } });
    for (const [id, n] of [['weHome', game.home], ['weAway', game.away]]) { $(id).textContent = n; $(id).style.setProperty('--t', lineOf(n, game)); }
    for (const b of $('mode').querySelectorAll('button')) b.onclick = () => playback.change(b.dataset.m as Mode);
    $('share').onclick = () => this.share();
    $('play').onclick = () => playback.toggle(); const seek = $<HTMLInputElement>('seek'); seek.oninput = () => playback.seek(Number(seek.value));
    addEventListener('keydown', (e) => {
      if (loading()) return; // the rest of the controls is hidden until then (style.css)
      const on = e.target as HTMLElement; if (e.code === 'Space' && on.tagName !== 'BUTTON') { e.preventDefault(); playback.toggle(); }
      if (on.id === 'curve') return;
      if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && !/INPUT|SELECT/.test(on.tagName)) playback.step(e.code === 'ArrowRight' ? 1 : -1);
    });
    const pick = $<HTMLSelectElement>('hits'); pick.onchange = () => { playback.go(shown.find((p) => p.i === Number(pick.value))!); pick.blur(); };
  }
  /** A link to this plate appearance, without the moment. */
  private async share() { const u = new URL(location.href); u.searchParams.delete('t'); try { await navigator.clipboard.writeText(u.href); } catch { return this.panels.say('uncopied'); } $('share').textContent = '已複製'; setTimeout(() => ($('share').textContent = '複製連結'), 1800); }

  /** Which one of how many, and whether there is a way forward and back. */
  cue() { const { list, here, open } = this.playback, i = list.indexOf(here); $('nth').textContent = i < 0 ? '' : `${i + 1} / ${list.length}`; $<HTMLButtonElement>('next').disabled = !open.next; $<HTMLButtonElement>('prev').disabled = !open.prev; }
  /** The button shows what it does next: pause, or play. */
  plays(on: boolean) { $('play').textContent = on ? '❚❚' : '▶'; }
  /** Marks the reel or the full game as chosen. */
  mode(m: Mode) { for (const b of $('mode').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.m === m)); }
  /** Shows this plate appearance as the one chosen in the menu. */
  choose(p: PA) { $<HTMLSelectElement>('hits').value = String(p.i); }
  /** A card goes up for this plate appearance: the menu shows it, and the curve's keys count from there. */
  heading(p: PA) { this.curve.heading(p.i); this.choose(p); }
  /** Puts the plate appearance on the field, and the full game if that is chosen, into the address. */
  address() { const { now, mode } = this.playback, u = new URLSearchParams(Object.fromEntries(this.query)); u.delete('t'); u.set('pa', String(now.i)); if (mode === 'full') u.set('mode', 'full'); else u.delete('mode'); history.replaceState(null, '', `?${u}`); }
  /** How far playing has come: the progress bar and, unless this picture is only to `warm` up, the curve. */
  move(warm: boolean) {
    const { progress, covered, arrived, here, now, time, atBat } = this.playback; $<HTMLInputElement>('seek').value = String(progress);
    if (!warm) this.curve.move(covered ? (arrived ? here.i : now.i + 0.999) : now.i + Math.min(1, time / Math.max(atBat.live, 0.1)) * 0.999);
  }
}
