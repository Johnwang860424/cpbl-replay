"""PROTOTYPE, throwaway: does a rough model of the real Taipei Dome look like it?  Not used by the site.

blender -b --python blender/prototype_dome.py -- <out_dir> [view ...]        views: home first upper tv fly1 fly2 (all without)

Metres, three.js axes in the numbers (x first base, y up, -z centre field), turned to Blender's at the end.
Where they come from: field, screens and height of the roof are published; decks, wall, roof edge and tubes were measured in two
photos by the Taipei City Government on Wikimedia Commons (Interior_of_Taipei_Dome_20231118_01/02.jpg): their cameras were solved
from bases, foul poles and wall (within 2 px of 3840), and points seen in both were intersected. Checked with the main screen, which
was not used: 30.6 x 17.5 m measured, 30.72 x 17.28 published. HIDDEN marks what no photo showed and is a guess.
"""
import bpy, math, sys, os, random, time
T0 = time.time()
import numpy as np
from mathutils import Matrix, Vector
OUT, *WANT = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; random.seed(4); rng = np.random.default_rng(4)
B = lambda p: (p[0], -p[2], p[1])
lin = lambda h: tuple((c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4) for c in (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)))


def mat(name, col, emit=0, rough=.8):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*lin(col), 1); b.inputs['Roughness'].default_value = rough
    if emit: b.inputs['Emission Color'].default_value = (*lin(col), 1); b.inputs['Emission Strength'].default_value = emit
    return m


def mesh(name, v, f, m):
    me = bpy.data.meshes.new(name); me.from_pydata([B(p) for p in v], [], f); me.update(); o = bpy.data.objects.new(name, me); S.collection.objects.link(o); me.materials.append(m); return o


CONC, LIP, FENCE = mat('concrete', '#8f8d88'), mat('lip', '#a5a196'), mat('fence', '#6a625f')
WHITE, WALL, DARK = mat('white', '#d8d4c8'), mat('wall', '#a9a69b'), mat('dark', '#1c1d20')
YEL, TUBE, ROOF, TUBE2 = mat('yellow', '#e09a10'), mat('tube', '#b4b3a4', rough=.5), mat('roof', '#0c0d0f'), mat('tube2', '#4a4a45')
TURF, TRACK, DIRT, CHALK = mat('turf', '#737c30'), mat('track', '#b5451f'), mat('dirt', '#b07a5e'), mat('chalk', '#f2f0ea')
GLOW, GREEN, BLUE, STEEL = mat('glow', '#fff6e4', 14), mat('green', '#5f8f2a'), mat('blue', '#2456a8'), mat('steel', '#7d7f7c')


