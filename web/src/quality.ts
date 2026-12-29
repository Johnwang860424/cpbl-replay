import type { State } from './playback';

const $ = (id: string) => document.getElementById(id)!;
/** High quality, or the light version: decided in index.html, before anything downloads. */
export const hq = (window as unknown as { HIGH: boolean }).HIGH;

/** Browser storage that may be blocked: reading gives null, writing says whether it worked. */
const recall = (s: 'localStorage' | 'sessionStorage', k: string) => { try { return window[s].getItem(k); } catch { return null; } };
const keep = (s: 'localStorage' | 'sessionStorage', k: string, v: string) => { try { window[s].setItem(k, v); return window[s].getItem(k) === v; } catch { return false; } };
/** Where to pick up after changing quality, which takes a reload. */
interface Resume extends State { why?: string }
/** What was left to pick up when the page was loaded; it counts only once. */
export const resume = ((): Resume | null => { try { const r = JSON.parse(location.hash.startsWith('#resume=') ? decodeURIComponent(location.hash.slice(8)) : recall('sessionStorage', 'resume') ?? 'null'); return r && Number.isFinite(r.pa) && Number.isFinite(r.T) ? r : null; } catch { return null; } })(); if (location.hash.startsWith('#resume=')) history.replaceState(null, '', location.pathname + location.search); try { sessionStorage.removeItem('resume'); } catch { /* blocked */ }

/** Quality: chosen by hand, or brought down when the machine cannot keep up. */
export class Quality {
  private pace = { frames: 0, time: 0, slow: 0, scale: 1 };
  /** `state` says where playing stands, `rolling` whether time goes by on the field; `scale(k)` draws at `k` times the usual number of dots a line (0-1). */
  constructor(private state: () => State, private rolling: () => boolean, private scale: (k: number) => void) {
    const b = $('quality'); b.textContent = hq ? '高畫質' : '輕量'; b.title = hq ? '改用輕量版（較順、較省電）' : '改用高畫質'; b.setAttribute('aria-label', `畫質：${hq ? '高畫質' : '輕量'}，按下切換`); b.onclick = () => this.change();
  }
  /** Loads the page again in the other quality. */
  private change(why?: string) {
    const high = !hq, now = this.state(), state = JSON.stringify({ ...now, why } satisfies Resume), kept = keep('localStorage', 'quality', high ? 'high' : 'low') && keep('sessionStorage', 'resume', state);
    const u = new URL(location.href); u.searchParams.delete('t'); u.searchParams.set('pa', String(now.pa)); if (kept) u.searchParams.delete('q'); else { u.searchParams.set('q', high ? 'high' : 'low'); u.hash = `resume=${encodeURIComponent(state)}`; } location.replace(u); // nothing can be stored: the address carries the choice
  }
  /** Watches real frame times (ms) while playing: three slow seconds in a row are no accident. */
  watch(ms: number) {
    const { pace } = this; if (!this.rolling() || document.hidden || ms > 400) { pace.frames = pace.time = 0; if (ms > 400) pace.slow = 0; return; }
    pace.frames++; pace.time += ms; if (pace.time < 1000) return; const fps = (pace.frames * 1000) / pace.time; pace.frames = pace.time = 0;
    pace.slow = fps < (hq ? 24 : 28) ? pace.slow + 1 : 0; if (pace.slow < 3) return; pace.slow = 0;
    if (hq) this.change('slow'); else if (pace.scale > 0.6) { pace.scale *= 0.82; this.scale(pace.scale); }
  }
}
