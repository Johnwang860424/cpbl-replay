"""Build web/public/models/player.glb from the Mixamo source files.

blender -b --python blender/build_player.py -- <assets/mixamo> <out.glb> [preview_dir]

Every garment and prop is skinned to one armature, so the web app only toggles meshes.
UV0 = original atlas (normal map), UV1 on the jersey = planar front|back atlas for lettering.
"""
import bpy, bmesh, sys, os, math
from mathutils import Vector, Matrix, Quaternion

SRC, OUT, *REST = sys.argv[sys.argv.index("--") + 1:]
PREVIEW = REST[0] if REST else None
CLIPS = ["pitch_a", "pitch_b", "bat_idle", "swing_miss", "hit_single", "hit_double", "hit_hr",
         "catcher", "field_idle", "sprint", "victory",
         "sit_clap", "umpire", "scoop", "run_pickup", "slide", "catch_high", "bunt"]
BATTING = {"bat_idle", "swing_miss", "hit_single", "hit_double", "hit_hr", "bunt"}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 60
bpy.ops.import_scene.fbx(filepath=os.path.join(SRC, "player.fbx"))
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
arm.name = "Player"
PFX = arm.data.bones[0].name.split(":")[0] + ":"
if arm.animation_data:
    arm.animation_data_clear()
W = arm.matrix_world.copy()
part = {o.name.replace("Ch38_", ""): o for o in bpy.data.objects if o.type == "MESH"}


def bone_world(name):
    return W @ arm.data.bones[PFX + name].head_local


def activate(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def material(name, color=(0.8, 0.8, 0.8), rough=0.8):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    m.diffuse_color = (*color, 1)
    return m


def set_material(o, m):
    o.data.materials.clear()
    o.data.materials.append(m)
    for p in o.data.polygons:
        p.material_index = 0


def edit_world(o, fn):
    """Run fn(world_co, world_normal) -> new world_co over all vertices."""
    mw, inv = o.matrix_world.copy(), o.matrix_world.inverted()
    nm = mw.to_3x3().inverted().transposed()
    new = [inv @ fn(mw @ v.co, (nm @ v.normal).normalized()) for v in o.data.vertices]
    for v, c in zip(o.data.vertices, new):
        v.co = c
    o.data.update()


def duplicate(o, name, keep):
    """Copy of o containing only faces whose world centre satisfies keep()."""
    c = o.copy(); c.data = o.data.copy(); c.name = name; c.data.name = name
    scene.collection.objects.link(c)
    bm = bmesh.new(); bm.from_mesh(c.data)
    mw = c.matrix_world
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(mw @ f.calc_center_median())], context="FACES")
    bm.to_mesh(c.data); bm.free()
    return c


def skin_rigid(o, bone):
    """Bind a world-space prop fully to one bone, matching how the other meshes are bound."""
    activate(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for p in o.data.polygons:
        p.use_smooth = True
    o.data.transform(W.inverted())
    o.parent = arm
    o.matrix_parent_inverse = Matrix.Identity(4)
    o.matrix_basis = Matrix.Identity(4)
    g = o.vertex_groups.new(name=bone if bone == "Bat" else PFX + bone)
    g.add(range(len(o.data.vertices)), 1, "REPLACE")
    m = o.modifiers.new("Armature", "ARMATURE")
    m.object = arm


def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ uniform
M_JERSEY, M_SLEEVE = material("jersey"), material("undershirt", (0.05, 0.05, 0.08))
M_PANTS, M_SOCK = material("pants"), material("socks", (0.05, 0.05, 0.08))
SLEEVE_CUT = 0.42
shirt = part["Shirt"]
jersey = duplicate(shirt, "Jersey", lambda c: abs(c.x) <= SLEEVE_CUT)
under = duplicate(shirt, "Undershirt", lambda c: abs(c.x) > SLEEVE_CUT - 0.07)

bm = bmesh.new(); bm.from_mesh(jersey.data)          # square off the sleeve hem: the cut follows ragged triangles
mw_, inv_ = jersey.matrix_world, jersey.matrix_world.inverted()
for v in bm.verts:
    c = mw_ @ v.co
    if v.is_boundary and abs(c.x) > SLEEVE_CUT - 0.07:
        c.x = math.copysign(SLEEVE_CUT, c.x); v.co = inv_ @ c
bm.to_mesh(jersey.data); bm.free()


def loosen(co, n):
    s = smooth(0.2, SLEEVE_CUT, abs(co.x))
    return co + n * (0.004 + 0.014 * s)


edit_world(jersey, loosen)
uv = jersey.data.uv_layers.new(name="Lettering")
mw = jersey.matrix_world
nm = mw.to_3x3()
trunk = [mw @ v.co for v in jersey.data.vertices if abs((mw @ v.co).x) < 0.1]
flipped = 0


def middle(z):
    """Halfway between chest and back at height z."""
    ys = [c.y for c in trunk if abs(c.z - z) < 0.03]
    return (min(ys) + max(ys)) / 2


for p in jersey.data.polygons:
    front = (nm @ p.normal).y < 0
    c = mw @ p.center
    if abs(c.x) < 0.1:      # a fold in the back can face forward: it is still the back
        flipped += front != (c.y < middle(c.z)); front = c.y < middle(c.z)
    for li in p.loop_indices:
        c = mw @ jersey.data.vertices[jersey.data.loops[li].vertex_index].co
        u = 0.5 + c.x if front else 0.5 - c.x
        uv.data[li].uv = (u * 0.5 + (0 if front else 0.5), (c.z - 0.9) / 0.7)
print("KEY folds put on the right side", flipped)
set_material(jersey, M_JERSEY)
set_material(under, M_SLEEVE)

legs = {}
for side, sx in (("Left", 1), ("Right", -1)):
    legs[sx] = (bone_world(side + "UpLeg"), bone_world(side + "Leg"), bone_world(side + "Foot"))


def leg_axis(co):
    hip, knee, foot = legs[1 if co.x > 0 else -1]
    a, b = (hip, knee) if co.z > knee.z else (knee, foot)
    t = (co.z - a.z) / (b.z - a.z)
    return a.lerp(b, t)


# Trousers: keep the shorts for hips and thighs, then resample everything below into one smooth leg.
from mathutils.bvhtree import BVHTree
knee_z = legs[1][1].z


def world_bvh(o):
    mw = o.matrix_world
    return BVHTree.FromPolygons([mw @ v.co for v in o.data.vertices], [p.vertices[:] for p in o.data.polygons])


def copy_weights(dst, sources):
    """Nearest-vertex skin weights from source meshes (dst vertices are in world space)."""
    from mathutils.kdtree import KDTree
    pts = [(src, v, src.matrix_world @ v.co) for src in sources for v in src.data.vertices]
    kd = KDTree(len(pts))
    for i, (_, _, co) in enumerate(pts):
        kd.insert(co, i)
    kd.balance()
    for v in dst.data.vertices:
        acc = {}
        for co, i, d in kd.find_n(v.co, 6):
            src, sv, _ = pts[i]
            for g in sv.groups:
                n = src.vertex_groups[g.group].name
                acc[n] = acc.get(n, 0) + g.weight / (d + 0.004)
        tot = sum(acc.values())
        for n, w in acc.items():
            if w / tot > 0.01:
                (dst.vertex_groups.get(n) or dst.vertex_groups.new(name=n)).add([v.index], w / tot, "REPLACE")


def bind_world(o):
    """Attach a mesh authored in world space to the armature, keeping its weights."""
    for p in o.data.polygons:
        p.use_smooth = True
    o.data.transform(W.inverted()); o.parent = arm
    o.matrix_parent_inverse = Matrix.Identity(4); o.matrix_basis = Matrix.Identity(4)
    o.modifiers.new("Armature", "ARMATURE").object = arm


def mesh_object(name, verts, faces, mat):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); me.materials.append(mat)
    return o


