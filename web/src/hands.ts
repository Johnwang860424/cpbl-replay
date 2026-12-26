import type { Game, PA } from './plan.ts';
/** Players whose side the games do not tell, each with where it was looked up. The game files are made anew by every conversion, so it is kept here. */
import known from './hands.json' with { type: 'json' };

/** Whether a man bats left-handed: as in his latest plate appearance of this game, or his next if he has not batted yet, or as looked up. Right-handed if nobody knows. */
export function batsLeft(game: Game, pa: PA, name: string) {
  const own = game.pas.filter((p) => p.batter === name), side = (own.filter((p) => p.i <= pa.i).at(-1) ?? own[0])?.bh ?? (known as Record<string, { bats: string; source: string }>)[name]?.bats;
  return side === 'L';
}
