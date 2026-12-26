"""The catcher's chest guard and shin guards: hard parts, each carried whole by one bone; stiff pads that go with the bones
of the back; and straps that go with the clothes they lie on.

A part that has to turn some of the way with a joint hangs on a bone of its own (JOINTS), which the page turns by a share of the joint's bend. Metres in the figure's rest pose for places, centimetres for sizes. Proportions were read off photographs.
"""
import math
import bpy
import numpy as np
from mathutils import Vector
from pictures import bump, ramp
from rig import Mesh, PFX, activate, arm, bind_world, bone_world, copy_weights, join, material, mesh_object, world_bvh
from shells import PLAIN, Sheet, bent, lined, place, rounded

# the bones the page turns by a share of another's bend (JOINTS in player.ts says how much), and which that is: two lames over the knee, a cap on the shoulder
JOINTS = {side + name: side + of for side in ("Left", "Right") for name, of in (("KneeLow", "Leg"), ("KneeHigh", "Leg"), ("ShoulderCap", "Arm"))}
BACK = "Hips", "Spine", "Spine1", "Spine2"
GUARD, PLATE, PIPING = material("guard", (0.05, 0.05, 0.1), 0.75), material("plate", (0.05, 0.05, 0.1), 0.35), material("piping", (0.6, 0.45, 0.05), 0.7)
TOP = 1.47                   # heights of the chest guard are measured down from here
# half of the chest guard's outline, angle and height, from the hollow of the neck round by his left arm to the belly
OUTLINE = ((0, -7.2), (9, -6.7), (16, -4.8), (24, -3.2), (35, -2.4), (45, -3.0), (51, -5.6), (53, -9.5), (57, -13.5), (67, -18.5), (71, -25.0), (68, -32.0), (58, -38.5), (40, -43.5), (20, -45.6), (0, -46.0))
# seams between the pads of the left half
SEAMS = (((0, -21.5), (22, -18.5), (47, -16.5), (70, -15.5)), ((17, -19.5), (15, -28), (13, -37), (10, -46)), ((0, -27.5), (8, -26.5), (15, -27.5)), ((0, -33.5), (8, -32.5), (14, -33.5)), ((0, -39.5), (7, -38.5), (12, -39.5)),
         ((15, -27.0), (36, -23.5), (72, -22.5)), ((14, -33.0), (36, -30.0), (72, -29.5)), ((12, -39.0), (34, -36.5), (66, -36.0)), ((40, -17.0), (42, -24.0), (40, -31.0), (36, -44.0)), ((24, -5.0), (30, -7.0), (46, -7.5)))


def add_joints():
    """The bones of JOINTS, lying where the ones they follow do."""
    activate(arm); bpy.ops.object.mode_set(mode="EDIT"); bones = arm.data.edit_bones
    for name, of in JOINTS.items():
        b, o = bones.new(PFX + name), bones[PFX + of]; b.head, b.tail, b.roll, b.parent = o.head, o.tail, o.roll, o.parent
    bpy.ops.object.mode_set(mode="OBJECT")


def weigh(o, shares):
    """Bind every point by the shares of the bones given."""
    for name, w in shares.items():
        (o.vertex_groups.get(PFX + name) or o.vertex_groups.new(name=PFX + name)).add(range(len(o.data.vertices)), w, "REPLACE")
    return o


def made(name, at, parts):
    """An object of parts measured in centimetres from a place."""
    objs = [mesh_object(name, [at + v * 0.01 for v in m.verts], m.faces, mat) for m, mat in parts if m.verts]; return join(objs, name)


