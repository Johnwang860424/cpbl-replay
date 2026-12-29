/** Name and colour of each pitch type. The colours can be told apart side by side (but FS has that of FO, and EP that of KN), from the white of the ball and from the grass; the dark numbers on the marks have to stay readable on every one. */
export const PITCH: Record<string, [string, string]> = {
  FF: ['四縫線速球', '#ff4d4d'], SI: ['伸卡／二縫', '#ff9a3c'], FC: ['卡特球', '#ff85b8'], SL: ['滑球', '#f7d40f'], SW: ['橫掃球', '#b9b592'],
  CU: ['曲球', '#4cc3ff'], CH: ['變速球', '#46cc4e'], FO: ['指叉球', '#7de8df'], FS: ['快速指叉', '#7de8df'], KN: ['蝴蝶球', '#b48cff'], EP: ['小便球', '#b48cff'],
};
/** The colour a pitch is drawn in, white when its type is not known. */
export const colorOf = (type?: string | null) => PITCH[type ?? '']?.[1] ?? '#ffffff';
