import type { Team } from './player';

/** What the umpires wear. */
export const CREW: Team = { name: '  ', jersey: '#1d2128', trim: '#0e1014', ink: '#1d2128', pants: '#5d6269', cap: '#0e1014' };
const TEAMS: Record<string, Team> = {
  中信兄弟: { name: '兄弟', jersey: '#f3b200', trim: '#14213f', ink: '#14213f', pants: '#d3d0c6', cap: '#14213f' },
  味全龍: { name: '味全', jersey: '#b3141f', trim: '#1a1d24', ink: '#ffffff', pants: '#a9adb2', cap: '#9c0f19' },
  '統一7-ELEVEn獅': { name: '統一', jersey: '#e2601a', trim: '#1b2a24', ink: '#ffffff', pants: '#dcdad2', cap: '#1f4a35' },
  樂天桃猿: { name: '樂天', jersey: '#e9e6df', trim: '#6d1230', ink: '#6d1230', pants: '#e4e1da', cap: '#6d1230' },
  富邦悍將: { name: '富邦', jersey: '#1f5fb4', trim: '#10203f', ink: '#ffffff', pants: '#c9ccd1', cap: '#10203f' },
  台鋼雄鷹: { name: '台鋼', jersey: '#0c5a4c', trim: '#0a2b27', ink: '#e8c34a', pants: '#d8d4c4', cap: '#0a2b27' },
};
/** How a team is dressed. One that is not known here wears blue, with the start of its name on the chest. */
export const team = (n: string) => TEAMS[n] ?? { name: n.slice(0, 2), jersey: '#3f6fb0', trim: '#14213f', ink: '#ffffff', pants: '#d3d0c6', cap: '#14213f' };
/** Team colours stepped to read as lines on the dark panel. */
const LINES: Record<string, string> = { 中信兄弟: '#c89200', 味全龍: '#e0484c', '統一7-ELEVEn獅': '#f07a35', 樂天桃猿: '#d98aa2', 富邦悍將: '#5b97e6', 台鋼雄鷹: '#2fa68c' };
/** Colour of a team's line, in a game against the other. */
export const lineOf = (n: string, game: { home: string; away: string }) => LINES[n] ?? (team(game.home).jersey === team(game.away).jersey && n === game.away ? '#d9774a' : team(n).jersey);