pants = part["Shorts"]
src_low = duplicate(part["Body"], "src_low", lambda c: abs(c.x) < 0.35 and 0.35 < c.z < 0.85)
hem = min((pants.matrix_world @ v.co).z for v in pants.data.vertices)
t_short, t_low = world_bvh(pants), world_bvh(src_low)
SEG, CUFF, TOP = 40, 0.355, hem + 0.17
leg_objs = []
for sx in (1, -1):
    zs = [TOP - (TOP - CUFF) * i / 30 for i in range(31)]
    rad = []
    for z in zs:
        ax = leg_axis(Vector((0.1 * sx, 0, z))); row = []
        for k in range(SEG):
            d = Vector((math.cos(2 * math.pi * k / SEG), math.sin(2 * math.pi * k / SEG), 0))
            hs = [h for h in (t.ray_cast(ax, d, 0.3) for t in (t_short, t_low)) if h[0]]
            hit_s = t_short.ray_cast(ax, d, 0.3)[3]; hit_l = t_low.ray_cast(ax, d, 0.3)[3]
            low = (hit_l or 0.07) + 0.016
            f = smooth(hem - 0.02, hem + 0.15, z)          # baggy thigh -> fitted calf
            v = (hit_s if hit_s and hit_s < 0.16 else low) * f + low * (1 - f) if z > hem else low
            row.append(min(v, 0.15))
        rad.append(row)
    # a ray can slip through a gap in the cloth: drop such outliers before smoothing
    rad = [[sorted(rad[min(30, max(0, i + di))][(k + dk) % SEG] for di in (-2, -1, 0, 1, 2) for dk in (-2, -1, 0, 1, 2))[12]
            for k in range(SEG)] for i in range(31)]
    for _ in range(4):                                     # relax along and around the leg
        rad = [[(rad[max(0, i - 1)][k] + rad[min(30, i + 1)][k] + rad[i][k - 1] + rad[i][(k + 1) % SEG] + 2 * rad[i][k]) / 6
                for k in range(SEG)] for i in range(31)]
    verts, faces = [], []
    for i, z in enumerate(zs):
        ax = leg_axis(Vector((0.1 * sx, 0, z)))
        cuff = 1 - 0.10 * smooth(CUFF + 0.03, CUFF, z)
        for k in range(SEG):
            q = 2 * math.pi * k / SEG
            fold = 0.0022 * math.sin(z * 95 + 2.2 * math.sin(q + sx)) * smooth(0.16, 0.0, abs(z - knee_z - 0.02))
            rr = rad[i][k] * cuff + fold - (0.004 if i == 0 else 0)
            verts.append((ax.x + math.cos(q) * rr, ax.y + math.sin(q) * rr, z))
    for i in range(30):
        for k in range(SEG):
            a_, b_ = i * SEG + k, i * SEG + (k + 1) % SEG
            faces.append((a_, a_ + SEG, b_ + SEG, b_))
    o = mesh_object("leg", verts, faces, M_PANTS)
    copy_weights(o, [pants, src_low]); bind_world(o); leg_objs.append(o)
# trim the shorts where the new leg takes over
bm = bmesh.new(); bm.from_mesh(pants.data)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if (pants.matrix_world @ f.calc_center_median()).z < TOP - 0.035], context="FACES")
# tapering pinches the cloth into sharp creases near the seam: relax them, more toward the seam
zs_ = {v: (pants.matrix_world @ v.co).z for v in bm.verts}
for _ in range(14):
    new = {v: v.co.lerp(sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges), 0.6 * smooth(0.90, 0.82, zs_[v]))
           for v in bm.verts if v.link_edges and not v.is_boundary and zs_[v] < 0.9}
    for v, c in new.items():
        v.co = c
