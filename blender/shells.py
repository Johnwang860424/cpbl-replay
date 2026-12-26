"""What helmets, masks and guards are made of: a sheet cut along its outlines and padded inside, and bent wire.

Centimetres round the middle of the head at the height of a hat's front edge, or of whatever else a sheet goes round: x to his left, y to the back, z up. Angles are
0 in front and grow toward his left; in degrees, but for Ring, which takes radians as the cap does.
"""
import math
from collections import Counter
import numpy as np
from mathutils import Vector
from pictures import ramp
from rig import join, mesh_object, skin_rigid

THICK = 0.42                 # of a shell
PLAIN = (0.02, 0.98)         # where on a picture everything lies that shows none of it


def brow(eyes, above):
    """The point hats are measured from, `above` cm higher than the eyes (their height in metres): over the middle of the skull, 22 mm in front of the figure's origin."""
    return Vector((0, -0.022, eyes + above / 100))


class Ring:
    """How far a hat's outside is from the middle of the head, all the way round."""
    def __init__(self, head, front, edge, room):
        """`head` is searched for the scalp from `edge` up; `front` is the middle of the front edge's height, straight above the ears."""
        ways = np.linspace(-math.pi, math.pi, 73)[:-1]; out = []
        for a in ways:
            d = Vector((math.sin(a), -math.cos(a), 0)); far = 0
            for z in np.arange(edge(a), 6.5, 0.5):
                o = front + Vector((0, 0, z)) * 0.01; hit = head.ray_cast(o + d * 0.3, -d)[0]
                far = max(far, (hit - o).length * 100 if hit else 0)
            out.append(far)
        waves = np.stack([np.cos(k * ways) for k in range(5)], 1); self.waves = np.linalg.lstsq(waves, np.array(out), rcond=None)[0]
        self.waves[0] += max(0, (np.array(out) - waves @ self.waves).max()) + room

    def __call__(self, a):
        return float(sum(w * math.cos(k * a) for k, w in enumerate(self.waves)))


def place(deg, z, r):
    """The point at an angle and a height, r cm from the middle of the head."""
    a = math.radians(deg); return Vector((r * math.sin(a), -r * math.cos(a), z))


def put_on(name, front, parts):
    """Make one object of its parts, each a Mesh and what it is made of, and fix it to the head. `front` is the point they are measured from."""
    print("KEY", name, [sum(len(f) - 2 for f in m.faces) for m, _ in parts], "triangles")
    skin_rigid(join([mesh_object(name, [front + v * 0.01 for v in m.verts], m.faces, mat, m.uvs) for m, mat in parts], name), "Head")


def turned(p):
    """The angle a point lies at, -180 to 180."""
    return math.degrees(math.atan2(p.x, -p.y))


