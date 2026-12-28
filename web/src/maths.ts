import * as THREE from 'three';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** 0 up to `a`, 1 from `b` on, and eased in between. */
export const ss = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Angle folded into -PI..PI. */
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
