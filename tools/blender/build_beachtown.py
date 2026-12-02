"""The beach town of RemixRace: low houses on the sand on the right of the road, between the city and the
end lot (LocationProps.js, rows beachBeachA..C). Same conventions as build_downtown.py: each house is
modelled round its own origin on the ground, the front to the road at x = -D/2, the length along z;
single-material meshes per house:
    <T>_Paint      walls, trims, porches, roofs, rails: vertex colours (RGB colour, A = baked AO)
    <T>_Win        window panes with a random number per pane in the vertex colour (R, G): the game's
                   house window shader lights some of them, breathing on the kick
    <T>_GlowShop   lit door / shop windows (the game: window channel)
    <T>_GlowSign   the shop / hotel name (the game: accent channel, on the kick)
    <T>_GlowSign2  porch lamps, the hotel's vertical sign (the game: second channel, on the hats)
Types:  BeachA  a two-storey clapboard cottage (mint) with a porch and a balcony on its roof, gable roof
        BeachB  three-storey deco apartments (pink): rounded corner, speed-line bands, balconies, a
                vertical "ОТЕЛЬ" sign on the corner
        BeachC  a surf shop: false front with "СЁРФ", big lit windows, striped awning, boards outside

Headless:
    blender -b --factory-startup -P tools/blender/build_beachtown.py -- <glb_out_dir> [<preview_png_prefix>]
"""
import math
import os
import random
import sys

HERE = os.path.dirname(globals().get("__file__") or "C:/Vibecoding/PaytaRemix/tools/blender/x.py")
ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
if ARGS:
    OUT_DIR = ARGS[0]
PREVIEW = ARGS[1] if len(ARGS) > 1 else None
exec(open(os.path.join(HERE, "rr_common.py"), encoding="utf-8").read())

for o in list(bpy.data.objects):
    if o.type in ("MESH", "FONT"):
        bpy.data.objects.remove(o, do_unlink=True)
coll = fresh_collection("BeachTown")
MATS = {
    "Paint": mat("Beach_Paint", 0xFFFFFF, metal=0.0, rough=0.8),
    "Win": mat("Beach_Win", 0xFFFFFF, rough=0.3),
    "GlowShop": mat("Glow_BeachShop", 0xFFE2B8, emit=True),
    "GlowSign": mat("Glow_BeachSign", 0xFF4FA3, emit=True),
    "GlowSign2": mat("Glow_BeachSign2", 0xFFE6F0, emit=True),
}
P = "Paint"
WHITE, DARK, WOOD = 0xF6F1E8, 0x2C2D35, 0x9A7652
rnd = random.Random(23)


def quad_x(k, cat, col, x, y0, y1, z0, z1):
    k.p(cat, col).quad([(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y1, z0)])


def quad_z(k, cat, col, z, y0, y1, x0, x1):
    k.p(cat, col).quad([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)])


def win_col():
    return (rnd.randrange(16) * 17) << 16 | (rnd.randrange(16) * 17) << 8 | 0x40


def window(k, fx, y0, z, w=1.2, h=1.5, trim=WHITE, shutters=None):
    quad_x(k, P, trim, fx - 0.012, y0 - 0.12, y0 + h + 0.12, z - w / 2 - 0.12, z + w / 2 + 0.12)
    quad_x(k, "Win", win_col(), fx - 0.02, y0, y0 + h, z - w / 2, z + w / 2)
    k.box(P, trim, (0.24, 0.1, w + 0.3), (fx - 0.1, y0 - 0.08, z))
    if shutters:
        for s in (-1, 1):
            quad_x(k, P, shutters, fx - 0.016, y0, y0 + h, z + s * (w / 2 + 0.12), z + s * (w / 2 + 0.62))


def sign_text(k, cat, text, size, x, y, z, face="x", half=0.08):
    me = text_mesh(text, size=size, extrude=0.0, res=3)
    if face == "x":
        k.mesh(cat, 0xFFFFFF, me, Matrix.Translation((x - 0.06, y, z)) @ Euler((0, -math.pi / 2, 0)).to_matrix().to_4x4())
    else:
        for s, rot in ((1, 0.0), (-1, math.pi)):
            k.mesh(cat, 0xFFFFFF, me, Matrix.Translation((x, y, z + s * (half + 0.012))) @ Euler((0, rot, 0)).to_matrix().to_4x4())


