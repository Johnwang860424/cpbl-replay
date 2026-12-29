import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { capTexture, helmetTexture, WHITE } from './headwear';
import { canvasTex, FONT, letter } from './lettering';
import { gloveLeather, lookFor, playerLook, skinMaterial } from './looks';
import { Puppet, type Figure } from './puppet';

export { NECK, SIDES } from './puppet';
export type Kit = 'bat' | 'run' | 'pitch' | 'catch' | 'first' | 'infield' | 'outfield' | 'ump' | 'fan' | 'mate';
export interface Team { name: string; jersey: string; trim: string; ink: string; pants: string; cap: string }
/** Bones that take a share of another's turn, by which the catcher's guards bend without being bent (their bones are JOINTS in guards.py): two lames over the knee, a cap on the shoulder. */
const JOINTS = ['Left', 'Right'].flatMap((side) => ([['KneeLow', 'Leg', 2 / 3], ['KneeHigh', 'Leg', 1 / 3], ['ShoulderCap', 'Arm', 0.5]] as const).map(([name, of, share]) => ({ name: side + name, of: side + of, share })));
const COMMON = ['Body', 'Eyelashes', 'Shoes', 'Socks', 'Pants', 'Jersey', 'Undershirt'];
const KITS: Record<Kit, string[]> = {
  bat: ['Helmet', 'BatMesh'], run: ['Helmet'], pitch: ['Cap', 'PitcherGlove'], first: ['Cap', 'FirstBaseMitt'], infield: ['Cap', 'InfieldGlove'], outfield: ['Cap', 'OutfieldGlove'],
  ump: ['PlateCap', 'UmpireMask'], fan: ['Hair'], mate: ['Cap'],
  catch: ['CatcherMask', 'ChestGuard', 'ShinGuards', 'CatcherMitt'],
};
/** Everything somebody can wear, by the name it has in the model. */
const CLOTHES = new Set([...COMMON, ...Object.values(KITS).flat()]);

/** How light leather is in a glove's own picture (LEATHER in gloves.py), so that it comes out in the colour asked for and the laces lighter. */
const IN_PICTURE = new THREE.Color('#b8b8b8').r;

function jerseyTexture(t: Team, name: string, num: string, mirror: boolean, fine: boolean) {
  const W = 2048, H = 717, k = fine ? 1 : 0.5, tex = canvasTex(W * k, Math.round(H * k), (g) => {
    g.scale(k, k);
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
  });
  tex.flipY = false; tex.channel = 1; return tex;
}

