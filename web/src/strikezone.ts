import * as THREE from 'three';
import { PLATE_Z, STRIKE } from './diamond.ts';
import { FONT } from './lettering';

/** A pitch already thrown in this plate appearance, for the marks left on the strike zone. */
export interface Mark { n: number; at: THREE.Vector3; color: string }

/** The strike zone drawn over the plate, with a numbered mark where each pitch crossed it. */
export class StrikeZone {
  readonly group = new THREE.Group();
  /** `marks`: of the pitches before this one, a little fainter. */
  constructor(marks: Mark[]) {
    const line = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }), thin = line.clone(); thin.opacity = 0.3;
    const bar = (w: number, h: number, x: number, y: number, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.position.set(x, y, 0); this.group.add(o); };
    const { wide, high } = STRIKE; for (const k of [-1, 1]) { bar(wide, 0.01, 0, (k * high) / 2, line); bar(0.01, high, (k * wide) / 2, 0, line); bar(wide, 0.005, 0, (k * high) / 6, thin); bar(0.005, high, (k * wide) / 6, 0, thin); }
    this.group.position.set(0, STRIKE.middle, PLATE_Z); marks.forEach((m) => this.mark(m, 0.62));
  }
  /** Leaves a mark, and hands it over. */
  mark(m: Mark, opacity: number) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 96; const g = cv.getContext('2d')!; g.fillStyle = m.color; g.beginPath(); g.arc(48, 48, 44, 0, 7); g.fill(); g.lineWidth = 5; g.strokeStyle = '#ffffff'; g.stroke();
    g.fillStyle = '#10141c'; g.font = `800 54px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(m.n), 48, 51);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; const o = new THREE.Mesh(new THREE.PlaneGeometry(0.082, 0.082).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
    o.position.set(m.at.x, m.at.y - STRIKE.middle, -0.003 * m.n); this.group.add(o); return o;
  }
}
