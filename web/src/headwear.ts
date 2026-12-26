import * as THREE from 'three';
import { letter } from './lettering';
import type { Team } from './player';

/** The cap's picture in centimetres, as caps.py lays it out: x from the left, y from the bottom. The band is [left, right, top]. */
const WIDE = 768 / 17.25, HIGH = 480 / 17.25, CROWN_FROM = 10, FRONT = WIDE / 4, BAND = [24, 41, 2.6];
/** How tall the letter in front of a cap is, and how far its middle is above the edge, in centimetres. */
const CAP_LETTER = 5.2, LETTER_UP = 4.4;
/** The square in front of a helmet that has a picture, as helmets.py lays it out, and the letter in its middle. */
const SQUARE = 13, HELMET_LETTER = 4.9;
/** A white spot in the cap's picture, for whatever shares the light version's one material without a picture of its own. */
export const WHITE = [1022 / 1024, 639 / 640] as const;

const made = new Map<string, THREE.CanvasTexture>();
const shade = (hex: string) => { const c = new THREE.Color(hex); return 0.3 * c.r + 0.6 * c.g + 0.1 * c.b; };

const picture = (key: string, W: number, H: number, draw: (g: CanvasRenderingContext2D) => void) => {
  let tex = made.get(key); if (tex) return tex;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; draw(cv.getContext('2d')!);
  tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.userData.shared = true; made.set(key, tex); return tex;
};
/**
 * The first character of the team's name, in the ink of the jersey, or the jersey's own colour where the ink would not show on the cap.
 * Whoever bats or throws left is a mirrored model, so his is drawn mirrored to read correctly.
 */
const front = (g: CanvasRenderingContext2D, t: Team, mirror: boolean, x: number, y: number, px: number) => {
  const ink = Math.abs(shade(t.ink) - shade(t.cap)) > 0.1 ? t.ink : t.jersey;
  g.save(); if (mirror) { g.translate(2 * x, 0); g.scale(-1, 1); } g.textAlign = 'center'; g.textBaseline = 'middle'; letter(g, t.name[0], x, y, px, 800, ink, ink === t.ink ? t.trim : ink); g.restore();
};

/** A team's batting helmet, all in the colour of its cap. Everybody in the same helmet shares one, and so it is with caps. */
export const helmetTexture = (t: Team, mirror: boolean, fine: boolean) => {
  const W = fine ? 512 : 256; return picture(JSON.stringify(['helmet', t, mirror, fine]), W, W, (g) => { g.fillStyle = t.cap; g.fillRect(0, 0, W, W); front(g, t, mirror, W / 2, W / 2, (HELMET_LETTER / SQUARE) * W); });
};

/** A team's cap: crown and brim in its colours over the picture of the cloth, with the letter in front. */
export function capTexture(t: Team, mirror: boolean, cloth: THREE.Texture | null) {
  const W = cloth ? 1024 : 512, cm = W / WIDE, H = Math.round(HIGH * cm), edge = (HIGH - CROWN_FROM) * cm;
  return picture(JSON.stringify(['cap', t, mirror, !!cloth]), W, H, (g) => {
    g.fillStyle = t.trim; g.fillRect(0, 0, W, H); g.fillStyle = t.cap; g.fillRect(0, 0, W, edge);
    g.fillStyle = '#17191d'; g.fillRect((BAND[0] - 0.2) * cm, (HIGH - BAND[2] - 0.2) * cm, (BAND[1] - BAND[0] + 0.4) * cm, H);
    if (cloth) { g.globalCompositeOperation = 'multiply'; g.drawImage(cloth.image as CanvasImageSource, 0, 0, W, H); g.globalCompositeOperation = 'source-over'; }
    front(g, t, mirror, FRONT * cm, edge - LETTER_UP * cm, CAP_LETTER * cm);
    g.fillStyle = '#fff'; g.fillRect(W - 4, H - 4, 4, 4);
  });
}