# bring the cloth onto the new legs, with a level hem, ready to be sewn to them
t_new = [BVHTree.FromPolygons([o.matrix_world @ v.co for v in o.data.vertices], [p.vertices[:] for p in o.data.polygons]) for o in leg_objs]
inv_p = pants.matrix_world.inverted()
for v in bm.verts:
    c = pants.matrix_world @ v.co
    if v.is_boundary and c.z < TOP:
        c.z = TOP - 0.035
    k = smooth(TOP + 0.075, TOP + 0.005, c.z)
    if k > 0 and abs(c.x) > 0.02:
        ax = leg_axis(c); d = Vector((c.x - ax.x, c.y - ax.y, 0)); z = min(c.z, TOP - 0.006)
        ax0 = leg_axis(Vector((c.x, 0, z))); hit = t_new[0 if c.x > 0 else 1].ray_cast(ax0, d.normalized(), 0.3)[3]
        if hit:
            d = d.lerp(d.normalized() * hit, k)
        c = Vector((ax.x + d.x, ax.y + d.y, c.z))
    v.co = inv_p @ c
bm.to_mesh(pants.data); bm.free()
set_material(pants, M_PANTS)
bpy.data.objects.remove(src_low)
activate(pants)
for o in leg_objs:
    o.select_set(True)
bpy.ops.object.join(); pants.name = "Pants"
set_material(pants, M_PANTS)


def sew(o, seam):
    """Join each leg to the shorts at height `seam`, then relax shape and skin weights across the join so no line shows."""
    bm = bmesh.new(); bm.from_mesh(o.data); mw, inv = o.matrix_world, o.matrix_world.inverted()
    z = lambda v: (mw @ v.co).z
    # legs reach up under the shorts: cut them off just below the hem. Only their rings are quads' columns of SEG.
    legs_ = [i for i in islands(bm) if min(z(v) for v in i) < knee_z]
    assert len(legs_) == 2, [len(i) for i in legs_]
    bmesh.ops.delete(bm, geom=[v for i in legs_ for v in i if z(v) > seam - 0.006], context="VERTS")
    for sx in (1, -1):
        edges = [e for e in bm.edges if e.is_boundary and all((mw @ v.co).x * sx > 0 and abs(z(v) - seam) < 0.03 for v in e.verts)]
        r = bmesh.ops.bridge_loops(bm, edges=edges); print("KEY sewn", sx, len(edges), "edges ->", len(r["faces"]), "faces")
        assert r["faces"]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    relax(bm, lambda v: smooth(0.085, 0.02, abs(z(v) - seam)), 12)
    # between the legs the cloth hung in a point when he crouched: it follows the hips while the thighs lift away
    low = min((mw @ v.co for v in bm.verts if abs((mw @ v.co).x) < 0.012 and z(v) > seam - 0.05), key=lambda c: c.z)
    print("KEY crotch", [round(q, 3) for q in low])
    relax(bm, lambda v: smooth(0.10, 0.03, ((mw @ v.co) - low).length), 30)
    bm.to_mesh(o.data); bm.free()


def relax(bm, weight, times):
    """Even out shape and skin weights where weight(v) > 0."""
    near = {v: weight(v) for v in bm.verts}
    near = {v: k for v, k in near.items() if k > 0 and not v.is_boundary}
    dl = bm.verts.layers.deform.active
    for _ in range(times):
        co, wt = {}, {}
        for v, k in near.items():
            around = [e.other_vert(v) for e in v.link_edges]
            co[v] = v.co.lerp(sum((a.co for a in around), Vector()) / len(around), 0.5 * k)
            mix = {g: w * (1 - 0.5 * k) for g, w in v[dl].items()}
            for a in around:
                for g, w in a[dl].items():
                    mix[g] = mix.get(g, 0) + w * 0.5 * k / len(around)
            wt[v] = mix
        for v in near:
            v.co = co[v]; v[dl].clear()
            for g, w in wt[v].items():
                if w > 0.003:
                    v[dl][g] = w


def islands(bm):
    left, out = set(bm.verts), []
    while left:
        todo, got = [left.pop()], []
        while todo:
            v = todo.pop(); got.append(v)
            for e in v.link_edges:
                w = e.other_vert(v)
                if w in left:
                    left.remove(w); todo.append(w)
        out.append(got)
    return out


sew(pants, TOP - 0.035)
socks = part["Socks"]; socks.name = "Socks"; set_material(socks, M_SOCK)
edit_world(socks, lambda co, n: co + n * 0.002)
bpy.data.objects.remove(shirt)
# The FBX carries its own normals, which are stale once a garment is reshaped.
for o in (jersey, under, pants, socks):
    activate(o)
    if o.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons)); o.data.update()
# Knees are hidden by the pants now.
body = part["Body"]
bm = bmesh.new(); bm.from_mesh(body.data)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if 0.3 < (body.matrix_world @ f.calc_center_median()).z < 0.9
                           and abs((body.matrix_world @ f.calc_center_median()).x) < 0.35], context="FACES")
bm.to_mesh(body.data); bm.free()
body.name = "Body"; part["Hair"].name = "Hair"; part["Eyelashes"].name = "Eyelashes"; part["Shoes"].name = "Shoes"

