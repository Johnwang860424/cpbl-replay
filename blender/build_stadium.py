"""Build and light the dome.  blender -b --python blender/build_stadium.py -- <plan.json> <out_dir> [quick]

Two kinds of output share one GLB:
* Swept surfaces (seating bowl, walls, fascias): UV0 in metres for tiling textures, UV1 into one baked light atlas.
* Props (dugouts, trusses, scoreboard, stairs, rails): lit colour baked straight into vertex colours.
Everything is normalised so 1.0 = average light on the infield. World axes: x = first base side, y = toward centre field, z = up.
"""
import bpy, bmesh, json, math, os, sys, time
import numpy as np
from mathutils import Vector, Matrix

PLAN, OUT, *REST = sys.argv[sys.argv.index("--") + 1:]
QUICK = "quick" in REST
P = json.load(open(PLAN))
t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
TIERS = P["tiers"]      # the decks of the stands, each with the line it runs along ("ring") and its own aisles
WALL, GROUND = P["wall"], P["ground"]


def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c)


MATS = {}


def mat(name, color, emit=0.0):
    if name not in MATS:
        m = bpy.data.materials.new(name); m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*srgb(color), 1); b.inputs["Roughness"].default_value = 0.9
        b.inputs["Specular IOR Level"].default_value = 0.0
        if emit:
            b.inputs["Emission Color"].default_value = (*srgb(color), 1); b.inputs["Emission Strength"].default_value = emit
        MATS[name] = m
    return MATS[name]


def at(f, grow, z=0.0):
    """Plan frame [a, x, z3, nx, nz3] (three.js axes) offset outward -> Blender world. Along the edge of the field a sixth value says how high the wall is there."""
    return Vector((f[1] + f[3] * grow, -(f[2] + f[4] * grow), z))


# ------------------------------------------------------------------ swept surfaces with authored light-atlas charts
ATLAS_W, ATLAS_H = (2048, 1024) if QUICK else (4096, 2048)
cursor = 4
CHARTS = {}
rings = []


def loft(name, ring, profile, material, px_per_m=11, u0=0.0):
    """Sweep a profile [(grow, z), ...] along a ring. Each profile segment gets its own hard-edged strip. Where z is a function, it is given the point of the ring."""
    global cursor
    k = ATLAS_H / 2048
    n = len(ring) - 1
    run = [0.0]
    mid = (profile[0][0] + profile[-1][0]) / 2
    for a, b in zip(ring, ring[1:]):
        run.append(run[-1] + (at(a, mid) - at(b, mid)).length)
    verts, faces, uv0, uv1 = [], [], [], []
    charts = []
    v_m = 0.0
    high = lambda z, f: z(f) if callable(z) else z
    for (g0, z0), (g1, z1) in zip(profile, profile[1:]):
        longs = [math.hypot(g1 - g0, high(z1, f) - high(z0, f)) for f in ring]; seg = max(longs)
        h = max(3, round(seg * px_per_m * k))
        v0, v1 = (cursor + 0.5) / ATLAS_H, (cursor + h - 0.5) / ATLAS_H
        charts.append((v0, v1)); cursor += h + 3
        base = len(verts)
        for i, f in enumerate(ring):
            u = (4 + (ATLAS_W - 8) * i / n) / ATLAS_W
            verts += [at(f, g0, high(z0, f)), at(f, g1, high(z1, f))]
            uv0 += [(run[i] + u0, v_m), (run[i] + u0, v_m + longs[i])]
            uv1 += [(u, v0), (u, v1)]
        for i in range(n):
            q = base + i * 2
            faces.append((q, q + 1, q + 3, q + 2))
        v_m += seg
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    a, b = me.uv_layers.new(name="UVMap"), me.uv_layers.new(name="Light")
    for l in me.loops:
        a.data[l.index].uv = uv0[l.vertex_index]; b.data[l.index].uv = uv1[l.vertex_index]
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); me.materials.append(material)
    CHARTS[name] = charts; rings.append(o); o["len"] = run[-1]
    # face the field / upwards
    bm = bmesh.new(); bm.from_mesh(me)
    flat_down = name == "Soffit"
    flip = [f for f in bm.faces if (f.normal.z < 0 if abs(f.normal.z) > 0.9 and not flat_down else f.normal.dot(Vector((0, 25, 14)) - f.calc_center_median()) < 0)]
    bmesh.ops.reverse_faces(bm, faces=flip); bm.to_mesh(me); bm.free()
    return o


