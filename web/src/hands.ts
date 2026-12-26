import type { Game, PA } from './plan.ts';
/** Players whose batting side or throwing hand the games do not tell, each with where it was looked up. The game files are made anew by every conversion, so it is kept here. */
import list from './hands.json' with { type: 'json' };
const known: Record<string, { bats?: string; throws?: string; source: string }> = list;

/** Whether a man bats left-handed: as in his latest plate appearance of this game, or his next if he has not batted yet, or as looked up. Right-handed if nobody knows. */
export function batsLeft(game: Game, pa: PA, name: string) {
  const own = game.pas.filter((p) => p.batter === name);
  return ((own.filter((p) => p.i <= pa.i).at(-1) ?? own[0])?.bh ?? known[name]?.bats) === 'L';
}
/** Whether a fielder throws left-handed, and so wears his glove on the right: as looked up, for the games tell it of pitchers only. */
export const throwsLeft = (name: string) => known[name]?.throws === 'L';