# The source mesh binds whole hands rigidly; re-weight the fingers so they can close.
def weight_fingers(side):
    hand = body.vertex_groups[PFX + side + "Hand"].index
    chains = {}
    for f in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
        b = [arm.data.bones[f"{PFX}{side}Hand{f}{k}"] for k in (1, 2, 3)]
        chains[f] = [W @ x.head_local for x in b] + [W @ b[2].tail_local]
    old = [g.index for g in body.vertex_groups if g.name.startswith(PFX + side + "Hand") and g.index != hand]
    count = 0
    for v in body.data.vertices:
        if not any(g.group == hand or g.group in old for g in v.groups if g.weight > 0.3):
            continue
        co = body.matrix_world @ v.co
        best = None
        for f, pts in chains.items():
            run = 0
            for k in range(3):
                a, b = pts[k], pts[k + 1]
                ln = (b - a).length
                t = (co - a).dot(b - a) / ln
                lo = -0.03 if k == 0 else 0
                tc = max(lo, min(ln, t))
                d = (co - (a + (b - a) / ln * tc)).length
                if best is None or d < best[0]:
                    best = (d, f, run + tc, [0, (pts[1] - pts[0]).length, (pts[1] - pts[0]).length + (pts[2] - pts[1]).length])
                run += ln
        _, f, pos, joints = best
        w1, w2, w3 = (smooth(j - 0.007, j + 0.007, pos) for j in joints)
        for i in old:
            body.vertex_groups[i].remove([v.index])
        total = sum(g.weight for g in v.groups if g.group != hand)
        full = max(0.0, 1 - total)
        for name, w in ((side + "Hand", 1 - w1), (f"{side}Hand{f}1", w1 * (1 - w2)), (f"{side}Hand{f}2", w1 * w2 * (1 - w3)), (f"{side}Hand{f}3", w1 * w2 * w3)):
            g = body.vertex_groups.get(PFX + name) or body.vertex_groups.new(name=PFX + name)
            g.add([v.index], w * full, "REPLACE")
        count += 1
    print("fingers", side, count)


weight_fingers("Left"); weight_fingers("Right")

# ------------------------------------------------------------------ headgear
hv = [body.matrix_world @ v.co for v in body.data.vertices]
hv = [c for c in hv if c.z > 1.5 and abs(c.x) < 0.2]
top = max(c.z for c in hv)
crown = [c for c in hv if top - 0.10 < c.z < top - 0.05]
cx = 0.0
cy = (min(c.y for c in crown) + max(c.y for c in crown)) / 2
rx = max(abs(c.x) for c in crown); ry = (max(c.y for c in crown) - min(c.y for c in crown)) / 2
eye_z = sum((part['Eyelashes'].matrix_world @ v.co).z for v in part['Eyelashes'].data.vertices) / len(part['Eyelashes'].data.vertices)
base_z = eye_z + 0.05          # front edge sits on the forehead, clear of the eyes
CROWN = top - base_z
print('KEY eye', round(eye_z, 3), 'top', round(top, 3), 'front edge', round(base_z, 3))
print("HEAD", top, cy, rx, ry)
M_CAP, M_BRIM = material("cap", (0.05, 0.05, 0.1)), material("brim", (0.05, 0.05, 0.1))
M_HELMET, M_DARK = material("helmet", (0.05, 0.05, 0.1), 0.25), material("dark", (0.03, 0.03, 0.03), 0.5)
M_LEATHER, M_WOOD = material("leather", (0.32, 0.13, 0.05), 0.55), material("wood", (0.62, 0.4, 0.2), 0.4)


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

M_GUARD = material("guard", (0.05, 0.05, 0.1), 0.45)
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

t_leg = [world_bvh(o) for o in (socks, pants)]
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

# ------------------------------------------------------------------ glove (left hand, T-pose: palm down, fingers +x)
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

# ------------------------------------------------------------------ faces and builds
# Generic variation only: nothing here is modelled on a real player.
import numpy as np
U0, V0, US, VS = 0.5, 0.46, 0.5, 0.54          # part of the source atlas that holds head, hands and eyes
SKIN = 1024
body_mat = body.data.materials[0]
src_img = {}
for n in body_mat.node_tree.nodes:
    if n.type == "TEX_IMAGE" and n.outputs[0].links:
        src_img[n.outputs[0].links[0].to_node.type + "." + n.outputs[0].links[0].to_socket.name] = n.image


def crop(img, name, data):
    w, h = img.size
    a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a); a = a.reshape(h, w, 4)
    c = a[int(V0 * h):, int(U0 * w):]
    im = bpy.data.images.new(name, c.shape[1], c.shape[0]); im.colorspace_settings.name = "Non-Color" if data else "sRGB"
    im.pixels.foreach_set(c.ravel()); im.scale(SKIN, SKIN); im.pack()
    return im


M_SKIN = material("skin", (1, 1, 1), 0.6)
nt = M_SKIN.node_tree; bsdf = nt.nodes["Principled BSDF"]
tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = crop(src_img["BSDF_PRINCIPLED.Base Color"], "skin_color", False)
nt.links.new(tex.outputs[0], bsdf.inputs["Base Color"])
ntx = nt.nodes.new("ShaderNodeTexImage"); ntx.image = crop(src_img["NORMAL_MAP.Color"], "skin_normal", True)
nm_ = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(ntx.outputs[0], nm_.inputs["Color"]); nt.links.new(nm_.outputs[0], bsdf.inputs["Normal"])
uvd = body.data.uv_layers[0].data
buf = np.empty(len(uvd) * 2, np.float32); uvd.foreach_get("uv", buf); buf = buf.reshape(-1, 2)
assert buf[:, 0].min() > U0 - 0.02 and buf[:, 1].min() > V0 - 0.02, (buf.min(0))
buf = (buf - (U0, V0)) / (US, VS); uvd.foreach_set("uv", buf.astype(np.float32).ravel())
set_material(body, M_SKIN)