def rounded(points, turn=360, steps=8):
    """A smooth line through the points of a loop whose last point is its first again, `turn` degrees on."""
    p = np.array(points[:-1], float); n = len(p); out = []; t = (np.arange(steps) / steps)[:, None]
    for i in range(n):
        a, b, c, d = (p[(i + k) % n] + (turn * ((i + k) // n), 0) for k in (-1, 0, 1, 2))
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.concatenate(out + [np.array(points[-1:], float)])


class Sheet:
    """What is cut from one sheet that goes round the middle: between which heights it lies, how finely it is made, what shape it has and where it ends."""
    tall = lowest = 0.0
    around, up = 80, 38          # points of the sheet before it is cut
    per_degree = 0.0             # cm round the side

    def at(self, deg, z):
        """The outside at a height."""
        raise NotImplementedError

    def inside(self, deg, z):
        """How far a point of the sheet is from the nearest outline: below 0 where nothing is left of it."""
        raise NotImplementedError

    def above(self, line, deg, z):
        """How far a point is from a line, below 0 if it lies under it. Of a loop: below 0 if it lies outside."""
        q = (line - (deg, z)) * (self.per_degree, 1); d, e = q[:-1], np.diff(q, axis=0); t = np.clip(-(d * e).sum(1) / np.maximum((e * e).sum(1), 1e-9), 0, 1); near = np.hypot(*(d + e * t[:, None]).T).min()
        over = (d[:, 0] <= 0) != (q[1:, 0] <= 0); height = d[over, 1] - d[over, 0] * e[over, 1] / e[over, 0]
        return near if np.count_nonzero(height < 0) % 2 else -near          # it lies above an odd number of stretches

    def padding(self, p, gap):
        """How thick the padding is behind a point of the outside, `gap` cm from the nearest outline."""
        return 0.75 * ramp(0.1, 1.3, gap)

    def on_picture(self, corners):
        """Where the corners of a face lie on the page's picture, if it has one."""
        return [PLAIN] * len(corners)


class Shell(Sheet):
    """A hard shell round the head. Each kind says where its lower edge runs, all the way round as angle and height, and what shape it has. Heights are cm above the front edge."""
    edge = ()

    def __init__(self, head, front, room):
        self.ring = Ring(head, front, lambda a: 0, room); line = rounded(self.edge); self.line = np.concatenate([line - (360, 0), line, line + (360, 0)]); self.per_degree = math.radians(self.ring(math.pi / 2))      # cm round the side

    def domed(self, r, z, back):
        """The radius at height z above an edge of radius r; `back` is 0 in front and 1 behind."""
        n = 2.55 - 0.5 * back; return r * max(0, 1 - (z / self.tall) ** n) ** (1 / n)

    def inside(self, deg, z):
        return self.above(self.line, deg, z)


def sheet(shell):
    """The points of the shell, how far each is from the outlines, and its triangles, cut along them."""
    around, up = shell.around, shell.up; heights = [shell.lowest + (shell.tall - shell.lowest) * math.sin(math.pi / 2 * j / up) for j in range(up)]; spots = [(360 * k / around, z) for z in heights for k in range(around)]
    points = [shell.at(*s) for s in spots] + [Vector((0, 0, shell.tall))]; far = [shell.inside(*s) for s in spots + [(0, shell.tall)]]; far = [0 if abs(q) < 0.06 else q for q in far];      # a point next to an outline is on it, or the cut would leave splinters
    at = lambda j, k: j * around + k % around; faces = []
    for j in range(up - 1):
        for k in range(around):
            a, b, c, d = at(j, k), at(j, k + 1), at(j + 1, k + 1), at(j + 1, k); faces += [(a, b, c), (a, c, d)] if (j + k) % 2 else [(a, b, d), (b, c, d)]
    faces += [(at(up - 1, k), at(up - 1, k + 1), len(spots)) for k in range(around)]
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


def lined(shell, hard, soft):
    """The shell with the edge it shows, and its padding, which starts from that same edge."""
    verts, gaps, faces = sheet(shell); inner = []
    for p, gap in zip(verts, gaps):
        way = Vector((0, 0, max(0, p.z) * 0.4)) - Vector((p.x, p.y, max(0, p.z))); inner.append(p + way.normalized() * (THICK + shell.padding(p, gap)))
    hard.add(verts, faces, [shell.on_picture([verts[i] for i in f]) for f in faces]); used = Counter(frozenset(e) for f in faces for e in zip(f, f[1:] + f[:1])); rim = [e for f in faces for e in zip(f, f[1:] + f[:1]) if used[frozenset(e)] == 1]
    hard.add([q for a, b in rim for q in (verts[a], verts[b], inner[b], inner[a])], [(4 * k + 3, 4 * k + 2, 4 * k + 1, 4 * k) for k in range(len(rim))], [[PLAIN] * 4] * len(rim)); soft.add(inner, [f[::-1] for f in faces], [[PLAIN] * 3] * len(faces))


def vents(shell, slots, soft):
    """Dark patches that follow the shell a hair above it, three points across at every step along the slot."""
    ends = [math.sin(math.pi / 8 * k) for k in range(-4, 5)]
    for (a, az), (b, bz), half in slots:
        p, q = shell.at(a, az), shell.at(b, bz); long = (q - p).length; along = (q - p) / long; up = ((p + q) / 2).cross(along).normalized(); rows = []
        for step in [half * e for e in ends[:5]] + [long * k / 5 for k in range(1, 5)] + [long + half * e for e in ends[4:]]:
            past = max(-step, step - long, 0); wide = math.sqrt(max(0, half * half - past * past)); rows.append([shell.at(turned(v), v.z) for v in (p + along * step + up * wide * side for side in (-1, 0, 1))])
        for side in (1, -1):
            flat = [Vector((side * v.x, v.y, v.z)) * (1 + 0.11 / v.length) for row in rows for v in row]; faces = [(3 * r + c, 3 * r + 3 + c, 3 * r + 4 + c, 3 * r + 1 + c) for r in range(len(rows) - 1) for c in (0, 1)]
            soft.add(flat, [f if side > 0 else f[::-1] for f in faces], [[PLAIN] * 4] * len(faces))


def bent(mesh, points, high, deep=None, closed=False, sides=6, steps=5, blunt=False, out=None):
    """Wire, strap or roll through some points: `high` is half its height, `deep` half its thickness away from the head, if not the same. `blunt` rounds the ends off, `out` says which way is away from the body at each point, if not away from the head."""
    P = np.array([tuple(p) for p in points], float); n = len(P); deep = deep or high; t = np.arange(n * steps if closed else (n - 1) * steps + 1) / steps; i = t.astype(int); i = i if closed else np.minimum(i, n - 2); f = (t - i)[:, None]
    get = (lambda k: P[k % n]) if closed else (lambda k: P[np.clip(k, 0, n - 1)]); a, b, c, d = get(i - 1), get(i), get(i + 1), get(i + 2)
    C = 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - a - 3 * c + d) * f ** 3); m = len(C)
    T = np.roll(C, -1, 0) - np.roll(C, 1, 0) if closed else np.gradient(C, axis=0); T /= np.linalg.norm(T, axis=1)[:, None]; out = C * (1, 1, 0) if out is None else np.stack([np.interp(np.linspace(0, n - 1, m), np.arange(n), x) for x in np.array([tuple(v) for v in out]).T], 1); out /= np.maximum(np.linalg.norm(out, axis=1), 1e-6)[:, None]
    H = np.cross(out, T); H /= np.maximum(np.linalg.norm(H, axis=1), 1e-6)[:, None]; D = np.cross(T, H); size = np.sqrt(np.maximum(0.02, 1 - np.abs(np.linspace(-1, 1, m)) ** 10)) if blunt else np.ones(m); q = 2 * math.pi * np.arange(sides) / sides
    verts = [Vector(C[k] + size[k] * (H[k] * math.cos(x) * high + D[k] * math.sin(x) * deep)) for k in range(m) for x in q]
    faces = [(k * sides + s, k * sides + (s + 1) % sides, (k + 1) % m * sides + (s + 1) % sides, (k + 1) % m * sides + s) for k in range(m if closed else m - 1) for s in range(sides)]
    faces += [] if closed else [tuple(range(sides))[::-1], tuple(range((m - 1) * sides, m * sides))]      # shut at either end
    mesh.add(verts, faces, [[PLAIN] * len(f) for f in faces])
