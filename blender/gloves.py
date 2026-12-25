"""Gloves, cut like real ones: a flat pattern seen from the palm, given thickness, then closed round a pocket.

Pattern units are centimetres. u runs across the glove (thumb side negative), v from the wrist up the fingers, w out of the
palm toward the ball. The pictures are drawn on the same pattern, palm on the left half and back on the right.
Proportions were read off photographs; no picture of a real glove, and no maker's mark, is used.
"""
import math
import bpy
import numpy as np
from mathutils import Matrix, Vector
from rig import PFX, activate, arm, bone_world, material, mesh_object, scene, skin_rigid

SIZE = 512                        # pixels across one side of the glove
U0, V0, SPAN = -20.2, -2.6, 31.6  # the square of the pattern one side covers
STEP = 0.24                       # spacing of the pattern's points before it is thinned out
BALL = 3.65                       # radius of a baseball
HEEL_BACK = np.array((0.9, -0.25))
TUCK = 0.45                       # how far the web goes under the fingers it hangs between
LACE = 0.17                       # half the width of a lace
LEATHER, STRING = 0.72, 0.93      # how light leather and laces are in the picture; the page multiplies it by the player's colour


def ramp(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bump(x, width):
    return np.exp(-(x / width) ** 2)


# ------------------------------------------------------------------ pattern: distances inside each piece, in cm
class Stall:
    """A finger or thumb: a padded tube along a bent line, given as (u, v, radius) from base to tip."""
    def __init__(self, *line):
        self.line = np.array(line, float)

    def near(self, u, v):
        """How far inside the edge, and how far along (0-1)."""
        best, along = np.full(np.shape(u), -99.0), np.zeros(np.shape(u))
        n = len(self.line) - 1
        for i in range(n):
            (au, av, ar), (bu, bv, br) = self.line[i], self.line[i + 1]
            t = np.clip(((u - au) * (bu - au) + (v - av) * (bv - av)) / ((bu - au) ** 2 + (bv - av) ** 2), 0, 1)
            e = ar + (br - ar) * t - np.hypot(u - au - (bu - au) * t, v - av - (bv - av) * t)
            along = np.where(e > best, (i + t) / n, along); best = np.maximum(best, e)
        return best, along

    def at(self, t):
        x = t * (len(self.line) - 1); i = min(int(x), len(self.line) - 2)
        return self.line[i] + (self.line[i + 1] - self.line[i]) * (x - i)

    def side(self, t, s):
        """Point on the edge at t, s = -1 on the thumb side, 1 on the other."""
        a, b = self.at(max(0, t - 0.02)), self.at(min(1, t + 0.02)); d = (b - a)[:2] / np.hypot(*(b - a)[:2]); c = self.at(t)
        return np.array([c[0] + s * d[1] * c[2], c[1] - s * d[0] * c[2]])


def inside(poly, u, v, corner=1.0):
    """Distance inside a convex polygon (counter-clockwise) with rounded corners."""
    pts = np.array(poly, float); e = []
    for a, b in zip(pts, np.roll(pts, -1, 0)):
        d = (b - a) / np.hypot(*(b - a)); e.append(-(u - a[0]) * d[1] + (v - a[1]) * d[0])
    e = np.array(e); low = np.minimum(e - corner, 0)
    return np.where(e.min(0) > corner, e.min(0), corner - np.sqrt((low ** 2).sum(0)))


class Web:
    """The panel between thumb and forefinger, in its own coordinates: p across from the thumb, q from the crotch to the top."""
    def __init__(self, bl, br, tr, tl, kind):
        self.c = [np.array(x, float) for x in (bl, br, tr, tl)]
        self.length = (np.hypot(*(self.c[3] - self.c[0])) + np.hypot(*(self.c[2] - self.c[1]))) / 2
        self.pieces, self.ties = kind(self)

    def wide(self, q):
        """From one finger to the other, in cm."""
        a, b, c, d = self.c; return np.hypot(*[(b[i] - a[i]) * (1 - q) + (c[i] - d[i]) * q for i in (0, 1)])

    def point(self, p, q):
        a, b, c, d = self.c
        return a * (1 - p) * (1 - q) + b * p * (1 - q) + c * p * q + d * (1 - p) * q

    def find(self, u, v):
        a, b, c, d = self.c; p, q = np.full(np.shape(u), 0.5), np.full(np.shape(u), 0.5)
        for _ in range(12):
            x = [a[i] * (1 - p) * (1 - q) + b[i] * p * (1 - q) + c[i] * p * q + d[i] * (1 - p) * q - (u, v)[i] for i in (0, 1)]
            jp = [(b[i] - a[i]) * (1 - q) + (c[i] - d[i]) * q for i in (0, 1)]; jq = [(d[i] - a[i]) * (1 - p) + (c[i] - b[i]) * p for i in (0, 1)]
            det = jp[0] * jq[1] - jp[1] * jq[0]; det = np.where(np.abs(det) < 1e-3, 1e-3, det)
            p = np.clip(p - (x[0] * jq[1] - x[1] * jq[0]) / det, -2, 3); q = np.clip(q - (jp[0] * x[1] - jp[1] * x[0]) / det, -2, 3)
        off = np.hypot(*[a[i] * (1 - p) * (1 - q) + b[i] * p * (1 - q) + c[i] * p * q + d[i] * (1 - p) * q - (u, v)[i] for i in (0, 1)])
        return np.where(off < 0.05, p, -2), np.where(off < 0.05, q, -2)                       # far from the web there may be no answer


def strip(web, p, q, a, b):
    """A strip of the web from q = a to b, tucked under the edges of both fingers."""
    return np.minimum(np.minimum(p, 1 - p) * web.wide(q) + TUCK, np.minimum(q - a, b - q) * web.length)


# What the web can be made of. Each kind gives its pieces, as the distance inside one and how far along its seams a point is, in cm,
# and its ties: (q, p) where laces from the two fingers go into it, p from the thumb and as far from the forefinger.
def i_web(web):
    """An "I" lying across the gap: a wide strip at the top, one at the crotch, a post between them, open on both sides."""
    def pieces(p, q):
        sag = 0.05 * np.sin(np.clip(p, 0, 1) * math.pi); post = np.minimum(1.9 - np.abs(p - 0.5) * web.wide(q), np.minimum(q - 0.1, 0.9 - q) * web.length)
        return [(strip(web, p, q, 0.67 + sag, 1.0 + 0.3 * sag), p * web.wide(q)), (strip(web, p, q, 0.0, 0.36 + sag), p * web.wide(q)), (post, q * web.length)]
    return pieces, [(q, 0.05) for q in (0.05, 0.18, 0.76, 0.86, 0.95)]


def closed_web(web, seam=0.5):
    """Two panels sewn over each other: nothing shows through."""
    def pieces(p, q):
        sag = 0.06 * np.sin(np.clip(p, 0, 1) * math.pi)
        return [(strip(web, p, q, seam - 0.05 + sag, 1.0 + 0.6 * sag), p * web.wide(q)), (strip(web, p, q, -0.30, seam + 0.05 + sag), p * web.wide(q))]
    return pieces, [(q, 0.06) for q in (0.08, 0.26, 0.44, 0.62, 0.80, 0.95)]


def trapeze(web):
    """One long strip up the middle, hung from both fingers by a ladder of laces."""
    half = lambda q: 1.45 + 0.35 * q
    def pieces(p, q):
        return [(np.minimum(half(q) - np.abs(p - 0.5) * web.wide(q), np.minimum(q + 0.06, 1.02 - q) * web.length), q * web.length)]
    return pieces, [(q, float(0.5 - (half(q) - 0.45) / web.wide(q))) for q in np.linspace(0.08, 0.96, 9)]


def ladder(web):
    """Three straps across, open between."""
    def pieces(p, q):
        sag = 0.05 * np.sin(np.clip(p, 0, 1) * math.pi)
        return [(strip(web, p, q, a + sag, b + sag), p * web.wide(q)) for a, b in ((0.80, 0.98), (0.44, 0.62), (-0.05, 0.24))]
    return pieces, [(q, 0.05) for q in (0.03, 0.16, 0.49, 0.57, 0.85, 0.94)]


# ------------------------------------------------------------------ what every glove shares, because the hand in it is the same
FOLDS = ((-1.4, 8.2, 0.18), (1.8, 6.4, -0.22), (2.6, 9.6, -0.12), (-2.2, 4.9, 0.25))
PALM = [(-4.0, -0.9), (4.0, -1.2), (6.9, 0.5), (8.2, 4.6), (8.0, 8.4), (4.8, 12.0), (-3.6, 12.4), (-9.4, 10.0), (-9.6, 6.2), (-6.7, 1.2)]


def opening(u, v):
    return 1 - np.hypot(np.maximum(np.abs(u - 0.4) - 2.6, 0), (v - 6.3 - 0.05 * u) / 1.75)


def strap(u, v):
    return np.minimum(np.minimum(v - 0.7, 4.1 + 0.05 * u - v), 5.6 - np.abs(u - 0.2))


class Pattern:
    """One kind of glove, as cut and as closed.
    stalls      the fingers from the forefinger on, then the thumb
    palm        its outline, counter-clockwise, starting with the two ends of the heel
    web         what hangs between thumb and forefinger
    opening     distance inside the hole in the back that shows the hand; `strap` the same for the band under it
    cup         how it closes; `pocket` the point a ball comes to rest on
    folds       creases worn into the palm: (u, v, slope)
    inches      measured the way shops do, from the tip of the forefinger down through the pocket to the heel
    triangles   how many to keep, laces not counted; `seed` picks the grain of its leather
    rim         a mitt's: how much thicker its padded edge is, in cm. It is laced all the way round
    panels      pieces sewn onto the back, drawn as seams
    """
    def __init__(self, stalls, palm, web, cup, pocket, inches, seed, folds=FOLDS, triangles=4800, rim=0.0, panels=(), opening=opening, strap=strap):
        self.stalls, self.palm, self.web, self.opening, self.strap, self.rim, self.panels = stalls, palm, web, opening, strap, rim, panels
        self.cup, self.pocket, self.folds, self.inches, self.triangles, self.seed = cup, pocket, folds, inches, triangles, seed

    def heel_holes(self):
        """Where the laces along the heel go in at the palm; they come out HEEL_BACK away on the other face."""
        a, b = np.array(self.palm[0], float), np.array(self.palm[1], float)
        return [a + (b - a) * t + (0, 1.35) for t in np.linspace(0.05, 0.95, 7)]

    def edge_points(self, gap):
        """Points about `gap` cm apart round the outline, but for the heel, each with the way inward."""
        a = np.linspace(0, 2 * math.pi, 361)[:-1]; r = np.arange(24, 4, -0.05); u, v = -3.0 + np.outer(np.cos(a), r), 10.5 + np.outer(np.sin(a), r)
        first = np.argmax(self.look(u, v)["edge"] > 0, 1); P = np.stack([u[np.arange(360), first], v[np.arange(360), first]], -1)
        d = np.hypot(*(np.roll(P, -1, 0) - P).T); run = np.concatenate([[0], np.cumsum(d)]); out = []
        for s in np.arange(0, run[-1], run[-1] / round(run[-1] / gap)):
            k = min(np.searchsorted(run, s, "right") - 1, 359); at = P[k] + (P[(k + 1) % 360] - P[k]) * (s - run[k]) / max(d[k], 1e-6)
            t = P[(k + 4) % 360] - P[k - 3]; t = t / np.hypot(*t)
            if not (at[1] < 1.6 and abs(at[0]) < 6):
                out.append((at, np.array((-t[1], t[0]))))
        return out

    def look(self, u, v):
        """Everything known about points of the pattern: distance inside the outline and the height of both faces."""
        near = [s.near(u, v) for s in self.stalls]; palm = inside(self.palm, u, v, 1.4); webs = self.web.pieces(*self.web.find(u, v))
        web = np.maximum.reduce([e for e, _ in webs]); parts = np.sort(np.array([e for e, _ in near] + [palm]), 0)
        edge = np.maximum(np.log(np.sum(np.exp(np.clip(parts, -20, 9) / 0.22), 0)) * 0.22, web)  # a slit too narrow to see through is closed
        edge = np.where(parts[-1] > 0.4, np.maximum(parts[-1], web), edge)
        pad = lambda e, r, k: np.clip(1 - np.clip(1 - e / r, 0, 1) ** k, 0, 1) ** (1 / k)
        hand = 3.2 - 1.75 * ramp(5.0, 13.5, v)                                               # room for the hand, thinning toward the fingers
        front, back = [], []
        for (e, t), s in zip(near, self.stalls):
            r = np.interp(t, np.linspace(0, 1, len(s.line)), s.line[:, 2]); front.append((1.45 + (hand - 1.45) * ramp(12.0, 5.5, np.abs(u))) * pad(e, r, 3.8)); back.append(2.0 * pad(e, r, 2.7))   # one sheet of leather inside, round stalls outside
        f, low = pad(palm, 1.7 - 0.9 * ramp(3.0, 0.5, v), 2.0), pad(palm, 3.4, 2.0)                # full at the heel, where the wrist goes in
        heel = 1.0 * bump(palm - 1.2, 1.0) * ramp(10, 5, v)                                   # the rolled edge a ball is held by
        crease = 0.25 * bump((u + 0.6) - 0.10 * v, 0.9) * ramp(5.5, 1, v)                      # where the heel folds shut
        front.append((f + (low - f) * ramp(1.0, 4.5, v)) * (hand + heel - crease)); back.append(f * (2.85 - 1.5 * ramp(8.5, 14.5, v)))
        front = [h + self.rim * bump(edge - 1.1, 1.0) * ramp(0.0, 0.5, edge) for h in front]
        f = pad(web, 0.34, 2.0); front.append(0.36 * f - 0.05); back.append(0.36 * f + 0.05)
        soft = lambda h, k: np.log(np.sum(np.exp(np.array(h) / k), 0)) * k - k * math.log(len(h)) * bump(np.max(h, 0), 0.3)   # the highest of them, blended over k cm
        F, B = np.maximum(soft(front, 0.5), 0), np.maximum(soft(back, 0.10), 0)               # inside, palm and fingers are one smooth bowl
        hole = self.opening(u, v); strap = self.strap(u, v)
        B = B - 1.25 * ramp(0.0, 0.55, hole) + 0.22 * ramp(0, 0.22, strap)
        F, B = np.maximum(F, 0.14), np.maximum(B, 0.14); shut = ramp(-0.05, 0.25, edge)                                                       # both faces meet at the outline
        return dict(edge=edge, second=parts[-2], near=near, palm=palm, webs=webs, front=F * shut, back=-B * shut, hole=hole, strap=strap)


# ------------------------------------------------------------------ closing the flat glove round a pocket
class Cup:
    """`thumb` and `little` are how far the two sides fold in, `curl` how far the fingers bow, all in degrees."""
    def __init__(self, thumb, little, curl):
        x = np.linspace(-26, 16, 841); a = np.radians(-thumb * ramp(-3.2, -13.0, x) + little * ramp(3.0, 11.5, x))
        self.x, self.a = x, a; mid = np.searchsorted(x, 0)
        run = lambda f: (lambda s: s - s[mid])(np.concatenate([[0], np.cumsum((f[1:] + f[:-1]) / 2 * np.diff(x))]))
        self.cx, self.cw = run(np.cos(a)), run(np.sin(a))
        y = np.linspace(-6, 32, 761); b = np.radians(curl) * np.clip((y - 6) / 19, 0, 1.3) ** 1.2; at = np.searchsorted(y, 0)
        run = lambda f: (lambda s: s - s[at])(np.concatenate([[0], np.cumsum((f[1:] + f[:-1]) / 2 * np.diff(y))]))
        self.y, self.b, self.cy, self.cz = y, b, run(np.cos(b)), run(np.sin(b))

    def __call__(self, u, v, w):
        a, b = np.interp(u, self.x, self.a), np.interp(v, self.y, self.b)
        rise, thick = np.interp(v, self.y, self.cz), w * np.cos(b); lean = a * 0.3
        return np.stack([np.interp(u, self.x, self.cx) - np.sin(a) * thick - np.sin(lean) * rise, np.interp(v, self.y, self.cy) - w * np.sin(b),
                         np.interp(u, self.x, self.cw) + np.cos(a) * thick + np.cos(lean) * rise], -1)


# ------------------------------------------------------------------ mesh
def to_picture(u, v, back):
    x = (u - U0) / SPAN
    return ((1 - x) / 2 + 0.5 if back else x / 2, (v - V0) / SPAN)


class Mesh:
    def __init__(self):
        self.verts, self.faces, self.uvs = [], [], []

    def add(self, verts, faces, uvs):
        n = len(self.verts); self.verts += verts; self.faces += [tuple(n + i for i in f) for f in faces]; self.uvs += uvs


def sheet(pattern, mesh):
    """Both faces of the pattern, sharing the points on its outline."""
    cup = pattern.cup
    n = int(SPAN / STEP); rows = int(SPAN / (STEP * 0.866)); u = U0 + STEP * (np.arange(n)[None, :] + 0.5 * (np.arange(rows)[:, None] % 2)); v = np.broadcast_to(V0 + STEP * 0.866 * np.arange(rows)[:, None], u.shape).copy()
    d = pattern.look(u, v)["edge"]; keep = d > -0.55 * STEP; rim = keep & (d < 0.45 * STEP)
    for _ in range(4):                                                                       # bring the points next to the outline onto it
        h = 0.02; e = pattern.look(u, v)["edge"]; gu = (pattern.look(u + h, v)["edge"] - e) / h; gv = (pattern.look(u, v + h)["edge"] - e) / h; g = np.maximum(gu ** 2 + gv ** 2, 0.2)
        u = np.where(rim, u - e * gu / g, u); v = np.where(rim, v - e * gv / g, v)
    L = pattern.look(u, v); at = np.full(u.shape, -1); at[keep] = np.arange(keep.sum()); tri = []
    for r in range(rows - 1):
        o = r % 2
        for c in range(n - 1):
            a, b, x, y = at[r, c], at[r, c + 1], at[r + 1, c], at[r + 1, c + 1]
            tri += [(a, b, y), (a, y, x)] if o else [(a, b, x), (b, y, x)]
    tri = [t for t in tri if min(t) >= 0]; U, V, R = u[keep], v[keep], rim[keep]
    for _ in range(2):                                                                       # all on the outline: both faces would lie on each other there
        tri = [t for t in tri if not (R[t[0]] and R[t[1]] and R[t[2]])]; seen = {}
        for t in tri:
            for e in zip(t, t[1:] + t[:1]):
                k = (min(e), max(e)); seen[k] = seen.get(k, 0) + 1
        R[[i for k, c in seen.items() if c == 1 for i in k]] = True                          # whatever ends up at the border joins the two faces
    F, B = cup(U, V, np.where(R, 0, L["front"][keep])), cup(U, V, np.where(R, 0, L["back"][keep])); m = len(U)
    under = [i if R[i] else m + i for i in range(m)]
    mesh.add([tuple(x) for x in F] + [tuple(x) for x in B], tri + [(under[a], under[c], under[b]) for a, b, c in tri],
             [[to_picture(U[i], V[i], False) for i in t] for t in tri] + [[to_picture(U[i], V[i], True) for i in (a, c, b)] for a, b, c in tri])


def lace(mesh, cup, points, half=LACE, sides=5, steps=5):
    """A strip of rawhide through points of the pattern (u, v, w)."""
    P = np.array(points, float); t = np.linspace(0, len(P) - 1, steps + 1); i = np.clip(t.astype(int), 0, len(P) - 2); f = (t - i)[:, None]
    get = lambda k: P[np.clip(k, 0, len(P) - 1)]; a, b, c, d = get(i - 1), get(i), get(i + 1), get(i + 2)
    way = 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - a - 3 * c + d) * f ** 3); C = cup(way[:, 0], way[:, 1], way[:, 2])
    T = np.gradient(C, axis=0); T /= np.linalg.norm(T, axis=1)[:, None]; out = cup(way[:, 0], way[:, 1], way[:, 2] + 0.1) - C
    S = np.cross(T, out); S /= np.maximum(np.linalg.norm(S, axis=1), 1e-6)[:, None]; N = np.cross(S, T); verts, faces, uvs = [], [], []
    for k in range(steps + 1):
        for s in range(sides):
            q = 2 * math.pi * s / sides; verts.append(tuple(C[k] + S[k] * math.cos(q) * half + N[k] * math.sin(q) * half * 0.62))
    spot = lambda k, s: (0.012 + 0.03 * s / sides, 0.965 + 0.025 * k / steps)                # the plain corner of the picture kept for laces
    for k in range(steps):
        for s in range(sides):
            z = (s + 1) % sides; faces.append((k * sides + s, (k + 1) * sides + s, (k + 1) * sides + z, k * sides + z)); uvs.append([spot(k, s), spot(k + 1, s), spot(k + 1, s + 1), spot(k, s + 1)])
    faces += [tuple(range(sides)), tuple(steps * sides + s for s in range(sides))[::-1]]; uvs += [[spot(0, 0)] * sides] * 2
    mesh.add(verts, faces, uvs)