CONC, RISE = mat("concrete", "#5b626e"), mat("riser", "#4a515c")
LEDGE = TIERS[0]["y"] - 0.9      # how high the front of the lower deck starts, and the ledge behind the wall in foul ground ends
for t, T in enumerate(TIERS):
    prof = [(T["g"], LEDGE if t == 0 else T["y"] - T["rise"])]
    for r in range(T["rows"]):
        g, z = T["g"] + r * T["tread"], T["y"] + r * T["rise"]
        prof += [(g, z), (g + T["tread"], z)]
    loft(f"Bowl{t}", T["ring"], prof, CONC, 9)
end = [(T["g"] + T["rows"] * T["tread"], T["y"] + (T["rows"] - 1) * T["rise"]) for T in TIERS]
# walls
PAD, CAP = mat("wall", "#6e6365"), 0.04      # the second is how far what lies on top sticks up
TOP = lambda f, up=0.0: f[5] + up      # how high the wall is at a point of the edge
loft("WallOF", P["fence"], [(0, 0.0), (0, WALL["fence"])], PAD, 16)
loft("WallFoul", P["foul"], [(0, 0.0), (0, TOP)], PAD, 16)
loft("CapOF", P["fence"], [(-0.03, WALL["fence"] - WALL["band"]), (-0.03, WALL["fence"] + CAP), (0.42, WALL["fence"] + CAP)], mat("cap", "#e2a010"), 14)
loft("CapFoul", P["foul"], [(-0.03, lambda f: TOP(f, -0.08)), (-0.03, lambda f: TOP(f, CAP)), (0.42, lambda f: TOP(f, CAP))], mat("coping", "#a39d92"), 14)
loft("LedgeOF", P["fence"], [(0.42, WALL["fence"] + CAP), (TIERS[0]["g"], TIERS[0]["y"])], CONC, 9)
loft("LedgeFoul", P["foul"], [(0.42, lambda f: TOP(f, CAP)), (TIERS[0]["g"], LEDGE)], CONC, 9)
# club level between the decks: back wall, glazing, LED band, underside of the upper deck. This dome has two decks, which run along the same line
LOW, HIGH = (T["ring"] for T in TIERS)
gA, zA = end[0]; gB = TIERS[1]["g"]; zB = TIERS[1]["y"] - TIERS[1]["rise"]
loft("ClubWall", LOW, [(gA, zA), (gA, zA + 1.0)], RISE, 9)
loft("Glass", LOW, [(gA, zA + 1.0), (gA, zB - 1.1)], mat("glass", "#26384c"), 9)
loft("Soffit", LOW, [(gA, zB - 1.1), (gB, zB - 0.1 - P["ribbon"])], mat("soffit", "#2b313b"), 9)
loft("LED", HIGH, [(gB, zB - 0.1 - P["ribbon"]), (gB, zB - 0.1)], mat("led", "#0d1b3a", 0.35), 9)
loft("LEDCap", HIGH, [(gB, zB - 0.1), (gB, TIERS[1]["y"])], RISE, 9)
gC, zC = end[1]
loft("Rim", P["full"], [(gC, zC - 1.5), (gC, zC + 3.2), (gC + 3.5, zC + 3.2), (gC + 7, zC + 18)], mat("rim", "#2a303a"), 6)
print("atlas rows used", cursor, "of", ATLAS_H); assert cursor < ATLAS_H

# ------------------------------------------------------------------ props
class Batch:
    """Collects parts into one mesh; joining thousands of objects is far slower."""
    def __init__(self):
        self.v, self.f, self.m, self.s, self.mats = [], [], [], [], []

    def add(self, bm, m, smooth):
        if m not in self.mats:
            self.mats.append(m)
        k, base = self.mats.index(m), len(self.v)
        bm.verts.index_update()
        self.v += [v.co[:] for v in bm.verts]
        for f in bm.faces:
            self.f.append([base + v.index for v in f.verts]); self.m.append(k); self.s.append(smooth)

    def build(self, name):
        me = bpy.data.meshes.new(name); me.from_pydata(self.v, [], self.f)
        for m in self.mats:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", self.m); me.polygons.foreach_set("use_smooth", self.s); me.update()
        o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
        return o


