"""The cap: six panels sewn up to a button, a sweatband inside, and a curved brim.

Centimetres round the middle of the head at the height of the front edge: x to his left, y to the back, z up. An angle is 0 in front
and grows toward his left. The picture is cut like the cloth, so hardly anything drawn on it is stretched: the two front panels in one piece,
two side panels in another that both sides of the head share, and the brim. Proportions were read off photographs.
"""
import math
import numpy as np
from mathutils import Vector
from pictures import bump, leaning, noise, pictured, ramp, stitches
from rig import Mesh, mesh_object, skin_rigid, world_bvh

ABOVE_EYES = 4.9             # height of the front edge
TALL, TILT = 9.2, 4.6        # the crown above its front edge; how much lower the edge is at the back
ROOM = 0.45                  # between scalp and cloth
BRIM, CORNER = 7.3, 66       # how far it stands out in front; where it meets the crown, in degrees
PX, WIDE, HIGH = 17.25, 768, 480                      # pixels per cm and size of the picture. headwear.ts paints it by the parts below
CROWN_FROM, FRONT, SIDES = 10.0, WIDE / PX / 4, WIDE / PX * 3 / 4      # the crown lies above this line, its two pieces about these ones
BRIM_FROM, BAND, BUTTON = 0.6, (24, 41, 0.4, 2.6), (27.0, 6.2)
ROOM_UP = HIGH / PX - CROWN_FROM - 0.4               # for a piece of the crown. The sides are 4% taller and drawn that much shorter
ROUND, ROWS = 72, 18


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


class Crown:
    def __init__(self, head, front):
        self.ring = Ring(head, front, self.edge, ROOM)

    def edge(self, a):
        return -TILT * (1 - math.cos(a)) / 2

    def at(self, a, t):
        """A point of the cloth: t is 0 at the edge and 1 at the button."""
        front = ((1 + math.cos(a)) / 2) ** 1.5; n = 2.45 + 1.0 * front; q = t * math.pi / 2; c, s = math.cos(q), math.sin(q)
        far = (abs(c) ** n + s ** n) ** (-1 / n); r, h = far * c, far * s
        across = (a / (math.pi / 3)) % 1; puff = (0.10 + 0.10 * (1 - front)) * math.sin(math.pi * across) ** 0.7 * ramp(0, 0.25, t) * ramp(1, 0.7, t)      # every panel swells between its seams
        r = self.ring(a) * r * (1 - 0.06 * front * h) + puff - 0.15 * (1 - front) * ramp(0.2, 0, t); z = self.edge(a)
        return Vector((r * math.sin(a), -r * math.cos(a), z + (TALL - z) * h))


