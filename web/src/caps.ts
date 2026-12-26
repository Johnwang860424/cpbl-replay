import * as THREE from 'three';
import { letter } from './lettering';
import type { Team } from './player';

/** The cap's picture in centimetres, as caps.py lays it out: x from the left, y from the bottom. The band is [left, right, top]. */
const WIDE = 768 / 17.25, HIGH = 480 / 17.25, CROWN_FROM = 10, FRONT = WIDE / 4, BAND = [24, 41, 2.6];
/** How tall the letter in front is, and how far its middle is above the edge, in centimetres. */
const LETTER_TALL = 5.2, LETTER_UP = 4.4;
/** A white spot in the picture, for whatever shares the light version's one material without a picture of its own. */
export const WHITE = [1022 / 1024, 639 / 640] as const;

const made = new Map<string, THREE.CanvasTexture>();
const shade = (hex: string) => { const c = new THREE.Color(hex); return 0.3 * c.r + 0.6 * c.g + 0.1 * c.b; };

/**
 * A team's cap: crown and brim in its colours over the picture of the cloth, and the first character of its name in front.
 * A left-hander is a mirrored model, so his letter is drawn mirrored to read correctly. Everybody in the same cap shares one.
 */
export function capTexture(t: Team, mirror: boolean, cloth: THREE.Texture | null) {
  const key = JSON.stringify([t, mirror, !!cloth]); let tex = made.get(key); if (tex) return tex;
  const W = cloth ? 1024 : 512, cm = W / WIDE, H = Math.round(HIGH * cm), edge = (HIGH - CROWN_FROM) * cm, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
  g.fillStyle = t.trim; g.fillRect(0, 0, W, H); g.fillStyle = t.cap; g.fillRect(0, 0, W, edge);
  g.fillStyle = '#17191d'; g.fillRect((BAND[0] - 0.2) * cm, (HIGH - BAND[2] - 0.2) * cm, (BAND[1] - BAND[0] + 0.4) * cm, H);
  if (cloth) { g.globalCompositeOperation = 'multiply'; g.drawImage(cloth.image as CanvasImageSource, 0, 0, W, H); g.globalCompositeOperation = 'source-over'; }
  const x = FRONT * cm, ink = Math.abs(shade(t.ink) - shade(t.cap)) > 0.1 ? t.ink : t.jersey; // the jersey's own colour where its ink would not show on the cap
  g.save(); if (mirror) { g.translate(2 * x, 0); g.scale(-1, 1); } g.textAlign = 'center'; g.textBaseline = 'middle';
  letter(g, t.name[0], x, edge - LETTER_UP * cm, LETTER_TALL * cm, 800, ink, ink === t.ink ? t.trim : ink); g.restore();
  g.fillStyle = '#fff'; g.fillRect(W - 4, H - 4, 4, 4);
  tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.userData.shared = true; made.set(key, tex); return tex;
}