props = Batch()


def obj(name, bm, m, smooth=False, props_=True):
    if props_:
        props.add(bm, m, smooth); bm.free()
        return None
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); me.materials.append(m)
    return o


def box(size, M, m, name="box", cuts=0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if cuts:     # split long edges so vertex lighting has something to hold on to
        for e_axis in range(3):
            es = [e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co)[e_axis]) > 0.9 * size[e_axis] and size[e_axis] > 1.2]
            if es:
                bmesh.ops.subdivide_edges(bm, edges=es, cuts=min(cuts, int(size[e_axis] / 0.6)), use_grid_fill=True)
    bm.transform(M)
    return obj(name, bm, m)


def tube(a, b, r, m, seg=6, name="tube", cuts=0):
    a, b = Vector(a), Vector(b); d = b - a
    bm = bmesh.new()
    n = cuts + 1
    q = d.to_track_quat("Z", "Y").to_matrix()
    rows = [[bm.verts.new(a + d * (i / n) + q @ Vector((r * math.cos(2 * math.pi * s / seg), r * math.sin(2 * math.pi * s / seg), 0))) for s in range(seg)] for i in range(n + 1)]
    for x, y in zip(rows, rows[1:]):
        for s in range(seg):
            bm.faces.new((x[s], x[(s + 1) % seg], y[(s + 1) % seg], y[s]))
    return obj(name, bm, m, True)


STEEL, DARK = mat("steel", "#aeb6c2"), mat("dark", "#1b2029")
STEP, YEL = mat("step", "#7d8694"), mat("yellow", "#e8b818")

# aisle stairs (two steps per row), handrails and tunnels
for T in TIERS:
    tread, POR = T["tread"], T.get("portal")
    for w in T["aisles"]:
        n = Vector((w["nx"], -w["nz"], 0)); side = Vector((n.y, -n.x, 0)); o0 = Vector((w["x"], -w["z"], 0)) - n * P["aisle"]["back"]
        M3 = Matrix((side, n, Vector((0, 0, 1)))).transposed().to_4x4()
        for r in range(T["rows"] - 1):
            if w["portal"] and POR["row0"] <= r <= POR["row1"]:
                continue
            z = T["y"] + r * T["rise"]
            c = o0 + n * (T["g"] + (r + 1) * tread - 0.27) + Vector((0, 0, z + T["rise"] / 4 + 0.015))   # clear of the riser: touching corners bake black
            box((1.05, 0.46, T["rise"] / 2), Matrix.Translation(c) @ M3, STEP)
            box((1.05, 0.05, 0.012), Matrix.Translation(c + n * -0.2 + Vector((0, 0, T["rise"] / 4 + 0.004))) @ M3, YEL)
        for r in range(1, T["rows"] - 2, 4):
            if w["portal"] and POR["row0"] - 4 <= r <= POR["row1"]:
                continue
            a = o0 + n * (T["g"] + r * tread + 0.4) + Vector((0, 0, T["y"] + r * T["rise"])); b = a + n * tread * 2 + Vector((0, 0, T["rise"] * 2))
            up = Vector((0, 0, 0.92))
            tube(a, a + up, 0.022, STEEL, 5); tube(b, b + up, 0.022, STEEL, 5); tube(a + up, b + up, 0.026, STEEL, 5)
        if w["portal"]:
            r0, r1 = POR["row0"], POR["row1"]
            z = T["y"] + r0 * T["rise"]; depth = (r1 - r0 + 1) * tread; h = 2.35; hw = POR["half"]
            c = o0 + n * (T["g"] + r0 * tread + depth / 2)
            for s in (-1, 1):
                box((0.18, depth, h), Matrix.Translation(c + side * s * hw + Vector((0, 0, z + h / 2))) @ M3, mat("portal", "#6c7480"), cuts=3)
            box((hw * 2 + 0.2, depth, 0.2), Matrix.Translation(c + Vector((0, 0, z + h))) @ M3, mat("portal", "#6c7480"), cuts=3)
            box((hw * 2, 0.1, h), Matrix.Translation(c + n * (depth / 2 - 0.1) + Vector((0, 0, z + h / 2))) @ M3, DARK)
            box((hw * 2, depth, 0.08), Matrix.Translation(c + Vector((0, 0, z + 0.02))) @ M3, CONC, cuts=3)
            box((1.2, 0.05, 0.36), Matrix.Translation(c - n * (depth / 2 + 0.03) + Vector((0, 0, z + h - 0.32))) @ M3, mat("exit", "#1f8f4e", 1.2))

