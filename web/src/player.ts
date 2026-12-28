import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { capTexture, helmetTexture, WHITE } from './headwear';
import { FONT, letter } from './lettering';
import { gloveLeather, lookFor, playerLook, skinMaterial } from './looks';
import { wrap } from './maths';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

export type Kit = 'bat' | 'run' | 'pitch' | 'catch' | 'first' | 'infield' | 'outfield' | 'ump' | 'fan';
export interface Team { name: string; jersey: string; trim: string; ink: string; pants: string; cap: string }
export const SIDES = ['Left', 'Right'] as const;
const FPS = 60;
/** The lowest a fielder gets for a ball on the ground: hips down in metres, back forward in radians. */
const SINK = 0.4, BEND = 0.55;
/** In the recording of `hit_single` his top hand rolls over the bat all at once, in the frame after `at`. Here that is spread from frame `from`, just after the bat has met the ball (SWINGS in stage.ts), to frame `to`. */
const ROLL = { from: 64, at: 71, to: 80 };
/** How far a neck turns to either side of the chest, and up, in radians. */
export const NECK = { round: 1.4, up: 0.6 };
/** Bones that take a share of another's turn, by which the catcher's guards bend without being bent (their bones are JOINTS in guards.py): two lames over the knee, a cap on the shoulder. */
const JOINTS = ['Left', 'Right'].flatMap((side) => ([['KneeLow', 'Leg', 2 / 3], ['KneeHigh', 'Leg', 1 / 3], ['ShoulderCap', 'Arm', 0.5]] as const).map(([name, of, share]) => ({ name: side + name, of: side + of, share })));
const COMMON = ['Body', 'Eyelashes', 'Shoes', 'Socks', 'Pants', 'Jersey', 'Undershirt'];
const KITS: Record<Kit, string[]> = {
  bat: ['Helmet', 'BatMesh'], run: ['Helmet'], pitch: ['Cap', 'PitcherGlove'], first: ['Cap', 'FirstBaseMitt'], infield: ['Cap', 'InfieldGlove'], outfield: ['Cap', 'OutfieldGlove'],
  ump: ['PlateCap', 'UmpireMask'], fan: ['Hair'],
  catch: ['CatcherMask', 'ChestGuard', 'ShinGuards', 'CatcherMitt'],
};

/** How light leather is in a glove's own picture (LEATHER in gloves.py), so that it comes out in the colour asked for and the laces lighter. */
const IN_PICTURE = new THREE.Color('#b8b8b8').r;

