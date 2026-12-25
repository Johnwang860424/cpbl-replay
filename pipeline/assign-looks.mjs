// Pick one fixed look per player so team-mates are easy to tell apart.
//   node pipeline/assign-looks.mjs            (run from web/, reads ../data/raw)
// Existing assignments are kept, so faces do not change between runs, with one exception: men who start a game together
// have to be at least CLEAR apart, and all who play in one game for the same side at least APART. If two are not, one of
// them gets a new face.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
const { lookFor, lookDistance: distance } = await import('../web/src/looks.ts');
const OUT = new URL('../web/src/look-salts.json', import.meta.url), RAW = new URL('../data/raw/', import.meta.url);
const salts = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {}, teams = new Map(), CLEAR = 0.9, APART = 0.6;
/** How far apart each has to be from the men he has played with. Starters are the nine in the field and the batting order. */
const beside = new Map(), together = (names, want) => { const l = [...new Set(names.filter(Boolean))]; for (const a of l) { const s = beside.get(a) ?? new Map(); beside.set(a, s); for (const b of l) if (a !== b) s.set(b, Math.max(want, s.get(b) ?? 0)); } };
for (const dir of readdirSync(RAW)) for (const f of readdirSync(new URL(dir + '/', RAW))) {
  const g = JSON.parse(readFileSync(new URL(`${dir}/${f}`, RAW), 'utf8').replace(/^\uFEFF/, ''));
  for (const side of ['away', 'home']) { const s = teams.get(g[side + 'Team']) ?? new Set(); teams.set(g[side + 'Team'], s); for (const box of ['BatterBox', 'PitcherBox']) for (const p of g[side + box] ?? []) s.add(p.playerName); }
  for (const [bat, field] of [['away', 'home'], ['home', 'away']]) {
    together([...g[bat + 'BatterBox'] ?? [], ...g[bat + 'PitcherBox'] ?? []].map((p) => p.playerName), APART);
    together([...g[bat + 'PAList'].slice(0, 9).map((p) => p.batterName), ...(g[field + 'PAList'].find((p) => p.fielderNames)?.fielderNames ?? [])], CLEAR);
  }
}
const taken = new Map([...teams].map(([t]) => [t, []])), rosterOf = (n) => [...teams].filter(([, s]) => s.has(n)).map(([t]) => t);
for (const [n, s] of Object.entries(salts)) for (const t of rosterOf(n)) taken.get(t).push(lookFor(n, s));
let added = 0;
for (const name of [...new Set([...teams.values()].flatMap((s) => [...s]))].sort()) {
  if (name in salts) continue;
  const mates = rosterOf(name).flatMap((t) => taken.get(t)); let best = [-1, 0];
  for (let s = 0; s < 80; s++) { const l = lookFor(name, s), d = mates.length ? Math.min(...mates.map((m) => distance(l, m))) : 1; if (d > best[0]) best = [d, s]; }
  salts[name] = best[1]; added++; for (const t of rosterOf(name)) taken.get(t).push(lookFor(name, best[1]));
}
const look = new Map(Object.entries(salts).map(([n, s]) => [n, lookFor(n, s)])), changed = new Set(), faces = new Map(), tries = (n) => { if (!faces.has(n)) faces.set(n, Array.from({ length: 1500 }, (_, s) => lookFor(n, s))); return faces.get(n); };
/** How badly a face clashes with the men he starts beside; 0 when it is clear of them all. */
const clash = (n, l, stop = 1e9) => { let c = 0; for (const [m, want] of beside.get(n)) { const d = distance(l, look.get(m)); if (d < want) c += (want + 0.1 - d) ** 2 * (want === CLEAR ? 3 : 1); if (c >= stop) break; } return c; };
/** Pairs too much alike for how often they are seen together, worst first. */
const muddled = () => { const out = []; for (const [a, s] of beside) for (const [b, want] of s) if (a < b) { const d = distance(look.get(a), look.get(b)); if (d < want) out.push([d, a, b, want]); } return out.sort((x, y) => x[0] - x[3] - y[0] + y[3]); };
for (let moved = true; moved; ) { // every change lowers the total, so this ends
  moved = false;
  for (const n of [...new Set(muddled().flatMap(([, a, b]) => [a, b]))]) {
    let c = clash(n, look.get(n)), best = -1; tries(n).forEach((l, s) => { const d = clash(n, l, c); if (d < c - 1e-6) { c = d; best = s; } });
    if (best >= 0) { salts[n] = best; look.set(n, lookFor(n, best)); changed.add(n); moved = true; }
  }
}
writeFileSync(OUT, JSON.stringify(salts));
for (const w of [CLEAR, APART]) { const left = muddled().filter((m) => m[3] === w); console.log(w === CLEAR ? 'start together' : 'play together', 'and closer than', w, ':', left.length, left.slice(0, 4).map(([d, a, b]) => `${a}/${b} ${d.toFixed(2)}`).join(' ')); }
console.log('new faces', changed.size);
for (const [t, s] of teams) { const L = [...s].map((n) => [n, lookFor(n, salts[n])]); let w = [9]; for (let i = 0; i < L.length; i++) for (let j = 0; j < i; j++) { const d = distance(L[i][1], L[j][1]); if (d < w[0]) w = [d, L[i][0], L[j][0]]; } console.log(t, s.size, 'closest pair', w[0].toFixed(2), w[1], w[2]); }
const old = (a, b) => distance(lookFor(a), lookFor(b)).toFixed(2), now = (a, b) => distance(lookFor(a, salts[a]), lookFor(b, salts[b])).toFixed(2);
console.log('added', added, '| 曾頌恩/王威晨', old('曾頌恩', '王威晨'), '->', now('曾頌恩', '王威晨'), '| 李凱威/張政禹', old('李凱威', '張政禹'), '->', now('李凱威', '張政禹'));
