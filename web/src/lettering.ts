import * as THREE from 'three';

export const FONT = '"Noto Sans TC","Microsoft JhengHei",sans-serif';

/** A picture of `w` by `h` pixels to put on something. `sharp`: how well it stays readable seen at a slant, 1 for one that always faces the camera. */
export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, sharp = 8) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = sharp; return t;
}

/** Letters as they are sewn on a jersey: in the team's ink, edged with its trim. */
export function letter(g: CanvasRenderingContext2D, s: string, x: number, y: number, px: number, weight: number, ink: string, trim: string) {
  g.font = `${weight} ${px}px ${FONT}`; g.lineJoin = 'round'; g.lineWidth = px * 0.12;
  if (ink !== trim) { g.strokeStyle = trim; g.strokeText(s, x, y); }
  g.fillStyle = ink; g.fillText(s, x, y);
}
