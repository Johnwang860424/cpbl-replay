"""Everything worn by role: cap, batting helmet, catcher's gear, gloves. See GLOSSARY.md for the names."""
import bmesh, bpy, math
from mathutils import Vector
from gloves import Cup, build, infield
from rig import (PFX, activate, bind_world, bone_world, copy_weights, material, mesh_object, scene, set_material, skin_rigid, smooth, world_bvh)

M_CAP, M_BRIM = material("cap", (0.05, 0.05, 0.1)), material("brim", (0.05, 0.05, 0.1))
M_HELMET, M_DARK = material("helmet", (0.05, 0.05, 0.1), 0.25), material("dark", (0.03, 0.03, 0.03), 0.5)
M_LEATHER, M_WOOD = material("leather", (0.32, 0.13, 0.05), 0.55), material("wood", (0.62, 0.4, 0.2), 0.4)
M_GUARD = material("guard", (0.05, 0.05, 0.1), 0.45)


def join(objs, name):
    activate(objs[0])
    for o in objs[1:]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    objs[0].name = name
    return objs[0]


def tube(points, r, mat, name="tube"):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = r; cu.bevel_resolution = 3
    sp = cu.splines.new("NURBS"); sp.points.add(len(points) - 1); sp.use_endpoint_u = True; sp.order_u = 3
    for p, c in zip(sp.points, points):
        p.co = (*c, 1)
    o = bpy.data.objects.new(name, cu); scene.collection.objects.link(o)
    activate(o); bpy.ops.object.convert(target="MESH")
    o = bpy.context.view_layer.objects.active
    o.data.materials.clear(); o.data.materials.append(mat)
    return o


def ellipsoid(loc, scale, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, location=loc, rotation=rot)
    o = bpy.context.view_layer.objects.active
    o.scale = scale
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.data.materials.append(mat)
    return o