# front rails: the lowest deck has its own on the ledge in foul ground, which is higher where the wall is, the others on their first row
ledge = lambda f, g: TOP(f, CAP) + (LEDGE - TOP(f, CAP)) * (g - 0.42) / (TIERS[0]["g"] - 0.42)
for ring, g, foot, h in [(P["foul"], 1.0, lambda f: ledge(f, 1.0), 0.93)] + [(T["ring"], T["g"] + 0.12, lambda f, y=T["y"]: y, 0.95) for T in TIERS[1:]]:
    for i in range(0, len(ring) - 1):
        z = foot(ring[i]); a, b = at(ring[i], g, z + h), at(ring[i + 1], g, foot(ring[i + 1]) + h)
        tube(a, b, 0.028, STEEL, 5)
        tube(a - Vector((0, 0, 0.42)), b - Vector((0, 0, 0.42)), 0.016, STEEL, 4)
        if i % 2 == 0:
            tube(at(ring[i], g, z), a, 0.024, STEEL, 5)

# dugouts: sunken look, bench, bat rack, padded rail
for a, x, z3, nx, nz3 in P["dugouts"]:
    n = Vector((nx, -nz3, 0)); side = Vector((n.y, -n.x, 0)); c0 = Vector((x, -z3, 0)) - n * 1.7
    R = Matrix((side, n, Vector((0, 0, 1)))).transposed().to_4x4()
    team = mat("dugA", "#1d3158") if a > 0 else mat("dugB", "#8d1620")
    L = 20.0
    def b_(sz, p, m, cuts=6):
        return box(sz, Matrix.Translation(c0 + side * p[0] + n * p[1] + Vector((0, 0, p[2]))) @ R, m, cuts=cuts)
    b_((L + 0.6, 3.5, 0.16), (0, 0.1, 2.45), team); b_((L + 0.6, 0.12, 0.42), (0, -1.68, 2.36), team)
    b_((L, 0.1, 2.4), (0, 1.55, 1.2), mat("dugback", "#39424f")); b_((L, 3.2, 0.03), (0, 0, 0.02), mat("rubber", "#2e3a34"))
    for s in (-1, 1):
        b_((0.18, 3.3, 2.4), (s * L / 2, 0, 1.2), mat("dugback", "#39424f"))
    b_((L - 3, 0.5, 0.07), (0, 1.05, 0.48), mat("bench", "#8b5a33")); b_((L - 3, 0.06, 0.42), (0, 1.36, 0.82), mat("bench", "#8b5a33"))
    for i in (-7, 0, 7):                                            # strip lights under the roof
        li = bpy.data.lights.new("dug", "AREA"); li.shape = "RECTANGLE"; li.size, li.size_y = 5, 0.25; li.energy = 420; li.color = (1.0, 0.93, 0.82)
        lo = bpy.data.objects.new("dug", li); scene.collection.objects.link(lo); lo.matrix_world = Matrix.Translation(c0 + side * i + Vector((0, 0, 2.32))) @ R
    for i in range(9):
        b_((0.08, 0.45, 0.46), (-8 + i * 2, 1.05, 0.23), DARK, 0)
    for i in range(12):                                             # helmet cubbies
        b_((0.03, 0.34, 0.36), (-2.75 + i * 0.5, 1.36, 1.72), DARK, 0)
    b_((5.6, 0.36, 0.03), (0, 1.36, 1.54), STEEL); b_((5.6, 0.36, 0.03), (0, 1.36, 1.9), STEEL)
    for i in range(11):
        p = c0 + side * (-L / 2 + 0.4 + i * (L - 0.8) / 10) - n * 1.5
        tube(p, p + Vector((0, 0, 1.12)), 0.03, STEEL, 6)
        if i % 5 == 0:
            tube(p, p + Vector((0, 0, 2.4)), 0.055, STEEL, 8, cuts=4)
    for z, r in ((1.12, 0.055), (0.62, 0.022), (0.3, 0.022)):
        tube(c0 - side * (L / 2 - 0.4) - n * 1.5 + Vector((0, 0, z)), c0 + side * (L / 2 - 0.4) - n * 1.5 + Vector((0, 0, z)), r, team if z > 1 else STEEL, 6, cuts=16)

