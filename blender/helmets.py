"""The batting helmet: a hard shell over one ear only, his left, with a hole to hear through, vents, a brim and padding inside.

A man who bats left-handed is a mirrored model, so one shell serves both sides. Centimetres round the middle of the head at the height of
the front edge, as in caps.py; here angles are in degrees, 0 in front and growing toward his left. The shell is one sheet, cut along the
outlines of its edge and the hole; the padding is the same sheet a little further in. Proportions were read off photographs.
"""
import math
from collections import Counter
import numpy as np
from mathutils import Vector
from caps import Ring, brow
from pictures import ramp
from rig import Mesh, join, material, mesh_object, skin_rigid, world_bvh

ABOVE_EYES = 4.7                  # height of the front edge
TALL, LOWEST = 10.2, -13.0        # the shell above its front edge, and below it before it is cut
ROOM = 1.6                        # between the scalp and the outside
THICK, PADDING = 0.42, 0.75       # of the shell, and of the padding at its fullest
BRIM, CORNER = 5.6, 57            # how far the brim stands out in front; where it meets the shell
# the lower edge all the way round, as angle and height: past his left ear it drops into the flap, over the right one it only bows
EDGE = ((0, 0), (30, 0), (48, -0.2), (59, -1.0), (64, -2.4), (63.5, -4.2), (59, -6.0), (55.5, -7.6), (55, -9.2), (59, -10.9), (68, -12.0), (81, -12.3), (96, -11.9), (112, -10.9), (128, -10.2),
        (150, -10.2), (180, -10.3), (210, -10.2), (226, -9.8), (238, -8.4), (247, -6.2), (255, -4.4), (266, -3.5), (280, -3.2), (294, -2.2), (304, -0.8), (314, -0.2), (330, 0), (360, 0))
# rounded slots, from one point to another, and half their width: the hole over the ear, and the vents of either side, too small to cut and laid on
HOLE = (92, -6.3), (101, -6.7), 1.55
VENTS = ((56, 6.3), (70, 6.8), 0.33), ((86, 6.9), (100, 6.8), 0.33), ((115, 6.4), (128, 5.6), 0.33), ((160, 1.6), (160, 3.9), 0.38)
EAR = (96, -7.0)
AROUND, UP = 80, 38               # points of the sheet before it is cut
# the page paints a square this many cm wide, its middle this high above the edge; SQUARE in headwear.ts. Whatever is not in front lies in its corner
SQUARE, MIDDLE, PLAIN = 13.0, 4.2, (0.02, 0.98)


def turned(p):
    """The angle a point lies at, -180 to 180."""
    return math.degrees(math.atan2(p.x, -p.y))