# position map: rasterise head triangles into the skin atlas, then paint hair masks from 3D landmarks
RES = 512
mwb = np.array(body.matrix_world)
vco = np.empty(len(body.data.vertices) * 3, np.float32); body.data.vertices.foreach_get("co", vco)
vco = (np.c_[vco.reshape(-1, 3), np.ones(len(vco) // 3)] @ mwb.T)[:, :3]
body.data.calc_loop_triangles()
pos = np.full((RES, RES, 3), np.nan)
for t in body.data.loop_triangles:
    P3 = vco[list(t.vertices)]
    if P3[:, 2].min() < 1.44 or np.abs(P3[:, 0]).max() > 0.2:
        continue
    T2 = buf[list(t.loops)] * RES
    if T2[:, 1].max() < 0.19 * RES and T2[:, 0].min() > 0.6 * RES:      # eyeballs
        continue
    lo, hi = np.maximum(np.floor(T2.min(0)).astype(int) - 1, 0), np.minimum(np.ceil(T2.max(0)).astype(int) + 2, RES)
    if (hi <= lo).any():
        continue
    X, Y = np.meshgrid(np.arange(lo[0], hi[0]) + 0.5, np.arange(lo[1], hi[1]) + 0.5)
    (x1, y1), (x2, y2), (x3, y3) = T2
    d = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3)
    if abs(d) < 1e-9:
        continue
    a = ((y2 - y3) * (X - x3) + (x3 - x2) * (Y - y3)) / d; b = ((y3 - y1) * (X - x3) + (x1 - x3) * (Y - y3)) / d; c = 1 - a - b
    m = (a > -0.08) & (b > -0.08) & (c > -0.08)
    pos[Y[m].astype(int), X[m].astype(int)] = a[m][:, None] * P3[0] + b[m][:, None] * P3[1] + c[m][:, None] * P3[2]
ok = ~np.isnan(pos[..., 0]); px, py, pz = (np.nan_to_num(pos[..., i], nan=9.0) for i in range(3)); ax_ = np.abs(px)
st = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
g = lambda x, m, w: np.exp(-((x - m) / w) ** 2)
MZ = 1.572                                      # mouth line
front = st(0.03, -0.02, py)
lips = np.exp(-((px / 0.030) ** 2 + ((pz - MZ) / 0.0105) ** 2) ** 2) * st(-0.09, -0.11, py)
cheek_line = 1.548 + 0.062 * np.clip((ax_ - 0.028) / 0.05, 0, 1) ** 1.25    # beard rises toward the ears
beard = st(0.010, -0.004, pz - cheek_line) * st(1.488, 1.512, pz) * front
beard = np.maximum(beard, st(0.020, 0.012, ax_ - 0.0) * st(1.60, 1.585, pz) * st(1.49, 1.51, pz) * front) * (1 - lips)
stache = g(pz, MZ + 0.0165 - 0.10 * ax_, 0.0068) * st(0.040, 0.030, ax_) * st(-0.085, -0.10, py) * (1 - 0.35 * g(px, 0, 0.004))
goatee = np.exp(-((px / 0.025) ** 2 + ((pz - 1.543) / 0.0165) ** 2) ** 2) * st(-0.08, -0.10, py) * (1 - lips)
arch = 1.6665 + 0.0065 * np.sin(np.clip((ax_ - 0.012) / 0.046, 0, 1) * 2.3)
brow = g(pz, arch, 0.0052) * st(0.010, 0.016, ax_) * st(0.062, 0.052, ax_) * st(-0.05, -0.075, py)
side = st(0.076, 0.082, ax_) * st(-0.055, -0.045, py) * st(-0.012, -0.022, py) * st(1.60, 1.612, pz) * st(1.70, 1.68, pz)
# The source picture has dark rings painted round the eyes and down beside the bridge of the nose. The scene lights the
# face already, so lift those to the tone of the cheek: divide out the broad shading, keep the fine detail.
sk = tex.image; arr = np.empty(SKIN * SKIN * 4, np.float32); sk.pixels.foreach_get(arr); arr = arr.reshape(SKIN, SKIN, 4)
up = lambda a: np.repeat(np.repeat(a, SKIN // RES, 0), SKIN // RES, 1)


def soften(a, r, w):
    """Weighted blur: pixels with w = 0 (openings, brows, hair) lend nothing to their neighbours."""
    k = np.exp(-(np.arange(-3 * r, 3 * r + 1) / r) ** 2 / 2)
    run = lambda m: np.apply_along_axis(lambda q: np.convolve(q, k, "same"), 0, np.apply_along_axis(lambda q: np.convolve(q, k, "same"), 1, m))
    return run(a * w) / np.maximum(run(w), 1e-4)


eye_x = float(np.mean(np.abs([(part["Eyelashes"].matrix_world @ v.co).x for v in part["Eyelashes"].data.vertices])))
print("KEY eye x", round(eye_x, 4), "z", round(eye_z, 4))
socket = np.exp(-(((ax_ - eye_x) / 0.030) ** 2 + ((pz - eye_z + 0.008) / 0.022) ** 2) ** 2)
bridge = np.exp(-(((ax_ - 0.012) / 0.014) ** 2 + ((pz - eye_z + 0.012) / 0.03) ** 2) ** 2)
ring = np.maximum(socket, bridge) * st(-0.05, -0.075, py) * (1 - np.clip(brow, 0, 1)) * ok
face_ = ok * st(-0.05, -0.075, py) * (1 - np.clip(brow * 1.5, 0, 1)) * st(1.585, 1.60, pz) * st(1.69, 1.68, pz)
lum = arr[..., :3].mean(2); dark = up(ok) * st(0.42, 0.28, lum)                       # the rim of the eye openings spills onto the lids
clean = up(face_) * (lum > 0.36); cheek_ = up(g(ax_, 0.045, 0.012) * g(pz, 1.618, 0.010) * ok * front)
tone_ = (arr[..., :3] * cheek_[..., None]).sum((0, 1)) / cheek_.sum(); print("KEY cheek tone", tone_.round(3))
for c_ in range(3):
    broad = soften(arr[..., c_], 9, clean.astype(np.float32) + 1e-6)
    gain = np.clip(tone_[c_] * 0.97 / np.maximum(broad, 0.05), 1, 2.2)
    w_ = soften(up(ring), 4, np.ones((SKIN, SKIN), np.float32)); own = arr[..., c_] * (1 - dark * w_) + broad * 0.9 * dark * w_   # lashes keep a soft line
    arr[..., c_] = np.clip(own * (1 + (gain - 1) * w_ * (1 - 0.25 * dark)), 0, 1)
sk.pixels.foreach_set(arr.ravel()); sk.update(); sk.pack()
scalp = np.maximum(st(1.688, 1.712, pz), st(-0.01, 0.018, py) * st(1.57, 1.60, pz))
mask = np.zeros((RES, RES * 2, 4), np.float32); mask[..., 3] = 1
for i, ch in enumerate((beard, stache, goatee)):
    mask[:, :RES, i] = ch * ok
for i, ch in enumerate((brow, scalp, side)):
    mask[:, RES:, i] = ch * ok
mi = bpy.data.images.new("facemask", RES * 2, RES); mi.colorspace_settings.name = "Non-Color"; mi.pixels.foreach_set(mask.ravel())
mi.file_format = "PNG"; mi.filepath_raw = os.path.join(os.path.dirname(OUT), "facemask.png"); mi.save()


def shape(o, name, fn):
    """Shape key from fn(world_co, world_normal) -> offset."""
    if not o.data.shape_keys:
        o.shape_key_add(name="Basis")
    k = o.shape_key_add(name=name); mw = o.matrix_world; inv = mw.inverted(); nmm = mw.to_3x3().inverted().transposed()
    for v in o.data.vertices:
        c = mw @ v.co; d = fn(c, (nmm @ v.normal).normalized())
        if d.length > 1e-6:
            k.data[v.index].co = inv @ (c + d)
    k.value = 0


def ball(c, m, r):
    return math.exp(-(((c.x - m[0]) / r[0]) ** 2 + ((c.y - m[1]) / r[1]) ** 2 + ((c.z - m[2]) / r[2]) ** 2))


def head_only(fn):
    return lambda c, n: fn(c, n) if c.z > 1.49 and abs(c.x) < 0.2 else Vector()


low = lambda z: smooth(1.612, 1.56, z) * smooth(1.495, 1.535, z)
shape(body, "JawWide", head_only(lambda c, n: Vector((c.x * 0.15 * low(c.z), 0, 0))))
shape(body, "ChinLong", head_only(lambda c, n: Vector((0, -0.004, -0.011)) * smooth(1.575, 1.535, c.z) * smooth(1.495, 1.525, c.z) * smooth(-0.02, -0.09, c.y)))
shape(body, "NoseWide", head_only(lambda c, n: Vector((c.x * 0.42, 0, 0)) * ball(c, (0, -0.13, 1.607), (0.028, 0.03, 0.018))))
shape(body, "NoseFlat", head_only(lambda c, n: Vector((0, 0.0085, -0.001)) * ball(c, (0, -0.147, 1.614), (0.014, 0.022, 0.024))))
shape(body, "CheekFull", head_only(lambda c, n: n * 0.0055 * (ball(c, (0.056, -0.085, 1.600), (0.030, 0.05, 0.034)) + ball(c, (-0.056, -0.085, 1.600), (0.030, 0.05, 0.034)))))
shape(body, "LipsFull", head_only(lambda c, n: Vector((0, -0.0026, (c.z - MZ) * 0.35)) * ball(c, (0, -0.128, MZ), (0.026, 0.02, 0.011))))


def bulk(c, n):
    """Belly, chest and thigh; sleeves a little. Negative influence gives a lean build."""
    torso = smooth(0.95, 1.08, c.z) * smooth(1.47, 1.32, c.z) * smooth(0.26, 0.16, abs(c.x))
    legs_ = smooth(0.42, 0.62, c.z) * smooth(1.06, 0.98, c.z)
    arm_ = smooth(0.18, 0.26, abs(c.x)) * smooth(1.2, 1.3, c.z)
    belly = ball(c, (0, -0.12, 1.12), (0.15, 0.12, 0.13))
    return n * (0.014 * torso + 0.012 * legs_ + 0.007 * arm_) + Vector((0, -0.024 * belly, 0))


from mathutils.kdtree import KDTree
front_ = [(jersey.matrix_world @ v.co, (jersey.matrix_world.to_3x3() @ v.normal).normalized()) for v in jersey.data.vertices]
front_ = [(c, n) for c, n in front_ if n.y < 0.35]
kd_front = KDTree(len(front_))
for i, (c, _) in enumerate(front_):
    kd_front.insert(c, i)
kd_front.balance()


def smoothed_bulk(c):
    got = [front_[i] for _, i, _ in kd_front.find_n(c, 24)]
    return sum((bulk(p, n) for p, n in got), Vector()) / len(got)


for o in (jersey, under):
    shape(o, "Bulk", bulk)
# between the legs the cloth is gathered and its normals point every way: pushed out along them it would hang in a tail
shape(pants, "Bulk", lambda c, n: bulk(c, n) * max(smooth(0.01, 0.05, abs(c.x)), smooth(0.84, 0.92, c.z)))
# the guard is carried by the cloth below it, so it grows with the jersey instead of along its own normals
shape(chest, "Bulk", lambda c, n: smoothed_bulk(c))
shape(jersey, "Guarded", lambda c, n: -n * 0.03 * under_guard(c) if n.y < 0.35 else Vector())

# ------------------------------------------------------------------ bat: its own bone so clips can animate it
activate(arm)
bpy.ops.object.mode_set(mode="EDIT")
eb = arm.data.edit_bones.new("Bat")
eb.head = W.inverted() @ Vector((0, 0, 0)); eb.tail = W.inverted() @ Vector((0, 0, 0.3)); eb.roll = 0
bpy.ops.object.mode_set(mode="OBJECT")
profile = [(0, 0), (0.024, 0.002), (0.025, 0.012), (0.014, 0.026), (0.0125, 0.06), (0.013, 0.26), (0.0165, 0.4),
           (0.025, 0.55), (0.0315, 0.66), (0.033, 0.78), (0.032, 0.835), (0.024, 0.853), (0, 0.856)]
bm = bmesh.new(); seg = 20
rings = [[bm.verts.new((r * math.cos(2 * math.pi * s / seg), r * math.sin(2 * math.pi * s / seg), z)) for s in range(seg)] for r, z in profile]
for a, b in zip(rings, rings[1:]):
    for s in range(seg):
        bm.faces.new((a[s], a[(s + 1) % seg], b[(s + 1) % seg], b[s]))
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new("Bat"); bm.to_mesh(me); bm.free()
bat = bpy.data.objects.new("BatMesh", me); scene.collection.objects.link(bat)
me.materials.append(M_WOOD); me.materials.append(M_DARK)
for p in me.polygons:
    p.material_index = 1 if p.center.z < 0.28 else 0
skin_rigid(bat, "Bat")

# ------------------------------------------------------------------ clips
actions = {}
for clip in CLIPS:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=os.path.join(SRC, clip + ".fbx"))
    new = [o for o in bpy.data.objects if o not in before]
    a = next(o for o in new if o.type == "ARMATURE")
    act = a.animation_data.action
    act.name = clip; act.use_fake_user = True
    actions[clip] = act
    for o in new:
        bpy.data.objects.remove(o)


def use(action):
    ad = arm.animation_data or arm.animation_data_create()
    ad.action = action
    if action.slots:
        ad.action_slot = action.slots[0]


def world_pose(name):
    return arm.matrix_world @ arm.pose.bones[PFX + name].matrix


def curves(action):
    slot = action.slots[0]
    for layer in action.layers:
        for strip in layer.strips:
            bag = strip.channelbag(slot)
            if bag:
                yield from bag.fcurves


def fix_grip(clip):
    """Source hands are ~30 cm apart. Fit one bat to both palms, then IK the arms onto it.
    A bunter keeps his top hand up the barrel, so there the hands stay put and the bat joins them."""
    apart = clip == "bunt"
    act = actions[clip]
    use(act)
    s, e = (int(round(x)) for x in act.frame_range)
    raw = []
    for f in range(s, e + 1):
        scene.frame_set(f)
        rec = {}
        for side in ("Left", "Right"):
            hm = world_pose(side + "Hand")
            idx, pky, m1 = (world_pose(side + "Hand" + k).translation.copy() for k in ("Index1", "Pinky1", "Middle1"))
            rec[side] = dict(mat=hm.copy(), palm=hm.translation.lerp(m1, 0.85), axis=(idx - pky).normalized())
        raw.append(rec)
    n = len(raw)
    sep = [(r["Left"]["palm"] - r["Right"]["palm"]).length for r in raw]
    # Two-handed until the top hand lets go after contact.
    release = n if apart else next((i for i in range(n) if sep[i] > 0.42 and i > 30), n)
    if apart:
        print("KEY bunt sep", [round(x, 2) for x in sep[::6]])
    dirs, mids = [], []
    for i, r in enumerate(raw):
        hands = (r["Right"]["palm"] - r["Left"]["palm"])
        d = r["Left"]["axis"] + r["Right"]["axis"] + hands.normalized() * 0.8 if i < release else r["Left"]["axis"] * 2
        if apart:
            d = hands
        dirs.append(d.normalized()); mids.append(r["Left"]["palm"].lerp(r["Right"]["palm"], 0.5))
    def blur(seq, k):
        return [sum((seq[min(n - 1, max(0, i + j))] for j in range(-k, k + 1)), Vector()) / (2 * k + 1) for i in range(n)]
    dirs = [d.normalized() for d in blur(dirs, 3)]
    empties = {}
    for side in ("Left", "Right"):
        em = bpy.data.objects.new("t" + side, None); scene.collection.objects.link(em)
        em.rotation_mode = "QUATERNION"; empties[side] = em
    batpb = arm.pose.bones["Bat"]; batpb.rotation_mode = "QUATERNION"
    rest = arm.data.bones["Bat"].matrix_local
    weights = [1 - smooth(release - 8, release + 4, i) for i in range(n)]
    prev = None
    bat_keys = []
    for i, r in enumerate(raw):
        w, d = weights[i], dirs[i]
        grip = {"Left": mids[i] - d * 0.05, "Right": mids[i] + d * 0.05}
        if apart:
            half = min(max(sep[i], 0.12), 0.42) / 2
            grip = {"Left": mids[i] - d * half, "Right": mids[i] + d * half}
        for side, em in empties.items():
            shift = (grip[side] - r[side]["palm"]) * w
            loc, q, _ = r[side]["mat"].decompose()
            em.location = loc + shift; em.rotation_quaternion = q
            em.keyframe_insert("location", frame=s + i); em.keyframe_insert("rotation_quaternion", frame=s + i)
        left_palm = r["Left"]["palm"] + (grip["Left"] - r["Left"]["palm"]) * w
        q = Vector((0, 0, 1)).rotation_difference(d)
        if prev and prev.dot(q) < 0:
            q.negate()
        prev = q
        m = Matrix.LocRotScale(left_palm - d * 0.065, q, Vector((1, 1, 1)))
        bat_keys.append((s + i, m))
    cons = []
    for side, em in empties.items():
        c = arm.pose.bones[PFX + side + "ForeArm"].constraints.new("IK"); c.target = em; c.chain_count = 2; c.iterations = 200
        cons.append((arm.pose.bones[PFX + side + "ForeArm"], c))
        c = arm.pose.bones[PFX + side + "Hand"].constraints.new("COPY_ROTATION"); c.target = em
        cons.append((arm.pose.bones[PFX + side + "Hand"], c))
    names = [PFX + sd + b for sd in ("Left", "Right") for b in ("Arm", "ForeArm", "Hand")]
    dg = bpy.context.evaluated_depsgraph_get()
    baked = []
    for f in range(s, e + 1):
        scene.frame_set(f)
        ev = arm.evaluated_get(bpy.context.evaluated_depsgraph_get())
        row = {}
        for nme in names:
            pb = ev.pose.bones[nme]; b = pb.bone
            row[nme] = (b.convert_local_to_pose(pb.matrix, b.matrix_local, parent_matrix=pb.parent.matrix,
                                                parent_matrix_local=b.parent.matrix_local, invert=True)).to_quaternion()
        baked.append((f, row))
    for pb, c in cons:
        pb.constraints.remove(c)
    last = {}
    for f, row in baked:
        for nme, q in row.items():
            pb = arm.pose.bones[nme]; pb.rotation_mode = "QUATERNION"
            if nme in last and last[nme].dot(q) < 0:
                q.negate()
            last[nme] = q
            pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=f)
    for side in ("Left", "Right"):
        for finger, bend in (("Index", 62), ("Middle", 66), ("Ring", 68), ("Pinky", 70), ("Thumb", 28)):
            for k in (1, 2, 3):
                pb = arm.pose.bones[f"{PFX}{side}Hand{finger}{k}"]
                pb.rotation_mode = "QUATERNION"
                q = Quaternion((1, 0, 0), math.radians(bend if finger != "Thumb" else (12 if k == 1 else bend)))
                if finger == "Thumb":
                    q = Quaternion((0, 0, 1), math.radians((18 if side == "Left" else -18) if k > 1 else 0)) @ q
                for f in (s, e):
                    pb.rotation_quaternion = q
                    pb.keyframe_insert("rotation_quaternion", frame=f)
                fc = [c for c in curves(act) if c.data_path == pb.path_from_id("rotation_quaternion")]
                for c in fc:
                    for kp in [k2 for k2 in c.keyframe_points if s < k2.co.x < e][::-1]:
                        c.keyframe_points.remove(kp, fast=True)
                    c.update()
    scene.frame_set(s)
    for side in ("Left", "Right"):
        tip = world_pose(side + "HandMiddle4").translation if PFX + side + "HandMiddle4" in arm.pose.bones else world_pose(side + "HandMiddle3").translation
        print("curl", side, round((tip - world_pose(side + "HandMiddle1").translation).length, 3))
    rot_w = W.to_quaternion(); scl = W.to_scale().x
    for f, m in bat_keys:
        loc, q, _ = m.decompose()
        local = Matrix.LocRotScale(W.inverted() @ loc, rot_w.inverted() @ q, None)
        # bone rest points up in world; express pose relative to it
        base = rest.copy()
        up = (rot_w @ base.to_quaternion())
        target = Matrix.LocRotScale(W.inverted() @ loc, (rot_w.inverted() @ q @ up), None)
        batpb.matrix_basis = base.inverted() @ target
        batpb.keyframe_insert("location", frame=f); batpb.keyframe_insert("rotation_quaternion", frame=f)
    for em in empties.values():
        bpy.data.objects.remove(em)
    tip = [m @ Vector((0, 0, 0.7)) for _, m in bat_keys]
    sp = [(tip[i + 1] - tip[i]).length * 60 for i in range(n - 1)]
    pk = max(range(n - 1), key=lambda i: sp[i])
    print("GRIP", clip, "release", release, "barrel peak frame", s + pk, "m/s", round(sp[pk], 1), "sep0", round(sep[0], 2))
    # contact candidate: barrel at its furthest toward the plate side (-x) during the swing
    for i in range(max(0, pk - 8), min(n, pk + 9), 2):
        print("   ", s + i, tuple(round(x, 2) for x in tip[i]), round(sp[min(i, n - 2)], 1))


for c in ("umpire", "scoop", "run_pickup", "slide", "catch_high"):
    use(actions[c]); s, e = (int(x) for x in actions[c].frame_range)
    print("KEY", c, s, e)
    for f in range(s, e + 1, max(1, (e - s) // 12)):
        scene.frame_set(f)
        h, l, r = (world_pose(b).translation for b in ("Hips", "LeftHand", "RightHand"))
        print("KEY   ", f, "hip", [round(x, 2) for x in h], "L", [round(x, 2) for x in l], "R", [round(x, 2) for x in r])
for c in CLIPS:
    if c in BATTING:
        fix_grip(c)

# ------------------------------------------------------------------ export
for img in bpy.data.images:
    if img.size[0] > 2048:
        img.scale(2048, 2048)
    print("IMG", img.name, tuple(img.size), "used by", [m.name for m in bpy.data.materials if m.use_nodes and any(getattr(n, "image", None) == img and [l.to_socket.name for o in n.outputs for l in o.links] for n in m.node_tree.nodes)],
          [l.to_node.type + "." + l.to_socket.name for m in bpy.data.materials if m.use_nodes for n in m.node_tree.nodes if getattr(n, "image", None) == img for o in n.outputs for l in o.links])
use(actions["bat_idle"]); scene.frame_set(1)
if PREVIEW:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(PREVIEW, "player.blend"))
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_animation_mode="ACTIONS", export_image_format="JPEG",
                          export_jpeg_quality=85, export_force_sampling=True, export_optimize_animation_size=True,
                          export_yup=True, export_apply=False, export_morph=True, export_morph_normal=False)
print("EXPORTED", OUT, os.path.getsize(OUT) // 1024, "KB")
