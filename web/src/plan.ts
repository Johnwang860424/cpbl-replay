import * as THREE from 'three';
import { BASES, CATCHER, CENTRE, FIRST, LEFT, PITCHER, SECOND, SHORT, SPOTS, THIRD, zoneCenter } from './diamond.ts';
import { flat } from './maths.ts';
import { clearance, OUTFIELD, rowAt, wallAt } from './outline.ts';

export interface Move { n: string; t: string; out: boolean; run: boolean }
export interface Ev { t: string; pitcher: string; code?: string; type?: string | null; kph?: number | null; x?: number | null; y?: number | null; b?: number; s?: number; moves: Move[]; /** Runners before and after, lead runner first; the bases they held and went to (4 = home). For somebody put out it is the base he was going for, or, when he was picked off, the one he held; on the final event it is null: nobody says where. */ on0: (string | null)[]; on1: (string | null)[]; at: number[]; to: (number | null)[]; /** Pitcher's hand, when he is not the one who finished the plate appearance. */ ph?: string; outs: number; field?: (string | null)[] }
export interface PA {
  i: number; inn: number; half: 0 | 1; batter: string; bh: string; pitcher: string; ph: string; field: (string | null)[] | null; bases0: number; bases1: number; onEnd: (string | null)[];
  score0: [number, number]; score1: [number, number]; outs0: number; outs1: number; result: string; /** Runs the batter is credited with, all on the final event. */ rbi: number; loc: string | null; traj: string | null; hard: string | null; homeWE: number; wpa: number; events: Ev[];
}
export interface Game { id: string; season: string; date: string; stadium: string; away: string; home: string; awayScores: string[]; homeScores: string[]; numbers: { away: Record<string, string>; home: Record<string, string> }; key: number[]; pas: PA[] }

/** What the code of a pitch in the game files means. */
interface Code { /** On the pitch panel. */ said: string; /** What the batter does about it: lets it go, misses, or touches it, into the mitt (tip), foul or fair. */ bat: 'take' | 'miss' | 'tip' | 'foul' | 'fair'; bunt?: true; /** The umpire calls it a strike with his arm, unless it is the third or somebody comes home on it. */ signal?: true; /** In the caption, when it is the third strike. */ out?: string }
const CODES: Record<string, Code> = {
  B: { said: '壞球', bat: 'take' }, S: { said: '好球', bat: 'take', signal: true, out: '沒有揮棒，被三振' },
  SW: { said: '揮空', bat: 'miss', signal: true, out: '揮棒落空' }, TRY_BUNT: { said: '觸擊落空', bat: 'miss', bunt: true, signal: true, out: '揮棒落空' },
  FT: { said: '擦棒被捕', bat: 'tip', signal: true, out: '擦棒被捕，三振出局' },
  F: { said: '界外', bat: 'foul' }, FOUL_BUNT: { said: '觸擊界外', bat: 'foul', bunt: true, out: '兩好球後觸擊界外，三振出局' },
  H: { said: '擊出', bat: 'fair' }, BUNT: { said: '觸擊', bat: 'fair', bunt: true },
};
export const codeOf = (ev?: Ev): Code | undefined => CODES[ev?.code ?? ''];

export const HITS: Record<string, string> = { '1B': '一壘安打', '2B': '二壘安打', '3B': '三壘安打', HR: '全壘打', IHR: '場內全壘打' };
export const isHit = (p: PA) => p.result in HITS && !!p.loc;
export const lastPitch = (p: PA) => { for (let i = p.events.length - 1; i >= 0; i--) if (p.events[i].t === 'PITCH') return p.events[i]; return undefined; };
/** Occupied bases, lead runner first. */
export const basesOf = (mask: number) => [3, 2, 1].filter((b) => mask & (1 << (b - 1)));
/** The other way round: bases as a mask. Home (4) and nowhere (null) are not in it. */
export const maskOf = (bases: (number | null)[]) => bases.reduce<number>((m, b) => (b && b < 4 ? m | (1 << (b - 1)) : m), 0);

