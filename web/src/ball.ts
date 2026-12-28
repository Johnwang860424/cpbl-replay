import * as THREE from 'three';
import { BALL_R } from './flight';

/** The ball as it is drawn. */
export function ballMesh() { const m = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 20, 14), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, emissive: '#ffffff', emissiveIntensity: 0.25 })); m.castShadow = true; return m; }
/** Makes it as large as it has to be to be seen from there. */
export function sizeBall(m: THREE.Mesh, pc: THREE.PerspectiveCamera) { m.scale.setScalar(Math.max(1, (m.position.distanceTo(pc.position) * Math.tan((pc.fov * Math.PI) / 360) * 0.0052) / BALL_R)); } // never less across than 0.52 % of the height of the picture: 2 px at 360, 6 at 1080
/** A trail along the way `f` (from 0 to 1), `n` points long and `r` metres thick. */
export function trail(n: number, r: number, f: (u: number) => THREE.Vector3, col: string, op: number) { return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: n }, (_, i) => f(i / (n - 1)))), n * 2, r, 8), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false })); }
/** Show the part of a trail between k - tail and k. */
export function reveal(o: THREE.Mesh, k: number, tail = 9) { const n = o.geometry.index!.count / 48, a = Math.floor(n * THREE.MathUtils.clamp(k - tail, 0, 1)), e = Math.floor(n * THREE.MathUtils.clamp(k, 0, 1)); o.visible = e > a; o.geometry.setDrawRange(a * 48, (e - a) * 48); }