def lacing(pattern, mesh):
    """Tips tied together, the web hung from its two fingers, the heel bound, and the loose ends."""
    cup = pattern.cup
    def over(a, b, back=False, lift=0.12, **k):
        a, b = np.array(a, float), np.array(b, float); pts = []; hh = [pattern.look(np.array(c[0]), np.array(c[1])) for c in (a, b)]
        for t, h in ((0, -0.12), (0.22, lift), (0.5, lift * 1.2), (0.78, lift), (1, -0.12)):
            x = a + (b - a) * t; key = "back" if back else "front"
            here = float(pattern.look(np.array(x[0]), np.array(x[1]))[key]); span = float(hh[0][key]) * (1 - t) + float(hh[1][key]) * t; sign = -1 if back else 1
            pts.append((x[0], x[1], sign * (max(sign * here, sign * span * 0.8) + h)))
        lace(mesh, cup, pts, **k)
    fingers, thumb, web = pattern.stalls[:-1], pattern.stalls[-1], pattern.web
    for a, b in zip(fingers, fingers[1:]):
        x, y = a.at(0.93), b.at(0.93); over(x[:2] + (0.25, 0.35), y[:2] + (-0.25, -0.15)); over(x[:2] + (0.25, -0.35), y[:2] + (-0.25, 0.45)); over(x[:2] + (0.2, 0), y[:2] + (-0.2, 0), back=True)
    first = fingers[0]
    for q, p in web.ties:
        for back in (False, True):
            for s, stall in ((0, thumb), (1, first)):
                w = web.point(p if s == 0 else 1 - p, q); ts = np.linspace(0.2, 1, 60); t = ts[np.argmin([np.hypot(*(stall.side(k, 1 if s == 0 else -1) - w)) for k in ts])]; f = stall.side(t, 1 if s == 0 else -1); c = stall.at(t)[:2]
                over(f + (c - f) * 0.34, w + (web.point(0.5, q) - w) * 0.16, back, steps=4)
    if pattern.rim:
        for at, inward in pattern.edge_points(2.3):                                          # over the padded edge, all the way round
            along = np.array((-inward[1], inward[0])); face = lambda d, a, key, lift: (*(at + inward * d + along * a), float(pattern.look(*[np.array(x) for x in at + inward * d + along * a])[key]) + lift)
            lace(mesh, cup, [face(1.1, -0.35, "front", -0.1), face(0.45, -0.2, "front", 0.12), (*(at - inward * 0.14), 0), face(0.45, 0.2, "back", -0.12), face(1.1, 0.35, "back", 0.1)], steps=5, sides=4)
    for hole in pattern.heel_holes():                                                        # round the heel, from the palm to the back
        def on(du, dv, key, lift):
            x = hole + (du, dv); return (*x, float(pattern.look(np.array(x[0]), np.array(x[1]))[key]) + lift)
        lace(mesh, cup, [on(0, 0, "front", -0.15), on(0.1, -0.55, "front", 0.12), on(0.2, -1.1, "front", 0.12), (hole[0] + 0.45, hole[1] - 1.55, 0),
                         on(0.7, -1.1, "back", -0.12), on(0.8, -0.65, "back", -0.12), on(*HEEL_BACK, "back", 0.15)], steps=8)
    def end(u, v, w, du, dv, dw, curl):
        lace(mesh, cup, [(u, v, w), (u + du * 0.35, v + dv * 0.35, w + dw * 0.35 + curl), (u + du * 0.7, v + dv * 0.7 + curl, w + dw * 0.7), (u + du, v + dv, w + dw - curl)], half=LACE * 0.85, sides=4, steps=5)
    low, tip, top = pattern.palm[2], fingers[-1].at(1), web.point(0.02, 1.0)
    end(low[0] - 0.3, low[1], -0.5, 2.0, -2.6, -1.4, 0.35); end(low[0] - 0.3, low[1] + 0.3, -0.5, 3.0, -1.0, -1.0, -0.3)
    end(tip[0] + tip[2] - 0.85, tip[1], -0.4, 1.9, 1.2, -1.0, 0.3); end(top[0], top[1], 0, -1.2, 2.2, 0.5, 0.25)
    side = thumb.side(0.35, -1); end(side[0], side[1], -0.3, -2.2, -1.5, -1.2, 0.3); end(side[0], side[1], -0.3, -1.2, -2.7, -0.4, -0.25)