# ------------------------------------------------------------------ plan curves: right half from behind home, mirrored
def curve(half, step=1.0, closed_front=True):
    """Points about `step` apart from the left end over home to the right end, with the way out."""
    half = np.array(half, float); full = np.vstack([half[:0:-1] * [-1, 1], half]) if closed_front else half
    p = [Vector((*q, 0)) for q in full]; pts = []
    for i in range(len(p) - 1):                                                     # centripetal enough: Catmull-Rom through the points
        a, b, c, d = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]; n = max(2, int((c - b).length / .5))
        for k in range(n): t = k / n; pts.append(.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    pts.append(p[-1]); q = np.array([v[:2] for v in pts]); s = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
    u = np.linspace(0, s[-1], int(s[-1] / step) + 1); q = np.c_[np.interp(u, s, q[:, 0]), np.interp(u, s, q[:, 1])]
    t = np.gradient(q, axis=0); t = np.array([np.convolve(np.pad(t[:, i], 4, 'edge'), np.ones(9) / 9, 'valid') for i in (0, 1)]).T; t /= np.hypot(*t.T)[:, None]
    return q, np.c_[t[:, 1] * -1, t[:, 0]] * -1, u                                    # left end -> home -> right end: outward is to the right-hand side


def out(cur, sign=1):
    q, n, u = cur; c = np.array([0, -45]); return (q, n if ((q - c) * n).sum() > 0 else -n, u)


FOUL = out(curve([(0, 17.8), (7, 16.7), (12.5, 14), (16.7, 11), (23.7, 4.1), (31.2, -6.8), (36.5, -15.2), (42, -24), (49, -34.6), (60.8, -48.5), (71.5, -60.5), (75.6, -67.5)]))
_e = np.clip((abs(FOUL[2] - FOUL[2][-1] / 2) - FOUL[2][-1] / 2 + 22) / 22, 0, 1)[:, None]; _n = FOUL[1] * (1 - _e) + np.c_[np.sign(FOUL[0][:, 0]), FOUL[0][:, 0] * 0 - .12] * _e; FOUL = (FOUL[0], _n / np.hypot(*_n.T)[:, None], FOUL[2])
MID = out(curve([(0, 36.5), (13, 34.3), (24, 30), (33.6, 23.9), (45, 12.5), (51.5, 0), (58, -12), (66.9, -28.8), (74.8, -48), (77.6, -60), (78.6, -70)]))
VIP = out(curve([(0, 43.5), (13.1, 41.9), (23.4, 37.5), (31, 32.7), (44, 24.5), (55.2, 14), (59.9, 4.7), (62.9, -1.4), (66, -8.2), (68.6, -15.4)]))
UPA = out(curve([(0, 52.5), (14, 51.5), (28, 48.2), (41.3, 39.5), (51, 29), (61.1, 13.5), (67.5, 3.4), (71.2, -2.3), (74.4, -8.2), (76, -13.5)]))
UPB = out(curve([(0, 63), (20, 60), (38, 53), (51.8, 44.3), (57.1, 36.2), (65.1, 24.8), (70.8, 15.8), (73.5, 9)]))
arc = lambda pts: out(curve([(x, z) for x, z in pts][::-1] + [(-x, z) for x, z in pts[1:]], closed_front=False))
polar = lambda a, r: (r * math.sin(math.radians(a)), -r * math.cos(math.radians(a)))
WOF = arc([(0, -121.92), polar(10, 120.6), polar(20, 116.3), polar(30, 111), polar(35, 108), polar(40, 105), polar(45, 102.11)])
MOF = arc([(0, -127.5), (15.4, -126), (30, -121.5), (45, -114.5), (57, -106.5), (66.4, -98.5)])
VOF = arc([(0, -135), (16.5, -133.5), (37, -125), (50, -117), (69, -101.8)])


def strip(name, cur, prof, m, lo=None, hi=None):
    q, n, u = cur; k = (u >= (lo if lo is not None else -1)) & (u <= (hi if hi is not None else 1e9)); q, n = q[k], n[k]; w = len(prof); v, f = [], []
    for a, b in zip(q, n): v += [(a[0] + b[0] * g, y, a[1] + b[1] * g) for g, y in prof]
    for i in range(len(q) - 1): f += [(i * w + j, i * w + j + 1, (i + 1) * w + j + 1, (i + 1) * w + j) for j in range(w - 1)]
    return mesh(name, v, f, m)


# seats and people: one mesh of boxes with a colour each
BV, BF, BC = [], [], []
def box(c, size, rot, col):
    """rot: way the front looks, in plan."""
    k = len(BV); fx, fz = rot; w, h, d = size
    for sx in (-.5, .5):
        for sy in (-.5, .5):
            for sz in (-.5, .5): BV.append(B((c[0] + fz * sx * w + fx * sz * d, c[1] + sy * h, c[2] - fx * sx * w + fz * sz * d)))
    for a in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)): BF.append([k + i for i in a]); BC.append(col)


SEATS = [lin('#dcdcd8')] * 74 + [lin('#8d8f92')] * 8 + [lin('#232427')] * 18
FANS = [lin(c) for c in ('#23252b', '#23252b', '#2f3340', '#dedede', '#cfcfd2', '#efc12c', '#efc12c', '#efc12c', '#b3222c', '#b3222c', '#5d6470', '#2b4a86')]
SKIN = lin('#b98a6c'); HAIR = lin('#17130f'); COUNT = {}
CLIP = lambda x, z: (abs(x) / 100) ** 2.6 + (abs(z + 16) / 128) ** 2.6 < 1