function jerseyTexture(t: Team, name: string, num: string, mirror: boolean, fine: boolean) {
  const W = 2048, H = 717, k = fine ? 1 : 0.5, cv = document.createElement('canvas'); cv.width = W * k; cv.height = Math.round(H * k);
  const g = cv.getContext('2d')!; g.scale(k, k);
  g.fillStyle = t.jersey; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // a left-hander is a mirrored model, so his lettering is drawn mirrored to read correctly
  const flip = (x: number, f: () => void) => { if (!mirror) return f(); const c = x < 1024 ? 512 : 1536; g.save(); g.translate(2 * c, 0); g.scale(-1, 1); f(); g.restore(); };
  // side panels, placket, hem
  g.fillStyle = t.trim; g.fillRect(511, 0, 3, H);
  for (const x of [507, 517]) { g.globalAlpha = 0.45; g.fillRect(x, 0, 1.5, H); g.globalAlpha = 1; }
  for (let y = 210; y < 560; y += 62) { g.beginPath(); g.arc(512, y, 4, 0, 7); g.fillStyle = '#f2eee2'; g.fill(); }
  const text = (s: string, x: number, y: number, px: number, weight = 900) => flip(x, () => letter(g, s, x, y, px, weight, t.ink, t.trim));
  text(t.name[0], 436, 262, 96, 800); text(t.name[1], 588, 262, 96, 800);
  text(num, 590, 366, 66, 800);
  text(name, 1536, 186, 50, 800);
  text(num, 1536, 338, 210);
  const tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.channel = 1; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

function nameTag(name: string, sub: string) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
  const g = cv.getContext('2d')!; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 58px ${FONT}`; const w = Math.min(500, g.measureText(name).width + 48);
  g.fillStyle = 'rgba(8,11,18,.72)'; g.beginPath(); g.roundRect(256 - w / 2, 6, w, 110, 12); g.fill();
  g.fillStyle = '#fff'; g.fillText(name, 256, 46); g.font = `500 30px ${FONT}`; g.fillStyle = '#c4cad4'; g.fillText(sub, 256, 92);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, sizeAttenuation: false, toneMapped: false }));
  s.scale.set(0.12, 0.03, 1); return s;
}

/** A plain white picture on the lettering's coordinates, so cloth without letters shares the jersey's program. */
const BLANK = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.channel = 1; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; })();

/** For a picture without relief of its own: it then shares a program with those that have one. */
const FLAT = (() => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1); t.needsUpdate = true; return t; })();

/** Moves a point of a mesh as far as the morphs that are on say: his build, his face, and clothes lying flat under a catcher's guards. */
const morph = (v: THREE.Vector3, i: number, morphs: (THREE.BufferAttribute | THREE.InterleavedBufferAttribute)[], on: number[]) => { for (let k = 0; k < morphs.length; k++) if (on[k]) { v.x += morphs[k].getX(i) * on[k]; v.y += morphs[k].getY(i) * on[k]; v.z += morphs[k].getZ(i) * on[k]; } };

/** From how a left hand is held to one turned over, `w` (0-1) of the way, always round to the same side of the forearm, even when that is the longer way. */
const through = (from: THREE.Quaternion, to: THREE.Quaternion, w: number) => {
  const a = new THREE.Vector4(...from.toArray()).multiplyScalar(from.w < 0 ? -1 : 1), b = new THREE.Vector4(...to.toArray()).multiplyScalar(to.w < to.y ? -1 : 1) /* a quaternion and its negative are the same turn, but not the same way there: of `from` take the one nearer to a hand in line with its forearm, of `to` the one nearer to a quarter turn palm down. In 14 whole games neither came within 24 degrees of where the choice would flip */, far = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1));
  return far < 1e-3 ? to : from.set(...a.multiplyScalar(Math.sin((1 - w) * far)).addScaledVector(b, Math.sin(w * far)).toArray()).normalize();
};

export class Player {
  root = new THREE.Group();
  tag: THREE.Sprite; tagged = true;
  private model: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private bones = new Map<string, THREE.Bone>();
  private leaned: [THREE.Bone, THREE.Matrix4][] = [];
  private meshes = new Map<string, THREE.Object3D>();

  constructor(gltf: GLTF, public team: Team, public name: string, num: string, role: string, kit: Kit, hq: boolean, seed: number, public mirror = false, whole = hq) {
    this.fused = whole;
    this.model = clone(gltf.scene); this.root.add(this.model); if (mirror) this.root.scale.x = -1;
    // Every distinct set of features is another program to compile, and each takes the driver a while: keep the sets few.
    const std = (color: string, rough: number, normal?: THREE.Texture | null) =>
      new THREE.MeshStandardMaterial({ color, roughness: rough, normalMap: hq ? normal ?? null : null, map: normal ? BLANK : null }); // one-sided: the inside of a hem must not catch the light
    let normal: THREE.Texture | null = null;
    this.model.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m?.name === 'Ch38_body') normal = m.normalMap; });
    const mats: Record<string, THREE.Material> = {
      jersey: Object.assign(std('#ffffff', 0.86, normal), { map: jerseyTexture(team, name, num, mirror, hq) }),
      pants: std(team.pants, 0.88), undershirt: std(team.trim, 0.85, normal), socks: std(team.trim, 0.9),
      mask: std(team.cap, 0.22), guard: std(team.trim, 0.75), plate: std(team.cap, 0.3), piping: std(team.jersey, 0.7),
      wood: std(seed % 2 ? '#c79a62' : '#3b2417', 0.38), dark: std('#15171b', 0.5), pad: std('#8c6a35', 0.85),
    };
    // leather, caps and helmets share one program
    const overPictures = (src: THREE.MeshStandardMaterial, color: THREE.Color | string, map: THREE.Texture | null, rough: number) => new THREE.MeshStandardMaterial({ color, map, normalMap: hq ? src.normalMap ?? FLAT : null, roughness: rough, side: THREE.DoubleSide, shadowSide: THREE.BackSide, forceSinglePass: true });
    this.wood = mats.wood; const hide = new THREE.Color(gloveLeather(name));
    const look = name ? playerLook(name) : lookFor(`extra ${seed}`);
    const show = new Set([...COMMON, ...KITS[kit]]), shape = { ...look.shape, Guarded: kit === 'catch' ? 1 : 0 }; // clothes lie flat under his guards
    this.model.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.set(/^Bat/.test(o.name) ? 'Bat' : o.name.replace(/^mixamorig\d*:?/, ''), o as THREE.Bone);
      const mesh = o as THREE.Mesh; if (!mesh.isMesh) return;
      const src = mesh.material as THREE.MeshStandardMaterial;
      mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
      if (src.name === 'skin') mesh.material = skinMaterial(src, gltf.userData.mask, look, hq);
      else if (mats[src.name]) mesh.material = mats[src.name];
      else if (src.name.startsWith('hide ')) mesh.material = overPictures(src, hq ? hide.clone().multiplyScalar(1 / IN_PICTURE) : hide, hq ? src.map : null, 0.55);
      else if (src.name === 'cap') mesh.material = overPictures(src, '#ffffff', capTexture(team, mirror, hq ? src.map : null), 0.85);
      else if (src.name === 'shell') mesh.material = overPictures(src, '#ffffff', helmetTexture(team, mirror, hq), 0.22);
      else mesh.material = new THREE.MeshStandardMaterial({ map: src.map, normalMap: hq ? src.normalMap : null, roughness: src.name === 'Ch38_body' ? 0.55 : src.roughness, side: THREE.DoubleSide, shadowSide: THREE.BackSide, transparent: src.transparent, alphaTest: src.alphaTest, depthWrite: src.depthWrite, forceSinglePass: true });
      if (mesh.morphTargetDictionary) for (const [k, v] of Object.entries(shape)) { const i = mesh.morphTargetDictionary[k]; if (i !== undefined) mesh.morphTargetInfluences![i] = v; }
      // Multi-material meshes load as a named group with unnamed children.
      let top: THREE.Object3D = mesh; while (top.parent && !(top.parent as THREE.Bone).isBone && !COMMON.concat(...Object.values(KITS), 'Hair').includes(top.name)) top = top.parent;
      this.meshes.set(top.name, top); top.visible = show.has(top.name);
    });
    if (kit === 'catch') for (const { name, of, share } of JOINTS) { // worked out whenever its place in the world is, so it is right however the pose came about
      const b = this.bones.get(name)!, lead = this.bones.get(of)!, rest = lead.quaternion.clone(); b.updateMatrix = () => { b.quaternion.slerpQuaternions(rest, lead.quaternion, share); THREE.Bone.prototype.updateMatrix.call(b); };
    }
    this.glove = KITS[kit].find((n) => /Glove|Mitt/.test(n)) ?? '';
    this.hollow = this.model.getObjectByName(`${this.glove}Pocket`);
    if (this.glove) for (const f of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) this.bones.get(`LeftHand${f}1`)?.scale.setScalar(0.01);
    this.mixer = new THREE.AnimationMixer(this.model);
    for (const c of gltf.animations) {
      const clip = c.clone();
      // finger scale tracks would undo the hidden glove hand, and the joints follow others
      clip.tracks = clip.tracks.filter((t) => !t.name.endsWith('.scale') && !JOINTS.some((j) => t.name.includes(j.name)));
      const a = this.mixer.clipAction(clip); a.play(); a.weight = 0; this.actions.set(c.name, a);
    }
    const k = look.height; this.model.scale.multiplyScalar(k);
    this.tag = nameTag(name, role); this.tag.position.y = 2.08; this.root.add(this.tag);
  }

  /** Light version: turn everything he wears that is one flat colour, and his cap, into a single mesh, and settle his build and face for good. */
  private fuse() {
    this.fused = true; const plain: { mesh: THREE.SkinnedMesh; color: THREE.Color; pictured: boolean }[] = []; let verts = 0, tris = 0;
    this.meshes.forEach((top, name) => {
      if (!top.visible) return;
      top.traverse((o) => {
        const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return; const mat = m.material as THREE.MeshStandardMaterial; m.castShadow = name === 'Jersey' || name === 'BatMesh';
        if (name === 'Body' || name === 'Jersey') { this.bake(m); return; } if (name === 'BatMesh' || name === 'Hair') return;
        if (name === 'Helmet') { if (mat.map) return; m.visible = false; } // its shell stays as it is, for the gloss
        plain.push({ mesh: m, color: name === 'Shoes' ? new THREE.Color('#17181b') : mat.color, pictured: /Cap$/.test(name) }); verts += m.geometry.attributes.position.count; tris += m.geometry.index!.count;
      });
      if (!['Body', 'Jersey', 'BatMesh', 'Hair', 'Helmet'].includes(name)) { top.visible = false; this.worn.add(name); }
    });
    if (!plain.length) return;
    const pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3), col = new Float32Array(verts * 3), uv = new Float32Array(verts * 2), ji = new Uint16Array(verts * 4), jw = new Float32Array(verts * 4), idx = new Uint32Array(tris), ref = plain[0].mesh.skeleton;
    const slot = new Map(ref.bones.map((b, i) => [b, i])), v = new THREE.Vector3(), M = new THREE.Matrix4(); let at = 0, it = 0; const bones = [...ref.bones], inverses = [...ref.boneInverses];
    for (const { mesh, color, pictured } of plain) {
      const g = mesh.geometry, P = g.attributes.position, N = g.attributes.normal, J = g.attributes.skinIndex, W = g.attributes.skinWeight, sk = mesh.skeleton, mp = g.morphAttributes.position, inf = mesh.morphTargetInfluences ?? [];
      // each mesh was packed into its own number range: bring them all into the first one's
      const j0 = sk.bones.findIndex((b) => ref.bones.includes(b)); M.copy(ref.boneInverses[ref.bones.indexOf(sk.bones[j0])]).invert().multiply(sk.boneInverses[j0]); const Mi = M.clone().invert();
      const map = sk.bones.map((b, i) => { let k = slot.get(b); if (k === undefined) { k = bones.length; slot.set(b, k); bones.push(b); inverses.push(sk.boneInverses[i].clone().multiply(Mi)); } return k; });
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i); if (mp) morph(v, i, mp, inf);
        v.applyMatrix4(M).toArray(pos, (at + i) * 3); v.fromBufferAttribute(N, i).normalize().toArray(nor, (at + i) * 3); color.toArray(col, (at + i) * 3); uv.set(pictured ? [g.attributes.uv.getX(i), g.attributes.uv.getY(i)] : WHITE, (at + i) * 2);
        for (let k = 0; k < 4; k++) { ji[(at + i) * 4 + k] = map[J.getComponent(i, k)]; jw[(at + i) * 4 + k] = W.getComponent(i, k); }
      }
      const I = g.index!; for (let i = 0; i < I.count; i++) idx[it++] = I.getX(i) + at; at += P.count;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('skinIndex', new THREE.BufferAttribute(ji, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(jw, 4)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const one = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, map: capTexture(this.team, this.mirror, null), roughness: 0.8 })); one.frustumCulled = false; one.castShadow = one.receiveShadow = true; this.model.add(one); one.bind(new THREE.Skeleton(bones, inverses), new THREE.Matrix4()); this.own.push(g);
  }
  /** Write a mesh's morphs into its own copy of the positions, so the graphics card need not. */
  private bake(m: THREE.SkinnedMesh) {
    const g = m.geometry, mp = g.morphAttributes.position, inf = m.morphTargetInfluences ?? []; if (!mp) return; const P = g.attributes.position, out = new Float32Array(P.count * 3), v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); morph(v, i, mp, inf); v.toArray(out, i * 3); }
    const c = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) if (k !== 'position') c.setAttribute(k, a); c.setAttribute('position', new THREE.BufferAttribute(out, 3)); c.setIndex(g.index); m.geometry = c; m.morphTargetInfluences = undefined; m.morphTargetDictionary = undefined; this.own.push(c);
  }
  private glove: string; private hollow?: THREE.Object3D;
  private fused: boolean; private worn = new Set<string>(); private own: THREE.BufferGeometry[] = [];

  /** What his bat is made of, for the one he drops. */
  wood!: THREE.Material;
  show(mesh: string, on: boolean) { if (this.worn.has(mesh)) return; const m = this.meshes.get(mesh); if (m) m.visible = on; }

  /** Deterministic pose: clip at source frame, optionally cross-faded with another. In `hit_single` the roll of his top hand is spread out (ROLL). */
  pose(clip: string, frame: number, clip2?: string, frame2 = 0, w2 = 0) {
    const rolls = clip === 'hit_single' && frame > ROLL.from && frame < ROLL.to; if (rolls) Player.roll ??= this.jump();
    this.recorded(clip, frame, clip2, frame2, w2); if (rolls) this.rollOver(frame);
  }
  /** The recording as it is. */
  private recorded(clip: string, frame: number, clip2?: string, frame2 = 0, w2 = 0) {
    if (!this.fused) this.fuse();
    // The mixer skips unchanged tracks, so undo any lean before it runs.
    for (const [b, m] of this.leaned.reverse()) m.decompose(b.position, b.quaternion, b.scale);
    this.leaned.length = 0;
    this.actions.forEach((a) => { a.weight = 0; a.enabled = true; });
    const set = (n: string, f: number, w: number) => { const a = this.actions.get(n)!; const d = a.getClip().duration; a.time = THREE.MathUtils.clamp((f - 1) / FPS, 0, d - 1e-4); a.weight = w; };
    if (clip2 && w2 > 0) set(clip2, frame2, w2);
    if (w2 < 1) { const a = this.actions.get(clip)!; if (clip2 !== clip) set(clip, frame, 1 - w2); else a.weight = 1; }
    this.mixer.update(0);
  }
  private static roll?: THREE.Quaternion;
  /** How far his top hand turns on the bat in the frame in which it jumps. */
  private jump() { const [was, is] = [ROLL.at, ROLL.at + 1].map((f) => { this.recorded('hit_single', f); this.begin(); return this.rot(this.bones.get('Bat')!).invert().multiply(this.rot(this.bones.get('RightHand')!)); }); return is.multiply(was.invert()); }
  /** Spread the jump of his top hand over ROLL, at a frame in there: it turns about the middle of its palm, which so stays where the recording has it, on the bat until he begins to let go of it at about frame 75. */
  private rollOver(frame: number) {
    const hand = this.bones.get('RightHand')!, jump = Player.roll!;
    // ahead of the recording until it jumps, behind it from then on
    const k = THREE.MathUtils.smoothstep(frame, ROLL.from, ROLL.to) - THREE.MathUtils.clamp(frame - ROLL.at, 0, 1); this.begin();
    const held = this.rot(this.bones.get('Bat')!), turn = new THREE.Quaternion().slerp(k < 0 ? jump.clone().invert() : jump, Math.abs(k)).premultiply(held).multiply(held.clone().invert()), goal = turn.clone().multiply(this.rot(hand));
    const wrist = this.at(hand), palm = wrist.clone().lerp(this.at(this.bones.get('RightHandMiddle1')!), 0.85) /* as in fix_grip, build_player.py */; this.hold('Right', wrist.sub(palm).applyQuaternion(turn).add(palm).applyMatrix4(this.root.matrixWorld), goal);
  }
  /** Fade the current pose toward another one. */
  blendTo(clip: string, frame: number, w: number) {
    const a = this.actions.get(clip)!; this.actions.forEach((x) => { x.weight *= 1 - w; }); a.time = THREE.MathUtils.clamp((frame - 1) / FPS, 0, a.getClip().duration - 1e-4); a.weight += w; this.mixer.update(0);
  }
  loop(clip: string, t: number) { const n = this.frames(clip) - 1; return 1 + ((((t * FPS) % n) + n) % n); }
  frames(clip: string) { return Math.round(this.actions.get(clip)!.getClip().duration * FPS) + 1; }
  /** Keep hips over the root: running clips carry forward motion we drive ourselves. */
  pinHips(amount = 1) { this.model.position.set(0, 0, 0); this.root.updateWorldMatrix(true, true); const h = this.bones.get('Hips')!; const p = this.model.worldToLocal(h.getWorldPosition(new THREE.Vector3())); this.model.position.x = -p.x * this.model.scale.x * amount; this.model.position.z = -p.z * this.model.scale.z * amount; }
  unpin() { this.model.position.set(0, 0, 0); }
  bone(n: string) { return this.bones.get(n)!; }
  /** Where a ball sits in his glove: a point the model carries for each kind. */
  pocket(out = new THREE.Vector3()) { this.root.updateWorldMatrix(true, true); return this.hollow!.getWorldPosition(out); }
  bonePos(n: string, out = new THREE.Vector3()) { this.root.updateWorldMatrix(true, true); return this.bones.get(n)!.getWorldPosition(out); }

  // Posing helpers work in root space, where a mirrored left-hander is an ordinary right-hander.
  private inv = new THREE.Matrix4();
  private begin() { this.root.updateWorldMatrix(true, true); this.inv.copy(this.root.matrixWorld).invert(); }
  private rel(o: THREE.Object3D) { return new THREE.Matrix4().multiplyMatrices(this.inv, o.matrixWorld); }
  private rot(o: THREE.Object3D) { const q = new THREE.Quaternion(); this.rel(o).decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q; }
  private at(o: THREE.Object3D) { return new THREE.Vector3().setFromMatrixPosition(this.rel(o)); }
  private keep(b: THREE.Bone) { this.leaned.push([b, new THREE.Matrix4().compose(b.position, b.quaternion, b.scale)]); }
  private toLocal(p: THREE.Vector3) { return p.clone().applyMatrix4(this.inv); }
  private dirLocal(d: THREE.Vector3) { return d.clone().transformDirection(this.inv); }

  /** Bow the upper body forward and to his right from the waist, and turn it to his left (radians, in his own frame). */
  bow(forward: number, side: number, turn = 0) {
    if (Math.abs(forward) + Math.abs(side) + Math.abs(turn) < 1e-3) return;
    this.begin(); const b = this.bones.get('Spine')!; this.keep(b); const P = this.rot(b.parent!), R = new THREE.Quaternion().setFromEuler(new THREE.Euler(forward, turn, side));
    b.quaternion.premultiply(P.clone().invert().multiply(R).multiply(P)); b.updateWorldMatrix(false, true);
  }
  /** Pull a wrist toward a world point. */
  reach(side: 'Left' | 'Right', target: THREE.Vector3, w: number) { if (w >= 0.001) this.bend(side + 'Arm', side + 'ForeArm', side + 'Hand', target, w); }
  /** Bring a wrist to a world point, with the hand turned just so in root space. */
  private hold(side: 'Left' | 'Right', wrist: THREE.Vector3, turn: THREE.Quaternion) { this.reach(side, wrist, 1); this.begin(); this.orient(this.bones.get(side + 'Hand')!, turn, 1); }
  /** Pose his glove arm with `act`, but only `w` (0-1) of the way there from how it is now: joint by joint, so that it goes smoothly however far apart the two are. `palmDown` is for a hand with nearly half a turn to go: it always goes the same way round, or it would snap over when the other way gets shorter. */
  partly(w: number, act: () => void, palmDown = false) {
    const arm = ['LeftArm', 'LeftForeArm', 'LeftHand'].map((n) => this.bones.get(n)!), was = arm.map((b) => b.quaternion.clone()); act();
    arm.forEach((b, i) => b.quaternion.copy(palmDown && i === 2 ? through(was[i], b.quaternion, w) : was[i].slerp(b.quaternion, w))); this.root.updateWorldMatrix(true, true);
  }
  /** Put a foot (its ankle) at a world point, turned by `yaw` from where the pose has it pointing. `soft` (0-1) keeps the knee from snapping straight at full stretch. */
  place(side: 'Left' | 'Right', ankle: THREE.Vector3, yaw: number, soft = 0) {
    this.begin(); const foot = this.bones.get(side + 'Foot')!, sole = this.rot(foot).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.mirror ? -yaw : yaw));
    this.bend(side + 'UpLeg', side + 'Leg', side + 'Foot', ankle, 1, soft); this.orient(foot, sole, 1);
  }
  /** How far his hips are too high for both legs to get to these ankles with the knees still bent. */
  short(ankles: THREE.Vector3[]) {
    return Math.max(...ankles.map((ankle, i) => {
      const [hip, knee, foot] = ['UpLeg', 'Leg', 'Foot'].map((n) => this.bonePos((i ? 'Right' : 'Left') + n)), leg = 0.95 * (hip.distanceTo(knee) + knee.distanceTo(foot)), out = Math.hypot(hip.x - ankle.x, hip.z - ankle.z);
      return hip.y - ankle.y - Math.sqrt(Math.max(0, leg * leg - out * out));
    }));
  }
  /** Let the hips down by so many metres. */
  sink(by: number) { this.model.position.y -= by; this.root.updateWorldMatrix(true, true); }
  /** Bring the hips so many metres to his right. */
  sway(by: number) { this.model.position.x -= by; this.root.updateWorldMatrix(true, true); }
  /** Two-bone IK. */
  private bend(upper: string, lower: string, end: string, target: THREE.Vector3, w: number, soft = 0) {
    this.begin();
    const A = this.bones.get(upper)!, B = this.bones.get(lower)!, C = this.bones.get(end)!;
    const turn = (o: THREE.Bone, R: THREE.Quaternion) => { this.keep(o); const P = this.rot(o.parent!); o.quaternion.premultiply(P.clone().invert().multiply(R).multiply(P)); o.updateWorldMatrix(false, true); };
    const a = this.at(A), b = this.at(B), c = this.at(C), l1 = a.distanceTo(b), l2 = b.distanceTo(c);
    const goal = c.clone().lerp(this.toLocal(target), w), dir = goal.clone().sub(a), full = l1 + l2, far = dir.length() / full - 0.92, d = THREE.MathUtils.clamp(far > 0 ? full * (0.92 + far + (0.065 * (1 - Math.exp(-far / 0.065)) - far) * soft) : dir.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.995); goal.copy(a).addScaledVector(dir.normalize(), d);
    const ang = (x: number) => Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - x * x) / (2 * l1 * l2), -1, 1));
    const n = a.clone().sub(b).cross(c.clone().sub(b)); if (n.lengthSq() < 1e-8) n.set(0, 1, 0); n.normalize();
    turn(B, new THREE.Quaternion().setFromAxisAngle(n, ang(d) - ang(a.distanceTo(c))));
    turn(A, new THREE.Quaternion().setFromUnitVectors(this.at(C).sub(a).normalize(), goal.clone().sub(a).normalize()));
  }
  /** Turn the head toward a world point, within what a neck can do. `tilt` (0-1) is how far it leans with his back; at 0 he holds it upright. `cant` leans it by so many radians more, away from his glove arm. */
  look(target: THREE.Vector3, w = 1, tilt = 0, cant = 0) {
    if (w < 0.01) return;
    this.begin();
    const back = this.rot(this.bones.get('Spine2')!), chest = new THREE.Vector3(0, 0, 1).applyQuaternion(back), across = new THREE.Vector3(1, 0, 0).applyQuaternion(back), dir = this.toLocal(target).sub(this.at(this.bones.get('Head')!)).normalize();
    const cy = this.glove === 'CatcherMitt' ? Math.atan2(-across.z, across.x) /* a catcher by his shoulders: when he is bent down in his crouch, his chest points nowhere */ : Math.atan2(chest.x, chest.z); let yaw = Math.atan2(dir.x, dir.z) - cy; yaw = wrap(yaw); yaw = cy + THREE.MathUtils.clamp(yaw, -NECK.round, NECK.round);
    const goal = new THREE.Quaternion().setFromEuler(new THREE.Euler(-THREE.MathUtils.clamp(Math.asin(dir.y), -0.5, NECK.up), yaw, 0, 'YXZ'));
    if (tilt || cant) { // turned about the line he looks along, so that his eyes stay where they are
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(back.premultiply(goal.clone().invert())); goal.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(-up.x, up.y) * tilt + cant));
    }
    for (const [n, k] of [['Neck', 0.45], ['Head', 1]] as const) this.orient(this.bones.get(n)!, goal, k * w);
  }
  private orient(b: THREE.Bone, goal: THREE.Quaternion, w: number) { this.keep(b); const now = this.rot(b), P = this.rot(b.parent!); b.quaternion.copy(P.invert().multiply(now.slerp(goal, w))); b.updateWorldMatrix(false, true); }
  /** Point a hand: palm normal and finger direction in world space. */
  palm(side: 'Left' | 'Right', normal: THREE.Vector3, fingers: THREE.Vector3, w: number) {
    if (w < 0.001) return; this.begin(); this.orient(this.bones.get(side + 'Hand')!, this.facing(normal, fingers), w);
  }
  /** How a hand is turned, in root space, when its palm and fingers point these ways in the world. */
  private facing(normal: THREE.Vector3, fingers: THREE.Vector3) { const z = this.dirLocal(normal), f = this.dirLocal(fingers), y = f.addScaledVector(z, -f.dot(z)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z)); }
  /** A point in front of the pocket, on the open side: whatever comes in by way of it meets no leather. */
  mouth(out = new THREE.Vector3()) { this.pocket(out); return out.addScaledVector(new THREE.Vector3().setFromMatrixColumn(this.bones.get('LeftHand')!.matrixWorld, 2).normalize(), 0.16); }
  /** Get down and open the glove on the ground (at height 0) just behind `at`, facing the way he does. `depth` (0-1) is how low he gets: left out, as low as it takes. Says how low that was. */
  scoop(at: THREE.Vector3, w: number, depth?: number) {
    if (w < 0.001) return depth; const y = this.root.rotation.y, ahead = new THREE.Vector3(Math.sin(y), 0, Math.cos(y)), normal = ahead.clone().multiplyScalar(0.9).setY(0.45).normalize(), fingers = ahead.clone().multiplyScalar(0.35).setY(-0.95);
    // the hand will be turned just so, whatever the arm does: from that follows where the wrist has to be
    this.begin(); const turn = this.facing(normal, fingers), size = new THREE.Vector3().setFromMatrixScale(this.rel(this.bones.get('LeftHand')!)).x;
    this.fingertips ??= this.reachOfGlove(new THREE.Vector3(0, -1, 0).applyQuaternion(turn.clone().invert())); // he always turns it the same way, so once is enough
    const pocket = this.hollow!.position.clone().applyQuaternion(turn).multiplyScalar(size).applyMatrix4(this.root.matrixWorld.clone().setPosition(0, 0, 0)), CLEAR = 0.004, BEHIND = 0.1;
    const wrist = new THREE.Vector3(at.x - pocket.x, this.fingertips * size + CLEAR, at.z - pocket.z).addScaledVector(ahead, -BEHIND); depth ??= this.depthFor(wrist); this.stoop(depth * w); this.partly(w, () => { this.reach('Left', wrist, 1); this.palm('Left', normal, fingers, 1); }, true); return depth;
  }
  /** How far down, 0-1, his glove arm gets to a point. */
  private depthFor(wrist: THREE.Vector3) {
    const [s, e, h, waist] = ['LeftArm', 'LeftForeArm', 'LeftHand', 'Spine'].map((n) => this.at(this.bones.get(n)!)), arm = 0.97 * (s.distanceTo(e) + e.distanceTo(h)), goal = this.toLocal(wrist), up = s.clone().sub(waist);
    const short = (k: number) => { const c = Math.cos(BEND * k), d = Math.sin(BEND * k); return Math.hypot(s.x - goal.x, waist.y - SINK * k + up.y * c - up.z * d - goal.y, waist.z + up.y * d + up.z * c - goal.z) > arm; };
    let k = 0; while (k < 1 && short(k)) k += 0.02; return Math.min(1, k);
  }
  /** Bend the knees and the back, feet where they are. */
  private stoop(k: number) {
    if (k < 1e-3) return; const feet = SIDES.map((side) => [side, this.bonePos(side + 'Foot')] as const); this.model.position.y -= SINK * k; this.root.updateWorldMatrix(true, true);
    for (const [side, ankle] of feet) this.place(side, ankle, 0, 1); this.bow(BEND * k, 0);
  }
  /** How far his glove goes from the wrist in a direction, both in the hand's own space. */
  private reachOfGlove(way: THREE.Vector3) {
    const m = this.meshes.get(this.glove) as THREE.SkinnedMesh, P = m.geometry.attributes.position, M = m.skeleton.boneInverses[m.geometry.attributes.skinIndex.getX(0)].clone().multiply(m.bindMatrix), v = new THREE.Vector3(); let far = 0;
    for (let i = 0; i < P.count; i++) far = Math.max(far, v.fromBufferAttribute(P, i).applyMatrix4(M).dot(way)); return far;
  }
  private fingertips?: number;
  dispose() {
    this.root.removeFromParent(); this.own.forEach((g) => g.dispose()); const m = this.tag.material as THREE.SpriteMaterial; m.map?.dispose(); m.dispose();
    this.model.traverse((o) => { const k = o as THREE.SkinnedMesh, mat = k.material as THREE.MeshStandardMaterial | undefined; if (!k.isMesh || !mat) return; k.skeleton?.dispose(); if (mat.map instanceof THREE.CanvasTexture && !mat.map.userData.shared) mat.map.dispose(); /* the rest are shared */ if (mat.name === '' || mat.name === 'skin') mat.dispose(); });
  }

  /** Tip torso + bat about the hips toward or away from the plate, and dip or stretch, keeping the grip. */
  lean(angle: number, dip = 0) {
    if (Math.abs(angle) < 1e-4 && Math.abs(dip) < 1e-4) return;
    this.begin();
    const spine = this.bones.get('Spine')!, bat = this.bones.get('Bat')!, p = this.at(spine);
    const R = new THREE.Matrix4().makeTranslation(p.x, p.y + dip, p.z).multiply(new THREE.Matrix4().makeRotationZ(angle)).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
    for (const b of [spine, bat]) { this.keep(b); this.rel(b.parent!).invert().multiply(R).multiply(this.rel(b)).decompose(b.position, b.quaternion, b.scale); }
    this.root.updateWorldMatrix(true, true);
  }
  /** Reach with the bat so many metres farther from his body: bend over from the waist, and the arms do the rest, with both hands staying on it. */
  stretch(by: number) {
    if (Math.abs(by) < 1e-4) return;
    this.begin(); const bat = this.bones.get('Bat')!, away = new THREE.Vector3(-by, 0, 0), hands = SIDES.map((side) => { const h = this.bones.get(side + 'Hand')!; return { side, at: this.at(h).add(away).applyMatrix4(this.root.matrixWorld), turn: this.rot(h) }; });
    this.keep(bat); this.rel(bat.parent!).invert().multiply(new THREE.Matrix4().makeTranslation(away)).multiply(this.rel(bat)).decompose(bat.position, bat.quaternion, bat.scale);
    this.bow(0, by * 2);
    for (const { side, at, turn } of hands) this.hold(side, at, turn);
    this.root.updateWorldMatrix(true, true);
  }
}