# foul poles with mesh wings on the fair side, a line down the wall below them; backstop net posts
for s, (x, z3) in zip((1, -1), P["poles"]):
    p = Vector((x, -z3, 0)); up = lambda z: Vector((0, 0, z)); tube(p, p + up(WALL["fence"]), 0.05, YEL, 6, cuts=3); tube(p + up(WALL["fence"]), p + up(P["poleHigh"]), 0.16, YEL, 10, cuts=14)
    d = Vector((-s, 1, 0)).normalized() * 0.75; low, high = WALL["fence"] + 0.6, P["poleHigh"] - 0.6; n = round((high - low) / 0.7)
    for i in range(n + 1):
        z = low + (high - low) * i / n
        tube(p + up(z), p + d + up(z), 0.012, YEL, 4)
    tube(p + d + up(low), p + d + up(high), 0.02, YEL, 5, cuts=6)
NET = 9.5      # how high the net behind home is
for i in range(0, len(P["net"]), 5):
    p = at(P["net"][i], 0.25); tube(p, p + Vector((0, 0, NET)), 0.05, DARK, 6, cuts=8)
for z in (NET,):
    for i in range(len(P["net"]) - 1):
        tube(at(P["net"][i], 0.25, z), at(P["net"][i + 1], 0.25, z), 0.02, DARK, 4)

# batter's eye, scoreboard, bowl end walls
cf = P["cf"]
box((34, 0.4, 12.5), Matrix.Translation((0, cf + 5.6, 6.2)) @ Matrix.Rotation(-0.10, 4, "X"), mat("eye", "#123524"), cuts=14)
for i in range(17):
    box((0.12, 0.5, 12.3), Matrix.Translation((-16 + i * 2, cf + 5.35, 6.2)) @ Matrix.Rotation(-0.10, 4, "X"), mat("eye2", "#0c281b"), cuts=8)
SY, SZ = cf + 15, 25.2
box((42.4, 1.6, 15.6), Matrix.Translation((0, SY + 1.0, SZ)), mat("frame", "#20262f"), cuts=14)
for x in (-15, -5, 5, 15):
    box((0.7, 0.9, 17.6), Matrix.Translation((x, SY + 1.2, 8.8)), mat("frame", "#20262f"), cuts=8)
for z in (17.05, 33.35):
    box((42.8, 0.5, 0.35), Matrix.Translation((0, SY + 0.1, z)), STEEL, cuts=14)
for x in (-24.5, 24.5):                                              # speaker stacks
    for i in range(6):
        box((3.0, 1.5, 1.7), Matrix.Translation((x, SY + 0.8 - 0.12 * i, 20 + i * 1.9)) @ Matrix.Rotation(0.05 * (5 - i), 4, "X"), DARK, cuts=2)
for t, T in enumerate(TIERS):
    zb = 0 if t == 0 else T["y"] - T["rise"] - 1.4      # the lowest deck stands on the ground, the others end a little under their front
    for f in (T["ring"][0], T["ring"][-1]):
        bm = bmesh.new()
        for r in range(T["rows"]):
            g = T["g"] + r * T["tread"]; z = T["y"] + r * T["rise"]
            vs = [bm.verts.new(at(f, gg, zz)) for gg, zz in ((g, zb), (g + T["tread"], zb), (g + T["tread"], z), (g, z))]
            bm.faces.new(vs)
        obj("endwall", bm, mat("endwall", "#39414d"))