def rounded(points, steps=8):
    """A smooth line through the points of a loop that comes back 360 degrees on."""
    p = np.array(points[:-1], float); n = len(p); out = []; t = (np.arange(steps) / steps)[:, None]
    for i in range(n):
        a, b, c, d = (p[(i + k) % n] + (360 * ((i + k) // n), 0) for k in (-1, 0, 1, 2))
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.concatenate(out)


class Shell:
    def __init__(self, head, front):
        self.ring = Ring(head, front, lambda a: 0, ROOM); line = rounded(EDGE); self.line = np.concatenate([line - (360, 0), line, line + (360, 0)]); self.per_degree = math.radians(self.ring(math.pi / 2))      # cm round the side

    def at(self, deg, z):
        """The outside, z cm above the height of the front edge."""
        a = math.radians(deg); side = abs((deg + 180) % 360 - 180); back = (1 - math.cos(a)) / 2; r = self.ring(a)
        if z > 0:
            n = 2.55 - 0.5 * back; r *= max(0, 1 - (z / TALL) ** n) ** (1 / n)
        else:                                                  # out over the ear, in toward jaw and nape
            flap = ramp(48, 75, deg % 360) * ramp(135, 105, deg % 360); r += 0.5 * flap * math.exp(-((z + 6.4) / 3.2) ** 2) - 0.4 * flap * ramp(-5, -13, z) - 2.6 * back * ramp(-2, -14, z)
        step = 1.2 + 3.4 * ramp(45, 140, side); r += 0.26 * ramp(step + 0.5, step - 0.5, z) * ramp(38, 62, side)      # the lower part is moulded a little wider
        return Vector((r * math.sin(a), -r * math.cos(a), z))

    def lower(self, deg):
        """Height of the edge in front, where it has only one."""
        front = self.line[(np.abs(self.line[:, 0]) < CORNER + 2) & (self.line[:, 1] > -1.5)]; return float(np.interp(deg, *front.T))

    def above_edge(self, deg, z):
        """How far a point is from the lower edge, below 0 if it lies under it."""
        q = (self.line - (deg, z)) * (self.per_degree, 1); d, e = q[:-1], np.diff(q, axis=0); t = np.clip(-(d * e).sum(1) / (e * e).sum(1), 0, 1); near = np.hypot(*(d + e * t[:, None]).T).min()
        over = (d[:, 0] <= 0) != (q[1:, 0] <= 0); height = d[over, 1] - d[over, 0] * e[over, 1] / e[over, 0]
        return near if np.count_nonzero(height < 0) % 2 else -near          # inside if it lies above an odd number of edges

    def beside(self, slot, p):
        """How far a point is from a slot, below 0 within it."""
        a, b = self.at(*slot[0]), self.at(*slot[1]); t = max(0, min(1, (p - a).dot(b - a) / (b - a).length_squared)); return (p - a - (b - a) * t).length - slot[2]

    def inside(self, deg, z):
        """How far a point of the sheet is from the nearest outline: below 0 where there is no shell."""
        return min(self.above_edge(deg, z), self.beside(HOLE, self.at(deg, z)))


def sheet(shell):
    """The points of the shell, how far each is from the outlines, and its triangles, cut along them."""
    heights = [LOWEST + (TALL - LOWEST) * math.sin(math.pi / 2 * j / UP) for j in range(UP)]; spots = [(360 * k / AROUND, z) for z in heights for k in range(AROUND)]
    points = [shell.at(*s) for s in spots] + [Vector((0, 0, TALL))]; far = [shell.inside(*s) for s in spots] + [9.0]; far = [0 if abs(q) < 0.06 else q for q in far];      # a point next to an outline is on it, or the cut would leave splinters
    at = lambda j, k: j * AROUND + k % AROUND; faces = []
    for j in range(UP - 1):
        for k in range(AROUND):
            a, b, c, d = at(j, k), at(j, k + 1), at(j + 1, k + 1), at(j + 1, k); faces += [(a, b, c), (a, c, d)] if (j + k) % 2 else [(a, b, d), (b, c, d)]
    faces += [(at(UP - 1, k), at(UP - 1, k + 1), len(spots)) for k in range(AROUND)]
    verts, gaps, out, number = [], [], [], {}

    def keep(i, j=None):
        """The number a point has got, or the one where the outline crosses from it to another."""
        key = i if j is None else (min(i, j), max(i, j))
        if key not in number:
            number[key] = len(verts); gaps.append(far[i] if j is None else 0.0)
            if j is None:
                verts.append(points[i]); return number[key]
            shut, open_ = (i, j) if far[i] < 0 else (j, i); shut, open_ = points[shut], points[open_]
            for _ in range(7):                                 # close in on the outline itself, which is round
                p = (shut + open_) / 2; shut, open_ = (shut, p) if shell.inside(turned(p), p.z) > 0 else (p, open_)
            verts.append(shell.at(turned(open_), open_.z))
        return number[key]
    for f in faces:
        left = []
        for i, j in zip(f, f[1:] + f[:1]):
            if far[i] >= 0:
                left.append(keep(i))
            if far[i] * far[j] < 0:
                left.append(keep(i, j))
        out += [(left[0], left[k], left[k + 1]) for k in range(1, len(left) - 1)] if max(far[i] for i in f) > 0 else []
    return verts, gaps, out


def on_square(shell, p):
    """Where a point of the front lies on the page's picture."""
    return min(0.96, max(0.02, 0.5 + math.radians(turned(p)) * shell.ring(0) / SQUARE)), min(0.98, max(0.04, 0.5 + (p.z - MIDDLE) / SQUARE))


def shell_and_padding(shell, hard, soft):
    verts, gaps, faces = sheet(shell); ear = shell.at(*EAR); inner = []
    for p, gap in zip(verts, gaps):                            # the padding swells away from the edges and leaves room for ear and cheek
        swell = PADDING * ramp(0.1, 1.3, gap) * ramp(2.4, 3.8, (p - ear).length) * (1 - ramp(-5, -8, p.z) * ramp(125, 100, turned(p)) * ramp(30, 45, turned(p))); way = Vector((0, 0, max(0, p.z) * 0.4)) - Vector((p.x, p.y, max(0, p.z))); inner.append(p + way.normalized() * (THICK + swell))
    plain = [any(abs(turned(verts[i])) > 80 for i in f) for f in faces]
    hard.add(verts, faces, [[PLAIN] * 3 if far else [on_square(shell, verts[i]) for i in f] for f, far in zip(faces, plain)]); used = Counter(frozenset(e) for f in faces for e in zip(f, f[1:] + f[:1])); rim = [e for f in faces for e in zip(f, f[1:] + f[:1]) if used[frozenset(e)] == 1]
    hard.add([q for a, b in rim for q in (verts[a], verts[b], inner[b], inner[a])], [(4 * k + 3, 4 * k + 2, 4 * k + 1, 4 * k) for k in range(len(rim))], [[PLAIN] * 4] * len(rim)); soft.add(inner, [f[::-1] for f in faces], [[PLAIN] * 3] * len(faces))


def vents(shell, soft):
    """Dark patches that follow the shell a hair above it, three points across at every step along the slot."""
    ends = [math.sin(math.pi / 8 * k) for k in range(-4, 5)]
    for (a, az), (b, bz), half in VENTS:
        p, q = shell.at(a, az), shell.at(b, bz); long = (q - p).length; along = (q - p) / long; up = ((p + q) / 2).cross(along).normalized(); rows = []
        for step in [half * e for e in ends[:5]] + [long * k / 5 for k in range(1, 5)] + [long + half * e for e in ends[4:]]:
            past = max(-step, step - long, 0); wide = math.sqrt(max(0, half * half - past * past)); rows.append([shell.at(turned(v), v.z) for v in (p + along * step + up * wide * side for side in (-1, 0, 1))])
        for side in (1, -1):
            flat = [Vector((side * v.x, v.y, v.z)) * (1 + 0.04 / v.length) for row in rows for v in row]; faces = [(3 * r + c, 3 * r + 3 + c, 3 * r + 4 + c, 3 * r + 1 + c) for r in range(len(rows) - 1) for c in (0, 1)]
            soft.add(flat, [f if side > 0 else f[::-1] for f in faces], [[PLAIN] * 4] * len(faces))


def brim(shell, mesh):
    """Moulded on: from the shell its upper side runs out in a hollow curve, then it folds over its rim and goes back underneath."""
    hollow = (-0.06, 1.2), (0.03, 0.8), (0.15, 0.48), (0.4, 0.22), (0.8, 0.07), (1.5, 0); rest = (0.45, 0), (0.7, 0), (0.88, 0), (0.97, -0.03), (1, -0.13), (0.97, -0.24), (0.85, -0.28), (0.5, -0.3), (0.2, -0.3); n = 36; verts = []
    for k in range(n + 1):
        i = k / n * 2 - 1; i = math.copysign(abs(i) ** 0.85, i); deg = CORNER * i; low = shell.lower(deg); long = 0.35 + (BRIM - 0.35) * (1 - abs(i) ** 2.4) ** 0.62; small = min(1, long / 2.4)
        for d, up in [(d * small, up * small) for d, up in hollow] + [(max(long * part, 1.5 * small if up == 0 else 0), up) for part, up in rest] + [(-0.4, -0.28)]:
            foot = shell.at(deg, max(0, low + 0.28 + up) if up > 0 else 0); out = max(0, d); verts.append(Vector((foot.x * (1 + 0.01 * out), foot.y - d, low + 0.28 + up - 0.13 * out - 0.012 * out * out - 1.5 * (foot.x / 9) ** 2 * out / BRIM)))
    m = len(verts) // (n + 1); faces = [(k * m + j, k * m + j + 1, (k + 1) * m + j + 1, (k + 1) * m + j) for k in range(n) for j in range(m - 1)]; mesh.add(verts, faces, [[PLAIN] * 4] * len(faces))


def build_helmet(body, eyes, dark):
    """`eyes` is their height in metres, `dark` what the padding is made of."""
    front = brow(eyes, ABOVE_EYES); shell = Shell(world_bvh(body), front); hard, soft = Mesh(), Mesh(); shell_and_padding(shell, hard, soft); brim(shell, hard); vents(shell, soft)
    parts = [mesh_object("Helmet", [front + v * 0.01 for v in m.verts], m.faces, mat, m.uvs) for m, mat in ((hard, material("shell", (0.05, 0.05, 0.1), 0.25)), (soft, dark))]
    print("KEY Helmet", [sum(len(f) - 2 for f in m.faces) for m in (hard, soft)], "triangles"); skin_rigid(join(parts, "Helmet"), "Head")
