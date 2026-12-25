/**
 * Every sound here is made on the spot from noise and oscillators: nothing is recorded, sampled or downloaded.
 * Nobody speaks and there is no music.
 */
export type Noise = 'bat' | 'tap' | 'mitt' | 'glove' | 'thud' | 'swish';
/** Something that can be heard at a moment of a scene's own clock. */
export interface Cue { t: number; kind: Noise; gain: number }
export interface Heard { playing: boolean; /** Between plate appearances. */ card: boolean; replay: boolean; /** Speed of the scene's clock. */ rate: number; /** 0 to 1: how loud the crowd is. */ cheer: number; homeFans: boolean }

type Build = (c: OfflineAudioContext, out: AudioNode, hiss: AudioBuffer, rnd: () => number) => void;
const dice = (n: number) => () => ((n = (n * 16807) % 2147483647) / 2147483647);

/** A burst: noise through a band, or a ringing tone, dying away. */
function burst(c: OfflineAudioContext, out: AudioNode, hiss: AudioBuffer, at: number, f: number, q: number, gain: number, decay: number, tone = false) {
  const g = c.createGain(); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + 0.0008); g.gain.exponentialRampToValueAtTime(1e-4, at + decay); g.connect(out);
  if (tone) { const o = c.createOscillator(); o.frequency.setValueAtTime(f * 1.12, at); o.frequency.exponentialRampToValueAtTime(f, at + 0.02); o.connect(g); o.start(at); o.stop(at + decay + 0.02); return; }
  const s = c.createBufferSource(), b = c.createBiquadFilter(); s.buffer = hiss; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; s.connect(b).connect(g); s.start(at, (at * 7.31) % 1.5, decay + 0.05);
}
const BUILD: Record<Noise, [number, Build]> = {
  // ash on leather: a hard click, the barrel ringing for a few hundredths, a little weight underneath
  bat: [0.5, (c, o, h) => { burst(c, o, h, 0, 5200, 0.7, 0.9, 0.012); burst(c, o, h, 0, 1750, 1.2, 1.3, 0.035); for (const [f, g, d] of [[610, 0.55, 0.05], [1270, 0.5, 0.06], [2140, 0.32, 0.04], [3380, 0.18, 0.03]]) burst(c, o, h, 0, f, 1, g, d, true); burst(c, o, h, 0, 165, 1, 0.5, 0.07, true); }],
  tap: [0.3, (c, o, h) => { burst(c, o, h, 0, 1500, 1.4, 0.9, 0.022); burst(c, o, h, 0, 780, 1, 0.35, 0.035, true); burst(c, o, h, 0, 1480, 1, 0.2, 0.03, true); }],
  mitt: [0.4, (c, o, h) => { burst(c, o, h, 0, 900, 0.6, 1.5, 0.045); burst(c, o, h, 0, 2600, 0.8, 0.5, 0.014); burst(c, o, h, 0, 135, 1, 0.9, 0.09, true); burst(c, o, h, 0.004, 420, 1.2, 0.8, 0.06); }],
  glove: [0.3, (c, o, h) => { burst(c, o, h, 0, 700, 0.7, 1, 0.04); burst(c, o, h, 0, 150, 1, 0.4, 0.06, true); }],
  thud: [0.4, (c, o, h) => { burst(c, o, h, 0, 260, 0.7, 1.8, 0.08); burst(c, o, h, 0, 95, 1, 0.9, 0.12, true); }],
  swish: [0.4, (c, o, h) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = h; b.type = 'bandpass'; b.Q.value = 1.6; b.frequency.setValueAtTime(500, 0); b.frequency.exponentialRampToValueAtTime(1900, 0.11); b.frequency.exponentialRampToValueAtTime(700, 0.26); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.5, 0.11); g.gain.linearRampToValueAtTime(0, 0.27); s.connect(b).connect(g).connect(o); s.start(0, 0.3, 0.4); }],
};
/** When in the clip the thing itself happens. */
const PEAK: Partial<Record<Noise, number>> = { swish: 0.11 };

