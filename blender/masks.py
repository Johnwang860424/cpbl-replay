"""The catcher's one-piece mask and the umpire's mask.

The catcher's is a shell that comes down over the ears and forward to a long chin, with a wire cage before the opening and a pad for his
chin. The umpire's is a wire frame with two pads, strapped on over his cap. Centimetres and degrees as in shells.py; wire is given by angle,
height and distance from the middle of the head, one half of it, the other mirrored. Proportions were read off photographs.
"""
import math
import numpy as np
import caps
from pictures import ramp
from rig import Mesh, material, world_bvh
from shells import Shell, bent, brow, lined, place, put_on, rounded, vents

ABOVE_EYES = 4.7                  # height of the front edge
ROOM = 1.6                        # between the scalp and the outside of the catcher's shell
WIRE = 0.36                       # half as thick as the wire
# how far the cage stands before the middle of the head at brow, nose, mouth and chin, by how far they lie below the front edge: 3 cm clear of the longest nose
AHEAD = (1, 7, 12, 17), (13.6, 15.2, 15.0, 14.0)
# what the catcher looks out of, from the brow round by his left cheek to the chin and back
OPENING = ((0, -1.0), (28, -1.1), (46, -1.7), (57, -3.2), (61, -5.4), (58, -8.0), (51, -10.6), (42, -13.0), (31, -14.9), (17, -15.8), (0, -16.0),
           (-17, -15.8), (-31, -14.9), (-42, -13.0), (-51, -10.6), (-58, -8.0), (-61, -5.4), (-57, -3.2), (-46, -1.7), (-28, -1.1), (0, -1.0))
VENTS = ((13, 6.6), (20, 7.6), 0.55), ((38, 5.0), (52, 5.4), 0.6), ((74, 6.0), (90, 5.9), 0.6), ((112, 5.0), (127, 4.2), 0.6), ((88, -5.6), (97, -5.9), 0.7), ((150, 0.6), (150, 2.6), 0.5)


class Mask(Shell):
    tall, lowest = 10.2, -21.0
    edge = ((0, -19.4), (20, -19.2), (37, -18.2), (53, -16.4), (68, -14.5), (84, -12.9), (100, -11.6), (118, -10.0), (140, -8.7), (180, -8.3),
            (220, -8.7), (242, -10.0), (260, -11.6), (276, -12.9), (292, -14.5), (307, -16.4), (323, -18.2), (340, -19.2), (360, -19.4))
    opening = rounded(OPENING, 0)

    def at(self, deg, z):
        a = math.radians(deg); side = abs((deg + 180) % 360 - 180); back = (1 - math.cos(a)) / 2; r = self.ring(a); front = ramp(64, 18, side)
        if z > 0:
            r = self.domed(r, z, back)
        else:                                                  # forward to the chin, in toward jaw and nape, out over the ears
            r += 1.4 * front * ramp(-2, -11, z) - 1.4 * front * ramp(-16.5, -20.5, z) - 2.2 * math.sin(a) ** 2 * ramp(-7, -18, z) - 2.6 * ramp(100, 160, side) * ramp(-2, -14, z) + 0.45 * ramp(60, 85, side) * ramp(125, 100, side) * math.exp(-((z + 6.4) / 3.2) ** 2)
        r += 0.35 * ramp(75, 45, side) * math.exp(-((z - 0.4) / 1.3) ** 2)      # a rib over the brow, where the cage is screwed on
        return place(deg, z, r)

    def inside(self, deg, z):
        return min(super().inside(deg, z), -self.above(self.opening, (deg + 180) % 360 - 180, z))

    def padding(self, p, gap):                                 # thin beside the face and the ears
        return super().padding(p, gap) * (1 - 0.85 * ramp(-1, -4, p.z))


def both(mesh, points, *size, **how):
    """The same on either side."""
    for side in (1, -1):
        bent(mesh, [place(side * deg, z, r) for deg, z, r in points], *size, **how)


def across(mesh, points, *size, **how):
    """From one side to the other, the points given from the middle out."""
    bent(mesh, [place(-deg, z, r) for deg, z, r in points[:0:-1]] + [place(deg, z, r) for deg, z, r in points], *size, **how)


def catcher(shell, hard, soft, pad):
    lined(shell, hard, soft); vents(shell, VENTS, soft)
    def cage(points, end=64):
        """Wire that stands before the face in the middle and comes back to the shell at `end` degrees."""
        out = []
        for deg, z in points:
            ahead = float(np.interp(-z, *AHEAD)); near = shell.at(deg, z).xy.length; out.append((deg, z, ahead + (near - ahead) * ramp(16, end, deg)))
        return out
    for bar in (((0, -1.0), (20, -1.0), (40, -1.1), (54, -1.5), (64, -2.2)), ((0, -6.9), (20, -6.9), (40, -6.6), (54, -6.0), (65, -5.2)), ((0, -8.4), (20, -8.4), (38, -8.3), (51, -8.0), (62, -7.8)),
                ((0, -11.2), (18, -11.2), (34, -11.2), (46, -11.3), (56, -11.6)), ((0, -14.0), (16, -14.0), (30, -14.1), (40, -14.4), (47, -14.9)), ((0, -16.9), (12, -16.9), (22, -16.8), (30, -16.7), (37, -16.6))):
        across(soft, cage(bar, bar[-1][0]), WIRE, steps=3)
    both(soft, cage(((13, -6.9), (13, -9.5), (13, -12), (13, -14.5), (13, -16.9)), 37), WIRE, steps=2); both(soft, cage(((31, -6.8), (31, -8.4))) + cage(((30, -11.2),), 56) + cage(((27, -14.1),), 47) + cage(((23, -16.8),), 37), WIRE, steps=3)
    both(soft, cage(((47, -1.3), (50, -3.0), (51, -4.6), (49, -6.3))), WIRE, steps=2)
    both(soft, [(deg, z, shell.at(deg, z).xy.length + 0.15) for deg, z in ((58, -1.6), (64, -2.8), (65.5, -5.2), (62.5, -8.0), (56.5, -11.4), (47.5, -14.6), (37, -16.7), (24, -17.6), (8, -17.9), (0, -17.9))], WIRE, steps=2)      # the frame that holds the bars
    across(pad, [(deg, z, min(r, shell.at(deg, z).xy.length - 1.0)) for deg, z, r in ((0, -15.0, 12.0), (15, -14.9, 11.8), (30, -14.4, 11.1), (42, -13.5, 10.3), (52, -12.2, 10.0))], 1.5, 0.75, sides=10, steps=4, blunt=True)      # its ends go in behind the shell


