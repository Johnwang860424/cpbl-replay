// Pick one fixed look per player so team-mates are easy to tell apart.
//   node pipeline/assign-looks.mjs            (run from web/, reads ../data/raw)
// Existing assignments are kept; only new names are added, so nobody's face changes between runs.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
const { lookFor, lookDistance: distance } = await import('../web/src/looks.ts');
const OUT = new URL('../web/src/look-salts.json', import.meta.url), RAW = new URL('../data/raw/', import.meta.url);
const salts = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {}, teams = new Map();
for (const dir of readdirSync(RAW)) for (const f of readdirSync(new URL(dir + '/', RAW))) {
  const g = JSON.parse(readFileSync(new URL(`${dir}/${f}`, RAW), 'utf8').replace(/^\uFEFF/, ''));
  for (const side of ['away', 'home']) { const s = teams.get(g[side + 'Team']) ?? new Set(); teams.set(g[side + 'Team'], s); for (const box of ['BatterBox', 'PitcherBox']) for (const p of g[side + box] ?? []) s.add(p.playerName); }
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
writeFileSync(OUT, JSON.stringify(salts));
for (const [t, s] of teams) { const L = [...s].map((n) => [n, lookFor(n, salts[n])]); let w = [9]; for (let i = 0; i < L.length; i++) for (let j = 0; j < i; j++) { const d = distance(L[i][1], L[j][1]); if (d < w[0]) w = [d, L[i][0], L[j][0]]; } console.log(t, s.size, 'closest pair', w[0].toFixed(2), w[1], w[2]); }
const old = (a, b) => distance(lookFor(a), lookFor(b)).toFixed(2), now = (a, b) => distance(lookFor(a, salts[a]), lookFor(b, salts[b])).toFixed(2);
console.log('added', added, '| 曾頌恩/王威晨', old('曾頌恩', '王威晨'), '->', now('曾頌恩', '王威晨'), '| 李凱威/張政禹', old('李凱威', '張政禹'), '->', now('李凱威', '張政禹'));