/** The event that ends the plate appearance (not always a pitch: intentional walks, pick-offs). */
export const finalEvent = (p: PA) => { for (let i = p.events.length - 1; i >= 0; i--) if (p.events[i].t !== 'SUB') return p.events[i]; return undefined; };
/** Outs before an event: its `outs` count the ones made on it. */
export const outsBefore = (e: Ev) => e.outs - e.moves.filter((m) => m.out).length;
/** Runs of the batting side before event `i`: `score0` is the score before the final event. */
export const runsBefore = (p: PA, i: number) => p.score0[p.half] - p.events.slice(i, p.events.indexOf(finalEvent(p)!)).flatMap((e) => e.moves).filter((m) => m.run).length;
export const QUIET: Record<string, string> = { SO: '三振', uBB: '四壞球保送', IBB: '故意四壞保送', HBP: '觸身球保送' };
/** Balls in play that are not hits. */
export const FIELDED: Record<string, string> = { FO: '飛球接殺', GO: '滾地出局', GIDP: '雙殺打', FC: '野手選擇', SH: '犧牲觸擊', SF: '高飛犧牲打', E: '失誤上壘', SH_E: '犧牲觸擊與失誤', SH_FC: '犧牲觸擊與野手選擇', GIDP_E: '雙殺打與失誤', SF_E: '高飛犧牲打與失誤', ID: '妨礙守備' };
/** The ball was put in play and we know where it went. */
export const inPlay = (p: PA) => !!p.loc && !!lastPitch(p) && (p.result in HITS || p.result in FIELDED);
const outOn = (p: PA, n: string) => !!finalEvent(p)?.moves.some((m) => m.n === n && m.out);
/** Caught in the air: a fly-ball out that retired the batter. */
const isCaught = (p: PA) => (p.result === 'FO' || p.result === 'SF') && outOn(p, p.batter);
const RAN: Record<string, string> = { SB: '盜壘成功', CS: '盜壘失敗', CS_E: '盜壘失誤上壘', PO: '牽制出局', ADVANCE: '推進' };
export const ranLabel = (m: Move) => (m.t === 'ADVANCE' && m.out ? '推進出局' : RAN[m.t] ?? '推進');
/** The inning ended on the bases with the batter still up. */
export const ranOut = (p: PA) => (p.result ? undefined : finalEvent(p)?.moves.find((m) => m.out && m.n !== p.batter));
/** Can this plate appearance be shown yet? */
export const playable = (p: PA) => inPlay(p) || !!ranOut(p) || (p.result in QUIET && !!finalEvent(p) && (p.result === 'IBB' || !!lastPitch(p)));
export const labelOf = (p: PA) => HITS[p.result] ?? QUIET[p.result] ?? (p.result === 'FO' ? { L: '平飛球接殺', P: '內野高飛接殺' }[p.traj ?? ''] : undefined) ?? FIELDED[p.result] ?? (ranOut(p) ? ranLabel(ranOut(p)!) : p.result);

/** One runner's journey on this ball: 0 = the batter's box, 4 = home. */
export interface Leg { name: string | null; from: number; to: number; /** Thrown or tagged out on the way to `to`. */ out: boolean; /** How he moved, if not on a batted ball. */ how?: string }
const movesOf = (ev: Ev, n: string | null) => ev.moves.filter((m) => n && m.n === n && m.t !== 'PA');
const ranLeg = (ev: Ev, i: number): Leg => {
  const name = ev.on0[i], from = ev.at[i], ms = movesOf(ev, name), out = ms.some((m) => m.out), how = ms.find((m) => m.t !== 'ADVANCE')?.t ?? ms[0]?.t;
  return { name, from, to: ev.to[i] ?? (how === 'PO' ? from : out ? Math.min(4, from + 1) : from), out, how };
};
/** Runners on a pitch, or between pitches, that did not end the plate appearance. */
export const legsAt = (ev: Ev): Leg[] => ev.on0.map((_, i) => ranLeg(ev, i));
export function legsOf(pa: PA): Leg[] {
  const ev = finalEvent(pa)!, end = basesOf(pa.bases1), out = new Set(ev.moves.filter((m) => m.out).map((m) => m.n)), legs = legsAt(ev);
  if (ranOut(pa)) return legs;
  const dest = (n: string, from: number) => { const i = pa.onEnd.indexOf(n); return i >= 0 ? end[i] : from; };
  const took = { '1B': 1, '2B': 2, '3B': 3, uBB: 1, IBB: 1, HBP: 1, SO: 1, IHR: 4, HR: 4 }[pa.result] ?? 1, gone = out.has(pa.batter);
  if (pa.result !== 'SO' || pa.onEnd.includes(pa.batter)) legs.push({ name: pa.batter, from: 0, to: ev.moves.some((m) => m.n === pa.batter && m.run) ? 4 : gone ? (pa.result in HITS || /E$/.test(pa.result) ? Math.min(4, took + 1) : 1) : dest(pa.batter, took), out: gone });
  // doubled off on a caught ball: nothing says where, so he is not sent anywhere
  if (isCaught(pa)) { legs.forEach((l) => { if (l.from && l.out) l.to = l.from; }); return legs; }
  // the data does not say where a runner was retired: assume the base he was forced to try for, or one more for each
  // advance he made safely first
  const tries = (l: Leg) => movesOf(ev, l.name).filter((m) => m.t === 'ADVANCE').length;
  for (let i = 0; i < legs.length - 1; i++) if (legs[i].out && !/^(CS|PO)/.test(legs[i].how ?? '')) legs[i].to = Math.min(4, Math.max(legs[i].from + took, legs[i].from + tries(legs[i]), legs[i + 1].to + 1), i ? Math.max(legs[i - 1].to, legs[i].from + 1) : 4);
  // a handful of records list pinch runners out of order; nobody may pass the runner ahead
  const safe = legs.filter((l) => !l.out), to = safe.map((l) => l.to).sort((a, b) => b - a); safe.forEach((l, i) => { l.to = Math.max(l.from, to[i]); });
  return legs;
}