# ------------------------------------------------------------------ pictures
def blur(a, r):
    k = np.exp(-(np.arange(-int(3 * r), int(3 * r) + 1) / r) ** 2 / 2); k /= k.sum(); n = len(k) // 2
    one = lambda m: np.apply_along_axis(lambda x: np.convolve(np.pad(x, n, "edge"), k, "valid"), 0, m)
    return one(one(a).T).T


def noise(seed, r):
    x = blur(np.random.default_rng(seed).standard_normal((SIZE, SIZE)), r); return x / x.std()


def stitches(e, along, depth):
    """A row of thread `depth` inside an edge: 1 on a stitch. `e` is the distance to the edge, `along` runs beside it, both in cm."""
    return bump(e - depth, 0.075) * ramp(0.42, 0.32, np.abs(((along / 0.42) % 1) - 0.5))


def draw(pattern, back, seed):
    """How light the leather is (0-1) and its fine relief in cm, on the square of the pattern."""
    px = SPAN / SIZE; x = (np.arange(SIZE) + 0.5) * px; u, v = np.meshgrid(U0 + (SPAN - x if back else x), V0 + x); L = pattern.look(u, v)
    face = -L["back"] if back else L["front"]; on = ramp(-0.1, 0.05, L["edge"])
    hollow = np.clip(blur(face, 0.45 / px) - face, 0, 1) * ramp(-0.9, -0.1, L["second"])       # shade between two pieces, not along the outline
    light = np.full(u.shape, LEATHER); relief = np.zeros(u.shape)
    gy, gx = np.gradient(blur(face, 2), px); calm = 1 / (1 + 1.6 * (gx ** 2 + gy ** 2))            # the picture is stretched down the sides: keep them plain
    light *= 1 + 0.055 * noise(seed, 26) + (0.05 * noise(seed + 1, 7) + 0.03 * noise(seed + 2, 1.2)) * calm
    relief += (0.006 * noise(seed + 3, 0.9) + 0.012 * noise(seed + 4, 3) * ramp(-0.4, 1.6, noise(seed + 5, 22))) * calm
    thread, welt = np.zeros(u.shape), np.zeros(u.shape)
    for k, (e, t) in enumerate(L["near"]):                                                   # piping sewn in along both sides of every finger
        others = np.maximum.reduce([o for j, (o, _) in enumerate(L["near"]) if j != k]); mine = ramp(-0.15, 0.05, e - others) * (1 - ramp(0.3, 1.2, L["palm"]) * (0 if back else 1))
        reach = ramp(0.0, 0.10, t) * (1 if back else ramp(1.0, 0.93, t)); welt = np.maximum(welt, bump(e - 0.30, 0.13) * mine * reach)
        relief -= 0.05 * bump(e - 0.55, 0.12) * mine * reach
    relief += 0.09 * welt; light *= 1 - 0.55 * np.clip(hollow / 0.42, 0, 1)
    light = light + welt * ((0.30 if back else -0.20) * (1 - 0.6 * np.clip(hollow / 0.5, 0, 1)))
    fingers = np.maximum.reduce([e for e, _ in L["near"]])
    for e, along in L["webs"]:
        thread = np.maximum(thread, np.maximum(stitches(e, along, 0.28), stitches(e, along + 0.2, 0.52)) * ramp(-0.05, 0.05, e - np.maximum(L["palm"], fingers)))
    if back:
        for panel in pattern.panels:
            e = panel.near(u, v)[0]; clear = ramp(-0.4, -1.0, L["hole"]) * ramp(7.6, 9.0, v); relief += (0.06 * ramp(-0.05, 0.05, e) - 0.04 * bump(e, 0.08)) * clear; light *= 1 - 0.30 * bump(e + 0.04, 0.10) * clear; thread = np.maximum(thread, stitches(e, u + v, 0.30) * clear)
        gap, strap = L["hole"], L["strap"]
        light = np.where(gap > 0.25, 0.10 + 0.05 * noise(seed + 6, 2), light)                 # the lining, seen past the hand
        rim = bump(gap + 0.05, 0.30); light = light * (1 - rim) + 0.27 * rim; relief += 0.10 * rim
        thread = np.maximum(thread, stitches(-gap, u, 0.55) * ramp(9.6, 8.6, v)); thread = np.maximum(thread, stitches(strap, u, 0.30)); relief -= 0.05 * bump(strap, 0.10)
    else:
        light *= 1 - 0.20 * bump(np.hypot((u - pattern.pocket[0]) / 4.6, (v - pattern.pocket[1]) / 6.0), 1.0)   # darkened by use
        for fu, fv, slope in pattern.folds:
            relief -= 0.05 * bump(v - fv - slope * (u - fu) - 0.15 * np.sin(u * 1.3), 0.13) * bump(u - fu, 3.2) * ramp(0.4, 1.4, L["palm"])
    bound = bump(L["palm"] - 0.05, 0.2) * ramp(5.5, 3.0, v) * ramp(-0.6, -0.1, L["palm"]) * ramp(0.5, 0.0, fingers); light = light * (1 - bound) + 0.56 * bound   # the bound edge at the wrist
    for hole in pattern.heel_holes():
        x = hole + HEEL_BACK if back else hole; light *= 1 - 0.75 * bump(np.hypot(u - x[0], v - x[1]), 0.26)
    light = np.maximum(light * (1 - 0.25 * bump(L["edge"], 0.22)), 0.05); light = light * (1 - thread) + (STRING * 0.92) * thread; relief += 0.035 * thread
    if not back:                                                                             # the corner the laces use
        y = (np.arange(SIZE) + 0.5) / SIZE; corner = (y[:, None] > 0.95) & (y[None, :] < 0.11); light = np.where(corner, STRING * (1 + 0.04 * noise(seed + 7, 1.5)), light); relief = np.where(corner, 0.004 * noise(seed + 8, 1), relief)
    return np.clip(light, 0, 1), relief * on