def rail(k, col, x, y, z0, z1, posts=1.2):
    """a porch / balcony rail along z at x: top rail, bottom rail, posts"""
    k.box(P, col, (0.1, 0.08, z1 - z0), (x, y + 0.95, (z0 + z1) / 2))
    k.box(P, col, (0.08, 0.06, z1 - z0), (x, y + 0.25, (z0 + z1) / 2))
    n = max(1, int((z1 - z0) / posts))
    for i in range(n + 1):
        k.box(P, col, (0.08, 0.95, 0.08), (x, y + 0.5, z0 + (z1 - z0) * i / n))


# ---------------------------------------------------------------- BeachA: clapboard cottage with a porch
def beach_a():
    k = Kit("BeachA", MATS, coll)
    L, D = 16.0, 10.0
    FX = -D / 2
    H = 6.4
    wall, roof, shut = 0x9ED8C8, 0xE07A6A, 0x3E7A8E
    k.box(P, wall, (D, H, L), (0, H / 2, 0))
    for i in range(1, 16):  # clapboard lines on the street front
        quad_x(k, P, 0x84BCAD, FX - 0.006, i * 0.4, i * 0.4 + 0.05, -L / 2, L / 2)
    k.box(P, WHITE, (D + 0.2, 0.25, L + 0.2), (0, 0.12, 0))  # plinth
    for z in (-L / 2, L / 2):  # corner boards
        k.box(P, WHITE, (D + 0.08, H, 0.2), (0, H / 2, z))
    # gable roof, ridge along z, overhanging
    k.prism(P, roof, [(-D / 2 - 0.8, H), (D / 2 + 0.8, H), (0.0, H + 3.0)], "z", -L / 2 - 0.6, L / 2 + 0.6)
    k.prism(P, WHITE, [(-D / 2 - 0.85, H - 0.05), (D / 2 + 0.85, H - 0.05), (0.0, H + 3.05), (0.0, H + 2.85), (D / 2 + 0.55, H + 0.1), (-D / 2 - 0.55, H + 0.1)], "z", L / 2 + 0.6, L / 2 + 0.7)
    k.box(P, 0xB8B0A8, (0.8, 1.6, 0.8), (2.0, H + 2.4, -4.0))  # chimney
    # upper floor: five windows with shutters; ground floor: two windows and the door
    for z in (-6.0, -3.0, 0.0, 3.0, 6.0):
        window(k, FX, 3.9, z, shutters=shut)
    for z in (-5.0, 4.5):
        window(k, FX, 0.9, z, w=1.6, shutters=shut)
    quad_x(k, "GlowShop", 0xFFFFFF, FX - 0.02, 0.3, 2.5, -1.0, 0.1)  # door, lit from inside
    k.box(P, WHITE, (0.14, 2.35, 0.12), (FX - 0.05, 1.35, -1.08))
    k.box(P, WHITE, (0.14, 2.35, 0.12), (FX - 0.05, 1.35, 0.18))
    k.box(P, WHITE, (0.14, 0.14, 1.4), (FX - 0.05, 2.55, -0.45))
    # porch: deck, posts, a lean-to roof that is the balcony above, rails, steps, lamps
    PX = FX - 2.2
    k.box(P, WOOD, (2.3, 0.3, L - 1.0), (FX - 1.1, 0.45, 0))
    for z in (-7.0, -3.5, 0.0, 3.5, 7.0):
        k.box(P, WHITE, (0.18, 3.0, 0.18), (PX + 0.15, 2.1, z))
    k.box(P, WHITE, (2.6, 0.22, L - 0.6), (FX - 1.2, 3.55, 0))  # porch roof / balcony floor
    rail(k, WHITE, PX + 0.15, 0.6, -7.0, -1.6)
    rail(k, WHITE, PX + 0.15, 0.6, 1.0, 7.0)
    rail(k, WHITE, PX + 0.15, 3.66, -7.0, 7.0)  # balcony on the porch roof
    for i in range(3):
        k.box(P, WOOD, (0.4, 0.15, 2.0), (PX - 0.2 - i * 0.4, 0.45 - i * 0.15, -0.3))
    for z in (-1.6, 1.0):
        k.box(P, DARK, (0.12, 0.3, 0.12), (FX - 0.08, 2.7, z))
        k.ball("GlowSign2", 0xFFFFFF, 0.12, (FX - 0.2, 2.6, z), segs=6, rings=4)
    # a bench and a surfboard on the porch
    k.box(P, WOOD, (0.6, 0.45, 2.0), (FX - 0.5, 0.8, 4.5))
    k.ball(P, 0xFF6FAE, 0.28, (FX - 0.3, 1.9, -5.8), scale=(0.25, 4.2, 1.0), rot=(0, 0, 0.12), segs=8, rings=6)
    return k.build(ao=True, ao_distance=1.0, samples=16, ground=True, order=["Paint", "Win", "GlowShop", "GlowSign", "GlowSign2"])


