import * as THREE from 'three';

/** Metres. Home plate at origin, centre field toward -Z, first base toward +X. */
export const BASE = 27.432 / Math.SQRT2;
export const MOUND_Z = -18.44;
export const MOUND_H = 0.254;
/** Index 0 is home, 1-3 the bases. Home is the middle of the plate, where a runner's foot should land. */
export const BASES = [new THREE.Vector3(0, 0, -0.22), new THREE.Vector3(BASE, 0, -BASE), new THREE.Vector3(0, 0, -2 * BASE), new THREE.Vector3(-BASE, 0, -BASE)];
/** Position label, x, z in scoring order: spots[i] is position i + 1. */
export const SPOTS: [string, number, number][] = [
  ['投手', 0, MOUND_Z + 0.3], ['捕手', 0, 1.55], ['一壘手', 17, -24], ['二壘手', 11.5, -39], ['三壘手', -17.5, -23.5],
  ['游擊手', -10.5, -40], ['左外野手', -46, -78], ['中外野手', 0, -98], ['右外野手', 46, -78],
];

/** rebas.tw location codes, read off the published zone chart (pixels; 12.3 px = 1 m, home at 965,1690). */
const PX: Record<string, [number, number]> = {
  '7LHR': [68, 668], '7HR': [153, 315], '78HR': [489, 119], '8HR': [963, 72], '89HR': [1449, 119], '9HR': [1773, 315], '9LHR': [1851, 668],
  '78XD': [635, 326], '8XD': [963, 258], '89XD': [1266, 326], '7LD': [165, 787], '7D': [343, 635], '78D': [602, 497], '8D': [963, 451], '89D': [1320, 497], '9D': [1581, 613], '9LD': [1763, 775],
  '7L': [257, 889], '7': [418, 775], '78': [657, 668], '8': [963, 626], '89': [1281, 668], '9': [1516, 764], '9L': [1677, 889],
  '7LS': [378, 1028], '7S': [513, 935], '78S': [710, 843], '8S': [963, 810], '89S': [1228, 843], '9S': [1417, 935], '9LS': [1559, 1028],
  '5D': [502, 1171], '56D': [617, 1103], '6D': [756, 1028], '6MD': [909, 996], '4MD': [1020, 996], '4D': [1163, 1028], '34D': [1313, 1103], '3D': [1424, 1171],
  '5': [668, 1357], '56': [726, 1292], '6': [805, 1205], '6M': [918, 1153], '4M': [1008, 1153], '4': [1125, 1205], '34': [1205, 1292], '3': [1262, 1357],
  '5S': [754, 1456], '56S': [805, 1428], '6S': [868, 1378], '6MS': [933, 1291], '4MS': [997, 1291], '4S': [1058, 1378], '34S': [1126, 1428], '3S': [1176, 1456],
  '15': [908, 1482], '1': [965, 1474], '13': [1026, 1482], '25': [876, 1566], '1S': [965, 1552], '23': [1058, 1566], '2': [965, 1652], '2F': [965, 1800],
};
// foul strips on the chart are bands of depth beside each line
const FOUL: [string, number, number, number][] = [['7LDF', -1, 835, 5], ['7LF', -1, 930, 6], ['7LSF', -1, 1065, 6], ['5DF', -1, 1235, 5], ['5F', -1, 1390, 4], ['25F', -1, 1530, 4], ['9LDF', 1, 835, 5], ['9LF', 1, 930, 6], ['9LSF', 1, 1065, 6], ['3DF', 1, 1235, 5], ['3F', 1, 1390, 4], ['23F', 1, 1530, 4]];
for (const [code, side, y, off] of FOUL) { const depth = (1690 - y) / 12.3; PX[code] = [965 + side * (depth + off) * 12.3, y]; }
export const ZONES = Object.keys(PX);
export function zoneCenter(code: string) { const p = PX[code]; if (!p) throw new Error(`unknown location code ${code}`); return new THREE.Vector3((p[0] - 965) / 12.3, 0, (p[1] - 1690) / 12.3); }