def headgear(body, lashes):
    """Cap, batting helmet and mask. Returns the height of the eyes."""
    hv = [body.matrix_world @ v.co for v in body.data.vertices]
    hv = [c for c in hv if c.z > 1.5 and abs(c.x) < 0.2]
    top = max(c.z for c in hv)
    crown = [c for c in hv if top - 0.10 < c.z < top - 0.05]
    cx = 0.0
    cy = (min(c.y for c in crown) + max(c.y for c in crown)) / 2
    rx = max(abs(c.x) for c in crown); ry = (max(c.y for c in crown) - min(c.y for c in crown)) / 2
    eye_z = sum((lashes.matrix_world @ v.co).z for v in lashes.data.vertices) / len(lashes.data.vertices)
    base_z = eye_z + 0.05          # front edge sits on the forehead, clear of the eyes
    CROWN = top - base_z
    print('KEY eye', round(eye_z, 3), 'top', round(top, 3), 'front edge', round(base_z, 3))
    print("HEAD", top, cy, rx, ry)


    def dome(name, grow, height, drop, mat, flat=1.0):
        bm = bmesh.new()
        seg, rings = 40, 16
        rows = []
        for r in range(rings + 1):
            a = math.pi / 2 * r / rings
            rows.append([bm.verts.new((cx + (rx + grow) * math.sin(a) ** flat * math.sin(2 * math.pi * s / seg),
                                       cy - (ry + grow) * math.sin(a) ** flat * math.cos(2 * math.pi * s / seg),
                                       base_z + height * math.cos(a))) for s in range(seg)] if r else
                        [bm.verts.new((cx, cy, base_z + height))])
        # only the sides and back come down; the front stays above the eyes
        rows.append([bm.verts.new((v.co.x, v.co.y, base_z - 0.004 - drop * smooth(0.30, 0.52, min(s, seg - s) / (seg / 2)))) for s, v in enumerate(rows[-1])])
        for s in range(seg):
            bm.faces.new((rows[0][0], rows[1][s], rows[1][(s + 1) % seg]))
        for r in range(1, len(rows) - 1):
            for s in range(seg):
                bm.faces.new((rows[r][s], rows[r + 1][s], rows[r + 1][(s + 1) % seg], rows[r][(s + 1) % seg]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
        me.materials.append(mat)
        return o


    def brim(name, grow, length, mat, z, droop):
        bm = bmesh.new()
        n, k = 28, 7
        grid = []
        for j in range(k + 1):
            row = []
            for i in range(n + 1):
                a = math.radians(-68 + 136 * i / n)
                reach = length * (j / k) * math.cos(a * 0.92) ** 0.55
                x = (rx + grow) * math.sin(a)
                y = cy - (ry + grow) * math.cos(a) - reach
                row.append(bm.verts.new((x, y, z - droop * (x / rx) ** 2 - 0.16 * reach)))
            grid.append(row)
        for j in range(k):
            for i in range(n):
                bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
        me.materials.append(mat)
        s = o.modifiers.new("s", "SOLIDIFY"); s.thickness = 0.004; s.offset = 0
        activate(o); bpy.ops.object.modifier_apply(modifier="s")
        return o

    cap = join([dome("Cap", 0.007, CROWN + 0.012, 0.03, M_CAP, 0.74), brim("b", 0.004, 0.068, M_BRIM, base_z + 0.002, 0.012)], "Cap")
    skin_rigid(cap, "Head")
    helm_parts = [dome("Helmet", 0.014, CROWN + 0.018, 0.075, M_HELMET, 0.72), brim("b", 0.011, 0.05, M_HELMET, base_z + 0.002, 0.01)]
    for sx in (1, -1):
        helm_parts.append(ellipsoid((sx * (rx + 0.012), cy + 0.022, base_z - 0.07), (0.012, 0.043, 0.055), M_HELMET))
    helmet = join(helm_parts, "Helmet")
    skin_rigid(helmet, "Head")

    fy = min(c.y for c in hv)
    cage = [dome("Mask", 0.015, CROWN + 0.018, 0.085, M_HELMET, 0.72)]
    ez = eye_z - base_z
    for dz in (0.0, ez - 0.026, ez - 0.058, ez - 0.09, ez - 0.12):      # wide gap left at eye level
        w = rx + 0.014 - 0.25 * max(0, -(dz - ez) - 0.06)
        cage.append(tube([(-w, cy - 0.02, base_z + dz), (-w * 0.82, fy - 0.03, base_z + dz), (0, fy - 0.058, base_z + dz),
                          (w * 0.82, fy - 0.03, base_z + dz), (w, cy - 0.02, base_z + dz)], 0.0032, M_DARK))
    for x in (-0.03, 0.03):
        cage.append(tube([(x, fy - 0.046, base_z + ez - 0.026), (x, fy - 0.053, base_z + ez - 0.07), (x, fy - 0.045, base_z + ez - 0.12)], 0.0032, M_DARK))
    for sx in (-1, 1):
        cage.append(tube([(sx * (rx + 0.004), cy - 0.045, base_z), (sx * (rx + 0.002), cy - 0.05, base_z + ez - 0.04), (sx * (rx - 0.018), cy - 0.05, base_z + ez - 0.12)], 0.0042, M_DARK))
    cage.append(ellipsoid((0, fy - 0.02, base_z + ez - 0.128), (0.045, 0.024, 0.016), M_DARK))
    skin_rigid(join(cage, "CatcherMask"), "Head")
    return eye_z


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
    """Left hand, in the rest pose: palm down, fingers +x."""
    lh = bone_world("LeftHand"); mid = bone_world("LeftHandMiddle1"); thumb = bone_world("LeftHandThumb1")


    def glove(name, size, mitt):
        c = mid + Vector((0.045 * size, -0.012, -0.03))
        objs = [ellipsoid(c + Vector((0, 0, 0.004)), (0.105 * size, 0.09 * size, 0.012), M_LEATHER),          # back / pocket floor
                ellipsoid(lh + Vector((0.035, 0, -0.012)), (0.055, 0.05, 0.034), M_LEATHER)]                    # wrist
        def rim(deg0, deg1, rx_, ry_, fat, n):
            for i in range(n + 1):
                q = math.radians(deg0 + (deg1 - deg0) * i / n)
                objs.append(ellipsoid(c + Vector((math.cos(q) * rx_ * size, math.sin(q) * ry_ * size, -0.016)), (fat, fat, fat * 0.95), M_LEATHER))
        if mitt:
            rim(-160, 160, 0.098, 0.086, 0.027, 26)
        else:
            for i in range(4):                                                                               # finger stalls
                q = math.radians(-6 + i * 27); d = Vector((math.cos(q), math.sin(q), 0))
                objs.append(ellipsoid(c + d * 0.088 * size + Vector((0, 0, -0.016)), (0.058 * size, 0.0205 * size, 0.0185 * size), M_LEATHER, (0, 0.3, q)))
            d = Vector((math.cos(math.radians(-62)), math.sin(math.radians(-62)), 0))
            objs.append(ellipsoid(c + d * 0.078 * size + Vector((-0.012, 0, -0.02)), (0.062 * size, 0.024 * size, 0.022 * size), M_LEATHER, (0, 0.25, math.radians(-50))))
            objs.append(ellipsoid(c + Vector((0.085 * size, -0.058 * size, -0.03)), (0.042 * size, 0.03 * size, 0.009), M_LEATHER, (0, 0.4, math.radians(-32))))
            rim(70, 175, 0.07, 0.072, 0.024, 7)
        o = join(objs, name)
        r = o.modifiers.new("r", "REMESH"); r.mode = "VOXEL"; r.voxel_size = 0.0045
        s = o.modifiers.new("s", "SMOOTH"); s.factor = 0.6; s.iterations = 5
        d = o.modifiers.new("d", "DECIMATE"); d.ratio = 0.22
        activate(o)
        for m in ("r", "s", "d"):
            bpy.ops.object.modifier_apply(modifier=m)
        set_material(o, M_LEATHER)
        skin_rigid(o, "LeftHand")


    glove("Glove", 1.25, False)
    glove("Mitt", 1.4, True)
    build("InfieldGlove", infield(), Cup(92, 42, 56), (-3.6, 13.0), 11.5, 3, 4800)