# roof: panelled shell, space-frame ribs, ring beams
RC, RR = Vector((0, 40, -154)), 230.0
roofz = lambda x, y, k=0.0: math.sqrt((RR - k) ** 2 - (x - RC.x) ** 2 - (y - RC.y) ** 2) + RC.z
bm = bmesh.new(); NR, NA = 26, 96; rows = []
for i in range(NR + 1):
    r = 150 * (i / NR) ** 0.9
    rows.append([bm.verts.new((r * math.cos(2 * math.pi * j / NA), RC.y + r * math.sin(2 * math.pi * j / NA), roofz(r, RC.y) if i else RR + RC.z)) for j in range(NA)] if i else [bm.verts.new((0, RC.y, RR + RC.z))])
for j in range(NA):
    bm.faces.new((rows[0][0], rows[1][j], rows[1][(j + 1) % NA]))
    for i in range(1, NR):
        bm.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][(j + 1) % NA], rows[i][(j + 1) % NA]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.reverse_faces(bm, faces=bm.faces)
obj("Roof", bm, mat("roof", "#8f97a3"))
TR = mat("truss", "#c3cad4")


def ptr(r, a, k):
    x, y = r * math.cos(a), RC.y + r * math.sin(a); return Vector((x, y, roofz(x, y, k)))


for j in range(24):
    a = 2 * math.pi * j / 24; n = 20; w = 0.012
    chords = [[ptr(10 + 128 * i / n, a + s * 1.0 / (10 + 128 * i / n), k) for i in range(n + 1)] for s, k in ((-1, 1.0), (1, 1.0), (0, 3.2))]
    for c in chords:
        for p, q in zip(c, c[1:]):
            tube(p, q, 0.13, TR, 5)
    for i in range(n):
        for c in chords[:2]:
            tube(c[i], chords[2][i + (i % 2)], 0.07, TR, 4); tube(c[i + 1], chords[2][i + 1 - (i % 2)], 0.07, TR, 4)
        tube(chords[0][i], chords[1][i], 0.06, TR, 4)
for r in (10, 42, 74, 106, 138):
    n = 96
    for i in range(n):
        for k in (1.2, 3.0):
            tube(ptr(r, 2 * math.pi * i / n, k), ptr(r, 2 * math.pi * (i + 1) / n, k), 0.12, TR, 5)
        if i % 2 == 0:
            tube(ptr(r, 2 * math.pi * i / n, 1.2), ptr(r, 2 * math.pi * (i + 1) / n, 3.0), 0.06, TR, 4)

# light banks on the 74 m ring
lamp_bm = bmesh.new()
for i in range(24):
    a = 2 * math.pi * (i + 0.5) / 24
    p = ptr(74, a, 5.4); aim = (Vector((0, 26, 0)) - p).normalized()
    R = aim.to_track_quat("-Z", "Y").to_matrix().to_4x4()
    M = Matrix.Translation(p) @ R
    box((10.4, 3.2, 0.25), M @ Matrix.Translation((0, 0, 0.3)), DARK, cuts=4)
    for u in range(8):
        for v in range(2):
            c = M @ Matrix.Translation((-4.4 + u * 1.257, -0.75 + v * 1.5, 0.12))
            tmp = bmesh.new(); bmesh.ops.create_cube(tmp, size=1); bmesh.ops.scale(tmp, vec=(1.0, 1.15, 0.1), verts=tmp.verts); tmp.transform(c)
            me = bpy.data.meshes.new("l"); tmp.to_mesh(me); tmp.free(); lamp_bm.from_mesh(me); bpy.data.meshes.remove(me)
    li = bpy.data.lights.new("bank", "AREA"); li.shape = "RECTANGLE"; li.size, li.size_y = 10, 3; li.energy = 60000; li.color = (1.0, 0.975, 0.94)
    lo = bpy.data.objects.new("bank", li); scene.collection.objects.link(lo); lo.matrix_world = M @ Matrix.Translation((0, 0, -0.2))
    # house lights: a weaker bank facing out so the stands are not left in the dark
    out = Vector((math.cos(a), math.sin(a), -0.62)).normalized()
    li = bpy.data.lights.new("house", "AREA"); li.shape = "RECTANGLE"; li.size, li.size_y = 10, 2; li.energy = 26000; li.color = (1.0, 0.95, 0.88)
    lo = bpy.data.objects.new("house", li); scene.collection.objects.link(lo); lo.matrix_world = Matrix.Translation(p + Vector((0, 0, -1.2))) @ out.to_track_quat("-Z", "Y").to_matrix().to_4x4()
    for s in (-4, 4):
        tube(M @ Vector((s, 0, 0.4)), ptr(74, a, 3.0) + (M.to_3x3() @ Vector((s, 0, 0))), 0.06, TR, 4)