# ---------------------------------------------------------------- BeachB: deco apartments with a round corner
def beach_b():
    k = Kit("BeachB", MATS, coll)
    L, D = 20.0, 12.0
    FX = -D / 2
    H = 9.9
    wall, band, teal = 0xF2BCCB, 0xFFF6F0, 0x5EC8C0
    k.box(P, wall, (D, H, L - 3.0), (0, H / 2, -1.5))
    k.cyl(P, wall, 3.0, H, (FX + 3.0, H / 2, L / 2 - 3.0), segs=20)  # the round corner towards us
    k.box(P, wall, (D - 3.0, H, 3.0), (1.5, H / 2, L / 2 - 1.5))
    for y in (3.3, 6.6):  # floor bands
        k.box(P, band, (D + 0.16, 0.3, L - 2.9), (0, y, -1.5))
        k.cyl(P, band, 3.08, 0.3, (FX + 3.0, y, L / 2 - 3.0), segs=20)
    for i in range(3):  # speed lines
        y = 8.4 + i * 0.32
        k.box(P, teal, (D + 0.12, 0.12, L - 2.9), (0, y, -1.5))
        k.cyl(P, teal, 3.06, 0.12, (FX + 3.0, y, L / 2 - 3.0), segs=20)
    k.box(P, band, (D + 0.3, 0.5, L - 2.6), (0, H + 0.25, -1.5))  # parapet
    k.cyl(P, band, 3.15, 0.5, (FX + 3.0, H + 0.25, L / 2 - 3.0), segs=20)
    k.box(P, 0xE0A8B8, (D + 0.2, 0.3, L - 2.8), (0, 0.15, -1.5))  # plinth
    for f in range(3):
        y0 = 0.9 + f * 3.3
        for z in (-9.0, -6.0, -3.0, 0.0, 3.0):
            window(k, FX, y0, z, w=1.5, h=1.6, trim=band)
        for a in (0.35, 0.95, 1.55):  # round windows on the corner
            x = FX + 3.0 - 3.02 * math.cos(a)
            zz = L / 2 - 3.0 + 3.02 * math.sin(a)
            tx, tz = 0.45 * math.sin(a), 0.45 * math.cos(a)  # along the curved wall
            k.p("Win", win_col()).quad([(x - tx, y0, zz - tz), (x + tx, y0, zz + tz), (x + tx, y0 + 1.5, zz + tz), (x - tx, y0 + 1.5, zz - tz)])
        if f > 0:  # curved-front balconies
            for z in (-7.5, -1.5):
                k.box(P, band, (1.2, 0.18, 2.6), (FX - 0.6, y0 - 0.7, z))
                k.box(P, teal, (0.06, 0.9, 2.6), (FX - 1.18, y0 - 0.2, z))
    quad_x(k, "GlowShop", 0xFFFFFF, FX - 0.02, 0.3, 2.6, 4.5, 6.0)  # lobby door
    k.box(P, teal, (1.2, 0.2, 2.4), (FX - 0.6, 2.9, 5.25))  # door canopy
    # the hotel's vertical sign on the corner
    k.box(P, 0x3A2A3A, (1.5, 6.0, 0.25), (FX + 3.0 - 3.6, 6.5, L / 2 - 3.0), r=0.04)
    for i, ch_ in enumerate("ОТЕЛЬ"):
        sign_text(k, "GlowSign2", ch_, 0.8, FX + 3.0 - 3.6, 8.8 - i * 0.95, L / 2 - 3.0, face="z", half=0.125)
    k.box(P, DARK, (1.0, 0.08, 0.08), (FX + 3.0 - 3.0, 9.0, L / 2 - 3.0))
    k.box(P, 0xB8B4AC, (1.6, 0.9, 1.2), (2.0, H + 0.95, -5.0))  # AC on the roof
    return k.build(ao=True, ao_distance=1.0, samples=16, ground=True, order=["Paint", "Win", "GlowShop", "GlowSign", "GlowSign2"])