def on_cap(crown, deg, z):
    """How far the cap's cloth is from the middle of the head at a height, which the cap measures from its own front edge."""
    low, high = 0.0, 1.0; z -= caps.ABOVE_EYES - ABOVE_EYES
    for _ in range(12):
        t = (low + high) / 2; low, high = (t, high) if crown.at(math.radians(deg), t).z < z else (low, t)
    return crown.at(math.radians(deg), low).xy.length


def umpire(crown, soft, pad):
    ring = [(0, 5.0, 12.2), (24, 4.3, 12.3), (44, 2.4, 12.1), (60, -0.8, 11.6), (69, -4.8, 11.0), (67, -9.0, 10.6), (57, -12.8, 10.9), (41, -15.9, 11.8), (21, -18.0, 12.7), (0, -18.7, 13.0)]
    bent(soft, [place(*p) for p in ring] + [place(-deg, z, r) for deg, z, r in ring[-2:0:-1]], WIRE, closed=True, steps=4)
    for z, end, r in ((-0.4, 61, 15.4), (-1.7, 63, 15.4), (-7.6, 68, 15.0), (-8.9, 67, 14.9)):
        across(soft, [(0, z, r), (20, z, r - 0.2), (38, z, r - 1.3), (52, z, 12.5), (end, z, 11.2)], WIRE, steps=3)
    both(soft, [(6, 4.9, 12.3), (6.5, 2.6, 14.2), (7, -0.4, 15.4), (7, -1.7, 15.4)], WIRE, steps=3); both(soft, [(30, 3.8, 12.3), (31, 1.8, 13.8), (31, -0.4, 14.6), (31, -1.7, 14.6)], WIRE, steps=3)
    both(soft, [(9, -7.6, 15.0), (9, -8.9, 14.9), (9, -12.5, 14.7), (8, -16.0, 14.0), (7, -18.5, 12.9)], WIRE, steps=3); both(soft, [(34, -7.6, 14.1), (34, -8.9, 14.0), (33, -12.0, 13.6), (30, -17.0, 12.3)], WIRE, steps=3)
    both(soft, [(61, -0.4, 11.5), (72, -0.1, 13.2), (79, -0.5, 13.7), (81, -4.6, 13.8), (79, -8.8, 13.6), (73, -9.4, 13.0), (66, -8.9, 10.9)], WIRE, steps=3)      # guards for the ears
    both(soft, [(51, -1.7, 12.7), (53, -4.6, 12.8), (51, -7.6, 12.7)], WIRE, steps=2)
    across(pad, [(deg, z, on_cap(crown, deg, z) + 0.95) for deg, z in ((0, 2.6), (20, 2.4), (40, 1.4), (56, -0.6), (66, -2.6))], 1.35, 0.85, sides=10, steps=4, blunt=True)
    across(pad, [(0, -15.8, 11.7), (20, -15.5, 11.2), (40, -14.0, 10.4), (56, -11.8, 9.9), (68, -9.2, 9.2)], 1.6, 0.8, sides=10, steps=4, blunt=True)
    strap = [(deg, z, on_cap(crown, deg, z) + 0.2) for deg, z in ((70, -2.6), (90, -2.6), (110, -2.6), (130, -2.6), (150, -2.7), (170, -2.8), (190, -2.8), (210, -2.7), (230, -2.6), (250, -2.6), (270, -2.6), (290, -2.6))]
    bent(soft, [place(*p) for p in strap], 1.1, 0.1, sides=4, steps=3)


def build_masks(body, eyes, dark):
    """`eyes` is their height in metres, `dark` what wire, lining and straps are made of."""
    head = world_bvh(body); front = brow(eyes, ABOVE_EYES); foam = material("pad", (0.5, 0.33, 0.13), 0.8)
    hard, soft, pad = Mesh(), Mesh(), Mesh(); catcher(Mask(head, front, ROOM), hard, soft, pad); put_on("CatcherMask", front, [(hard, material("mask", (0.05, 0.05, 0.1), 0.25)), (soft, dark), (pad, foam)])
    soft, pad = Mesh(), Mesh(); umpire(caps.Crown(head, brow(eyes, caps.ABOVE_EYES)), soft, pad); put_on("UmpireMask", front, [(soft, dark), (pad, foam)])