/** Where the ball goes and who gets it. Times are seconds after contact. */
export interface BallPlan {
  grounder: boolean; homer: boolean;
  /** First touch-down (or the seat it reaches) and when. */
  land: THREE.Vector3; hang: number;
  /** Where it is picked up, when it stops there, and when the fielder has it. */
  pick: THREE.Vector3; rest: number; wall: THREE.Vector3 | null;
  fielder: number; reach: number;
  /** Taken in the air; cut off by an infielder. */
  caught: boolean; cut: boolean;
  /** The recorded zone, for the glow on the grass. */
  zone: THREE.Vector3;
}
/** Which way a ball coming down at `land` is from the plate, as a point out there: straight behind it for one that comes down on it. */
export const outward = (land: THREE.Vector3) => (Math.hypot(land.x, land.z) > 4 ? land : flat(0, 5));
/** Where a man stands to take a fly ball coming down at `land`: just behind it, facing the plate. */
export function campSpot(land: THREE.Vector3, who: number) {
  if (who === CATCHER) return land.clone().add(flat(0, 0.65));
  return land.clone().addScaledVector(outward(land).clone().normalize(), 0.65);
}
/** Seconds after contact before whoever fields the ball sets off. */
export const REACT = 0.35;
/** The same for each position: the catcher has to get up first. */
export const reaction = (who: number) => (who === CATCHER ? 0.95 : REACT);
function jitter(seed: number) { const s = Math.sin(seed * 127.1) * 43758.5453; return s - Math.floor(s) - 0.5; }

