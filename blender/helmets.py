"""The batting helmet: a hard shell over one ear only, his left, with a hole to hear through, vents, a brim and padding inside.

A man who bats left-handed is a mirrored model, so one shell serves both sides. Centimetres round the middle of the head at the height of
the front edge, as in caps.py; here angles are in degrees, 0 in front and growing toward his left. Proportions were read off
photographs.
"""
import math
import numpy as np
from mathutils import Vector
from pictures import ramp
from rig import Mesh, join, material, mesh_object, skin_rigid, world_bvh
from shells import PLAIN, Shell, brow, lined, turned, vents

ABOVE_EYES = 4.7                  # height of the front edge
ROOM = 1.6                        # between the scalp and the outside
BRIM, CORNER = 5.6, 57            # how far the brim stands out in front; where it meets the shell
# rounded slots, from one point to another, and half their width: the hole over the ear, and the vents of either side, too small to cut and laid on
HOLE = (92, -6.3), (101, -6.7), 1.55
VENTS = ((56, 6.3), (70, 6.8), 0.33), ((86, 6.9), (100, 6.8), 0.33), ((115, 6.4), (128, 5.6), 0.33), ((160, 1.6), (160, 3.9), 0.38)
EAR = (96, -7.0)
# the page paints a square this many cm wide, its middle this high above the edge; SQUARE in headwear.ts. Whatever is not in front lies in its corner
SQUARE, MIDDLE = 13.0, 4.2


class Helmet(Shell):
    tall, lowest = 10.2, -13.0
    # past his left ear it drops into the flap, over the right one it only bows
    edge = ((0, 0), (30, 0), (48, -0.2), (59, -1.0), (64, -2.4), (63.5, -4.2), (59, -6.0), (55.5, -7.6), (55, -9.2), (59, -10.9), (68, -12.0), (81, -12.3), (96, -11.9), (112, -10.9), (128, -10.2),
        (150, -10.2), (180, -10.3), (210, -10.2), (226, -9.8), (238, -8.4), (247, -6.2), (255, -4.4), (266, -3.5), (280, -3.2), (294, -2.2), (304, -0.8), (314, -0.2), (330, 0), (360, 0))

    def at(self, deg, z):
        """The outside, z cm above the height of the front edge."""
        a = math.radians(deg); side = abs((deg + 180) % 360 - 180); back = (1 - math.cos(a)) / 2; r = self.ring(a)
        if z > 0:
            r = self.domed(r, z, back)
        else:                                                  # out over the ear, in toward jaw and nape
            flap = ramp(48, 75, deg % 360) * ramp(135, 105, deg % 360); r += 0.5 * flap * math.exp(-((z + 6.4) / 3.2) ** 2) - 0.4 * flap * ramp(-5, -13, z) - 2.6 * back * ramp(-2, -14, z)
        step = 1.2 + 3.4 * ramp(45, 140, side); r += 0.26 * ramp(step + 0.5, step - 0.5, z) * ramp(38, 62, side)      # the lower part is moulded a little wider
        return Vector((r * math.sin(a), -r * math.cos(a), z))

    def lower(self, deg):
        """Height of the edge in front, where it has only one."""
        front = self.line[(np.abs(self.line[:, 0]) < CORNER + 2) & (self.line[:, 1] > -1.5)]; return float(np.interp(deg, *front.T))

    def beside(self, slot, p):
        """How far a point is from a slot, below 0 within it."""
        a, b = self.at(*slot[0]), self.at(*slot[1]); t = max(0, min(1, (p - a).dot(b - a) / (b - a).length_squared)); return (p - a - (b - a) * t).length - slot[2]

    def inside(self, deg, z):
        return min(super().inside(deg, z), self.beside(HOLE, self.at(deg, z)))

    def padding(self, p, gap):                                 # leaves room for ear and cheek
        return super().padding(p, gap) * ramp(2.4, 3.8, (p - self.at(*EAR)).length) * (1 - ramp(-5, -8, p.z) * ramp(125, 100, turned(p)) * ramp(30, 45, turned(p)))

    def on_picture(self, corners):
        if any(abs(turned(p)) > 80 for p in corners):
            return super().on_picture(corners)
        return [(min(0.96, max(0.02, 0.5 + math.radians(turned(p)) * self.ring(0) / SQUARE)), min(0.98, max(0.04, 0.5 + (p.z - MIDDLE) / SQUARE))) for p in corners]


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
    front = brow(eyes, ABOVE_EYES); shell = Helmet(world_bvh(body), front, ROOM); hard, soft = Mesh(), Mesh(); lined(shell, hard, soft); brim(shell, hard); vents(shell, VENTS, soft)
    parts = [mesh_object("Helmet", [front + v * 0.01 for v in m.verts], m.faces, mat, m.uvs) for m, mat in ((hard, material("shell", (0.05, 0.05, 0.1), 0.25)), (soft, dark))]
    print("KEY Helmet", [sum(len(f) - 2 for f in m.faces) for m in (hard, soft)], "triangles"); skin_rigid(join(parts, "Helmet"), "Head")
