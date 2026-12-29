import type * as THREE from 'three';
import { facingOf, MOUND_H, PITCHER, spotOf } from './diamond.ts';
import { ss, V } from './maths';
import type { Player } from './player';

/** For how long he stands still at first (seconds), and the frame of his delivery at which the ball leaves his hand. */
const SET = 0.5, RELEASE_F = 97;
/** When that is, on the scene's clock. */
export const RELEASE = SET + (RELEASE_F - 1) / 60;
/** Where his hand is then, from where he stands now: poses him for it. */
export function releaseSpot(P: Player, o: THREE.Vector3) { P.pose('pitch_b', RELEASE_F); return P.bonePos('RightHandMiddle3', o); }
/** Frame of his delivery at a moment of the scene. */
export const pitchFrame = (t: number) => Math.min(237, 1 + Math.max(0, t - SET) * 60);
/** The pitcher on the rubber: his delivery, and how he stands after it. The scenes of a plate appearance share their players, and one in which he goes after the ball leaves him where that took him: so he is put back every time. */
export function pitching(P: Player, t: number) { P.unpin(); P.root.position.copy(spotOf(PITCHER)).setY(MOUND_H); P.root.rotation.y = facingOf(PITCHER); P.pose('pitch_b', pitchFrame(t), 'field_idle', P.loop('field_idle', t), ss(3.6, 4.3, t)); }
/** His eyes: on the plate until the pitch is hit or gets there (`contact`), then on the ball. */
export function pitcherLooks(P: Player, t: number, contact: number, ball: THREE.Vector3) { P.look(t < contact ? V(0, 1.1, 0) : ball, t < RELEASE ? 0.9 : ss(RELEASE + 0.25, RELEASE + 0.6, t) * 0.9); }