# ------------------------------------------------------------------ chest
class Chest(Sheet):
    """Stiff cushions over the shirt, from the collarbones to the belly."""
    tall, lowest, around, up = 1.0, -48.0, 132, 56

    def __init__(self, jersey):
        shirt = world_bvh(jersey); self.per_degree = math.radians(15.0); self.degs, self.lows = np.arange(-90, 91, 5), np.arange(-50, 3, 2.0); far = []
        for z in self.lows:
            row = []
            for deg in self.degs:
                d = place(deg, 0, 1); o = Vector((0, 0, TOP + z / 100)); hit = shirt.ray_cast(o + d * 0.26, -d, 0.26)[0]; row.append(min((hit - o).dot(d) * 100 if hit else 0, 19.0))
            far.append(row)
        far = np.array(far); far[self.lows > -3] = np.maximum(far[self.lows > -3], 9.0)
        for _ in range(14):                                    # a shell bridges the folds and hollows of the shirt
            soft = np.pad(far, 1, "edge"); far = np.maximum(far, (soft[:-2, 1:-1] + soft[2:, 1:-1] + soft[1:-1, :-2] + soft[1:-1, 2:]) / 4)
        for _ in range(4):
            soft = np.pad(far, 1, "edge"); far = (soft[:-2, 1:-1] + soft[2:, 1:-1] + soft[1:-1, :-2] + soft[1:-1, 2:]) / 4
        self.far = far; half = rounded(OUTLINE + tuple((-d, z) for d, z in OUTLINE[-2::-1]), 0); self.outline = half
        self.seams = [np.concatenate([np.linspace(a, b, 9) for a, b in zip(s, s[1:])]) * (self.per_degree, 1) for s in SEAMS]

    def cloth(self, deg, z):
        side = min(90, abs((deg + 180) % 360 - 180)) * (1 if (deg + 180) % 360 > 180 else -1); x = (side + 90) / 5; y = np.clip((z + 50) / 2, 0, len(self.lows) - 1.001); i, j = int(y), int(min(x, len(self.degs) - 2)); f, g = y - i, x - j
        return float((self.far[i, j] * (1 - g) + self.far[i, j + 1] * g) * (1 - f) + (self.far[i + 1, j] * (1 - g) + self.far[i + 1, j + 1] * g) * f)

    def at(self, deg, z):
        side = abs((deg + 180) % 360 - 180); r = self.cloth(deg, z) + 1.9 + 1.0 * float(ramp(-34, -45, z)) + 0.6 * float(ramp(-14, -6, z))      # it stands off where he bends
        if side < 80 and z < 0:
            q = np.array((side * self.per_degree, z)); near = min(np.hypot(*(s - q).T).min() for s in self.seams); r -= 0.95 * math.exp(-(near / 0.62) ** 2) * ramp(0.3, 1.8, self.inside(deg, z))      # the seams run out before the edge
        return place(deg, z, r)

    def inside(self, deg, z):
        side = (deg + 180) % 360 - 180; return self.above(self.outline, side, z) if abs(side) < 85 and z < 0.5 else -5.0

    def padding(self, p, gap):
        return 1.5 * ramp(0.0, 1.6, gap)


def back_shares(jersey):
    """How the shirt over the breastbone is shared out among the bones of the back, by height."""
    names = {g.index: g.name for g in jersey.vertex_groups}; rows = {}
    for v in jersey.data.vertices:
        c = jersey.matrix_world @ v.co
        if c.y < -0.04 and abs(c.x) < 0.09:
            row = rows.setdefault(round(c.z / 0.03), {})
            for g in v.groups:
                n = names[g.group][len(PFX):]
                if n in BACK:
                    row[n] = row.get(n, 0) + g.weight
    levels = sorted(rows); table = np.array([[rows[k].get(n, 0) / max(1e-9, sum(rows[k].values())) for n in BACK] for k in levels])
    for _ in range(12):                                        # stiff: it bends all along its length and nowhere much
        soft = np.pad(table, ((1, 1), (0, 0)), "edge"); table = (soft[:-2] + 2 * soft[1:-1] + soft[2:]) / 4
    return lambda z: {n: float(np.interp(z / 0.03, levels, table[:, i])) for i, n in enumerate(BACK)}


def laid(mesh, points, wide, thick, **how):
    """A band on the body: points with the way out of the body at each, in centimetres."""
    bent(mesh, [p for p, _ in points], wide, thick, sides=8, out=[n for _, n in points], **how)