def crown(c, mesh):
    """Lay the cloth and return, for each piece of the picture, the height of every row and the distance to its side seams there."""
    turns = [2 * math.pi * k / ROUND for k in range(ROUND + 1)]; rows = [1 - (1 - j / ROWS) ** 1.05 for j in range(ROWS + 1)]
    P = [[c.at(a, t) for a in turns] for t in rows]; pieces = {}
    along = [np.r_[0, np.cumsum([(row[k + 1] - row[k]).length for k in range(ROUND)])] for row in P]         # round the head, at each height
    for middle in (0, ROUND // 3):
        up = np.r_[0, np.cumsum([(P[j + 1][middle] - P[j][middle]).length for j in range(ROWS)])]; up *= min(1, ROOM_UP / up[-1])
        seam = np.array([line[middle + ROUND // 6] - line[middle] for line in along]); pieces[middle] = up, seam
    index = mesh.add([P[j][k] for j in range(ROWS) for k in range(ROUND)] + [P[ROWS][0]], [], [])
    at = lambda j, k: index + (ROWS * ROUND if j == ROWS else j * ROUND + k % ROUND)
    for k in range(ROUND):
        near = k + 0.5; third = 0 if near < ROUND / 6 or near > ROUND * 5 / 6 else 1 if near < ROUND / 2 else 2
        def uv(j, k):
            if third == 0:
                q = along[j][k] - (along[j][-1] if k > ROUND / 2 else 0); return FRONT + q, CROWN_FROM + pieces[0][0][j]
            q = along[j][k] - along[j][ROUND // 3 * third]; return SIDES + (q if third == 1 else -q), CROWN_FROM + pieces[ROUND // 3][0][j]
        for j in range(ROWS):
            corners = [(j, k), (j, k + 1), (j + 1, k + 1), (j + 1, k)]
            if j == ROWS - 1:
                corners.pop()
            mesh.faces.append([at(*q) for q in corners]); mesh.uvs.append([uv(*q) for q in corners])
    return pieces


def band(c, mesh):
    """The turned-in edge and the sweatband: what shows from below."""
    x0, x1, y0, y1 = BAND; rows = ((0, 0), (0.12, -0.08), (0.18, 0.3), (0.18, 2.2)); verts, faces, uvs = [], [], []
    for inward, up in rows:
        for k in range(ROUND):
            a = 2 * math.pi * k / ROUND; p = c.at(a, 0); d = Vector((math.sin(a), -math.cos(a), 0)); verts.append(p - d * inward + Vector((0, 0, up)))
    for j in range(len(rows) - 1):
        for k in range(ROUND):
            q = [(j, k), (j + 1, k), (j + 1, k + 1), (j, k + 1)]; faces.append([a * ROUND + b % ROUND for a, b in q])
            uvs.append([(x0 + (x1 - x0) * b / ROUND, y0 + (y1 - y0) * a / (len(rows) - 1)) for a, b in q])
    mesh.add(verts, faces, uvs)


def button(c, mesh):
    top = c.at(0, 1); verts, faces, uvs = [], [], []; rows = ((0.80, -0.12), (0.82, 0.10), (0.62, 0.30), (0.30, 0.40)); n = 16
    for r, z in rows:
        verts += [top + Vector((r * math.sin(2 * math.pi * k / n), -r * math.cos(2 * math.pi * k / n), z)) for k in range(n)]
    verts.append(top + Vector((0, 0, 0.43))); pic = [(BUTTON[0] + (v - top).x, BUTTON[1] + (v - top).y) for v in verts]
    for k in range(n):
        for j in range(len(rows)):
            f = [j * n + k, j * n + (k + 1) % n, (j + 1) * n + (k + 1) % n, (j + 1) * n + k] if j < len(rows) - 1 else [j * n + k, j * n + (k + 1) % n, len(verts) - 1]
            faces.append(f); uvs.append([pic[q] for q in f])
    mesh.add(verts, faces, uvs)


def stands_out(i):
    """How far the brim reaches forward, i from -1 to 1 between its corners."""
    return 0.25 + (BRIM - 0.25) * (1 - abs(i) ** 2.5) ** 0.6


def brim(c, mesh):
    """One sheet folded over its own rim. Returns how far it reaches at each x."""
    n = 40; out = (0, 0.25, 0.5, 0.72, 0.88, 0.97, 1.0); fold = [(f, 0.14 * (1 if f < 1 else 0)) for f in out] + [(f, -0.14) for f in out[-2::-1]]; verts, faces, uvs, pic, reach = [], [], [], [], []
    for k in range(n + 1):
        i = k / n * 2 - 1; i = math.copysign(abs(i) ** 0.85, i); a = math.radians(CORNER * i); foot = c.at(a, 0); foot -= Vector((math.sin(a), -math.cos(a), 0)) * 0.25; reach.append((foot.x, stands_out(i)))
        for f, lift in fold:
            d = stands_out(i) * f; bow = (foot.x / 8) ** 2
            verts.append(Vector((foot.x * (1 + 0.012 * d), foot.y - d, foot.z + 0.12 + lift - 0.17 * d - 0.010 * d * d - 2.1 * bow * d / BRIM))); pic.append((FRONT + foot.x, BRIM_FROM + d))
    m = len(fold)
    for i in range(n):
        for j in range(m - 1):
            f = [i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j]; faces.append(f); uvs.append([pic[q] for q in f])
    mesh.add(verts, faces, uvs); return np.array(reach).T


def draw(pieces, reach):
    """How light the cloth is (0-1) and its fine relief in cm, over the whole picture."""
    shape = (HIGH, WIDE); x, y = np.meshgrid((np.arange(WIDE) + 0.5) / PX, (np.arange(HIGH) + 0.5) / PX)
    light = 0.90 * (1 + 0.03 * noise(1, 0.9, shape) + 0.02 * noise(2, 10, shape)); relief = 0.0035 * noise(3, 0.7, shape); up = y >= CROWN_FROM
    for middle, (rows, seam) in pieces.items():
        here = up & ((x < WIDE / PX / 2) == (middle == 0)); u, v = x - (FRONT if middle == 0 else SIDES), y - CROWN_FROM; half = np.interp(v, rows, seam); top = ramp(rows[-1], rows[-1] - 2.5, v)
        dent = np.zeros(shape); thread = np.zeros(shape)
        for e in (np.abs(u), half - np.abs(u)):                                                # the seam in the middle of the piece, and the two at its sides
            dent += -0.07 * bump(e, 0.07) + 0.035 * bump(e - 0.24, 0.16); thread = np.maximum(thread, stitches(e, v, 0.42, 0.34))
        thread = np.maximum(thread, stitches(v, u, 0.55, 0.34)); hole = np.hypot(np.abs(u) - half / 2, v - rows[-1] * 0.70)      # one eyelet to a panel
        ring = bump(hole - 0.30, 0.11); soft = 1 if middle else 0.35                            # the front panels are stiffened, the others give
        dent += 0.07 * ring + soft * 0.05 * noise(5, 20, shape) * top - 0.012 * thread
        shade = 1 - 0.30 * bump(np.minimum(np.abs(u), half - np.abs(u)), 0.09) - 0.16 * thread + 0.10 * ring; shade = np.where(hole < 0.17, 0.12, shade) * (1 - 0.25 * bump(v, 0.35))
        light = np.where(here, light * shade, light); relief = np.where(here, relief + dent, relief)
    low = ~up & (x < WIDE / PX / 2); u, d = x - FRONT, y - BRIM_FROM; order = np.argsort(reach[0]); left = np.interp(u, reach[0][order], reach[1][order]) - d
    rows = np.maximum.reduce([stitches(left, u, 0.35 + 0.62 * k, 0.34) for k in range(8)]); line = np.maximum.reduce([bump(left - 0.35 - 0.62 * k, 0.12) for k in range(8)])
    light = np.where(low, light * (1 - 0.18 * rows) * (1 - 0.35 * ramp(1.2, 0, d)), light); relief = np.where(low, relief - 0.022 * line, relief)
    return np.clip(light, 0, 1), relief


def build_cap(body, eyes):
    """`eyes` is their height in metres."""
    front = brow(eyes, ABOVE_EYES); c = Crown(world_bvh(body), front); mesh = Mesh()
    pieces = crown(c, mesh); band(c, mesh); button(c, mesh); light, relief = draw(pieces, brim(c, mesh))
    put = lambda q: front + q * 0.01
    o = mesh_object("Cap", [put(v) for v in mesh.verts], mesh.faces, pictured("cap", np.repeat(light[..., None], 3, -1), leaning(relief, 1 / PX), 0.85), [[(x * PX / WIDE, y * PX / HIGH) for x, y in f] for f in mesh.uvs])
    print("KEY Cap", sum(len(f) - 2 for f in mesh.faces), "triangles, ring", [round(c.ring(math.radians(a)), 1) for a in (0, 45, 90, 135, 180)]); skin_rigid(o, "Head")