function nameTag(name: string, sub: string) {
  const tex = canvasTex(512, 128, (g) => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 58px ${FONT}`; const w = Math.min(500, g.measureText(name).width + 48);
    g.fillStyle = 'rgba(8,11,18,.72)'; g.beginPath(); g.roundRect(256 - w / 2, 6, w, 110, 12); g.fill();
    g.fillStyle = '#fff'; g.fillText(name, 256, 46); g.font = `500 30px ${FONT}`; g.fillStyle = '#c4cad4'; g.fillText(sub, 256, 92);
  }, 1);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, sizeAttenuation: false, toneMapped: false }));
  s.scale.set(0.12, 0.03, 1); return s;
}

/** A plain white picture on the lettering's coordinates, so cloth without letters shares the jersey's program. */
const BLANK = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.channel = 1; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; })();

/** For a picture without relief of its own: it then shares a program with those that have one. */
const FLAT = (() => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1); t.needsUpdate = true; return t; })();

/** Moves a point of a mesh as far as the morphs that are on say: his build, his face, and clothes lying flat under a catcher's guards. */
const morph = (v: THREE.Vector3, i: number, morphs: (THREE.BufferAttribute | THREE.InterleavedBufferAttribute)[], on: number[]) => { for (let k = 0; k < morphs.length; k++) if (on[k]) { v.x += morphs[k].getX(i) * on[k]; v.y += morphs[k].getY(i) * on[k]; v.z += morphs[k].getZ(i) * on[k]; } };

/** The recorded clips, the same ones for everybody: a copy for each man took more memory than anything else. Without the tracks for the scale of the fingers, which would undo the hidden glove hand, and for JOINTS, which follow other bones. */
const clipsOf = (gltf: GLTF): THREE.AnimationClip[] => (gltf.userData.clips ??= gltf.animations.map((c) => new THREE.AnimationClip(c.name, c.duration, c.tracks.filter((t) => !t.name.endsWith('.scale') && !JOINTS.some((j) => t.name.includes(j.name))), c.blendMode)));

/** A body from the file of models, dressed: the recorded clips with it, by what factor he is taller than the model, and what his bat is made of. */
function dress(gltf: GLTF, team: Team, name: string, num: string, kit: Kit, hq: boolean, seed: number, mirror: boolean): Figure & { height: number; wood: THREE.Material } {
  const model = clone(gltf.scene), bones = new Map<string, THREE.Bone>(), meshes = new Map<string, THREE.Object3D>();
  // Every distinct set of features is another program to compile, and each takes the driver a while: keep the sets few.
  const std = (color: string, rough: number, normal?: THREE.Texture | null) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, normalMap: hq ? normal ?? null : null, map: normal ? BLANK : null }); // one-sided: the inside of a hem must not catch the light
  let normal: THREE.Texture | null = null;
  model.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m?.name === 'Ch38_body') normal = m.normalMap; });
  const mats: Record<string, THREE.Material> = {
    jersey: Object.assign(std('#ffffff', 0.86, normal), { map: jerseyTexture(team, name, num, mirror, hq) }),
    pants: std(team.pants, 0.88), undershirt: std(team.trim, 0.85, normal), socks: std(team.trim, 0.9),
    mask: std(team.cap, 0.22), guard: std(team.trim, 0.75), plate: std(team.cap, 0.3), piping: std(team.jersey, 0.7),
    wood: std(seed % 2 ? '#c79a62' : '#3b2417', 0.38), dark: std('#15171b', 0.5), pad: std('#8c6a35', 0.85),
  };
  // leather, caps and helmets share one program
  const overPictures = (src: THREE.MeshStandardMaterial, color: THREE.Color | string, map: THREE.Texture | null, rough: number) => new THREE.MeshStandardMaterial({ color, map, normalMap: hq ? src.normalMap ?? FLAT : null, roughness: rough, side: THREE.DoubleSide, shadowSide: THREE.BackSide, forceSinglePass: true });
  const hide = new THREE.Color(gloveLeather(name));
  const look = name ? playerLook(name) : lookFor(`extra ${seed}`);
  const show = new Set([...COMMON, ...KITS[kit]]), shape = { ...look.shape, Guarded: kit === 'catch' ? 1 : 0 }; // clothes lie flat under his guards
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(/^Bat/.test(o.name) ? 'Bat' : o.name.replace(/^mixamorig\d*:?/, ''), o as THREE.Bone);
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
    let top: THREE.Object3D = mesh; while (top.parent && !(top.parent as THREE.Bone).isBone && !CLOTHES.has(top.name)) top = top.parent;
    meshes.set(top.name, top); top.visible = show.has(top.name);
  });
  if (kit === 'catch') for (const { name, of, share } of JOINTS) { // worked out whenever its place in the world is, so it is right however the pose came about
    const b = bones.get(name)!, lead = bones.get(of)!, rest = lead.quaternion.clone(); b.updateMatrix = () => { b.quaternion.slerpQuaternions(rest, lead.quaternion, share); THREE.Bone.prototype.updateMatrix.call(b); };
  }
  const glove = KITS[kit].find((n) => /Glove|Mitt/.test(n)) ?? '';
  if (glove) for (const f of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) bones.get(`LeftHand${f}1`)?.scale.setScalar(0.01);
  return { model, bones, meshes, glove, clips: clipsOf(gltf), height: look.height, wood: mats.wood };
}

/** One of the people on the field or in the stands: his body, his clothes and gear, and his name tag. How he moves is in `Puppet`. */
export class Player extends Puppet {
  tag: THREE.Sprite; tagged = true;
  /** What his bat is made of, for the one he drops. */
  wood: THREE.Material;
  /** Whether what he wears is in as few meshes as it is going to be, what went into the one of the light version as a whole (a helmet's shell stays out), and the geometry that is his alone. */
  private fused: boolean; private worn = new Set<string>(); private own: THREE.BufferGeometry[] = [];

  constructor(gltf: GLTF, public team: Team, public name: string, num: string, role: string, kit: Kit, hq: boolean, seed: number, mirror = false, whole = hq) {
    const him = dress(gltf, team, name, num, kit, hq, seed, mirror); super(him, mirror); this.fused = whole; this.wood = him.wood; this.model.scale.multiplyScalar(him.height);
    this.tag = nameTag(name, role); this.tag.position.y = 2.08; this.root.add(this.tag);
  }
  /** As `Puppet` does it. In the light version what he wears is put together the first time, once it is known what that is. */
  pose(clip: string, frame: number, clip2?: string, frame2 = 0, w2 = 0) { if (!this.fused) this.fuse(); super.pose(clip, frame, clip2, frame2, w2); }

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

  show(mesh: string, on: boolean) { if (this.worn.has(mesh)) return; const m = this.meshes.get(mesh); if (m) m.visible = on; }

  dispose() {
    this.root.removeFromParent(); this.own.forEach((g) => g.dispose()); const m = this.tag.material as THREE.SpriteMaterial; m.map?.dispose(); m.dispose();
    this.model.traverse((o) => { const k = o as THREE.SkinnedMesh, mat = k.material as THREE.MeshStandardMaterial | undefined; if (!k.isMesh || !mat) return; k.skeleton?.dispose(); if (mat.map instanceof THREE.CanvasTexture && !mat.map.userData.shared) mat.map.dispose(); /* the rest are shared */ if (mat.name === '' || mat.name === 'skin') mat.dispose(); });
  }

}