def deck(name, cur, g0, y0, rows, tread, rise, full=0., gap=None, thick=1.0, fascia=None, lo=None, hi=None, black=None, fs=LIP, trim=0.):
    """Steps, underside, front and seats. gap(u, row): no seats there. trim: metres each end gives up per row."""
    prof = [(g0 - .5, y0)]
    for r in range(rows): prof += [(g0 + r * tread + (tread if r else tread), y0 + r * rise), (g0 + (r + 1) * tread, y0 + (r + 1) * rise)]
    strip(name, cur, prof, CONC, lo, hi)
    if fascia: strip(name + 'Lip', cur, [(g0 - .5, y0 + .35), (g0 - .5, y0 - fascia)], fs, lo, hi); strip(name + 'Under', cur, [(g0 - .5, y0 - fascia), (g0 + 2.5, y0 - fascia), (g0 + rows * tread, y0 + rows * rise - thick - 1)], DARK, lo, hi)
    q, n, u = cur; c = 0; L0, L1 = (lo if lo is not None else 0), (hi if hi is not None else u[-1])
    for r in range(rows):
        off = g0 + r * tread + .45; p = q + n * off; s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        for d in np.arange(.3, s[-1], .52):
            uu = np.interp(d, s, u)
            if uu < L0 + r * trim or uu > L1 - r * trim or (abs(uu - u[-1] / 2) - 5.2) % 11.5 < 1.2 or gap and gap(uu, r): continue
            x, z = np.interp(d, s, p[:, 0]), np.interp(d, s, p[:, 1]); nn = np.array([np.interp(uu, u, n[:, 0]), np.interp(uu, u, n[:, 1])]); nn /= np.hypot(*nn); f = -nn
            if not CLIP(x, z): continue
            y = y0 + r * rise; c += 1; col = lin('#1b1c1f') if black and black(x) else random.choice(SEATS)
            if random.random() < full and not (black and black(x)):
                t = random.choice(FANS); box((x + f[0] * .02, y + .72, z + f[1] * .02), (.44, .62, .34), f, t); box((x + f[0] * .3, y + .42, z + f[1] * .3), (.38, .2, .45), f, lin('#2a2c33')); box((x, y + 1.16, z), (.2, .26, .22), f, random.choice((SKIN, HAIR)))
            else: box((x - f[0] * .18, y + .62, z - f[1] * .18), (.46, .5, .09), f, col); box((x + f[0] * .04, y + .42, z + f[1] * .04), (.46, .08, .42), f, col)
    COUNT[name] = c


FULL = float(os.environ.get('FULL', '.93')); ELSE = float(os.environ.get('ELSE', '0'))      # share of taken seats: lower deck of the infield, and the rest
mid = FOUL[2][-1] / 2; DUG, WELL = (18, 36), (11.5, 18)                              # along the wall from behind home
def lowgap(u, r): d = abs(u - mid); return DUG[0] < d < DUG[1] and r < 5 or WELL[0] < d < WELL[1] and r < 13
strip('FoulWall', FOUL, [(0, 0), (0, 1.25), (.35, 1.25), (.35, 0)], FENCE); strip('FoulCap', FOUL, [(-.03, 1.18), (-.03, 1.3), (.38, 1.3), (.38, 1.18)], WHITE)
deck('LowerInfield', FOUL, 1.2, 1.0, 29, .82, .2, FULL, lowgap)                       # back end HIDDEN under the deck above; height of the walk behind it measured by the pole
for s in (-1, 1):
    a, b = sorted((mid + s * DUG[0], mid + s * DUG[1])); strip('DugFloor', FOUL, [(.4, 1.02), (.4, .05), (2.6, .05), (2.6, 1.9)], DARK, a, b); strip('DugRoof', FOUL, [(2.4, 1.6), (2.4, 2.3), (5.6, 2.3), (5.6, 1.6)], WHITE, a, b)
    a, b = sorted((mid + s * WELL[0], mid + s * WELL[1])); strip('Well', FOUL, [(.4, 1.3), (.4, 1.06), (11.8, 1.06), (11.8, 3.6)], CONC, a, b)
    for e in (a, b): i = np.argmin(abs(FOUL[2] - e)); p, n = FOUL[0][i], FOUL[1][i]; g = lambda k, y: (p[0] + n[0] * k, y, p[1] + n[1] * k); mesh('WellSide', [g(1, 1), g(11.8, 1), g(11.8, 4.4), g(1, 1.9)], [(0, 1, 2, 3)], FENCE)
