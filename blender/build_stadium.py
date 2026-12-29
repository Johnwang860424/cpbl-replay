"""Build and light the dome.  blender -b --python blender/build_stadium.py -- <plan.json> <out_dir> [quick]

Two kinds of output share one GLB:
* Swept surfaces (decks of the stands, walls, faces of the towers, fascias): UV0 in metres for tiling textures, UV1 into one baked light atlas.
* Props (dugouts, passages, tops and undersides of the towers, trusses, scoreboard, stairs, rails): lit colour baked straight into vertex colours.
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
INFIELD, OUTFIELD = P["infield"], P["outfield"]; TIERS = INFIELD + OUTFIELD      # the decks of the stands, each with the line it runs along ("ring"), where each of its rows goes and its own aisles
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
    """Plan frame [a, x, z3, nx, nz3, more] (three.js axes) offset outward -> Blender world. What `more` is, blender/export-plan.mjs says ring by ring."""
    return Vector((f[1] + f[3] * grow, -(f[2] + f[4] * grow), z))


def on(ring, a):
    """The frame at place `a` of a ring, on the straight piece between two of its points: what is built from the ring has its edge there."""
    t = min(max((a - ring[0][0]) / (ring[-1][0] - ring[0][0]) * (len(ring) - 1), 0), len(ring) - 1); i = min(int(t), len(ring) - 2); k = t - i
    return [p + (q - p) * k for p, q in zip(ring[i], ring[i + 1])]


def part(ring, a, b):
    return [on(ring, a)] + [f for f in ring if a + 1e-6 < f[0] < b - 1e-6] + [on(ring, b)]


# the shell of the roof, which some walls go up to
RC, RR = Vector((0, 40, -146)), 230.0      # as high as it takes for the grey wall over outfield and sides to end below it, until the roof is the real one (#82); behind home edge_top cuts the wall off below it
roofz = lambda x, y, k=0.0: math.sqrt((RR - k) ** 2 - (x - RC.x) ** 2 - (y - RC.y) ** 2) + RC.z
under_roof = lambda f: roofz(f[1], -f[2]) + 0.3

# ------------------------------------------------------------------ swept surfaces with authored light-atlas charts
ATLAS_W, ATLAS_H = (2048 if QUICK else 4096), 2048
cursor = [4, 4]      # the atlas has two columns, each as wide as a chart: the first row that is still free in each
CHARTS = {}
rings = []


def chart(col, metres, px_per_m):
    """Takes a strip of the atlas for something so many metres high, and says from where to where it goes up."""
    h = max(3, round(metres * px_per_m)); c = cursor[col]; cursor[col] += h + 3
    return (c + 0.5) / ATLAS_H, (c + h - 0.5) / ATLAS_H


def across(col, t):
    """Where the share `t` of the way along a chart is, from side to side of the atlas."""
    return (ATLAS_W / 2 * col + 4 + (ATLAS_W / 2 - 8) * t) / ATLAS_W


def sheet(name, verts, faces, uv0, uv1, charts, material, down=False, toward=(0, 25, 14), away=False):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    a, b = me.uv_layers.new(name="UVMap"), me.uv_layers.new(name="Light")
    for l in me.loops:
        a.data[l.index].uv = uv0[l.vertex_index]; b.data[l.index].uv = uv1[l.vertex_index]
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); me.materials.append(material)
    CHARTS[name] = charts; rings.append(o)
    # face the field, or another point that it is seen from, or away from there, and what lies flat upwards or down
    bm = bmesh.new(); bm.from_mesh(me)
    flip = [f for f in bm.faces if (f.normal.z < 0) != down and abs(f.normal.z) > 0.9 or abs(f.normal.z) <= 0.9 and (f.normal.dot(Vector(toward) - f.calc_center_median()) < 0) != away]
    bmesh.ops.reverse_faces(bm, faces=flip); bm.to_mesh(me); bm.free()
    return o


def loft(name, ring, profile, material, px_per_m=11, col=1, **facing):
    """Sweep a profile [(grow, z), ...] along a ring. Each profile segment gets its own hard-edged strip. Either may be a function: it is given the point of the ring."""
    n = len(ring) - 1
    run = [0.0]
    high = lambda z, f: z(f) if callable(z) else z
    for a, b in zip(ring, ring[1:]):
        g = [(high(profile[0][0], f) + high(profile[-1][0], f)) / 2 for f in (a, b)]; run.append(run[-1] + (at(a, g[0]) - at(b, g[1])).length)
    verts, faces, uv0, uv1 = [], [], [], []
    charts = []
    v_m = 0.0
    for (g0, z0), (g1, z1) in zip(profile, profile[1:]):
        longs = [math.hypot(high(g1, f) - high(g0, f), high(z1, f) - high(z0, f)) for f in ring]; seg = max(longs)
        v0, v1 = chart(col, seg, px_per_m); charts.append((v0, v1))
        base = len(verts)
        for i, f in enumerate(ring):
            verts += [at(f, high(g0, f), high(z0, f)), at(f, high(g1, f), high(z1, f))]
            uv0 += [(run[i], v_m), (run[i], v_m + longs[i])]
            uv1 += [(across(col, i / n), v0), (across(col, i / n), v1)]
        for i in range(n):
            q = base + i * 2
            faces.append((q, q + 1, q + 3, q + 2))
        v_m += seg
    return sheet(name, verts, faces, uv0, uv1, charts, material, **facing)


def steps(name, T, material, px_per_m, col):
    """The rows of a deck: for each the riser in front of it and its tread, with whatever is left out of it. A deck that the wall of the field cuts off has a floor from there to its first row, as high as that row, in place of its first riser."""
    ring, n = T["ring"], len(T["ring"]) - 1
    mid = T["g"] + T["rows_n"] * T["tread"] / 2; run = [0.0]
    for a, b in zip(ring, ring[1:]):
        run.append(run[-1] + (at(a, mid) - at(b, mid)).length)
    long = lambda a: on([[f[0], r] for f, r in zip(ring, run)], a)[1]
    verts, faces, uv0, uv1, charts = [], [], [], [], []; v_m = 0.0

    def strip(low, high):
        """Between two edges, each (spans, grow, z), whose spans go together one by one."""
        nonlocal v_m
        (sa, ga, za), (sb, gb, zb) = low, high; seg = math.hypot(gb - ga, zb - za); v0, v1 = chart(col, seg, px_per_m); charts.append((v0, v1)); assert len(sa) == len(sb), name
        for (a0, a1), (b0, b1) in zip(sa, sb):
            places = [(a0, b0)] + [(f[0], f[0]) for f in ring if max(a0, b0) + 0.01 < f[0] < min(a1, b1) - 0.01] + [(a1, b1)]
            for i, (a, b) in enumerate(places):
                verts.extend([at(on(ring, a), ga, za), at(on(ring, b), gb, zb)]); uv0.extend([(long(a), v_m), (long(b), v_m + seg)])
                uv1.extend([(across(col, (x - T["from"]) / (T["to"] - T["from"])), v) for x, v in ((a, v0), (b, v1))])
                if i:
                    q = len(verts) - 4; faces.append((q, q + 1, q + 3, q + 2))
        v_m += seg
    for r, (front, back) in enumerate(T["rows"]):
        g, z = T["g"] + r * T["tread"], T["y"] + r * T["rise"]
        strip((T["start"]["spans"], T["start"]["g"], z), (front, g, z)) if r == 0 and T["start"] else strip((front, g, z - T["rise"]), (front, g, z))
        strip((front, g, z), (back, g + T["tread"], z))
    return sheet(name, verts, faces, uv0, uv1, charts, material)


CONC, RISE, LIP, DIM = mat("concrete", "#8f8d88"), mat("riser", "#4a515c"), mat("lip", "#a5a196"), mat("soffit", "#3b3c3f")
for t, T in enumerate(TIERS):
    T["rows_n"] = len(T["rows"]); T["back"] = T["g"] + T["rows_n"] * T["tread"]; T["high"] = T["y"] + (T["rows_n"] - 1) * T["rise"]      # where its last row ends, and how high that is
    T["col"] = 0 if T["inside"] else 1; steps(f"Bowl{t}", T, CONC, 7, T["col"])
# walls
HOME = Vector((0, 0, 8))
PAD, CAP = mat("wall", "#6e6365"), 0.04      # the second is how far what lies on top sticks up
THICK, BACK_OF_KERB = WALL["thick"], WALL["kerb"]
TOP = lambda f, up=0.0: f[5] + up      # how high the wall is at a point of the edge
loft("WallOF", P["fence"], [(0, 0.0), (0, WALL["fence"])], PAD, 16)
loft("WallFoul", P["foul"], [(0, 0.0), (0, TOP)], PAD, 16)
loft("CapOF", P["fence"], [(-0.03, WALL["fence"] - WALL["band"]), (-0.03, WALL["fence"] + CAP), (THICK, WALL["fence"] + CAP)], mat("cap", "#e2a010"), 14)
loft("CapFoul", P["foul"], [(-0.03, lambda f: TOP(f, -0.08)), (-0.03, lambda f: TOP(f, CAP)), (THICK, lambda f: TOP(f, CAP))], mat("coping", "#a39d92"), 14)
LOW, MID, CLUB = INFIELD[:3]; LOW_OUT, MID_OUT, CLUB_OUT = OUTFIELD; HUNG = [(t, T) for t, T in enumerate(TIERS) if "front" in T]
KERB = lambda f: max(f[5][0] + CAP, f[5][1] + 0.1)      # behind the wall in foul ground a kerb closes off the rows that the wall cuts
loft("Kerb", P["curb"], [(THICK, lambda f: f[5][0] + CAP), (THICK, KERB), (BACK_OF_KERB, KERB)], LIP, 9, 0)
loft("KerbBack", P["curb"], [(BACK_OF_KERB, KERB), (BACK_OF_KERB, 0.03)], LIP, 6, 0, away=True)      # seen from the stands, over the dugouts and the passages
# past the dugouts the front of the lowest deck leaves the wall: a floor just under its rows fills what lies between
DUGOUT_END = -at(on(LOW["ring"], P["dugout"]["to"]), 0).y; away_ = [f for f in P["curb"] if f[2] < DUGOUT_END]
for k, half in enumerate(([f for f in away_ if f[1] > 0], [f for f in away_ if f[1] < 0])):
    loft(f"FloorKerb{k}", half, [(BACK_OF_KERB - 0.05, lambda f: f[5][1] - 0.15), (BACK_OF_KERB + 0.9, lambda f: f[5][1] - 0.15)], CONC, 3, 0)
# every deck but the lowest has a front, and an underside back to the wall of the building; behind each is a floor back to there
BACK = lambda f: f[5]
for t, T in HUNG:
    low, top = T["front"]["bottom"], T["front"]["top"]
    loft(f"Front{t}", T["ring"], [(0, low), (0, top), (T["g"], top), (T["g"], T["y"])], LIP, 9, T["col"])
    loft(f"Soffit{t}", T["ring"], [(0, low), (BACK, low)], DIM, 1, T["col"], down=True)


def shorter(T):
    """Where a deck has fewer rows at its back than elsewhere: from, to, and how many are left."""
    return [(a, b, h["row0"]) for h in T.get("holes", []) if h["row1"] == T["rows_n"] for a, b in ([(h["from"], h["to"])] if h["from"] < 0 else [(-h["to"], -h["from"]), (h["from"], h["to"])])]


def rows_at(T, a):
    return min([n for x, y, n in shorter(T) if x < a < y], default=T["rows_n"])


for t, T in enumerate(TIERS):
    if T is LOW_OUT:
        continue      # it has a walk behind it, see below
    cuts = sorted({T["from"], T["to"], *(x for a, b, _ in shorter(T) for x in (a, b) if T["from"] < x < T["to"])})
    for k, (a, b) in enumerate(zip(cuts, cuts[1:])):
        n = rows_at(T, (a + b) / 2); g, z = T["g"] + n * T["tread"], T["y"] + (n - 1) * T["rise"]
        loft(f"Floor{t}{k}", part(T["ring"], a, b), [(g, h) for h in ([z, P["walk"]["high"]] if T is LOW else [z])] + [(lambda f, g=g: max(f[5], g + 0.1), P["walk"]["high"] if T is LOW else z)], CONC, 1, T["col"])
loft("LED", P["ribbonAt"], [(-0.05, MID["front"]["bottom"]), (-0.05, MID["front"]["bottom"] + P["ribbon"])], mat("led", "#0d1b3a", 0.35), 9)
# the club deck behind home: rooms with a glass front behind its first rows, up to the next deck
ROOMS = P["rooms"]; gR, zR, zT = CLUB["g"] + ROOMS["row"] * CLUB["tread"], CLUB["y"] + (ROOMS["row"] - 1) * CLUB["rise"], INFIELD[3]["front"]["bottom"]
loft("GlassRooms", part(CLUB["ring"], ROOMS["from"], ROOMS["to"]), [(gR, zR), (gR, zR + ROOMS["glass"])], mat("glass", "#26384c"), 9)
loft("ClubWallRooms", part(CLUB["ring"], ROOMS["from"], ROOMS["to"]), [(gR, zR + ROOMS["glass"]), (gR, zT)], RISE, 9)
# the walk behind the lowest deck has a wall of its own; behind the others is the wall of the building, with a white band along its middle
WALK, BAND = P["walk"]["high"], P["face"]["band"]
WHITE_WALL, GREY = mat("hall band", "#cfccc0"), mat("hall top", "#706d67")
inner = lambda f: min(LOW["back"] + P["walk"]["deep"], f[5]); loft("HallLow", LOW["ring"], [(inner, WALK), (inner, MID["front"]["bottom"] + 0.2)], mat("hall low", "#9a948a"), 6)
loft("Hall", P["hall"], [(0, MID["front"]["bottom"]), (0, BAND[0] + 0.1)], mat("hall", "#a9a69b"), 4)
loft("HallBand", P["hall"], [(0, BAND[0]), (-0.3, BAND[0]), (-0.3, BAND[1]), (0, BAND[1])], WHITE_WALL, 5)
# the lowest deck of the outfield: from the cap of the fence down to its first row, and behind its rows the walk goes on, back to the wall of the building. Where vehicles come in there are no rows, only the back of the fence
GAP = next(h for h in LOW_OUT["holes"] if h.get("once")); CAP_Z = WALL["fence"] + CAP
for k, (a, b) in enumerate(((LOW_OUT["from"], GAP["from"]), (GAP["to"], LOW_OUT["to"]))):
    loft(f"Ledge{k}", part(LOW_OUT["ring"], a, b), [(THICK, CAP_Z), (THICK, LOW_OUT["y"]), (LOW_OUT["g"], LOW_OUT["y"])], CONC, 9)
loft("LedgeGap", part(LOW_OUT["ring"], GAP["from"], GAP["to"]), [(THICK, CAP_Z), (THICK, 0.03)], CONC, 6, toward=(60, 140, 3))
loft("FloorWalk", P["walkOut"], [(lambda f: f[5][0], lambda f: f[5][1] - 0.4), (lambda f: f[5][0], WALK), (lambda f: f[5][2], WALK)], CONC, 3)
loft("HallLowOF", P["rear"], [(0, WALK), (0, MID_OUT["front"]["bottom"] + 1.5)], mat("hall low", "#9a948a"), 5)
# its club deck: rooms with a glass front behind the seats, and over them a roof with the white band
TER = P["terrace"]; B0, B1 = TER["band"]
loft("GlassOF", CLUB_OUT["ring"], [(TER["glass"], CLUB_OUT["high"]), (TER["glass"], B0)], mat("glass", "#26384c"), 9)
loft("SoffitOF", CLUB_OUT["ring"], [(TER["glass"], B0), (TER["front"], B0)], DIM, 5, down=True)
loft("HallBandOF", CLUB_OUT["ring"], [(TER["front"], B0), (TER["front"], B1)], WHITE_WALL, 9)
loft("FloorOF", CLUB_OUT["ring"], [(TER["front"], B1), (BACK, B1)], CONC, 1)
# the grey wall: from behind the stands of the outfield, and along the sides from the white band, up to the edge of the roof, leaning in from its bend on; over it something dark up to the shell
BOW = P["lean"]["bow"]; shell_over = lambda f: under_roof([0, *(lambda p: (p.x, -p.y))(at(f, -f[5][2]))]); edge_top = lambda f: min(f[5][1], shell_over(f) - 0.5)
lean = lambda k: (lambda f: -f[5][2] * k ** BOW, lambda f: f[5][0] + (edge_top(f) - f[5][0]) * k)
for k, (ring_, foot) in enumerate(zip(P["grey"], (MID_OUT["high"] - 0.3, BAND[1] - 0.1))):
    loft(f"HallTop{k}", ring_, [(0, foot)] + [lean(i / 6) for i in range(7)], GREY, 3, 1 - k, down=True)      # down: where it leans in most it is nearly a ceiling
    loft(f"Rim{k}", ring_, [(lean(1)[0], edge_top), (lean(1)[0], shell_over)], mat("rim", "#1d2127"), 1, 1 - k)
# where infield and outfield meet: behind each pole a low and a tall tower, and a white wall from there along the end of the rows of the middle deck
UP = Vector((0, 0, 1)); spot_of = lambda p, s, z=0.0: Vector((s * p[0], -p[1], z))      # x and z on the first-base side, in the plan
ends_of = lambda T, s, g: (lambda r, k: T["rows"][r][k][0][0] if s < 0 else T["rows"][r][k][-1][1])(*((lambda r: (r, 0) if r < T["rows_n"] else (r - 1, 1))(round((g - T["g"]) / T["tread"]))))      # where the rows of a deck end beside it, on its line
TOW = P["towers"]; U, FL, (H0, H1) = TOW["under"], TOW["floor"], TOW["tops"]; TOP_W = MID_OUT["high"] + TOW["wall"]["over"]


def face(name, pts, z0, z1, **facing):
    """A wall over a line of points."""
    line, ring_ = [], []
    for p, q in zip(pts, pts[1:]):
        n = max(1, round((q - p).length / 2)); line += [p.lerp(q, i / n) for i in range(n)]
    for i, p in enumerate(line + [pts[-1]]):
        ring_.append([i, p.x, -p.y, 0, 0, 0])
    return loft(name, ring_, [(0, z0), (0, z1)], mat("tower", "#aea99c"), 3, 0 if cursor[0] < cursor[1] else 1, **facing)


def behind_towers(s):
    """Three points on the wall of the building, a little into it: behind the end of the low tower, behind where the tall one begins and behind where that ends."""
    rear = [f for f in P["rear"] if f[1] * s > 0]; first = lambda k: at(min(rear, key=k), 0.5)
    return first(lambda f: -f[2]), first(lambda f: abs(f[2] - TOW["tall"][0][1])), first(lambda f: abs(abs(f[1]) - TOW["tall"][1][0]))


def mid_edge(s):
    """Where the rows of the middle deck of the outfield end beside it, from the front of the first to the back of the last."""
    return [at(on(MID_OUT["ring"], ends_of(MID_OUT, s, g)), g) for g in (MID_OUT["g"] + r * MID_OUT["tread"] for r in range(MID_OUT["rows_n"] + 1))]


for s in (-1, 1):
    k = "l" if s < 0 else "r"; L0, L1, T0, T1 = (spot_of(p, s) for p in (*TOW["low"], *TOW["tall"])); R0, R1, R2 = behind_towers(s)
    face(f"TowerLow{k}", (R0, L0, L1, T0), U, H0, toward=HOME); face(f"TowerTall{k}", (T0, T1), U, H1, toward=HOME); face(f"TowerBack{k}", (R1, T0), H0, H1, toward=HOME); face(f"TowerSide{k}", (T1, R2), U, B1, toward=(0, 120, 14))
    along_ = mid_edge(s)[TOW["wall"]["row"]:]; off = Vector((-s * 0.04, 0, 0))
    face(f"TowerWall{k}", [Vector((T1.x, along_[0].y, 0)), along_[0] + off], FL, TOP_W, toward=HOME); face(f"TowerEnd{k}", [along_[0] + off + Vector((0, -0.3, 0)), *(p + off for p in along_)], FL, TOP_W, toward=(0, 118, 30))
print("atlas rows used", cursor, "of", ATLAS_H); assert max(cursor) < ATLAS_H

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


def patch(p00, p10, p11, p01, m, toward, nu=1, nv=1, name="patch"):
    """A flat or warped piece between four corners, in nu x nv parts so that the light on it has something to hold on to, facing a point."""
    a, b, c, d = (Vector(p) for p in (p00, p10, p11, p01)); bm = bmesh.new()
    g = [[bm.verts.new((a.lerp(b, i / nu)).lerp(d.lerp(c, i / nu), j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for j in range(nv):
            bm.faces.new((g[i][j], g[i + 1][j], g[i + 1][j + 1], g[i][j + 1]))
    bm.normal_update(); turn = [f for f in bm.faces if f.normal.dot(Vector(toward) - f.calc_center_median()) < 0]
    bmesh.ops.reverse_faces(bm, faces=turn)
    return obj(name, bm, m)


def turned(n):
    """The turn that takes +Y to the level direction n."""
    return Matrix((Vector((n.y, -n.x, 0)), n, Vector((0, 0, 1)))).transposed().to_4x4()


def way_out(f):
    """The way out at a plan frame, one metre long."""
    return Vector((f[3], -f[4], 0)).normalized()


def area_light(name, M, wide, deep, energy, color):
    li = bpy.data.lights.new(name, "AREA"); li.shape = "RECTANGLE"; li.size, li.size_y = wide, deep; li.energy = energy; li.color = color
    o = bpy.data.objects.new(name, li); scene.collection.objects.link(o); o.matrix_world = M


def clear_of(a, b, toward):
    """4 cm square to the way from a to b, to the side of `toward`: a face that touches another, or lies in one plane with it, bakes black."""
    off = Vector((b.y - a.y, a.x - b.x, 0)).normalized() * 0.04; return off if off.dot(Vector(toward) - a) > 0 else -off


STEEL, DARK = mat("steel", "#aeb6c2"), mat("dark", "#1b2029")
STEP, YEL = mat("step", "#7d8694"), mat("yellow", "#e8b818")

# aisle stairs (two steps per row, where a row is high enough for that) and handrails
for T in TIERS:
    tread = T["tread"]
    for w in T["aisles"]:
        n = Vector((w["nx"], -w["nz"], 0)); side = Vector((n.y, -n.x, 0)); o0 = Vector((w["x"], -w["z"], 0)) - n * P["aisle"]["back"]
        M3 = turned(n); room = 0.7 * (T["to"] - T["from"]) / sum((at(a, T["g"]) - at(b, T["g"])).length for a, b in zip(T["ring"], T["ring"][1:]))
        there = lambda r: 0 <= r < T["rows_n"] and all(any(a + room < w["a"] < b - room for a, b in edge) for edge in T["rows"][r])      # rows are left out in places
        for r in range(T["rows_n"] - 1):
            if not (there(r) and there(r + 1)):
                continue
            z = T["y"] + r * T["rise"]
            c = o0 + n * (T["g"] + (r + 1) * tread - 0.27) + Vector((0, 0, z + T["rise"] / 4 + 0.015))   # clear of the riser: touching corners bake black
            if T["rise"] > 0.2:
                box((1.05, 0.46, T["rise"] / 2), Matrix.Translation(c) @ M3, STEP)
            q = c + (n * -0.2 + Vector((0, 0, T["rise"] / 4 + 0.01)) if T["rise"] > 0.2 else n * -0.48 + Vector((0, 0, -T["rise"] / 4)))      # the middle of a yellow line along the edge
            patch(*(q + side * x + n * y for x, y in ((-0.525, -0.025), (0.525, -0.025), (0.525, 0.025), (-0.525, 0.025))), YEL, q + Vector((0, 0, 1)))
        for r in range(1, T["rows_n"] - 2, 4):
            if not (there(r) and there(r + 2)):
                continue
            a = o0 + n * (T["g"] + r * tread + 0.4) + Vector((0, 0, T["y"] + r * T["rise"])); b = a + n * tread * 2 + Vector((0, 0, T["rise"] * 2))
            up = Vector((0, 0, 0.92))
            tube(a, a + up, 0.022, STEEL, 5); tube(b, b + up, 0.022, STEEL, 5); tube(a + up, b + up, 0.026, STEEL, 5)


def rail(pts, h, lower, post):
    """A rail over a line of points: its top `h` above them, others at `lower`, a post at every so manieth of them."""
    for i, (a, b) in enumerate(zip(pts, pts[1:])):
        for z, r in [(h, 0.028)] + [(z, 0.016) for z in lower]:
            tube(a + Vector((0, 0, z)), b + Vector((0, 0, z)), r, STEEL, 4)
        if i % post == 0:
            tube(a, a + Vector((0, 0, h)), 0.024, STEEL, 4)


# front rails: on the kerb, and on the fronts of the decks above it
rail([at(f, (THICK + BACK_OF_KERB) / 2, KERB(f)) for f in P["curb"][::2]], 0.93, (0.51,), 1)
for _, T in HUNG:
    rail([at(f, 0.12, T["front"]["top"]) for f in T["ring"]], 0.72, (0.36,), 1)


def cheek(T, place, r0, r1, low, m, toward):
    """What closes the rows r0 to r1 of a deck off to one side: from `low` to a little over them, along their slope. `place`: where on its line, or a function of how far behind that."""
    pos = place if callable(place) else lambda g: place; n = 4 if T["rise"] < 0.2 else 2      # so many rows to a piece
    ends = [T["g"] + r * T["tread"] for r in [*range(r0, r1, n), r1]]; foot = [at(on(T["ring"], pos(g)), g) for g in ends]
    for a, b, g0, g1 in zip(foot, foot[1:], ends, ends[1:]):
        off = clear_of(a, b, toward)
        z0, z1 = (T["y"] + (g - T["g"]) / T["tread"] * T["rise"] + 0.12 for g in (g0, g1)); up = Vector((0, 0, 1)); a, b = a + off, b + off
        patch(a + up * (low + 0.02), b + up * (low + 0.02), b + up * z1, a + up * z0, m, toward, 2, max(1, round((z1 - low) / 1.2)), "cheek")
        patch(a + up * z0, b + up * z1, b - off * 3 + up * z1, a - off * 3 + up * z0, m, a + up * 99, name="cheek")      # its top, over the ends of the steps, so that nothing shows between


ENDS = mat("endwall", "#77756e")
for T in [*INFIELD[1:], CLUB_OUT]:      # the ends of the hung decks: the rows, and the floor behind them back to the wall of the building
    for s in (-1, 1):
        f = T["ring"][0 if s < 0 else -1]; last = rows_at(T, f[0] - s)
        out = HOME if T is CLUB_OUT else at(f, 4, 12) + Vector((0, 60, 0)); low = T["front"]["bottom"]; cheek(T, f[0], 0, last, low, ENDS, out)
        g, z = T["g"] + last * T["tread"], T["y"] + (last - 1) * T["rise"]
        for a, b, h in ((0, T["g"], T["front"]["top"]), (g, max(f[5], g + 0.1), z)):
            patch(at(f, a, low), at(f, b, low), at(f, b, h), at(f, a, h), ENDS, out, 3 if a else 1)
        rail([at(f, T["g"] + r * T["tread"], T["y"] + r * T["rise"] + 0.1) for r in range(0, last + 1, 2)], 0.9, (0.45,), 1)
    for a, b, n in shorter(T):      # beside rows that are left out up to the back
        for x, way in ((a, 1), (b, -1)):
            if not T["from"] < x < T["to"]:
                continue
            seen = at(on(T["ring"], x + way * 6), T["g"] + n * T["tread"] + 1, T["high"])
            if T is CLUB:      # the side of the rooms, up to the deck above
                f = on(T["ring"], x); patch(at(f, gR, zR), at(f, f[5], zR), at(f, f[5], zT), at(f, gR, zT), ENDS, at(on(T["ring"], x - way * 6), gR, zR), 4, 3)
            else:
                cheek(T, x, n, T["rows_n"], T["y"] + (n - 1) * T["rise"], ENDS, seen)

# the end of the lowest deck by each pole, and the walk on beyond it to the outfield's
WOOD, RAMP = mat("brown wall", "#4b423d"), mat("ramp", "#aaa79e"); out_ = lambda z=14: Vector((0, 110, z))
for s, c, o in zip((-1, 1), (P["curb"][-1], P["curb"][0]), (P["walkOut"][0], P["walkOut"][-1])):
    end = LOW["ring"][0 if s < 0 else -1]; e = P["hall"][0 if s < 0 else -1]
    a, near_, far = at(c, THICK, WALK), at(end, end[5], WALK), Vector((e[1], -e[2], WALK)); beyond = at(o, o[5][2], WALK)
    patch(a + Vector((0, -0.05, 0)), near_ + Vector((0, -0.05, 0)), beyond, at(o, o[5][0], WALK), CONC, Vector((0, 0, 60)), 4, 1, "walk")
    g0 = (at(c, THICK) - at(end, 0)).dot(Vector((end[3], -end[4], 0))); patch(at(end, g0, 3.4), at(end, LOW["back"], 3.4), at(end, LOW["back"], WALK), at(end, g0, WALK), PAD, HOME, 4, 2)
    p, q = at(o, THICK, LOW_OUT["y"]), at(o, o[5][0], LOW_OUT["y"]); off = Vector((0, 0.04, 0)); patch(p + off, q + off, q + off + UP * (WALK - LOW_OUT["y"]), p + off + UP * (WALK - LOW_OUT["y"]), PAD, out_(), 3, 4)      # the same end, from the rows of the outfield
    h = UP * (MID["front"]["bottom"] - WALK + 0.2); on_ = far + (far - near_).normalized() * 0.3      # past the corner, and from a little below the walk, so that no crack shows there
    patch(near_ - UP * 0.1, on_ - UP * 0.1, on_ + h, near_ + h, WHITE_WALL, HOME, 4, 3)
    side_ = [f for f in P["walkOut"] if f[5][0] < LOW_OUT["back"] - 0.05 and f[1] * s > 0]; rail([at(f, f[5][0] + 0.1, WALK) for f in side_], 1.0, (0.5,), 3)

# in the outfield: the way in for vehicles, between two brown walls that follow the rows, up to a wall below the last of them
gE, zE = LOW_OUT["g"] + GAP["row1"] * LOW_OUT["tread"], LOW_OUT["y"] + GAP["row1"] * LOW_OUT["rise"]; inside_ = at(on(LOW_OUT["ring"], (GAP["from"] + GAP["to"]) / 2), gE / 2, 3)
for k in ("from", "to"):
    cheek(LOW_OUT, GAP[k], 0, GAP["row1"], 0.03, WOOD, inside_); f = on(LOW_OUT["ring"], GAP[k]); patch(at(f, THICK, 0.05), at(f, LOW_OUT["g"], 0.05), at(f, LOW_OUT["g"], CAP_Z), at(f, THICK, CAP_Z), WOOD, inside_)
across_ = [GAP["from"] + (GAP["to"] - GAP["from"]) * i / 6 for i in range(7)]
for i, (a, b) in enumerate(zip(across_, across_[1:])):
    f, h = on(LOW_OUT["ring"], a), on(LOW_OUT["ring"], b); g = gE - 0.04; patch(at(f, g, 0.03), at(h, g, 0.03), at(h, g, zE + 0.1), at(f, g, zE + 0.1), WOOD, inside_, 1, 3)
    if i in (1, 2, 3):      # a gate
        patch(at(f, g - 0.05, 0.05), at(h, g - 0.05, 0.05), at(h, g - 0.05, 3.2), at(f, g - 0.05, 3.2), mat("post", "#8b8a86"), inside_, 1, 2)
    for g0, g1 in ((0.3, 3), (3, 6), (6, gE + 0.1)):
        patch(at(f, g0, 0.02), at(h, g0, 0.02), at(h, g1, 0.02), at(f, g1, 0.02), RAMP, inside_ + UP * 40)

# the wells in the front of its middle deck, by which one comes in, each with a door at its back
WELL = MID_OUT["well"]; gW, zW = MID_OUT["g"] + WELL["rows"] * MID_OUT["tread"], MID_OUT["y"] + WELL["rows"] * MID_OUT["rise"]
for w in MID_OUT["aisles"]:
    f = on(MID_OUT["ring"], w["a"]); l, r_ = (on(MID_OUT["ring"], w["a"] + s * WELL["half"]) for s in (-1, 1)); seen = at(f, 2, MID_OUT["y"] + 1.5)
    for k in (-1, 1):
        cheek(MID_OUT, w["a"] + k * WELL["half"], 0, WELL["rows"], MID_OUT["y"], LIP, seen)
    y0 = MID_OUT["y"]; g = gW - 0.04; patch(at(l, g, y0 + 0.02), at(r_, g, y0 + 0.02), at(r_, g, zW + 0.12), at(l, g, zW + 0.12), LIP, seen, 3, 3)
    d0, d1 = (on(MID_OUT["ring"], w["a"] + s * WELL["half"] * 0.6) for s in (-1, 1)); patch(at(d0, g - 0.05, y0 + 0.03), at(d1, g - 0.05, y0 + 0.03), at(d1, g - 0.05, zW - 0.5), at(d0, g - 0.05, zW - 0.5), DARK, seen)
    patch(at(l, MID_OUT["g"], y0 + 0.01), at(r_, MID_OUT["g"], y0 + 0.01), at(r_, gW, y0 + 0.01), at(l, gW, y0 + 0.01), CONC, seen + UP * 40, 3, 4)

# where infield and outfield meet: behind each pole a low and a tall block with a floor before them, between which and the middle deck a white wall closes the rows off
for s in (-1, 1):
    L0, L1, T0, T1 = (lambda z, p=p: spot_of(p, s, z) for p in (*TOW["low"], *TOW["tall"]))
    rear = [f for f in P["rear"] if f[1] * s > 0]; R0, R1, R2 = ((lambda z, p=p: p + UP * z) for p in behind_towers(s))
    patch(L0(H0), R0(H0), R1(H0), L1(H0), CONC, HOME + UP * 90, 4, 4); patch(L1(H0), R1(H0), R1(H0), T0(H0), CONC, HOME + UP * 90)
    patch(T0(H1), R1(H1), R2(H1), T1(H1), CONC, HOME + UP * 90, 4, 6)
    f = MID_OUT["ring"][0 if s < 0 else -1]; m = lambda z, g=0.0: at(f, g, z); down = HOME - UP * 60
    patch(L0(U), R0(U), R1(U), T0(U), DIM, down, 4, 4); patch(T0(U), R1(U), R2(U), T1(U), DIM, down, 4, 6); patch(T1(U), R2(U), m(U, f[5]), m(U), DIM, down, 2, 6)
    e = P["hall"][0 if s < 0 else -1]; patch(at(e, -0.32, BAND[0]), at(e, 0.1, BAND[0]), at(e, 0.1, BAND[1]), at(e, -0.32, BAND[1]), WHITE_WALL, out_())      # the end of the white band
    patch(m(U), T1(U), T1(FL), m(FL), LIP, HOME, 4, 2)      # the front of the floor, which goes on from that of the middle deck
    edge_ = mid_edge(s); first = TOW["wall"]["row"]; w4 = edge_[first]; p4 = Vector((T1(0).x, w4.y, 0)); patch(m(FL), T1(FL), p4 + UP * FL, w4 + UP * FL, CONC, HOME + UP * 60, 4, 4)
    centre = Vector((0, 118, 30))
    for i, (a, b) in enumerate(zip(edge_, edge_[1:first + 1])):      # beside the rows: as high as they are, up to where the white wall begins
        z = [MID_OUT["y"] + i * MID_OUT["rise"], MID_OUT["y"] + (i + 1) * MID_OUT["rise"]]; off = clear_of(a, b, centre)
        patch(a - off + UP * U, b - off + UP * U, b - off + UP * (z[1] + 0.5), a - off + UP * (z[0] + 0.5), LIP, Vector((s * 200, 100, 20)), 1, 3); patch(a + off + UP * (z[0] - 0.3), b + off + UP * (z[0] - 0.3), b + off + UP * (z[1] + 0.5), a + off + UP * (z[0] + 0.5), LIP, centre)
        patch(a + off + UP * (z[0] + 0.5), b + off + UP * (z[1] + 0.5), b - off + UP * (z[1] + 0.5), a - off + UP * (z[0] + 0.5), LIP, a + UP * 99)
    h = MID_OUT["high"] - 0.05; R3 = at(min(rear, key=lambda f: abs(abs(f[1]) - abs(edge_[-1].x) + 1)), 0.5, h); patch(w4 + UP * h, p4 + UP * h, R2(h), R3, CONC, HOME + UP * 90, 4, 4)      # the floor behind the white wall
    e = CLUB_OUT["ring"][0 if s < 0 else -1]; patch(at(e, TER["front"], B0), at(e, e[5], B0), at(e, e[5], B1), at(e, TER["front"], B1), WHITE_WALL, HOME, 4, 2); patch(at(e, TER["glass"], CLUB_OUT["high"]), at(e, e[5], CLUB_OUT["high"]), at(e, e[5], B0), at(e, TER["glass"], B0), ENDS, HOME, 3, 2)      # the end of the roof over the club deck, and of its rooms
    rail([L0(H0), L1(H0)], 1.0, (0.5,), 1); rail([T0(H1), T1(H1)], 1.0, (0.5,), 1); rail([T1(FL), m(FL)], 1.0, (0.5,), 1); rail([w4 + UP * TOP_W, p4 + UP * TOP_W], 0.9, (0.45,), 1)
    O = P["opening"]; hole = [f for f in P["grey"][0] if f[1] * s > 0 and O["to"] < f[2] < O["from"]]; k0, k1 = min(hole, key=lambda f: -f[2]), max(hole, key=lambda f: -f[2]); o0, o1 = O["low"], O["high"]
    on_wall = lambda f, k: at(f, lean(k)[0](f) - 0.25, lean(k)[1](f)); patch(on_wall(k0, o0), on_wall(k1, o0), on_wall(k1, o1), on_wall(k0, o1), DARK, HOME, 4, 4)      # the opening in the grey wall over them
    for q in ((k0, o0, k0, o1), (k1, o0, k1, o1), (k0, o1, k1, o1), (k0, o0, k1, o1), (k0, o1, k1, o0)):
        d = Vector((-s * 0.15, 0, 0)); tube(on_wall(q[0], q[1]) + d, on_wall(q[2], q[3]) + d, 0.12, STEEL, 4, cuts=3)
    for p in TOW["columns"]:
        tube(spot_of(p, s, WALK), spot_of(p, s, U), P["walk"]["column"]["radius"], mat("column", "#2a4d85"), 10, cuts=4)
# the steel frame of the lift on the third-base side
(x0, z0), (x1, z1) = P["lift"]["from"], P["lift"]["to"]; feet = [Vector((x, -z, 0)) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))]
for i, p in enumerate(feet):
    q = feet[(i + 1) % 4]; tube(p + UP * FL, p + UP * P["lift"]["top"], 0.13, STEEL, 4, cuts=6); n = 8
    for k in range(1, n + 1):
        z = FL + (P["lift"]["top"] - FL) * k / n; d = (q - p).normalized() * 0.15; tube(p + d + UP * z, q - d + UP * z, 0.07, STEEL, 4)      # not into the uprights: what lies inside them bakes black
# green posts behind the middle deck, up to the club deck
for f in P["posts"]["at"]:
    if abs(f[1]) < MID_OUT["side"]["x"]:
        tube(at(f, -P["posts"]["before"], MID_OUT["high"]), at(f, -P["posts"]["before"], CLUB_OUT["front"]["bottom"]), P["posts"]["radius"], mat("green post", "#4d7328"), 8, cuts=3)
# blue columns along the walk, between the aisles; posts on the wall behind the middle deck
COL = P["walk"]["column"]
for T, over_ in ((LOW, MID), (LOW_OUT, MID_OUT)):
    for a, b in zip(T["aisles"], T["aisles"][1:]):
        f = on(T["ring"], (a["a"] + b["a"]) / 2); g = T["back"] + COL["behind"]
        if T is LOW or abs(at(f, g).x) < MID_OUT["side"]["x"] + 2:      # beyond that they stand under the towers
            tube(at(f, g, WALK), at(f, g, over_["front"]["bottom"]), COL["radius"], mat("column", "#2a4d85"), 10, cuts=4)
for i in range(4, len(P["hall"]) - 1, 5):
    f = P["hall"][i]
    if f[2] < P["lean"]["from"]:
        box((0.9, 0.7, BAND[0] - MID["high"]), Matrix.Translation(at(f, -0.35, (BAND[0] + MID["high"]) / 2)) @ turned(way_out(f)), mat("post", "#8b8a86"), cuts=3)

# small lights under the decks: the banks under the roof do not reach there
SMALL = []
for T, g, under, k in ((LOW, LOW["back"] + 3.5, MID, 1.0), (CLUB, CLUB["back"], CLUB, 0.5), (INFIELD[3], INFIELD[3]["back"], INFIELD[3], 0.5), (LOW_OUT, LOW_OUT["back"] + 3, MID_OUT, 0.5), (MID_OUT, MID_OUT["back"] + 0.5, CLUB_OUT, 0.5)):      # under the middle deck, over the walk; under the next two, below the back of their rows; and under the two hung ones of the outfield. T: the deck along whose line they go
    n = round(sum((at(a, 0) - at(b, 0)).length for a, b in zip(T["ring"], T["ring"][1:])) / 11)
    for i in range(n):
        f = on(T["ring"], T["from"] + (i + 0.5) / n * (T["to"] - T["from"])); M = Matrix.Translation(at(f, min(g, f[5] - 1.5), under["front"]["bottom"] - 0.12)) @ turned(way_out(f))
        area_light("small", M, 6, 4, 2200 * k, (1.0, 0.95, 0.86)); SMALL.append(M)

# dugouts under a low white roof, and beside each, toward home, the passage in under the stands. The dugouts of the dome are deeper than the field; the ground here is flat, so these are not
DUG, PAS = P["dugout"], P["passage"]; ROOF = DUG["roof"]; gP, zP = LOW["g"] + PAS["rows"] * LOW["tread"], LOW["y"] + PAS["rows"] * LOW["rise"]
# Benches, doors, rails, posts and lights here and above are fittings: their sizes are guessed, by what such things measure and how they look in the photos.
INNER, WHITE = mat("dugback", "#6b5a4a"), mat("dugout roof", "#d8d4c8")
for s in (-1, 1):
    def spot(a, g, z=0.0):
        a += PAS["lean"] * g * max(0, DUG["to"] - a) / (DUG["to"] - DUG["from"]); return at(on(LOW["ring"], s * a), g, z)      # its end toward home is the wall of the passage, which leans
    def along(a0, a1, n):
        return [a0 + (a1 - a0) * i / n for i in range(n + 1)]
    def sweep(a0, a1, g0, z0, g1, z1, m, toward, n=16, nv=1):
        for a, b in zip(along(a0, a1, n), along(a0, a1, n)[1:]):
            patch(spot(a, g0, z0), spot(b, g0, z0), spot(b, g1, z1), spot(a, g1, z1), m, toward((a + b) / 2), 1, nv, "dugout")
    field, sky = (lambda a: spot(a, -20, 1)), (lambda a: spot(a, 3, 60))
    A0, A1, R0, R1, H, TH = DUG["from"], DUG["to"], ROOF["from"], ROOF["to"], ROOF["high"], ROOF["thick"]
    sweep(A0, A1, 0.3, 0.03, R1, 0.03, mat("rubber", "#8b8f92"), sky, 16, 4)
    sweep(A0, A1, R1 - 0.05, 0.0, R1 - 0.05, H, INNER, field, 16, 3)
    sweep(A0, A1, R0, H, R1 + 0.05, H, WHITE, sky); sweep(A0, A1, R0, H - TH, R0, H, WHITE, field); sweep(A0, A1, R0, H - TH, R1, H - TH, WHITE, lambda a: spot(a, 3, -9), 16, 2)
    row = DUG["rows"]; sweep(A0, A1, R1 + 0.03, H, R1 + 0.03, LOW["y"] + row * LOW["rise"], CONC, field)      # up to the first row behind it
    side = lambda g: s * (PAS["to"] + PAS["lean"] * g)      # the wall between dugout and passage, and the one toward home
    inner = lambda g: s * (PAS["from"] + PAS["lean"] * g); mid = spot((PAS["from"] + PAS["to"]) / 2 + PAS["lean"] * 8, 8, 1.2)
    def upright(wall, g0, g1, h0, h1, to):
        """A piece of such a wall in front of the rows, as it is seen from one side."""
        a, b = (at(on(LOW["ring"], wall(g)), g, 0.05) for g in (g0, g1)); off = clear_of(a, b, to)
        patch(a + off, b + off, (*(b + off).xy, h1), (*(a + off).xy, h0), WOOD, to, 4, 3)
    for to, end in ((mid, LOW["g"] + (row - 1) * LOW["tread"]), (spot(A0 + 5, 2, 1), R1)):      # in the passage its rows follow
        upright(side, LOW["start"]["g"], R0, WALL["foul"], WALL["foul"], to); upright(side, R0, end, H - 0.03, H - 0.03, to)
    upright(inner, LOW["start"]["g"], LOW["g"], WALL["foul"], LOW["y"] + 0.12, mid)
    cheek(LOW, side, row - 1, PAS["rows"], 0.03, WOOD, mid); cheek(LOW, inner, 0, PAS["rows"], 0.03, WOOD, mid)
    far = [spot(A1, g, 0) for g in (THICK, R1)]; up = Vector((0, 0, LOW["y"] + row * LOW["rise"])); patch(far[0], far[1], far[1] + up, far[0] + up, WOOD, spot(A1 - 5, 2, 1), 4, 2)
    floor_ = along(0.3, gP + 0.3, 9)
    for g0, g1 in zip(floor_, floor_[1:]):      # its floor, which goes a little way under its walls
        patch(*(at(on(LOW["ring"], w(g) + s * more), g, 0.02) for w, more, g in ((inner, -0.15, g0), (side, 0.15, g0), (side, 0.15, g1), (inner, -0.15, g1))), RAMP, mid + Vector((0, 0, 40)), 5, 2, "ramp")
    end_ = [at(on(LOW["ring"], a), gP - 0.04) for a in along(inner(gP), side(gP), 6)]; up = Vector((0, 0, zP + 0.1))
    for a, b in zip(end_, end_[1:]):      # the far wall, curved like the row behind it
        patch(a + Vector((0, 0, 0.03)), b + Vector((0, 0, 0.03)), b + up, a + up, WOOD, mid, 1, 4)
    for a, b in zip(end_[1:4], end_[2:5]):      # a door in its middle
        off = clear_of(a, b, mid); patch(a + off, b + off, b + off + Vector((0, 0, 2.6)), a + off + Vector((0, 0, 2.6)), DARK, mid)
    for w, r in ((side, row), (inner, 0)):
        rail([at(on(LOW["ring"], w(LOW["g"] + k * LOW["tread"])), LOW["g"] + k * LOW["tread"], LOW["y"] + k * LOW["rise"] + 0.12) for k in range(r, PAS["rows"] + 1)], 0.95, (0.32, 0.63), 2)
    rail([p + up for p in end_], 0.95, (0.32, 0.63), 3)
    for a, b in ((A0 + 2, A0 + 7), (A0 + 8, A0 + 13), (A0 + 13.5, A1 - 1)):      # benches
        for x, y in zip(along(a, b, 3), along(a, b, 3)[1:]):
            m = mat("bench", "#a98d5e"); patch(spot(x, 1.9, 0.48), spot(y, 1.9, 0.48), spot(y, 2.4, 0.48), spot(x, 2.4, 0.48), m, spot(x, 2, 60)); patch(spot(x, 1.9, 0.36), spot(y, 1.9, 0.36), spot(y, 1.9, 0.48), spot(x, 1.9, 0.48), m, field(x))
        for x in (a + 0.3, (a + b) / 2, b - 0.3):
            tube(spot(x, 2.15, 0.03), spot(x, 2.15, 0.46), 0.05, DARK, 4)
    for a in along(A0 + 2, A1 - 2, 4):      # strip lights under the roof
        f = on(LOW["ring"], s * a); area_light("dug", Matrix.Translation(at(f, 4.6, H - TH - 0.05)) @ turned(way_out(f)), 4, 0.25, 260, (1.0, 0.93, 0.82))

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

# the big screen, still the old one (#81), before the grey wall over the club deck, on posts from the roof of that
SY, SZ = -on(P["rear"], 0)[2] - 4.8, 43.0      # guessed, like its size
box((42.4, 1.6, 15.6), Matrix.Translation((0, SY + 1.0, SZ)), mat("frame", "#20262f"), cuts=14)
for x in (-15, -5, 5, 15):
    box((0.7, 0.9, SZ - 7.8 - B1), Matrix.Translation((x, SY + 1.2, (SZ - 7.8 + B1) / 2)), mat("frame", "#20262f"), cuts=8)
for z in (SZ - 8.15, SZ + 8.15):
    box((42.8, 0.5, 0.35), Matrix.Translation((0, SY + 0.1, z)), STEEL, cuts=14)

# roof: panelled shell (its shape is further up), space-frame ribs, ring beams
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
    area_light("bank", M @ Matrix.Translation((0, 0, -0.2)), 10, 3, 60000, (1.0, 0.975, 0.94))
    # house lights: a weaker bank facing out so the stands are not left in the dark
    out = Vector((math.cos(a), math.sin(a), -0.62)).normalized()
    area_light("house", Matrix.Translation(p + Vector((0, 0, -1.2))) @ out.to_track_quat("-Z", "Y").to_matrix().to_4x4(), 10, 2, 26000, (1.0, 0.95, 0.88))
    for s in (-4, 4):
        tube(M @ Vector((s, 0, 0.4)), ptr(74, a, 3.0) + (M.to_3x3() @ Vector((s, 0, 0))), 0.06, TR, 4)
lamps = obj("Lamps", lamp_bm, mat("lamp", "#ffffff"), props_=False)
bm = bmesh.new()
for M in SMALL:
    bm.faces.new([bm.verts.new(M @ Vector((x, y, 0))) for x, y in ((-0.3, 0.1), (0.3, 0.1), (0.3, -0.1), (-0.3, -0.1))])
spots = obj("Spots", bm, mat("spot", "#ffffff"), props_=False)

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
seat.hide_render = True; net.hide_render = True; lamps.hide_render = spots.hide_render = True; screen.hide_render = True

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
# the swept surfaces are baked as one object, which stands in for them: one by one, each would have the whole dome loaded again
bpy.ops.object.select_all(action="DESELECT"); twins = []
for o in rings:
    c = o.copy(); c.data = o.data.copy(); scene.collection.objects.link(c); c.select_set(True); twins.append(c); o.hide_render = True
bpy.context.view_layer.objects.active = twins[0]; bpy.ops.object.join(); whole = bpy.context.view_layer.objects.active
rimg = bpy.data.images.new("r", ATLAS_W, ATLAS_H, float_buffer=True); A = bake_image([whole], rimg, False)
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
lit = (A.sum(-1, keepdims=True) > 0).astype(np.float32); around = lambda x: sum(np.roll(x, s, axis=1) for s in range(-pad, pad + 1))      # nothing is taken from where there is no surface: rows have gaps
A = around(A * lit) / np.maximum(around(lit), 1)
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
# for the crowd, which reads the light on its row: per deck the strips of its rows, a riser and a tread each, and from where to where they go across
json.dump({"bowl": [CHARTS[f"Bowl{t}"] for t in range(len(TIERS))], "span": [[across(T["col"], k) for k in (0, 1)] for T in TIERS]}, open(os.path.join(OUT, "stadium.json"), "w"))
bpy.data.objects.remove(field); bpy.data.objects.remove(whole)
for o in list(scene.objects):
    if o.type == "LIGHT":
        bpy.data.objects.remove(o)
for m in bpy.data.materials:
    for n in [n for n in m.node_tree.nodes if n.type == "TEX_IMAGE"]:
        m.node_tree.nodes.remove(n)
for o in (seat, net, lamps, spots, screen, *rings):
    o.hide_render = False
if not QUICK:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "stadium.blend"))
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "stadium_raw.glb"), export_format="GLB", export_yup=True, export_animations=False, export_skins=False,
                          export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_materials="EXPORT")
print("DONE", os.path.getsize(os.path.join(OUT, "stadium_raw.glb")) // 1024, "KB  t", round(time.time() - t0, 1))