def picture(name, rgb, data):
    h, w, _ = rgb.shape; im = bpy.data.images.new(name, w, h); im.colorspace_settings.name = "Non-Color" if data else "sRGB"
    im.pixels.foreach_set(np.concatenate([np.clip(rgb, 0, 1), np.ones((h, w, 1))], -1).astype(np.float32).ravel()); im.pack(); return im


def leather(name, pattern):
    """A material with the pattern's two pictures: how light it is, and which way its surface leans."""
    sides = [draw(pattern, back, pattern.seed + 20 * back) for back in (False, True)]; px = SPAN / SIZE; tint, lean = [], []
    for light, relief in sides:
        tint.append(np.stack([light, light ** 1.05, light ** 1.14], -1)); gy, gx = np.gradient(relief, px); n = np.stack([-gx, -gy, np.ones_like(gx)], -1); lean.append(n / np.linalg.norm(n, axis=-1)[..., None] / 2 + 0.5)
    m = material(name, (1, 1, 1), 0.55); nt = m.node_tree; shader = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = picture(name + "_color", np.concatenate(tint, 1), False); nt.links.new(tex.outputs[0], shader.inputs["Base Color"])
    tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = picture(name + "_normal", np.concatenate(lean, 1), True); nm = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(tex.outputs[0], nm.inputs["Color"]); nt.links.new(nm.outputs[0], shader.inputs["Normal"])
    return m