deck('MidInfield', MID, .5, 11.4, 17, .82, .42, ELSE, fascia=1.2, trim=.25)
deck('VipInfield', VIP, .5, 20.4, 5, .95, .42, ELSE, fascia=1.6, trim=.4)
deck('UpperA', UPA, .5, 27.0, 7, .85, .45, ELSE, fascia=1.3, trim=.4)
deck('UpperB', UPB, .5, 33.4, 13, .82, .52, ELSE, fascia=1.0, trim=.4)
strip('BackMid', MID, [(15, 18), (15, 21)], CONC); strip('BackVip', VIP, [(5.6, 22), (5.6, 27.5)], DARK); strip('BackA', UPA, [(7, 30), (7, 34)], DARK); strip('BackB', UPB, [(11.3, 40), (11.3, 45)], WALL)
# outfield: three decks between two pylons
strip('Fence', WOF, [(0, 0), (0, 3.4)], FENCE); strip('FenceCap', WOF, [(-.04, 3.35), (-.04, 3.52), (.4, 3.52), (.4, 3.3)], YEL)
eye = lambda x: abs(x) < 15.4
deck('LowerOutfield', WOF, .8, 3.3, 11, .82, .33, ELSE, black=eye)
strip('WalkOF', WOF, [(9.8, 6.9), (17, 6.9), (17, 10)], DARK)
deck('MidOutfield', MOF, .5, 9.6, 17, .8, .52, ELSE, fascia=1.1, black=eye, trim=.35)
strip('BackMidOF', MOF, [(14.3, 18.4), (17, 18.4), (17, 23)], DARK)
for i, k in enumerate(np.linspace(6, MOF[2][-1] - 6, 14)): j = np.argmin(abs(MOF[2] - k)); p = MOF[0][j] + MOF[1][j] * 14.6; mesh('Post', [(p[0] + a, y, p[1] + b) for y in (18, 23) for a, b in ((-.35, 0), (.35, 0))], [(0, 1, 3, 2)], GREEN)
strip('VipFloor', VOF, [(4, 22.8), (0, 22.8), (0, 23.9), (.3, 23.9), (.3, 23.4), (4, 23.4)], LIP); strip('VipGlass', VOF, [(3.2, 23.4), (3.2, 26)], mat('boxes', '#3a3630', .15)); strip('VipFascia', VOF, [(3.2, 26), (0, 26), (.5, 29), (3, 29)], WHITE); strip('Terrace', VOF, [(1.2, 29), (1.2, 30), (9, 30)], DARK)


def block(name, x0, x1, y0, y1, z0, z1, m):
    v = [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]; return mesh(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], m)


def quad(name, a, b, y0, y1, m): return mesh(name, [(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])], [(0, 1, 2, 3)], m)


SCREEN, CYAN = mat('screen', '#0b1a4a', .8), mat('picture', '#39c3d6', 1.1)
for s in (-1, 1):
    quad('SubScreen', (s * 73.0, -85.0), (s * 70.9, -96.3), 10.8, 17.55, SCREEN); quad('SubPicture', (s * 72.4, -87.2), (s * 71.1, -94.2), 13.2, 17.3, CYAN); quad('SubBack', (s * 73.5, -83.5), (s * 71.2, -97.5), 9.6, 18.2, DARK)
    mesh('Pylon', [(s * x, y, z) for y in (9, 26.9) for x, z in ((74.8, -83), (71.8, -99.5), (84, -101), (87, -83))], [(0, 1, 5, 4), (1, 2, 6, 5), (3, 0, 4, 7), (4, 5, 6, 7)], WHITE)
    mesh('PylonSide', [(s * x, y, z) for y in (9, 17.6) for x, z in ((76.4, -69), (76, -75), (74.8, -83.2))], [(0, 1, 4, 3), (1, 2, 5, 4)], WHITE); mesh('PylonDeck', [(s * x, 17.6, z) for x, z in ((76.4, -69), (74.8, -83.2), (88, -83), (88, -69))], [(0, 1, 2, 3)], CONC)
    for x, z in ((76.3, -76.5), (74.6, -88), (71, -101)): block('Column', *sorted((s * x, s * (x + 1.2))), 6.4, 9.6, z - .6, z + .6, BLUE)
    mesh('Concourse', [(s * x, 6.4, z) for x, z in ((66, -106), (73, -78), (77, -60), (92, -60), (92, -106))], [(0, 1, 2, 3, 4)], DARK)
    mesh('SideWall', [(s * 72.2, 0, -72.2), (s * 75.6, 0, -67.5), (s * 75.6, 3.5, -67.5), (s * 72.2, 3.5, -72.2)], [(0, 1, 2, 3)], FENCE)
