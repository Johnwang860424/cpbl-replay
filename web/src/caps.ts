import * as THREE from 'three';
import type { Team } from './player';

export const FONT = '"Noto Sans TC","Microsoft JhengHei",sans-serif';

/** Letters as they are sewn on a jersey: in the team's ink, edged with its trim. */
export function letter(g: CanvasRenderingContext2D, s: string, x: number, y: number, px: number, weight: number, ink: string, trim: string) {
  g.font = `${weight} ${px}px ${FONT}`; g.lineJoin = 'round'; g.lineWidth = px * 0.12;
  if (ink !== trim) { g.strokeStyle = trim; g.strokeText(s, x, y); }
  g.fillStyle = ink; g.fillText(s, x, y);
}

/** The parts of the cap's picture (caps.py draws it), as shares of its width and height from the top left. */
const CAP = { edge: 1 - 230 / 640, front: 0.25, band: [24 / 44.5, 1 - 60 / 640, 0.5, 60 / 640], cm: 23 / 1024 };
/** How tall the letter in front is, and how far its middle is above the edge, in centimetres. */
const TALL = 5.2, UP = 4.4;
/** A white spot in the picture, for whatever shares the light version's one material without a picture of its own. */
export const WHITE = [1022 / 1024, 639 / 640] as const;

const made = new Map<string, THREE.CanvasTexture>();
const shade = (hex: string) => { const c = new THREE.Color(hex); return 0.3 * c.r + 0.6 * c.g + 0.1 * c.b; };

/**
 * A team's cap: crown and brim in its colours over the picture of the cloth, and the first character of its name in front.
 * A left-hander is a mirrored model, so his letter is drawn mirrored to read correctly. Everybody in the same cap shares one.
 */
export function capTexture(t: Team, mirror: boolean, cloth: THREE.Texture | null) {
  const key = `${t.name} ${t.cap} ${mirror} ${!!cloth}`; let tex = made.get(key); if (tex) return tex;
  const W = cloth ? 1024 : 512, H = W * 0.625, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
  g.fillStyle = t.trim; g.fillRect(0, 0, W, H); g.fillStyle = t.cap; g.fillRect(0, 0, W, CAP.edge * H);
  g.fillStyle = '#17191d'; g.fillRect(CAP.band[0] * W, CAP.band[1] * H, CAP.band[2] * W, CAP.band[3] * H);
  if (cloth) { g.globalCompositeOperation = 'multiply'; g.drawImage(cloth.image as CanvasImageSource, 0, 0, W, H); g.globalCompositeOperation = 'source-over'; }
  const px = TALL * CAP.cm * W, x = CAP.front * W, y = CAP.edge * H - UP * CAP.cm * W, ink = Math.abs(shade(t.ink) - shade(t.cap)) > 0.1 ? t.ink : t.jersey; // the jersey's own colour where its ink would not show on the cap
  g.save(); if (mirror) { g.translate(2 * x, 0); g.scale(-1, 1); } g.textAlign = 'center'; g.textBaseline = 'middle';
  letter(g, t.name[0], x, y, px, 800, ink, ink === t.ink ? t.trim : ink); g.restore();
  g.fillStyle = '#fff'; g.fillRect(W - 4, H - 4, 4, 4);
  tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.userData.shared = true; made.set(key, tex); return tex;
}