# ------------------------------------------------------------------ on the hand
def build_glove(name, pattern):
    """The finished glove on the left hand: palm down, fingers +x in the rest pose."""
    mesh, laces = Mesh(), Mesh(); sheet(pattern, mesh); lacing(pattern, laces)
    wrist, knuckle = bone_world("LeftHand"), bone_world("LeftHandMiddle1"); up = (knuckle - wrist).normalized(); across = Vector((0, 0, 1)).cross(up).normalized(); out = across.cross(up)
    drawn = pattern.stalls[0].line[-1, 1:].sum() - pattern.palm[0][1]; put = Matrix((across, up, out)).transposed() * (pattern.inches * 0.0254 / drawn); mat = leather("hide " + name, pattern)      # the page dyes every material called "hide"
    objs = []
    for m, share in ((mesh, pattern.triangles), (laces, None)):
        o = mesh_object(name, [wrist + put @ Vector(c) for c in m.verts], m.faces, mat); uv = o.data.uv_layers.new(name="UVMap")
        uv.data.foreach_set("uv", [x for f in m.uvs for c in f for x in c]); objs.append(o)
        if share:
            d = o.modifiers.new("d", "DECIMATE"); d.ratio = min(1, share / len(m.faces)); activate(o); bpy.ops.object.modifier_apply(modifier="d")
    activate(objs[0]); objs[1].select_set(True); bpy.ops.object.join(); o = objs[0]; o.name = name; print("KEY", name, len(mesh.faces), "->", sum(len(p.vertices) - 2 for p in o.data.polygons), "triangles")
    skin_rigid(o, "LeftHand")
    u, v = pattern.pocket; e = bpy.data.objects.new(name + "Pocket", None); scene.collection.objects.link(e)      # where the page puts the middle of the ball
    e.parent, e.parent_type, e.parent_bone = arm, "BONE", PFX + "LeftHand"; bpy.context.view_layer.update()
    e.matrix_world = Matrix.Translation(wrist + put @ Vector(pattern.cup(u, v, float(pattern.look(np.array(u), np.array(v))["front"]) + BALL * drawn / (pattern.inches * 2.54))))
    return o


