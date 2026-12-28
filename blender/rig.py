"""The figure every garment and piece of gear is fitted to, and the tools they are made with.

Importing this opens player.fbx from the folder given after "--", in its rest pose: a T, facing -y, metres, z up.
"""
import bpy, bmesh, sys, os
from mathutils import Matrix
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

SRC = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 60
bpy.ops.import_scene.fbx(filepath=os.path.join(SRC, "player.fbx"))
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
arm.name = "Player"
PFX = arm.data.bones[0].name.split(":")[0] + ":"
if arm.animation_data:
    arm.animation_data_clear()
for a in list(bpy.data.actions):      # the pose the figure came in, which would be exported as a clip
    bpy.data.actions.remove(a)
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


def join(objs, name):
    activate(objs[0])
    for o in objs[1:]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    objs[0].name = name
    return objs[0]


def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def spline(a, b, c, d, t):
    """The point a share t of the way from b to c on a smooth line through a, b, c and d."""
    return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3)


def world_bvh(o):
    mw = o.matrix_world
    return BVHTree.FromPolygons([mw @ v.co for v in o.data.vertices], [p.vertices[:] for p in o.data.polygons])


def copy_weights(dst, sources):
    """Nearest-vertex skin weights from source meshes (dst vertices are in world space)."""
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


class Mesh:
    """Points, faces and where each corner lies on a picture, gathered piece by piece."""
    def __init__(self):
        self.verts, self.faces, self.uvs = [], [], []

    def add(self, verts, faces, uvs):
        """Faces count from the piece's own first point. Returns the number that point has got."""
        n = len(self.verts); self.verts += verts; self.faces += [tuple(n + i for i in f) for f in faces]; self.uvs += uvs
        return n


def mesh_object(name, verts, faces, mat, uvs=None):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    if uvs:
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", [x for f in uvs for corner in f for x in corner])
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); me.materials.append(mat)
    return o