def chest_guard(jersey, dark):
    """Returns the guard and how much of it lies over a point of the shirt (0-1). `dark` is what the straps are made of."""
    chest = Chest(jersey); pads, trim = Mesh(), Mesh(); lined(chest, pads, pads)
    edge = [Vector((p.x, p.y, 0)) * ((p.xy.length - 0.3) / p.xy.length) + Vector((0, 0, p.z)) for p in (chest.at(d, z) for d, z in chest.outline[:-1:4])]; bent(trim, edge, 0.6, 0.6, closed=True, steps=2)
    front = Vector((0, 0, TOP)); o = made("ChestGuard", front, [(pads, GUARD), (trim, PIPING)]); share = back_shares(jersey)
    groups = {n: o.vertex_groups.new(name=PFX + n) for n in BACK}
    for v in o.data.vertices:                                  # by height alone, so that nothing pulls it sideways
        for n, w in share(v.co.z).items():
            if w > 0.004:
                groups[n].add([v.index], w, "REPLACE")
    parts = [o]; shirt = world_bvh(jersey)

    def on_shirt(o_, d, lift):
        hit, n, _, _ = shirt.ray_cast(o_ + d * 0.35, -d, 0.6)
        if not hit:
            return None
        n = n if n.dot(d) > 0 else -n; return (hit - front) * 100 + n * lift, n
    yoke, straps = Mesh(), Mesh(); down = Vector((0, 0, 1)); behind = lambda deg, z, lift: on_shirt(Vector((0, 0, z)), place(deg, 0, 1), lift)
    for s in (1, -1):
        # the strap over the shoulder: places on the way, which way the body faces there, and how far off the shirt it lies. In front it goes in behind the pads
        way = [(place(38, 0, 0.110) + Vector((0, 0, 1.392)), place(38, 0, 1), 0.6), (place(39, 0, 0.105) + Vector((0, 0, 1.425)), place(40, 0.35, 1), 0.7), (Vector((0.112, -0.050, 1.460)), Vector((0.25, -0.55, 0.8)), 1.0), (Vector((0.118, -0.018, 1.485)), Vector((0.2, -0.1, 1)), 0.8),
               (Vector((0.115, 0.018, 1.495)), Vector((0.15, 0.15, 1)), 0.7), (Vector((0.103, 0.055, 1.485)), Vector((0.1, 0.6, 0.8)), 1.0), (Vector((0.085, 0.085, 1.455)), Vector((0.1, 1, 0.45)), 1.0), (Vector((0.070, 0.105, 1.415)), Vector((0.1, 1, 0.2)), 0.9)]
        spots = [[Vector((s * v.x, v.y, v.z)) for v in q[:2]] + [q[2]] for q in way]; rows, cols, outer = 24, 8, []
        for i in range(rows + 1):
            t = i / rows * (len(spots) - 1); k = min(int(t), len(spots) - 2); f = t - k; (a, da, la), (b, db, lb) = spots[k], spots[k + 1]; mid = a.lerp(b, f); d = da.normalized().lerp(db.normalized(), f).normalized(); on = spots[min(k + 1, len(spots) - 1)][0] - spots[max(k, 0)][0]; aside = on.cross(d).normalized(); line = []
            for c in range(cols + 1):
                u = c / cols * 2 - 1; got = on_shirt(mid + aside * u * 0.029, d, 0); line.append(((got[0] - (mid + aside * u * 0.029 - front) * 100).dot(d) if got else -9, u))
            most = max(h for h, _ in line); outer.append([((mid + aside * u * 0.029 - front) * 100, d, max(h, most - 1.6) + la + (lb - la) * f, u) for h, u in line])
        lift = np.array([[q[2] for q in line] for line in outer])
        for _ in range(3):                                     # it lies smooth over the folds, and never lower than they do
            soft = np.pad(lift, 1, "edge"); lift = np.maximum(lift, (soft[:-2, 1:-1] + soft[2:, 1:-1] + soft[1:-1, :-2] + soft[1:-1, 2:]) / 4)
        closed_plate(yoke, [p + d * (lift[i, c] - deep - 0.35 * abs(u) ** 4) for deep in (0, 1.1) for i, line in enumerate(outer) for c, (p, d, _, u) in enumerate(line)], rows, cols)
        laid(straps, [behind(s * d, z, lift) for d, z, lift in ((143, 1.450, 0.1), (149, 1.425, 0.2), (158, 1.40, 0.6), (168, 1.37, 0.7), (176, 1.335, 0.7))], 1.7, 0.22, steps=4)
        laid(straps, [behind(s * d, z, 0.7) for d, z in ((177, 1.32), (163, 1.27), (146, 1.225), (128, 1.19), (110, 1.17), (92, 1.165), (76, 1.165))], 1.7, 0.22, steps=4)
        laid(straps, [behind(s * d, z, 0.95) for d, z in ((104, 1.169), (98, 1.166))], 2.1, 0.28, steps=1)      # a buckle
    stud(straps, *behind(180, 1.328, 0.9), 2.6, 0.35)      # where they cross
    for m, mat in ((yoke, GUARD), (straps, dark)):
        b = made("band", front, [(m, mat)]); copy_weights(b, [jersey]); parts.append(b)      # these are soft and go with the shirt they lie on
    for side, s in (("Left", 1), ("Right", -1)):               # a cap over the shoulder, laced to the chest
        cap, rim = Mesh(), Mesh(); middle = Vector((s * 0.172, -0.004, 1.40)); rows = []
        for i in range(8):
            row = []
            for k in range(20):
                q = 2 * math.pi * k / 20; f = i / 7; x, y = middle.x + s * 0.047 * f * math.cos(q), middle.y - 0.012 + 0.058 * f * math.sin(q); p = next(h[0] for h in (on_shirt(Vector((x, y, 1.40)).lerp(middle, back), down, 0) for back in np.linspace(0, 1, 12)) if h); row.append(Vector((x * 100, y * 100, max(p.z, -5.5))) + Vector((0, 0, 1.7 + 1.3 * math.sqrt(max(0, 1 - f ** 3)))))
            for _ in range(6):                                 # even out what the folds of the sleeve do to its edge
                row = [Vector((p.x, p.y, (a.z + 2 * p.z + b.z) / 4)) for a, p, b in zip(row[-1:] + row[:-1], row, row[1:] + row[:1])]
            rows.append(row)
        verts = [p for r in rows for p in r]; faces = [(i * 20 + k, (i + 1) * 20 + k, (i + 1) * 20 + (k + 1) % 20, i * 20 + (k + 1) % 20) for i in range(7) for k in range(20)]
        under = [p - Vector((0, 0, 0.9)) for p in rows[-1]]; m = len(verts); verts += under; faces += [(140 + k, m + k, m + (k + 1) % 20, 140 + (k + 1) % 20) for k in range(20)] + [tuple(m + k for k in range(20))[::-1]]
        faces = [f if s > 0 else f[::-1] for f in faces]; cap.add(verts, faces, [[PLAIN] * len(f) for f in faces]); bent(rim, [(a + b) / 2 for a, b in zip(rows[-1], under)], 0.5, 0.5, closed=True, steps=1)
        parts.append(weigh(made("cap", front, [(cap, GUARD), (rim, PIPING)]), {side + "ShoulderCap": 1}))
    chest_ = join(parts, "ChestGuard"); bind_world(chest_); print("KEY ChestGuard", sum(len(p.vertices) - 2 for p in chest_.data.polygons), "triangles")

    def under_guard(c):
        """1 where the guard covers the cloth, fading out just inside its edge."""
        z = (c.z - TOP) * 100
        if c.y > 0.02 or z > 0 or z < -47:
            return 0.0
        return float(ramp(-1.2, 1.5, chest.above(chest.outline, math.degrees(math.atan2(c.x, -c.y)), z)))
    return chest_, under_guard