for i in range(4): block('LiftPost', *((-69.9, -69.6) if i % 2 else (-67.2, -66.9)), 9, 31, *((-102.6, -102.3) if i > 1 else (-99.9, -99.6)), STEEL)
for y in np.arange(9, 31.5, 2.4): block('LiftFrame', -69.9, -66.9, y, y + .2, -102.6, -99.6, STEEL)
tilt = .06; quad_ = lambda n, w, y0, y1, dz, m, x=0: mesh(n, [(x - w / 2, y0, -138.7 - (y0 - 34.3) * tilt + dz), (x + w / 2, y0, -138.7 - (y0 - 34.3) * tilt + dz), (x + w / 2, y1, -138.7 - (y1 - 34.3) * tilt + dz), (x - w / 2, y1, -138.7 - (y1 - 34.3) * tilt + dz)], [(0, 1, 2, 3)], m)
quad_('Screen', 30.72, 34.3, 51.58, 0, SCREEN); quad_('Picture', 18.6, 40.2, 51.3, .05, CYAN); quad_('ScreenBack', 31.6, 30, 52, -.3, DARK)
for y in (38.8, 37.3, 35.8): quad_('Line', 29, y, y + .9, .05, mat('row', '#3650b8', 1))


# ------------------------------------------------------------------ wall and roof
def ring(a, b, n, k=360): t = np.linspace(0, 2 * np.pi, k, endpoint=False); s, c = np.sin(t), np.cos(t); return np.c_[np.sign(s) * a * np.abs(s) ** (2 / n), -16 - np.sign(c) * b * np.abs(c) ** (2 / n)]    # from centre field to the right
RIM = (81.5, 115, 2.3); HOME = 1.5      # the last is how square the oval is: less behind home
roofy = lambda x, z: 74.5 - 13.2 * ((z + 16) / 115) ** 2 - 35 * (x / 82) ** 2 - 1.2
inside = lambda x, z, k=1.: (lambda e: (abs(x) / (RIM[0] * k)) ** e + (abs(z + 16) / (RIM[1] * k)) ** e <= 1)(RIM[2] if z < -16 else HOME)
top, base = ring(*RIM), ring(86, 128, 3); _h = ring(81.5, 115, HOME); top = np.where(top[:, 1:] > -16, _h, top); K = len(top); v, f, v2, f2 = [], [], [], []
LEV = 7
for i in range(K):
    yt = roofy(*top[i]) - .3; yb = 23 + 6 * max(0, min(1, (-base[i][1] - 96) / 12)); p, q = np.array(base[i]), np.array(top[i])
    for j in range(LEV): t = j / (LEV - 1); w = max(0, (t - .42) / .58) ** 1.7; v.append((*(lambda r: (r[0], yb + (yt - yb) * t, r[1]))(p + (q - p) * w),))
for i in range(K):
    if base[i][1] < -13.5 and base[(i + 1) % K][1] < -13.5: f += [(i * LEV + j, ((i + 1) % K) * LEV + j, ((i + 1) % K) * LEV + j + 1, i * LEV + j + 1) for j in range(LEV - 1)]
o = mesh('GreyWall', v, f, WALL); side = [i for i in range(K) if -88 < base[i][1] < -13]
for i in side:
    a, b = base[i], base[(i + 1) % K]
    if abs(a[1] - b[1]) < 5: quad('SideBack', a, b, 21.6, 23, WHITE); quad('SideBack2', a * [1.012, 1], b * [1.012, 1], 16, 21.6, CONC)
    if i % 6 == 0: block('SidePost', *sorted((a[0], a[0] - np.sign(a[0]) * .9)), 17, 21.7, a[1] - .5, a[1] + .5, STEEL)
