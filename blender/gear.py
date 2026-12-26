"""Everything worn by role: caps, batting helmet, masks, gloves. The catcher's guards are in guards.py. See GLOSSARY.md for the names."""
from caps import build_caps
from helmets import build_helmet
from gloves import build_glove, catcher, first_base, infield, outfield, pitcher
from masks import build_masks
from rig import material

M_DARK = material("dark", (0.03, 0.03, 0.03), 0.5)


def headgear(body, lashes):
    """Caps, batting helmet and masks. Returns the height of the eyes."""
    eyes = sum((lashes.matrix_world @ v.co).z for v in lashes.data.vertices) / len(lashes.data.vertices)
    build_caps(body, eyes); build_helmet(body, eyes, M_DARK); build_masks(body, eyes, M_DARK)
    return eyes


def gloves():
    for name, pattern in (("PitcherGlove", pitcher()), ("InfieldGlove", infield()), ("OutfieldGlove", outfield()), ("FirstBaseMitt", first_base()), ("CatcherMitt", catcher())):
        build_glove(name, pattern)
