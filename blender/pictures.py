"""Drawing the pictures worn on gear, how light a surface is and its fine relief, as arrays in centimetres; and materials that wear pictures, gear or skin. `ramp` and `bump` take any unit."""
import bpy
import numpy as np
from rig import material


def ramp(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bump(x, width):
    return np.exp(-(x / width) ** 2)


def blur(a, r):
    k = np.exp(-(np.arange(-int(3 * r), int(3 * r) + 1) / r) ** 2 / 2); k /= k.sum(); n = len(k) // 2
    one = lambda m: np.apply_along_axis(lambda x: np.convolve(np.pad(x, n, "edge"), k, "valid"), 0, m)
    return one(one(a).T).T


def noise(seed, r, shape):
    x = blur(np.random.default_rng(seed).standard_normal(shape), r); return x / x.std()


def stitches(e, along, depth, long=0.42):
    """A row of thread `depth` inside an edge: 1 on a stitch. `e` is the distance to the edge, `along` runs beside it, both in cm."""
    return bump(e - depth, 0.075) * ramp(0.42, 0.32, np.abs(((along / long) % 1) - 0.5))


def leaning(relief, px):
    """The normal map of a relief whose pixels are `px` cm wide."""
    gy, gx = np.gradient(relief, px); n = np.stack([-gx, -gy, np.ones_like(gx)], -1)
    return n / np.linalg.norm(n, axis=-1)[..., None] / 2 + 0.5


def picture(name, rgb, data):
    h, w, _ = rgb.shape; im = bpy.data.images.new(name, w, h); im.colorspace_settings.name = "Non-Color" if data else "sRGB"
    im.pixels.foreach_set(np.concatenate([np.clip(rgb, 0, 1), np.ones((h, w, 1))], -1).astype(np.float32).ravel()); im.pack(); return im


def pictured(name, color, normal, rough):
    """A material that wears two pictures: its colour, and which way its surface leans."""
    return wearing(name, picture(name + "_color", color, False), picture(name + "_normal", normal, True), rough)


def wearing(name, color, normal, rough):
    """The same, from images Blender already has."""
    m = material(name, (1, 1, 1), rough); nt = m.node_tree; shader = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = color; nt.links.new(tex.outputs[0], shader.inputs["Base Color"])
    tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = normal; nm = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(tex.outputs[0], nm.inputs["Color"]); nt.links.new(nm.outputs[0], shader.inputs["Normal"])
    return m