/** Where a home run toward `dir` comes down, `far` metres behind the wall there or as near that as there is a row to land on in the open, and how high that row is: in the lowest deck up to a metre before the one that hangs over it, or in that from its second row on. */
export function inStands(dir: THREE.Vector3, wallR: number, far: number) {
  const [low, mid] = OUTFIELD, at = (d: number) => dir.clone().multiplyScalar(wallR + d), row = (t: typeof low, d: number) => { const p = at(d); return rowAt(t, p.x, p.z); };
  let edge = 0; while (edge < 16 && !row(mid, edge)) edge += 0.1; // where the upper of the two begins, if there is any
  for (let off = 0; off < 30; off += 0.1) for (const d of [far - off, far + off]) { const r = d > edge + 1 ? row(mid, d) : d > 0 && d < edge - 1 ? row(low, d) : null; if (r) return { p: at(d), y: r.y }; }
  throw new Error(`No row for a home run toward ${dir.toArray()}`);
}
export function planBall(pa: PA): BallPlan {
  const homer = pa.result === 'HR', zone = zoneCenter(pa.loc!); zone.x += jitter(pa.i + 1) * 2.4; zone.z += jitter(pa.i + 77) * 2.4;
  const dir = zone.clone().normalize(), wallR = wallAt(zone.x, zone.z), hard = pa.hard ?? 'M';
  if (homer) {
    const { p, y } = inStands(dir, wallR, THREE.MathUtils.clamp(zone.length() - wallR, 3.5, 13));
    const hang = pa.traj === 'L' ? 3.6 : 4.4, chase = p.clone().setLength(wallR - 2.2), fielder = nearest(chase, true);
    return { grounder: false, homer, land: p.setY(y + 0.6), hang, pick: chase, rest: hang, wall: null, fielder, reach: hang, caught: false, cut: false, zone: chase };
  }
  const r = Math.min(zone.length(), wallR - 1.5), outfield = r > 50;
  if (isCaught(pa)) {
    const who = nearest(dir.clone().multiplyScalar(r), outfield, r > 8), [, sx, sz] = SPOTS[who], land = dir.clone().multiplyScalar(r), to = flat(sx - land.x, sz - land.z), gap = to.length();
    land.addScaledVector(to.normalize(), Math.min(gap * (pa.traj === 'L' && !outfield ? 0.85 : 0.6), outfield ? 4 : pa.traj === 'L' ? 4.5 : 2.2)); // somewhere in the zone he can get to
    const at = campSpot(land, who), d = Math.hypot(at.x - sx, at.z - sz), natural = pa.traj === 'L' ? Math.max(0.5, r / 34) : pa.traj === 'P' ? 3.8 : 2.6 + r / 42, hang = Math.max(natural, who === CATCHER ? 2.6 : 0, reaction(who) + 0.35 + (d < 2.2 ? 0.45 : d < 4.5 ? Math.sqrt((d + 1.7) / 3) : 1.43 + (d - 4.5) / 8.4)); // time to run there and set himself
    return { grounder: false, homer, land, hang, pick: land.clone(), rest: hang, wall: null, fielder: who, reach: hang, caught: true, cut: false, zone: dir.clone().multiplyScalar(r) };
  }
  if (!isHit(pa) && (pa.traj === 'G' || pa.traj == null || !/^(E|SF_E|FO)$/.test(pa.result))) { // an infielder steps into its path
    let who = PITCHER, s = r, best = 1e9;
    SPOTS.slice(0, LEFT).forEach(([, x, z], i) => { if ((i === PITCHER && r > 20) || (i === CATCHER && r > 12)) return; const q = THREE.MathUtils.clamp(x * dir.x + z * dir.z, r * 0.6, r), d = Math.hypot(x - dir.x * q, z - dir.z * q); if (d < best) { best = d; who = i; s = q; } });
    const bunt = !!codeOf(lastPitch(pa))?.bunt && r < 25, v = bunt ? 7 : { S: 14, M: 22, H: 29 }[hard] ?? 22, b = Math.min(s * (bunt ? 0.2 : 0.4), 14), hang = b / Math.max(bunt ? 8 : 18, v * 1.2), rest = hang + (s - b) / v, reach = Math.max(rest, (who === CATCHER ? 1 : 0) + REACT + 0.55 + best / 7); // the catcher gets 0.4 s more here than in `reaction`
    return { grounder: true, homer, land: dir.clone().multiplyScalar(b), hang, pick: dir.clone().multiplyScalar(s), rest: bunt ? rest : reach, wall: null, fielder: who, reach, caught: false, cut: true, zone: dir.clone().multiplyScalar(r) };
  }
  if (pa.traj === 'G') {
    const pick = dir.clone().multiplyScalar(r), b = Math.min(r * 0.35, 14), v = { S: 10, M: 20, H: 26 }[hard] ?? 20, hang = b / Math.max(16, v * 1.25), rest = hang + (r - b) / v;
    return finish({ grounder: true, homer, land: dir.clone().multiplyScalar(b), hang, pick, rest, wall: null }, outfield);
  }
  const land = dir.clone().multiplyScalar(r), hang = pa.traj === 'L' ? Math.max(0.5, r / 36) : pa.traj === 'P' ? 3.6 : 2.5 + r / 45;
  const extra = { '2B': 9, '3B': 14, IHR: 18 }[pa.result] ?? 0, roll = (pa.traj === 'L' ? 3 + r * 0.09 : 2 + r * 0.045) + (outfield ? extra : 0);
  let pick = dir.clone().multiplyScalar(r + roll), wall: THREE.Vector3 | null = null, dist = roll;
  if (r + roll > wallR - 0.4) { wall = dir.clone().multiplyScalar(wallR); wall.addScaledVector(clearance(wall.x, wall.z).out, -0.15); /* straight off it: down the lines the ball may come in nearly along the wall */ pick = dir.clone().multiplyScalar(wallR - 4.2).add(flat(-dir.z, dir.x).multiplyScalar(jitter(pa.i + 5) * 5)); dist = wallR - r + 4; } // comes back some 4 m off the wall
  // a hit has to look like one: bring it down before anybody could have run under it
  const spot = SPOTS[nearest(land, outfield)], soon = REACT + Math.hypot(land.x - spot[1], land.z - spot[2]) / 6.4, fall = THREE.MathUtils.clamp(soon, Math.max(0.45, r / 42), hang);
  return finish({ grounder: false, homer, land, hang: fall, pick, rest: fall + 0.6 + dist / 9, wall }, outfield);
}
function nearest(p: THREE.Vector3, outfield: boolean, far = p.length() > 19) {
  let best = 1e9, who = CENTRE;
  SPOTS.forEach(([, x, z], i) => { if (outfield ? i < LEFT : i >= LEFT || (i === PITCHER && far) || (i === CATCHER && p.length() > 19)) return; const d = Math.hypot(p.x - x, p.z - z); if (d < best) { best = d; who = i; } });
  return who;
}
function finish(b: Omit<BallPlan, 'fielder' | 'reach' | 'caught' | 'cut' | 'zone'>, outfield: boolean): BallPlan {
  const { gap, out } = clearance(b.pick.x, b.pick.z); if (gap < 1.5) b.pick.addScaledVector(out, gap - 1.5); // room for the man who picks it up and then pulls up, a little nearer to it. Straight across: along the line from home a side wall may seem far off when it is right beside him
  const fielder = nearest(b.pick, outfield || b.pick.length() > 52), [, x, z] = SPOTS[fielder], d = Math.hypot(b.pick.x - x, b.pick.z - z);
  return { ...b, fielder, reach: Math.max(b.rest, REACT + 0.5 + d / 7.2), caught: false, cut: false, zone: b.grounder ? b.pick : b.land };
}