/** People talking all over the stands: forty mouths opening and closing, no words. */
const murmur: Build = (c, out, hiss, rnd) => {
  for (let i = 0; i < 44; i++) {
    const s = c.createBufferSource(), g = c.createGain(), v = 0.75 + rnd() * 0.6; s.buffer = hiss; s.loop = true; s.playbackRate.value = 0.8 + rnd() * 0.4;
    for (const [f, q, a] of [[480, 5, 1], [1150, 6, 0.55], [2400, 7, 0.18]]) { const b = c.createBiquadFilter(), k = c.createGain(); b.type = 'bandpass'; b.frequency.value = f * v * (0.9 + rnd() * 0.2); b.Q.value = q; k.gain.value = a; s.connect(b).connect(k).connect(g); }
    let t = rnd() * 0.4; g.gain.setValueAtTime(0, 0); while (t < c.length / c.sampleRate) { const loud = rnd() < 0.24 ? 0 : 0.25 + rnd() * 0.75; g.gain.linearRampToValueAtTime(loud * 0.3, t); t += 0.07 + rnd() * 0.17; g.gain.linearRampToValueAtTime(loud * 0.05, t); t += 0.03 + rnd() * 0.12; }
    g.connect(out); s.start(0, rnd() * 1.8);
  }
};
/** Many throats on an open vowel, each coming and going, over a wash of the ones too far off to tell apart. */
const roar: Build = (c, out, hiss, rnd) => {
  const len = c.length / c.sampleRate, throat = c.createGain(); for (const [f, q, a] of [[720, 3.2, 1], [1180, 4, 0.8], [2700, 4, 0.3]]) { const b = c.createBiquadFilter(), k = c.createGain(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; k.gain.value = a; throat.connect(b).connect(k).connect(out); }
  for (let i = 0; i < 64; i++) {
    const o = c.createOscillator(), g = c.createGain(), base = (rnd() < 0.6 ? 150 : 270) * (0.8 + rnd() * 0.7); o.type = 'sawtooth'; let t = 0; o.frequency.setValueAtTime(base, 0); g.gain.setValueAtTime(rnd() * 0.05, 0);
    while (t < len) { t += 0.25 + rnd() * 0.6; o.frequency.linearRampToValueAtTime(base * (0.93 + rnd() * 0.16), t); g.gain.linearRampToValueAtTime(rnd() ** 2 * 0.075, t); } o.connect(g).connect(throat); o.start(0);
  }
  const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = hiss; s.loop = true; b.type = 'bandpass'; b.frequency.value = 850; b.Q.value = 0.7; g.gain.value = 0.26; s.connect(b).connect(g).connect(out); s.start(0);
};
const clapping: Build = (c, out, hiss, rnd) => { const len = c.length / c.sampleRate; for (let i = 0; i < 46 * len; i++) burst(c, out, hiss, rnd() * (len - 0.05), 900 + rnd() * 1500, 1.6, 0.1 + rnd() * 0.22, 0.012 + rnd() * 0.02); };

export class Sound {
  on = false; private ctx: AudioContext | null = null; private clips = new Map<Noise, AudioBuffer>(); private hall!: GainNode; private dry!: GainNode; private crowd!: { all: GainNode; tone: BiquadFilterNode; murmur: GainNode; roar: GainNode; claps: GainNode; loops: AudioBufferSourceNode[] };
  private fired = new Set<string>(); private was = -1; private scene: unknown = null; private ready: Promise<void> | null = null;

  /** Must follow a click or a key: browsers keep pages silent until then. */
  async toggle() {
    if (!this.on && !this.ctx) { this.ctx = new AudioContext({ latencyHint: 'interactive' }); document.addEventListener('visibilitychange', () => this.rest()); }
    this.on = !this.on; this.rest(); if (this.on) await (this.ready ??= this.build()); return this.on;
  }
  /** Nobody listening, or nobody looking: fade out and let the audio device go. */
  private rest() {
    const quiet = !this.on || document.hidden; if (!quiet) { void this.ctx!.resume(); return; }
    this.fade(this.crowd?.all.gain, 0, 0.12); setTimeout(() => { if (!this.on || document.hidden) void this.ctx!.suspend(); }, 250);
  }

  private async build() {
    const ctx = this.ctx!, sr = ctx.sampleRate, hiss = new AudioBuffer({ length: sr * 2, sampleRate: sr }), d = hiss.getChannelData(0), rnd = dice(41); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
    const render = async (secs: number, make: Build, seed = 9, level = 0) => { const c = new OfflineAudioContext(1, Math.ceil(secs * sr), sr); make(c, c.destination, hiss, dice(seed)); const b = await c.startRendering(); if (level) { const x = b.getChannelData(0); let s = 0; for (const v of x) s += v * v; const k = level / Math.sqrt(s / x.length || 1); for (let i = 0; i < x.length; i++) x[i] *= k; } return b; };
    const peak = (b: AudioBuffer) => { const x = b.getChannelData(0); let m = 1e-6; for (const v of x) m = Math.max(m, Math.abs(v)); for (let i = 0; i < x.length; i++) x[i] /= m; return b; };
    /** Fold the last second over the first so the loop has no seam. */
    const loop = (b: AudioBuffer) => { const x = b.getChannelData(0), n = x.length - sr, o = new AudioBuffer({ length: n, sampleRate: sr }), y = o.getChannelData(0); for (let i = 0; i < n; i++) y[i] = i < sr ? x[i] * Math.sqrt(i / sr) + x[n + i] * Math.sqrt(1 - i / sr) : x[i]; return o; };
    const [m, r, k] = await Promise.all([render(9, murmur, 9, 0.1), render(8, roar, 23, 0.16), render(6, clapping, 5, 0.05)]);
    await Promise.all((Object.keys(BUILD) as Noise[]).map(async (n) => { this.clips.set(n, peak(await render(BUILD[n][0], BUILD[n][1]))); }));
    // a big room: two seconds of thinning echoes
    const wet = new AudioBuffer({ length: sr * 2.2, sampleRate: sr, numberOfChannels: 2 }); for (let c = 0; c < 2; c++) { const x = wet.getChannelData(c); let low = 0; for (let i = 0; i < x.length; i++) { const t = i / sr; low += (rnd() * 2 - 1 - low) * (0.5 * Math.exp(-t * 1.4) + 0.06); x[i] = t < 0.028 ? 0 : low * Math.exp(-t * 2.9); } }
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -9; limit.ratio.value = 8; limit.attack.value = 0.002; limit.release.value = 0.16;
    const half = ctx.createGain(), round = ctx.createWaveShaper(); half.gain.value = 0.5; round.curve = Float32Array.from({ length: 2049 }, (_, i) => 0.97 * Math.tanh((i / 1024 - 1) * 2)); limit.connect(half).connect(round).connect(ctx.destination); // rounds off whatever the limiter lets through
    const room = ctx.createConvolver(); room.buffer = wet; this.dry = ctx.createGain(); this.dry.gain.value = 0.85; this.dry.connect(limit); this.hall = ctx.createGain(); this.hall.gain.value = 0.55; this.hall.connect(room).connect(limit);
    const all = ctx.createGain(), tone = ctx.createBiquadFilter(), part = () => { const g = ctx.createGain(); g.gain.value = 0; g.connect(tone); return g; }; all.gain.value = 0; tone.type = 'lowpass'; tone.frequency.value = 9000; tone.connect(all).connect(limit);
    const c = (this.crowd = { all, tone, murmur: part(), roar: part(), claps: part(), loops: [] as AudioBufferSourceNode[] });
    for (const [b, to] of [[loop(m), c.murmur], [loop(r), c.roar], [loop(k), c.claps]] as const) for (const side of [-0.75, 0.75]) { const s = ctx.createBufferSource(), p = ctx.createStereoPanner(); s.buffer = b; s.loop = true; p.pan.value = side; s.connect(p).connect(to); s.start(0, side < 0 ? 0 : b.duration * 0.47); c.loops.push(s); } // the same crowd half a loop apart makes left and right
  }
  private fade(p: AudioParam | undefined, v: number, secs: number) { if (p && this.ctx) p.setTargetAtTime(v, this.ctx.currentTime, secs / 3); }
  private play(kind: Noise, gain: number, wait: number, rate: number) {
    const ctx = this.ctx!, s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = this.clips.get(kind)!; s.playbackRate.value = rate; g.gain.value = gain; s.connect(g); g.connect(this.dry); g.connect(this.hall); s.start(ctx.currentTime + wait);
  }

  /** Every frame. `t` is the scene's clock, `cues` what can be heard in it. */
  frame(scene: unknown, t: number, cues: Cue[], h: Heard, due: (t: number) => { wait: number; rate: number } | undefined) {
    if (!this.on || !this.crowd || !this.ctx) return; const c = this.crowd, slow = h.replay || h.rate < 0.9;
    if (scene !== this.scene || t < this.was - 1e-3 || h.replay !== this.fired.has('replay')) { this.fired.clear(); if (h.replay) this.fired.add('replay'); this.scene = scene; }
    const jumped = t - this.was > 0.25 && this.was >= 0; this.was = t;
    const late = this.ctx.outputLatency || this.ctx.baseLatency || 0;
    if (h.playing && !h.card) cues.forEach((q, i) => {
      const k = `${i}`; if (this.fired.has(k)) return; const d = due(q.t), speed = d && d.rate < 0.9 ? Math.max(0.42, d.rate ** 0.42) : 1, wait = d ? d.wait - (PEAK[q.kind] ?? 0) / speed - late : 1e9; // slow motion sounds lower and longer
      if (q.t < t - 0.03 || (jumped && q.t < t)) { this.fired.add(k); return; }
      if (wait < 0.05) { this.fired.add(k); this.play(q.kind, q.gain * (slow ? 0.8 : 1), Math.max(0, wait), speed); }
    });
    // the crowd: always a murmur; the roar grows with what the play was worth
    const live = h.playing ? (h.card ? 0.55 : slow ? 0.5 : 1) : 0, loud = h.cheer ** 1.25 * (h.homeFans ? 1 : 0.88);
    this.fade(c.all.gain, live, h.playing ? 0.35 : 0.12); this.fade(c.murmur.gain, 0.5 * (1 - 0.5 * h.cheer), 0.5); this.fade(c.roar.gain, h.card ? 0 : loud * 1.5, h.cheer > 0.1 ? 0.35 : 1.4); this.fade(c.claps.gain, h.card ? 0 : loud * 1.1, h.cheer > 0.1 ? 0.6 : 1.8);
    this.fade(c.tone.frequency, slow ? 520 : 9000, 0.25); for (const s of c.loops) this.fade(s.playbackRate, slow ? 0.62 : 1, 0.25);
  }
}