# ---------------------------------------------------------------- BeachC: surf shop with a false front
def beach_c():
    k = Kit("BeachC", MATS, coll)
    L, D = 14.0, 9.0
    FX = -D / 2
    wall, trim = 0xF2D27A, 0xFF6FAE
    k.box(P, wall, (D, 4.2, L), (0, 2.1, 0))
    k.prism(P, 0x5A8FA8, [(-D / 2, 4.2), (D / 2 + 0.4, 4.2), (D / 2 + 0.4, 4.6), (-D / 2, 5.6)], "z", -L / 2 - 0.3, L / 2 + 0.3)  # shed roof
    # false front with a stepped top, the name on it
    k.prism(P, wall, [(-L / 2, 0.0), (L / 2, 0.0), (L / 2, 5.4), (L / 2 - 2.0, 5.4), (L / 2 - 2.0, 6.4), (-L / 2 + 2.0, 6.4), (-L / 2 + 2.0, 5.4), (-L / 2, 5.4)], "x", FX - 0.3, FX)
    k.box(P, trim, (0.36, 0.25, L + 0.1), (FX - 0.15, 5.45, 0))
    k.box(P, DARK, (0.12, 1.0, 8.2), (FX - 0.36, 5.0, 0))
    sign_text(k, "GlowSign", "СЁРФ", 0.85, FX - 0.42, 5.0, 0.0)
    for z0, z1 in ((-6.2, -1.4), (1.4, 6.2)):  # big shop windows, lit
        quad_x(k, "GlowShop", 0xFFFFFF, FX - 0.32, 0.6, 3.2, z0, z1)
        k.box(P, WHITE, (0.14, 0.14, z1 - z0 + 0.2), (FX - 0.36, 0.55, (z0 + z1) / 2))
        k.box(P, WHITE, (0.14, 0.14, z1 - z0 + 0.2), (FX - 0.36, 3.25, (z0 + z1) / 2))
    quad_x(k, "GlowShop", 0xFFFFFF, FX - 0.32, 0.3, 2.7, -0.8, 0.8)  # door
    for i in range(14):  # striped awning
        za, zb = -7.0 + i, -6.0 + i
        k.prism(P, trim if i % 2 else WHITE, [(FX - 0.3, 3.9), (FX - 2.0, 3.3), (FX - 2.0, 3.05), (FX - 0.3, 3.6)], "z", za, zb)
    k.box(P, WOOD, (3.0, 0.25, L), (FX - 1.8, 0.2, 0))  # deck
    for i, c in enumerate((0xFF6FAE, 0x6CC7C0, 0xFFD27A, 0xF3F0EA, 0xE0507E, 0x5A8FA8)):  # boards leaning on the front
        z = -6.8 + i * 0.55 if i < 3 else 5.2 + (i - 3) * 0.55
        k.ball(P, c, 0.28, (FX - 0.75, 1.45, z), scale=(0.22, 4.6, 1.0), rot=(0, 0, 0.18), segs=8, rings=6)
    for z in (-2.2, 2.2):
        k.ball("GlowSign2", 0xFFFFFF, 0.13, (FX - 0.55, 3.6, z), segs=6, rings=4)
    return k.build(ao=True, ao_distance=1.0, samples=16, ground=True, order=["Paint", "Win", "GlowShop", "GlowSign", "GlowSign2"])


built = {"BeachA": beach_a(), "BeachB": beach_b(), "BeachC": beach_c()}
tris = export(coll, os.path.join(OUT_DIR, "beachtown.glb"))
for o in coll.objects:
    print(f"  {o.name}: {sum(len(p.vertices) - 2 for p in o.data.polygons)} tris")
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "beachtown.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)

if PREVIEW:
    for i, objs in enumerate(built.values()):
        for o in objs.values():
            o.location = G(0, 0, -i * 24.0)
    look = workbench_preview(1600, 900)
    bpy.context.scene.camera.data.clip_end = 2000
    look(f"{PREVIEW}_row.png", (-24, 6, 16), (-4, 4, -24), 32)
    look(f"{PREVIEW}_front.png", (-36, 7, -24), (-5, 4, -24), 30)
print(f"beachtown: ~{tris} tris")