/** Forced to run on a grounder that ended the inning: the data leaves him where he was, but nobody stands still. */
export const cutShort = (pa: PA, leg: Leg, legs: Leg[]) => !isHit(pa) && !isCaught(pa) && pa.outs1 === 3 && leg.from > 0 && leg.to === leg.from && !leg.out && legs.filter((l) => l.from < leg.from).length === leg.from;

/** Who covers which base while the ball is in play. */
export function covers(ball: BallPlan): [number, number][] {
  if (ball.caught) return []; const side = ball.pick.x, second = side > 0 ? SHORT : SECOND;
  return ([[FIRST, 1], [second, 2], [THIRD, 3]] as [number, number][]).filter(([who]) => who !== ball.fielder);
}
/** Where he stands for it. `cut`: the side he comes from when a man may be forced there. */
export const coverSpot = (base: number, cut = 0) => BASES[base].clone().add(base === 1 ? flat(-2.2, 0.6) : base === 2 ? (cut ? (cut > 0 ? flat(1.6, -1) : flat(-1.7, 0.6)) : flat(0, 1.7)) : flat(2.2, 0.6));

/** Runs per half-inning before plate appearance `upto`, with a 0 for the one it is in. */
export function lineScore(game: Game, upto: number) {
  const rows: (number | null)[][] = [[], []], was = [0, 0]; // score0 already holds runs from earlier in the plate appearance
  for (const p of game.pas) {
    if (p.i > upto) break; const row = rows[p.half]; while (row.length < p.inn) row.push(0);
    if (p.i < upto) { row[p.inn - 1] = (row[p.inn - 1] ?? 0) + (p.score1[p.half] - was[p.half]); was[p.half] = p.score1[p.half]; }
  }
  return rows;
}
export const walkOff = (p: PA) => p.half === 1 && p.inn >= 9 && p.score0[1] <= p.score0[0] && p.score1[1] > p.score1[0];