# ------------------------------------------------------------------ the five kinds
def infield():
    """Short and shallow, with an I-web."""
    fingers = [Stall((-2.0, 8.0, 2.0), (-2.5, 16.5, 2.0), (-2.85, 23.9, 1.75)), Stall((0.9, 8.0, 1.95), (0.7, 16.5, 1.95), (0.55, 24.6, 1.72)),
               Stall((3.6, 7.6, 1.95), (3.85, 15.5, 1.95), (3.95, 23.3, 1.70)), Stall((5.6, 3.6, 2.3), (6.7, 9.5, 2.2), (7.15, 15.0, 2.1), (7.35, 20.8, 1.85))]
    thumb = Stall((-5.0, 3.4, 2.4), (-9.8, 6.8, 2.4), (-14.2, 11.2, 2.3), (-16.6, 16.0, 2.15))
    return Pattern([*fingers, thumb], PALM, Web((-11.2, 10.9), (-4.75, 12.2), (-4.95, 24.3), (-14.6, 17.9), i_web), Cup(thumb=94, little=72, curl=76), pocket=(-2.3, 12.0), inches=11.5, seed=3)


def pitcher():
    """A little longer, and closed all over, so that the batter cannot see the grip."""
    fingers = [Stall((-2.0, 8.0, 2.0), (-2.5, 17.0, 2.0), (-2.85, 25.0, 1.78)), Stall((0.9, 8.0, 1.95), (0.7, 17.0, 1.95), (0.55, 25.7, 1.75)),
               Stall((3.6, 7.6, 1.95), (3.85, 16.0, 1.95), (3.95, 24.3, 1.72)), Stall((5.6, 3.6, 2.3), (6.75, 9.5, 2.2), (7.25, 15.5, 2.1), (7.45, 21.7, 1.88))]
    thumb = Stall((-5.0, 3.4, 2.4), (-9.8, 6.8, 2.4), (-14.4, 11.4, 2.35), (-16.9, 16.8, 2.2))
    return Pattern([*fingers, thumb], PALM, Web((-11.2, 10.9), (-4.75, 12.2), (-4.95, 25.4), (-14.9, 18.7), closed_web), Cup(thumb=95, little=72, curl=74), pocket=(-2.3, 12.4), inches=12, seed=41)


