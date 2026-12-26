export const FONT = '"Noto Sans TC","Microsoft JhengHei",sans-serif';

/** Letters as they are sewn on a jersey: in the team's ink, edged with its trim. */
export function letter(g: CanvasRenderingContext2D, s: string, x: number, y: number, px: number, weight: number, ink: string, trim: string) {
  g.font = `${weight} ${px}px ${FONT}`; g.lineJoin = 'round'; g.lineWidth = px * 0.12;
  if (ink !== trim) { g.strokeStyle = trim; g.strokeText(s, x, y); }
  g.fillStyle = ink; g.fillText(s, x, y);
}