# ------------------------------------------------------------------ legs
def lame(mesh, across, ahead, low, high, crest):
    """A plate bent round the joint of the knee, `ahead` before it and `across` to either side, from one elevation to another: the turn of the joint slides it along itself. Above 10 degrees it goes straight up, before the thigh."""
    rows, cols, layers = 9, 16, []
    for deep in (0, 0.55):
        for i in range(rows + 1):
            f = i / rows; lift = math.radians(low + (high - low) * f); up = max(1, math.cos(math.radians(10)) / math.cos(lift)) if lift > 0 else 1; way = Vector((0, -math.cos(lift), math.sin(lift)))
            for k in range(cols + 1):
                u = k / cols * 2 - 1; q = u * math.radians(84 - 14 * abs(2 * f - 1) ** 3); c, s = math.cos(q), math.sin(q); far = (abs(c) ** 2.5 + abs(s) ** 2.5) ** (-1 / 2.5)
                roll = 0.35 * math.exp(-(min(f, 1 - f) * (high - low) * 0.17 / 0.7) ** 2) + crest * (ramp(0.55, 0.40, abs(u)) - 0.6 * bump(abs(u) - 0.48, 0.05))      # rolled edges, and a raised middle
                layers.append(Vector((1, 0, 0)) * (across - deep) * far * s + way * (((ahead - deep) * up) * far * c + (roll if not deep else 0)))
    return closed_plate(mesh, layers, rows, cols)


