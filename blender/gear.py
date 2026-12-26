"""Everything worn by role: caps, batting helmet, catcher's gear, umpire's mask, gloves. See GLOSSARY.md for the names."""
import bmesh, bpy, math
from mathutils import Vector
from caps import build_caps
from helmets import build_helmet
from gloves import build_glove, catcher, first_base, infield, outfield, pitcher
from masks import build_masks
from rig import PFX, activate, bind_world, copy_weights, material, mesh_object, smooth, world_bvh

M_DARK, M_GUARD = material("dark", (0.03, 0.03, 0.03), 0.5), material("guard", (0.05, 0.05, 0.1), 0.45)


def headgear(body, lashes):
    """Caps, batting helmet and masks. Returns the height of the eyes."""
    eyes = sum((lashes.matrix_world @ v.co).z for v in lashes.data.vertices) / len(lashes.data.vertices)
    build_caps(body, eyes); build_helmet(body, eyes, M_DARK); build_masks(body, eyes, M_DARK)
    return eyes


def chest_guard(jersey):
    """Returns the guard and how much of it lies over a point of the shirt (0-1)."""
    t_jersey = world_bvh(jersey)
    NX, NZ, GZ, GH = 24, 30, 1.235, 0.215


    def guard_half(v):
        """Half width of the guard at height v (-1 bottom, 1 top): a tapered shield."""
        return 0.168 * (1 - 0.30 * smooth(0.35, 1.0, v) - 0.38 * smooth(-0.45, -1.0, v))


    def under_guard(c):
        """1 where the guard covers the cloth, fading out just inside its edge."""
        v = (c.z - GZ) / GH
        if abs(v) > 1.1 or c.y > 0.06:
            return 0.0
        return smooth(1.02, 0.86, abs(c.x) / guard_half(max(-1, min(1, v)))) * smooth(1.04, 0.9, abs(v))


    verts, faces = [], []
    for j in range(NZ + 1):
        v = j / NZ * 2 - 1
        for i in range(NX + 1):
            u = i / NX * 2 - 1
            x, z = u * guard_half(v), GZ + v * GH + 0.012 * abs(u) ** 2 * (1 if v > 0 else 0.6)
            hit = t_jersey.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)))[0]
            verts.append([x, hit.y if hit else -0.08, z])
    # an even shell over the folds of the shirt: never closer than the cloth, the rim smoothed along itself
    cloth = [v[1] for v in verts]
    at = lambda j, i: j * (NX + 1) + i
    for _ in range(30):
        ny = [v[1] for v in verts]
        for j in range(NZ + 1):
            for i in range(NX + 1):
                ring = [(j, i - 1), (j, i + 1)] if j in (0, NZ) else [(j - 1, i), (j + 1, i)] if i in (0, NX) else [(j, i - 1), (j, i + 1), (j - 1, i), (j + 1, i)]
                ring = [at(*q) for q in ring if 0 <= q[0] <= NZ and 0 <= q[1] <= NX]
                ny[at(j, i)] = min(cloth[at(j, i)], (sum(verts[q][1] for q in ring) / len(ring) + verts[at(j, i)][1]) / 2)
        for v, y in zip(verts, ny):
            v[1] = y
    for _ in range(6):
        ny = [v[1] for v in verts]
        for j in range(1, NZ):
            for i in range(1, NX):
                ny[at(j, i)] = (verts[at(j, i - 1)][1] + verts[at(j, i + 1)][1] + verts[at(j - 1, i)][1] + verts[at(j + 1, i)][1]) / 4
        for v, y in zip(verts, ny):
            v[1] = y
    # quilted pads
    verts = [(x, y - 0.022 + 0.007 * (abs(((z * 12.5) % 1) - 0.5) * 2) ** 8, z) for x, y, z in verts]
    for j in range(NZ):
        for i in range(NX):
            k = j * (NX + 1) + i
            faces.append((k, k + 1, k + NX + 2, k + NX + 1))
    chest = mesh_object("ChestGuard", verts, faces, M_GUARD)
    copy_weights(chest, [jersey])
    bm = bmesh.new(); bm.from_mesh(chest.data); dl = bm.verts.layers.deform.active      # stiff: the arms do not pull it about
    names_ = {g.index: g.name for g in chest.vertex_groups}
    for v in bm.verts:
        for g in list(v[dl].keys()):
            v[dl][g] *= 0 if "Arm" in names_[g] else 0.35 if "Shoulder" in names_[g] else 1
    for _ in range(10):
        new = {}
        for v in bm.verts:
            mix = {}
            for a in [v] + [e.other_vert(v) for e in v.link_edges]:
                for g, w in a[dl].items():
                    mix[g] = mix.get(g, 0) + w
            tot = sum(mix.values()); new[v] = {g: w / tot for g, w in mix.items() if w / tot > 0.004}
        for v, mix in new.items():
            v[dl].clear()
            for g, w in mix.items():
                v[dl][g] = w
    bm.to_mesh(chest.data); bm.free()
    m = chest.modifiers.new("s", "SOLIDIFY"); m.thickness = 0.03; m.offset = -1
    activate(chest); bpy.ops.object.modifier_apply(modifier="s")
    bind_world(chest)
    return chest, under_guard


def shin_guards(cloth, leg_axis, knee_z):
    t_leg = [world_bvh(o) for o in cloth]
    shins = []
    for side, sx in (("Left", 1), ("Right", -1)):
        verts, faces = [], []
        A, H = 18, 26
        for j in range(H + 1):
            z = 0.115 + (knee_z + 0.045 - 0.115) * j / H
            ax = leg_axis(Vector((0.1 * sx, 0, min(z, knee_z + 0.03)))); ax = Vector((ax.x, ax.y, z))
            cap = math.exp(-((z - knee_z) / 0.05) ** 2)
            for i in range(A + 1):
                q = math.radians(-90 + (i / A * 2 - 1) * (64 + 12 * cap))
                d = Vector((math.cos(q), math.sin(q), 0))
                h = max([(t.ray_cast(ax, d, 0.3)[3] or 0) for t in t_leg] + [0.055])
                verts.append(tuple(ax + d * (h + 0.012 + 0.012 * cap)))
        for j in range(H):
            for i in range(A):
                k = j * (A + 1) + i
                faces.append((k, k + 1, k + A + 2, k + A + 1))
        o = mesh_object("shin", verts, faces, M_GUARD)
        m = o.modifiers.new("l", "LAPLACIANSMOOTH"); m.iterations = 6; m.lambda_factor = 0.4
        m = o.modifiers.new("s", "SOLIDIFY"); m.thickness = 0.01; m.offset = 1
        activate(o)
        for n in ("l", "s"):
            bpy.ops.object.modifier_apply(modifier=n)
        gl, gu = o.vertex_groups.new(name=PFX + side + "Leg"), o.vertex_groups.new(name=PFX + side + "UpLeg")
        for v in o.data.vertices:                       # knee cap follows half of the bend
            k = 0.5 * smooth(knee_z - 0.06, knee_z + 0.03, v.co.z)
            gl.add([v.index], 1 - k, "REPLACE"); gu.add([v.index], k, "REPLACE")
        bind_world(o); shins.append(o)
    activate(shins[0]); shins[1].select_set(True); bpy.ops.object.join(); shins[0].name = "ShinGuards"


def gloves():
    for name, pattern in (("PitcherGlove", pitcher()), ("InfieldGlove", infield()), ("OutfieldGlove", outfield()), ("FirstBaseMitt", first_base()), ("CatcherMitt", catcher())):
        build_glove(name, pattern)