lamps = obj("Lamps", lamp_bm, mat("lamp", "#ffffff"), props_=False)

# un-baked helpers positioned here so the web app has nothing to measure
bm = bmesh.new(); uvl = bm.loops.layers.uv.new()
vs = [bm.verts.new((x, SY - 0.02, z)) for x, z in ((-20.4, SZ - 6.8), (20.4, SZ - 6.8), (20.4, SZ + 6.8), (-20.4, SZ + 6.8))]
f = bm.faces.new(vs)
for l, u in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
    l[uvl].uv = u
screen = obj("Screen", bm, mat("screen", "#000000"), props_=False)
bm = bmesh.new(); uvl = bm.loops.layers.uv.new(); run = 0; prev = None
for i, fr in enumerate(P["net"]):
    a, b = at(fr, 0.25, WALL["foul"]), at(fr, 0.25, NET)
    if prev:
        L = (a - prev[0]).length; f = bm.faces.new([bm.verts.new(v) for v in (prev[0], a, b, prev[1])])
        for l, u in zip(f.loops, ((run, 0), (run + L, 0), (run + L, NET - WALL["foul"]), (run, NET - WALL["foul"]))):
            l[uvl].uv = u
        run += L
    prev = (a, b)
net = obj("Net", bm, mat("net", "#101010"), props_=False)

# a folding stadium seat, low poly, instanced by the web app (origin at the tread, faces -Y)
SEAT = mat("seat", "#2f5f9e"); full, props = props, Batch()
box((0.47, 0.43, 0.05), Matrix.Translation((0, 0.02, 0.43)) @ Matrix.Rotation(0.05, 4, "X"), SEAT)
box((0.47, 0.05, 0.50), Matrix.Translation((0, 0.25, 0.70)) @ Matrix.Rotation(-0.16, 4, "X"), SEAT)
for s in (-1, 1):
    box((0.035, 0.36, 0.035), Matrix.Translation((s * 0.265, 0.04, 0.63)), DARK); box((0.035, 0.07, 0.62), Matrix.Translation((s * 0.265, 0.2, 0.32)), DARK)
seat = props.build("Seat"); props = full; P_ = props.build("Props")


print("props", len(P_.data.polygons), "faces  t", round(time.time() - t0, 1))
# field: white receiver for a soft occlusion map
SPAN, WEST, SOUTH = GROUND["span"], GROUND["x0"], -(GROUND["z0"] + GROUND["span"])      # its side, and its corner on the third-base side behind home
bpy.ops.mesh.primitive_plane_add(size=SPAN, location=(WEST + SPAN / 2, SOUTH + SPAN / 2, 0)); field = bpy.context.object; field.name = "FieldLight"
field.data.materials.append(mat("fieldwhite", "#6f8a5a"))
seat.hide_render = True; net.hide_render = True; lamps.hide_render = True; screen.hide_render = True

# ------------------------------------------------------------------ bake
scene.render.engine = "CYCLES"
pref = bpy.context.preferences.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA"):
    try:
        pref.compute_device_type = kind; pref.get_devices()
        if any(d.type == kind for d in pref.devices):
            for d in pref.devices:
                d.use = d.type == kind
            scene.cycles.device = "GPU"; print("device", kind); break
    except TypeError:
        pass
scene.cycles.samples = 48 if QUICK else 192
scene.cycles.max_bounces = 5; scene.cycles.diffuse_bounces = 4
w = bpy.data.worlds.new("w"); scene.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[1].default_value = 0.0  # closed dome: every photon comes from the banks
scene.render.bake.margin = 2