for i in range(K):                                                                    # behind home: steelwork between the last deck and the roof, HIDDEN
    p = top[i]; e = 1.17; v2 += [(p[0] * e, 18, -16 + (p[1] + 16) * e), (p[0] * e, roofy(*p) + 1, -16 + (p[1] + 16) * e)]
    if p[1] > -15: f2.append((2 * i, 2 * ((i + 1) % K), 2 * ((i + 1) % K) + 1, 2 * i + 1))
mesh('HomeShell', v2, f2, mat('shell', '#3b3c3d'))
seam = mat('seam', '#4d4b46')
TV, TF = [], []
def tube(a, b, r, n=6):
    a, b = Vector(a), Vector(b); q = (b - a).to_track_quat('Z', 'Y'); k = len(TV)
    for p in (a, b): TV.extend((p + q @ Vector((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), 0)))[:] for i in range(n))
    TF.extend((k + i, k + (i + 1) % n, k + n + (i + 1) % n, k + n + i) for i in range(n))
def tubes(name, m): global TV, TF; mesh(name, TV, TF, m); TV, TF = [], []


for i in range(0, K, 5):
    if base[i][1] < -20:
        for j in range(LEV - 1): tube(v[i * LEV + j], v[i * LEV + j + 1], .07, 4)
tubes('Seams', seam)
node = lambda i, j: (4.3 * (i + j), -95.7 + 3.4 * (i - j)); P = lambda n, up=0: (n[0], roofy(*n) + up, n[1]); N = 60; DEEP = 3.2
for i in range(-N, N):
    for j in range(-N, N):
        a = node(i, j)
        if not inside(*a, 1.03): continue
        for b in (node(i + 1, j), node(i, j + 1)):
            if inside(*b, 1.03): tube(P(a), P(b), .24)
for i in range(K): a, b = top[i], top[(i + 1) % K]; tube((a[0], roofy(*a) - .3, a[1]), (b[0], roofy(*b) - .3, b[1]), .55); tube((a[0] * 1.03, roofy(*a) + DEEP, a[1] * 1.03), (b[0] * 1.03, roofy(*b) + DEEP, b[1] * 1.03), .3)
for i in range(0, K, 4):
    p, q = top[i], top[(i + 4) % K]; e = 1.17; w = lambda p, y: (p[0] * e, y, -16 + (p[1] + 16) * e)
    if p[1] > -14: tube((p[0], roofy(*p), p[1]), w(p, roofy(*p) - 9), .3); tube((p[0], roofy(*p), p[1]), w(q, roofy(*q) - 2), .22); tube(w(p, 30), w(p, roofy(*p)), .35)
tubes('Roof tubes', TUBE)
for i in range(-N, N):
    for j in range(-N, N):
        a = node(i, j)
        if not inside(*a, 1.03): continue
        for b in (node(i + 1, j), node(i, j + 1)):
            if inside(*b, 1.03): tube(P(a, DEEP), P(b, DEEP), .16, 4)
        tube(P(a), P(a, DEEP), .1, 4); b = node(i + 1, j)
        if inside(*b, 1.03): tube(P(a), P(b, DEEP), .09, 4)
tubes('Roof tubes behind', TUBE2)
g = [(x, z) for x in np.linspace(-1.2, 1.2, 60) for z in np.linspace(-1.2, 1.2, 60)]; mesh('RoofSkin', [(x * 82, roofy(x * 82, -16 + z * 115) + DEEP + 1, -16 + z * 115) for x, z in g], [(i * 60 + j, i * 60 + j + 1, i * 60 + 61 + j, i * 60 + 60 + j) for i in range(59) for j in range(59)], ROOF)
# lights along the edge of the roof
def lamp(p, aim, power, size):
    li = bpy.data.lights.new('l', 'AREA'); li.energy = power; li.shape = 'RECTANGLE'; li.size, li.size_y = size; li.color = (1, .97, .92); o = bpy.data.objects.new('l', li); S.collection.objects.link(o); d = Vector(B(aim)) - Vector(B(p)); o.matrix_world = Matrix.Translation(B(p)) @ d.to_track_quat('-Z', 'Y').to_matrix().to_4x4()