def outfield():
    """Long and deep, with a trapeze web."""
    fingers = [Stall((-2.0, 8.0, 2.0), (-2.6, 18.0, 2.0), (-3.0, 26.6, 1.78)), Stall((0.9, 8.0, 1.95), (0.7, 18.0, 1.95), (0.5, 26.95, 1.75)),
               Stall((3.6, 7.6, 1.95), (3.95, 17.0, 1.95), (4.05, 25.8, 1.72)), Stall((5.6, 3.6, 2.3), (6.85, 9.5, 2.2), (7.45, 16.0, 2.1), (7.6, 23.0, 1.88))]
    thumb = Stall((-5.0, 3.4, 2.4), (-10.0, 7.0, 2.45), (-14.8, 12.2, 2.35), (-17.3, 18.4, 2.2))
    return Pattern([*fingers, thumb], PALM, Web((-11.7, 11.4), (-4.75, 12.4), (-5.0, 27.2), (-15.4, 20.4), trapeze), Cup(thumb=96, little=72, curl=70), pocket=(-2.3, 13.4), inches=12.75, seed=83)


def first_base():
    """A mitt: a long scoop with no fingers, laced all round."""
    body = Stall((1.2, 7.5, 6.0), (1.5, 15.0, 6.2), (1.0, 22.4, 5.3)); thumb = Stall((-5.0, 3.4, 2.6), (-10.0, 6.8, 2.7), (-14.6, 11.6, 2.6), (-17.0, 18.0, 2.3))
    return Pattern([body, thumb], PALM, Web((-11.5, 11.0), (-4.7, 12.2), (-3.9, 25.6), (-15.0, 20.2), ladder), Cup(thumb=92, little=68, curl=70), pocket=(-2.2, 13.4), inches=12.5, seed=127, rim=0.8,
                   panels=(Stall((-1.2, 9.5, 2.6), (-1.6, 24.0, 2.4)), Stall((4.2, 9.0, 2.3), (4.4, 21.5, 2.1))))


def catcher():
    """A mitt: round, deep and thickly padded, with a closed web. Mitts are sold by the way round: 33.5 inches."""
    body = Stall((2.0, 7.5, 7.0), (2.4, 13.0, 7.7), (1.6, 17.3, 6.6)); thumb = Stall((-5.0, 3.4, 3.0), (-9.6, 6.6, 3.2), (-13.6, 10.8, 3.1), (-15.4, 15.4, 2.7))
    return Pattern([body, thumb], PALM, Web((-10.4, 11.0), (-4.9, 12.2), (-4.2, 21.8), (-13.0, 17.0), lambda web: closed_web(web, 0.58)), Cup(thumb=84, little=58, curl=66), pocket=(-1.6, 11.6), inches=33.5 / math.pi, seed=171, rim=1.5,
                   panels=(Stall((-0.8, 9.5, 3.0), (-1.0, 19.0, 2.6)), Stall((4.8, 8.5, 2.6), (4.6, 16.0, 2.4))))