def bake_image(objs, img, colour):
    for m in {s.material for o in objs for s in o.material_slots}:
        nt = m.node_tree; n = nt.nodes.new("ShaderNodeTexImage"); n.image = img; nt.nodes.active = n
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True); o.data.uv_layers.active_index = len(o.data.uv_layers) - 1
    bpy.context.view_layer.objects.active = objs[0]
    pf = {"DIRECT", "INDIRECT"} | ({"COLOR"} if colour else set())
    bpy.ops.object.bake(type="DIFFUSE", pass_filter=pf, use_clear=True)
    a = np.empty(img.size[0] * img.size[1] * 4, np.float32); img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)[..., :3].copy()


fimg = bpy.data.images.new("f", 512, 512, float_buffer=True); F = bake_image([field], fimg, False)
rimg = bpy.data.images.new("r", ATLAS_W, ATLAS_H, float_buffer=True); A = bake_image(rings, rimg, False)
print("images baked t", round(time.time() - t0, 1))
ca = P_.data.color_attributes.new("Col", "FLOAT_COLOR", "CORNER"); P_.data.color_attributes.active_color = ca
bpy.ops.object.select_all(action="DESELECT"); P_.select_set(True); bpy.context.view_layer.objects.active = P_
scene.render.bake.target = "VERTEX_COLORS"
bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT", "COLOR"})
print("props baked t", round(time.time() - t0, 1))

# normalise to infield light; blur the atlas along the sweep only (it is smooth that way), never across rows
px = lambda metres: int(len(F) * metres / SPAN); west = px(-25 - WEST)
infield = F[px(0 - SOUTH):px(40 - SOUTH), west:west + px(50)].mean()
F /= infield; A /= infield
pad = 6 if not QUICK else 3
A = sum(np.roll(A, s, axis=1) for s in range(-pad, pad + 1)) / (2 * pad + 1)
for _ in range(3):
    F = (F + np.roll(F, 1, 0) + np.roll(F, -1, 0) + np.roll(F, 1, 1) + np.roll(F, -1, 1)) / 5
col = np.empty(len(ca.data) * 4, np.float32); ca.data.foreach_get("color", col); col = col.reshape(-1, 4)
col[:, :3] = np.clip(col[:, :3] / infield, 0, 1); col[:, 3] = 1; ca.data.foreach_set("color", col.ravel())
print("levels: infield 1.0  bowl mean", A[A.sum(-1) > 0].mean().round(3), "props mean", col[:, :3].mean().round(3), "field min/max", F.min().round(2), F.max().round(2))


def save(name, arr):
    """Light/2 stored through the sRGB curve: enough range and precision in 8 bits."""
    x = np.clip(arr / 2, 0, 1); x = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-8), 1 / 2.4) - 0.055)
    h, wd, _ = arr.shape
    im = bpy.data.images.new(name, wd, h); im.colorspace_settings.name = "Non-Color"
    im.pixels.foreach_set(np.concatenate([x, np.ones((h, wd, 1))], -1).astype(np.float32).ravel())
    im.file_format = "PNG"; im.filepath_raw = os.path.join(OUT, name + ".png"); im.save()


os.makedirs(OUT, exist_ok=True)
save("light", A); save("fieldlight", F)
# "len" is only for the site as it was before #78, which npm run compare gives these files too: drop it once main does not read it any more
json.dump({"bowl": [CHARTS[f"Bowl{t}"] for t in range(len(TIERS))], "len": {o.name: o["len"] for o in rings}, "pad": 4 / ATLAS_W}, open(os.path.join(OUT, "stadium.json"), "w"))
bpy.data.objects.remove(field)
for o in list(scene.objects):
    if o.type == "LIGHT":
        bpy.data.objects.remove(o)
for m in bpy.data.materials:
    for n in [n for n in m.node_tree.nodes if n.type == "TEX_IMAGE"]:
        m.node_tree.nodes.remove(n)
for o in (seat, net, lamps, screen):
    o.hide_render = False
if not QUICK:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "stadium.blend"))
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "stadium_raw.glb"), export_format="GLB", export_yup=True, export_animations=False, export_skins=False,
                          export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_materials="EXPORT")
print("DONE", os.path.getsize(os.path.join(OUT, "stadium_raw.glb")) // 1024, "KB  t", round(time.time() - t0, 1))