def stud(mesh, p, out, size, high):
    """A rivet or a boss: a low cone, `size` across half of it."""
    out = out.normalized(); aside = out.orthogonal().normalized(); up = out.cross(aside); ring = [p + (aside * math.cos(q) + up * math.sin(q)) * size for q in (math.pi / 4 * k for k in range(8))]
    mesh.add(ring + [p + out * high], [(k, (k + 1) % 8, 8) for k in range(8)], [[PLAIN] * 3] * 8)


def closed_plate(mesh, layers, rows, cols):
    """Two layers of (rows + 1) x (cols + 1) points, the outer first, shut all round."""
    n = (rows + 1) * (cols + 1); at = lambda l, i, k: l * n + i * (cols + 1) + k; faces = []
    for i in range(rows):
        for k in range(cols):
            faces += [(at(0, i, k), at(0, i, k + 1), at(0, i + 1, k + 1), at(0, i + 1, k)), (at(1, i, k), at(1, i + 1, k), at(1, i + 1, k + 1), at(1, i, k + 1))]
    ring = [(0, k) for k in range(cols)] + [(i, cols) for i in range(rows)] + [(rows, k) for k in range(cols, 0, -1)] + [(i, 0) for i in range(rows, 0, -1)]
    faces += [(at(0, *a), at(1, *a), at(1, *b), at(0, *b)) for a, b in zip(ring, ring[1:] + ring[:1])]
    mesh.add(layers, faces, [[PLAIN] * 4] * len(faces))


SHIN = ((3.4, 8.9, 8.0), (0, 9.2, 8.1), (-3, 8.7, 8.1), (-6, 7.7, 8.0), (-10, 7.3, 8.0), (-15, 7.0, 7.9), (-20, 6.3, 7.0), (-26, 5.8, 6.2), (-31, 5.6, 5.6), (-34, 6.3, 5.5), (-36, 7.2, 5.6))      # height from the knee, how far ahead of the leg's middle and to either side


def shin(mesh, axis):
    """The long plate, ribbed down its middle. `axis` gives the middle of the leg at a height below the knee. Returns where its rivets go."""
    rows, cols, layers = 62, 18, []; zs, ahead, across = np.array(SHIN)[::-1].T
    for deep in (0, 0.6):
        for i in range(rows + 1):
            z = zs[0] + (zs[-1] - zs[0]) * i / rows; mid = axis(z); a, w = np.interp(z, zs, ahead), np.interp(z, zs, across)
            for k in range(cols + 1):
                u = k / cols * 2 - 1; q = u * math.radians(80 - 22 * ramp(-31, -36, z) - 10 * ramp(0, 3.2, z)); c, s = math.cos(q), math.sin(q); far = (abs(c) ** 2.2 + abs(s) ** 2.2) ** (-1 / 2.2)
                panel = ramp(0.56, 0.44, abs(u)) * ramp(-34.5, -32.5, z) * ramp(-7, -9, z); raised = 0.7 * panel; rib = 0.65 * panel * (abs(((z / 4.2) % 1) - 0.5) * 2) ** 5; ridge = 0.3 * math.exp(-(u / 0.13) ** 2) * panel
                layers.append(mid + Vector(((w - deep) * far * s, -(a - deep) * far * c - (0 if deep else (raised - rib + ridge) * c), z)))
    closed_plate(mesh, layers, rows, cols); points = {(i, k): layers[i * (cols + 1) + k] for i in range(rows + 1) for k in range(cols + 1)}
    return [points[i, k] for i in (6, 20, 36, 52) for k in (2, cols - 2)]