s = np.r_[0, np.cumsum(np.hypot(*np.diff(np.vstack([top, top[:1]]), axis=0).T))]
for k in range(44):
    d = (k + .5) / 44 * s[-1]; x, z = np.interp(d, s, np.r_[top[:, 0], top[0, 0]]), np.interp(d, s, np.r_[top[:, 1], top[0, 1]]); y = roofy(x, z) + 1.6; m = Vector((-x, 0, -16 - z)).normalized(); t = Vector((-m.z, 0, m.x)); c = Vector((x, y, z)) + m * .7
    if k % 7 == 6: continue
    for a in range(-2, 3):
        for b in (0, .85): q = c + t * a * .95; e = t * .36; h = Vector((0, .3, 0)); mesh('Glow', [(q - e + Vector((0, b, 0)) - h)[:], (q + e + Vector((0, b, 0)) - h)[:], (q + e + Vector((0, b, 0)) + h)[:], (q - e + Vector((0, b, 0)) + h)[:]], [(0, 1, 2, 3)], GLOW)
    lamp(tuple(c + m * 1.2), (x * -.15, 0, -45 + (z + 16) * -.15), 9000, (5, 1.6)); lamp(tuple(c + m * 1.4), (-x * .9, 16, -16 - (z + 16) * .9), 2600, (5, 1.4))

# ------------------------------------------------------------------ ground
def flat(name, pts, y, m): return mesh(name, [(x, y, z) for x, z in pts], [tuple(range(len(pts)))], m)
flat('Ground', [(-100, -145), (100, -145), (100, 60), (-100, 60)], -.02, TRACK)
edge = curve([(0, 10.9), (6.6, 10.2), (10.3, 8.2), (13.2, 6.4), (16.7, 2.7), (20.6, -3.6), (25.4, -11), (32, -21.5), (41.7, -37), (52, -51), (63, -62.5)])[0]; band = WOF[0] - WOF[1] * 5; band = band[(band[:, 0] ** 2 + band[:, 1] ** 2) > 0]; band = band if band[0][0] > 0 else band[::-1]
flat('Turf', [*edge.tolist(), *band[3:-3].tolist()], .0, TURF)
circle = lambda x, z, r, a=0, b=2 * math.pi, n=64: [(x + r * math.cos(a + (b - a) * i / n), z + r * math.sin(a + (b - a) * i / n)) for i in range(n + 1)]
flat('HomeDirt', circle(0, 0, 4.1), .012, DIRT); flat('Mound', circle(0, -17.98, 2.74), .012, DIRT)
B0 = 27.432 / math.sqrt(2); first = [(15.6, -21.9), (17.9, -23.9), (22.3, -19.8), (18, -15.6), (16.2, -17.0)]; flat('Dirt1', first, .012, DIRT); flat('Dirt3', [(-x, z) for x, z in first], .012, DIRT); flat('Dirt2', [(-4.1, -37.6), (0, -41.8), (4.1, -37.6), (2.4, -35.8), (-2.4, -35.8)], .012, DIRT)
def line(a, b, w=.1): a, b = np.array(a, float), np.array(b, float); t = (b - a) / np.hypot(*(b - a)); n = np.array([-t[1], t[0]]) * w / 2; flat('Chalk', [a - n, b - n, b + n, a + n], .02, CHALK)
for s_ in (-1, 1):
    line((s_ * 1.1, -1.1), (s_ * 72.2, -72.2)); c = [(s_ * x, z) for x, z in ((25.4, -14.5), (23.1, -16.4), (18.8, -12.2), (21, -10.1))]; [line(a, b) for a, b in zip(c, c[1:])]
    x0, x1 = s_ * .37, s_ * 1.59; [line(a, b) for a, b in (((x0, .7), (x1, .7)), ((x0, -1.13), (x1, -1.13)), ((x0, .7), (x0, -1.13)), ((x1, .7), (x1, -1.13)))]
    block('Bag', *sorted((s_ * (B0 - .2), s_ * (B0 + .2))), 0, .08, -B0 - .2, -B0 + .2, CHALK)
