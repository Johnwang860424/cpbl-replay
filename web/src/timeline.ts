import type { Game, PA } from './plan.ts';

export interface TimelineOptions {
  game: Game; keys: PA[];
  /** Colours for the two halves of the chart: home above the middle, away below. */
  home: string; away: string;
  /** What happened, for plate appearances already seen. */
  label: (p: PA) => string;
  pick: (p: PA) => void;
}
const NS = 'http://www.w3.org/2000/svg', TOP = 5, BOTTOM = 16;

/** The home side's win probability through the game. It is the way round the game too: any point leads to its plate appearance. */
export class Timeline {
  private svg = document.createElementNS(NS, 'svg'); private tip = document.createElement('div'); private w = 0; private h = 64; private at = 0; private probe = -1; private aim = -1; private commit = 0; private readonly end: number;
  constructor(private root: HTMLElement, private o: TimelineOptions) {
    const { game } = o, z = game.pas[game.pas.length - 1]; this.end = z.homeWE + (z.half ? z.wpa : -z.wpa);
    this.svg.setAttribute('aria-hidden', 'true'); this.tip.className = 'tip'; root.append(this.svg, this.tip);
    root.tabIndex = 0; root.setAttribute('role', 'slider'); root.setAttribute('aria-label', '勝率曲線，選擇打席'); root.setAttribute('aria-valuemin', '1'); root.setAttribute('aria-valuemax', String(game.pas.length));
    new ResizeObserver(() => this.draw()).observe(root);
    // one finger at a time; sliding well off the curve calls it off
    let finger = -1; const off = (e: PointerEvent) => { const r = root.getBoundingClientRect(); return e.clientY < r.top - 36 || e.clientY > r.bottom + 36 || e.clientX < r.left - 24 || e.clientX > r.right + 24; }, other = (e: PointerEvent) => e.pointerType === 'touch' && e.pointerId !== finger;
    root.addEventListener('pointermove', (e) => { if (!other(e)) this.show(e.pointerType === 'touch' && off(e) ? -1 : this.near(e)); }); root.addEventListener('pointerleave', (e) => { if (!other(e)) this.show(-1); }); root.addEventListener('pointercancel', (e) => { if (other(e)) return; finger = -1; this.show(-1); });
    root.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') { if (finger >= 0) return; finger = e.pointerId; } e.preventDefault(); root.focus({ focusVisible: false } as FocusOptions); done = false; if (e.pointerType === 'touch') { root.setPointerCapture(e.pointerId); this.show(this.near(e)); } });
    // a finger slides along with the read-out showing and lets go on the one it wants
    let done = false; const choose = (i: number) => { this.show(-1); o.pick(game.pas[i]); };
    root.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') return; done = true; if (other(e)) return; finger = -1; if (off(e)) this.show(-1); else choose(this.near(e)); }); root.addEventListener('click', (e) => { if (done) done = false; else choose(this.near(e)); });
    root.addEventListener('blur', () => { clearTimeout(this.commit); this.show(-1); });
    root.addEventListener('keydown', (e) => {
      const n = game.pas.length, from = this.probe >= 0 ? this.probe : this.aim >= 0 ? this.aim : Math.floor(this.at), half = (d: 1 | -1) => { const p = game.pas[from]; let i = from; while (i + d >= 0 && i + d < n && game.pas[i].inn === p.inn && game.pas[i].half === p.half) i += d; if (d < 0) while (i > 0 && game.pas[i - 1].inn === game.pas[i].inn && game.pas[i - 1].half === game.pas[i].half) i--; return i; };
      const to = { ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: from + 1, ArrowUp: from + 1, Home: 0, End: n - 1, PageUp: half(-1), PageDown: half(1), Enter: from }[e.key]; if (to === undefined) return;
      e.preventDefault(); e.stopPropagation(); clearTimeout(this.commit); const i = Math.max(0, Math.min(n - 1, to)); this.show(i);
      const go = () => { choose(i); }; if (e.key === 'Enter') go(); else this.commit = window.setTimeout(go, 700); // time to keep walking along
    });
  }
  private x(i: number) { return 4 + (i / this.o.game.pas.length) * (this.w - 8); }
  private y(p: number) { return TOP + (1 - p) * (this.h - TOP - BOTTOM); }
  /** Win probability at a point along the game. */
  private we(i: number) { const P = this.o.game.pas, k = Math.min(P.length - 1, Math.floor(i)), a = P[k].homeWE, b = P[k + 1]?.homeWE ?? this.end; return a + (b - a) * (i - k); }
  private near(e: PointerEvent | MouseEvent) {
    const r = this.root.getBoundingClientRect(), n = this.o.game.pas.length, x = e.clientX - r.left, i = Math.max(0, Math.min(n - 1, Math.floor(((x - 4) / (this.w - 8)) * n)));
    const k = this.o.keys.reduce<PA | null>((b, p) => (Math.abs(this.x(p.i + 0.5) - x) < Math.abs((b ? this.x(b.i + 0.5) : 1e9) - x) ? p : b), null); return k && Math.abs(this.x(k.i + 0.5) - x) < Math.min(7, (this.w / n) * 0.75) ? k.i : i; // the marked ones are easier to hit
  }
  private el(tag: string, at: Record<string, string | number>, text = '') { const o = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) o.setAttribute(k, String(v)); if (text) o.textContent = text; return o; }

  /** The plate appearance being cut to, so the keyboard counts from there. */
  heading(i: number) { this.aim = i; }
  /** Move the playhead: plate appearance plus how far through it we are. */
  move(at: number) {
    if (Math.floor(at) === this.aim) this.aim = -1; // arrived where the last jump was going
    at = Math.max(0, Math.min(this.o.game.pas.length - 1e-3, at));
    if (Math.abs(at - this.at) < 1e-3 && this.svg.firstChild) return; const was = Math.floor(this.at); this.at = at; if (!this.w) return;
    const x = this.x(at); this.svg.querySelector('#tlSeen rect')?.setAttribute('width', String(x)); const h = this.svg.querySelector('.head'); h?.setAttribute('transform', `translate(${x} ${this.y(this.we(at))})`); this.svg.querySelector('.now')?.setAttribute('x1', String(x)); this.svg.querySelector('.now')?.setAttribute('x2', String(x));
    if (Math.floor(at) !== was || !this.root.hasAttribute('aria-valuenow')) { this.voice(Math.floor(at)); this.svg.querySelectorAll('.key').forEach((k) => k.classList.toggle('on', Number((k as SVGElement).dataset.i) <= at)); }
  }
  private voice(i: number) { const p = this.o.game.pas[i]; this.root.setAttribute('aria-valuenow', String(i + 1)); this.root.setAttribute('aria-valuetext', this.text(p).join('，')); }
  private text(p: PA) { const g = this.o.game, seen = p.i < Math.floor(this.at); return [`${g.home}勝率 ${(p.homeWE * 100).toFixed(0)}%`, `${p.inn} 局${p.half ? '下' : '上'}　${p.batter}${seen ? `　${this.o.label(p)}` : ''}`, `${g.away} ${p.score0[0]} : ${p.score0[1]} ${g.home}`]; }

  private show(i: number) {
    this.probe = i; const cross = this.svg.querySelector('.cross') as SVGElement | null; this.tip.classList.toggle('on', i >= 0); if (cross) cross.style.display = i < 0 ? 'none' : ''; if (i < 0) { this.voice(Math.floor(this.at)); return; }
    const p = this.o.game.pas[i], x = this.x(i + 0.5); cross?.setAttribute('x1', String(x)); cross?.setAttribute('x2', String(x));
    const [we, who, score] = this.text(p); this.tip.replaceChildren(...[['b', we], ['span', who], ['span', score]].map(([t, s]) => { const e = document.createElement(t); e.textContent = s; return e; }));
    const half = this.tip.offsetWidth / 2; this.tip.style.left = `${Math.max(half, Math.min(this.w - half, x))}px`; this.voice(i);
  }

  private draw() {
    const w = this.root.clientWidth, h = this.root.clientHeight; if (!w || (w === this.w && h === this.h && this.svg.firstChild)) return; this.w = w; this.h = h; const { game, keys, home, away } = this.o, P = game.pas, n = P.length, S = this.svg, mid = this.y(0.5); S.setAttribute('viewBox', `0 0 ${w} ${this.h}`); S.replaceChildren();
    const pts = [...P.map((p, i) => [this.x(i), this.y(p.homeWE)]), [this.x(n), this.y(this.end)]].map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`), line = `M${pts.join('L')}`, area = `${line}L${this.x(n)} ${mid}L${this.x(0)} ${mid}Z`;
    const defs = this.el('defs', {}), clip = (id: string, x: number, y: number, cw: number, ch: number) => { const c = this.el('clipPath', { id }); c.append(this.el('rect', { x, y, width: cw, height: ch })); defs.append(c); };
    clip('tlSeen', 0, 0, 0, this.h); clip('tlHome', 0, 0, w, mid); clip('tlAway', 0, mid, w, this.h); S.append(defs);
    // innings along the bottom, a hairline where each begins
    P.forEach((p, i) => { if (i && P[i - 1].inn === p.inn) return; if (i) S.append(this.el('line', { class: 'inning', x1: this.x(i), x2: this.x(i), y1: TOP, y2: this.h - BOTTOM })); const e = P.findIndex((q) => q.inn > p.inn); S.append(this.el('text', { x: this.x((i + (e < 0 ? n : e)) / 2), y: this.h - 3, 'text-anchor': 'middle' }, String(p.inn))); });
    S.append(this.el('line', { class: 'even', x1: this.x(0), x2: this.x(n), y1: mid, y2: mid }), this.el('path', { class: 'ahead', d: line }));
    const seen = this.el('g', { 'clip-path': 'url(#tlSeen)' }); for (const [id, c] of [['tlHome', home], ['tlAway', away]]) { const g = this.el('g', { 'clip-path': `url(#${id})` }); g.append(this.el('path', { d: area, fill: c, 'fill-opacity': 0.28 }), this.el('path', { d: line, fill: 'none', stroke: c, 'stroke-width': 2, 'stroke-linejoin': 'round' })); seen.append(g); } S.append(seen);
    for (const p of keys) S.append(this.el('circle', { class: 'key', 'data-i': p.i, cx: this.x(p.i + 0.5), cy: this.y(this.we(p.i + 0.5)), r: 4 }));
    const cross = this.el('line', { class: 'cross', y1: 0, y2: this.h - BOTTOM }); cross.style.display = 'none'; const head = this.el('circle', { class: 'head', r: 5.5 });
    S.append(cross, this.el('line', { class: 'now', y1: 0, y2: this.h - BOTTOM }), head); const at = this.at; this.at = -1; this.move(at);
  }
}