def shin_guards(cloth, leg_axis, dark):
    skins = [world_bvh(o) for o in cloth]; parts = []
    for side, s in (("Left", 1), ("Right", -1)):
        knee = bone_world(side + "Leg"); axis = lambda z: (leg_axis(Vector((0.1 * s, 0, min(knee.z + z / 100, knee.z - 1e-4)))) - knee).xy.to_3d() * 100
        plate, straps = Mesh(), Mesh()
        for p in shin(plate, axis):
            stud(straps, p, p - axis(p.z) - Vector((0, 0, p.z)), 0.55, 0.3)
        for z in (-7.5, -15.5, -25.0, -33.0):                  # straps round the calf, with a hook at the outer side
            band = []
            for deg in np.linspace(76, 284, 14):
                d = place(deg, 0, 1); o = knee + Vector((0, 0, z / 100)) + axis(z) * 0.01; far = max([t.ray_cast(o, d, 0.11)[3] or 0 for t in skins] + [0.03]); band.append(axis(z) + Vector((0, 0, z)) + d * (far * 100 + 0.75))
            bent(straps, band, 1.3, 0.2, steps=2, sides=4); hook = band[1] if s > 0 else band[-2]; bent(straps, [hook + Vector((0, 0.9 * e, 0)) + (hook - axis(z) - Vector((0, 0, z))).normalized() * 0.35 for e in (-1, 1)], 1.7, 0.3, steps=1)
        parts.append(weigh(made("shin", knee, [(plate, PLATE), (straps, dark)]), {side + "Leg": 1}))
        for name, across, ahead, low, high, crest, pin in (("KneeHigh", 8.7, 10.3, -37, 46, 0.0, 2.6), ("KneeLow", 9.3, 11.3, -35, 19, 0.5, 0.0)):
            m, pins = Mesh(), Mesh(); lame(m, across, ahead, low, high, crest)
            for u in (-1, 1):
                stud(pins, Vector((u * across * 0.965, -ahead * 0.40, pin)), Vector((u, -0.45, 0)), 0.55, 0.3)
            parts.append(weigh(made("lame", knee, [(m, PLATE), (pins, dark)]), {side + name: 1}))
        foot, toe = bone_world(side + "Foot"), bone_world(side + "ToeBase"); ahead = (toe - foot).xy.normalized().to_3d(); aside = Vector((-ahead.y, ahead.x, 0)); layers = []; m = Mesh()
        for deep in (0, 0.5):                                  # over the instep, tucked in under the end of the long plate
            for i in range(9):
                f = i / 8; mid = ahead * (5.4 + 7.6 * f) + Vector((0, 0, 6.0 - 10.2 * f + 3.1 * f * f)); half = 4.6 - 1.2 * f ** 2
                for k in range(11):
                    u = 1 - k / 5; layers.append(mid + aside * half * u + Vector((0, 0, -2.0 * abs(u) ** 2.4 - deep + (0.45 * math.exp(-(u / 0.22) ** 2) if not deep else 0))))
        closed_plate(m, layers, 8, 10); parts.append(weigh(made("instep", foot, [(m, PLATE)]), {side + "Foot": 1}))
    o = join(parts, "ShinGuards"); bind_world(o); print("KEY ShinGuards", sum(len(p.vertices) - 2 for p in o.data.polygons), "triangles"); return o


def pressed(knee_z):
    """How far trousers give way under the shin guards, in metres."""
    return lambda c: 0.010 * ramp(knee_z - 0.17, knee_z - 0.11, c.z) * ramp(knee_z + 0.13, knee_z + 0.07, c.z) * ramp(0.05, 0.01, c.y)