block('Bag2', -.2, .2, 0, .08, -2 * B0 - .2, -2 * B0 + .2, CHALK); block('Rubber', -.3, .3, .1, .15, -18.5, -18.35, CHALK)
A = [p for p in circle(0, -18.44, 28.96, math.pi, 2 * math.pi, 90) if abs(p[0]) < -p[1]]; [line(a, b) for a, b in zip(A, A[1:])]
for s_ in (-1, 1): tube((s_ * 72.2, 0, -72.2), (s_ * 72.3, 20.5, -72.4), .16, 10)
tubes('Poles', YEL)

me = bpy.data.meshes.new('Seats'); me.from_pydata(BV, [], BF); a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); a.data.foreach_set('color', np.repeat(np.c_[np.array(BC), np.ones(len(BC))], 4, axis=0).astype(np.float32).ravel()); o = bpy.data.objects.new('Seats', me); S.collection.objects.link(o)
sm = mat('seats', '#ffffff', rough=.55); nt = sm.node_tree; vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'; nt.links.new(vc.outputs[0], nt.nodes['Principled BSDF'].inputs['Base Color']); me.materials.append(sm)
print('BUILT', round(time.time() - T0)); print('SEATS', COUNT, sum(COUNT.values()), 'faces', sum(len(m.polygons) for m in bpy.data.meshes), 'without seats', sum(len(m.polygons) for m in bpy.data.meshes if m.name != 'Seats'))

# ------------------------------------------------------------------ pictures
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .0
S.render.engine = 'CYCLES'; pref = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA'):
    try:
        pref.compute_device_type = kind; pref.get_devices()
        if any(d.type == kind for d in pref.devices):
            for d in pref.devices: d.use = d.type == kind
            S.cycles.device = 'GPU'; break
    except TypeError: pass
S.cycles.samples = int(os.environ.get('SAMPLES', '64')); S.render.resolution_percentage = int(os.environ.get('SIZE', '100')); S.cycles.use_denoising = True; S.cycles.max_bounces = 4; S.view_settings.view_transform = 'Standard'; S.view_settings.exposure = float(os.environ.get('EXPO', '0'))
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); S.collection.objects.link(co); S.camera = co; cam.clip_end = 600
FISH = {'home': [-0.7, 12.64, 36.23], 'first': [33.61, 12.53, 23.75]}
LOOK = {'upper': ((-34, 34, 28), (8, 14, -60), 70), 'tv': ((7.6, 5.4, -64), (-.15, 1.12, -4), 7), 'day': ((0, 26, 60), (0, 14, -90), 60), 'fly1': ((-1, 10.5, -5), (-45, 17, -95), 34), 'fly2': ((-1, 10.5, -5), (4, 26, -120), 44), 'field': ((13, 1.9, -45), (-30, 8, -100), 50)}
CAMS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../docs/prototype-dome/cams.npz'); rots = np.load(CAMS) if os.path.exists(CAMS) else None
for name in WANT or [*FISH, *LOOK]:
    if name in FISH:
        cam.type = 'PANO'; own = cam if hasattr(cam, 'panorama_type') else cam.cycles; own.panorama_type = 'FISHEYE_EQUISOLID'; own.fisheye_lens = 15.513; own.fisheye_fov = math.pi; cam.sensor_width = 36; cam.sensor_height = 24; S.render.resolution_x, S.render.resolution_y = 1920, 1280
        R = np.array(rots[name]); M = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]]) @ R.T; m = Matrix(M.tolist()).to_4x4(); m.translation = B(FISH[name]); co.matrix_world = m
    else:
        p, t, fov = LOOK[name]; cam.type = 'PERSP'; cam.sensor_fit = 'VERTICAL'; cam.angle = math.radians(fov); S.render.resolution_x, S.render.resolution_y = 1920, 1080; co.matrix_world = Matrix.Translation(B(p)) @ (Vector(B(t)) - Vector(B(p))).to_track_quat('-Z', 'Y').to_matrix().to_4x4()
    S.render.image_settings.file_format = 'JPEG'; S.render.filepath = os.path.join(OUT, name + '.jpg'); bpy.ops.render.render(write_still=True); print('RENDERED', name, round(time.time() - T0))
