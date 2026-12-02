"""Downtown of RemixRace (LocationProps.js): cosy 5-9 storey town houses instead of the glass towers.

Four house types, each modelled round its own origin on the ground: 23 m along the road (z -11.5..11.5),
14 m deep, the street front facing the road at x = -7 (the game turns the left-hand row round).
Every house is a set of single-material meshes (instanced by the game, one PropRow per type):
    <T>_Paint      walls, trims, cornices, balconies, awnings, roof clutter: vertex colours (RGB = piece
                   colour, A = baked AO), white material
    <T>_Win        the window panes. Vertex colour R / G carry a random number per window (lit or not,
                   warm or theme tint): the game's window shader lights them, pulsing on the kick and
                   flashing on the hats, like the old tower windows
    <T>_GlowShop   ground-floor shop windows (the game: window channel, always lit)
    <T>_GlowSign   shop names over the fronts (the game: accent channel, on the kick)
    <T>_GlowSign2  blade signs / marquee bulbs (the game: second channel, on the hats)
Types:  HouseA terracotta brick, 6 floors, a cafe;   HouseB sand stucco, 8 floors, bay windows, a pharmacy;
        HouseC dusty pink, 5 floors + mansard with dormers, a bakery;   HouseD cream, 7 floors, a cinema
        with a bulb marquee.

Headless:
    blender -b --factory-startup -P tools/blender/build_downtown.py -- <glb_out_dir> [<preview_png_prefix>]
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
coll = fresh_collection("Downtown")
MATS = {
    "Paint": mat("Town_Paint", 0xFFFFFF, metal=0.0, rough=0.8),
    "Win": mat("Town_Win", 0xFFFFFF, rough=0.3),
    "GlowShop": mat("Glow_TownShop", 0xFFE2B8, emit=True),
    "GlowSign": mat("Glow_TownSign", 0xFF4FA3, emit=True),
    "GlowSign2": mat("Glow_TownSign2", 0xFFE6F0, emit=True),
}
P = "Paint"
DARK, STEEL, STONE, GLASSD = 0x2C2D35, 0x6E717B, 0x8C857C, 0x2A2630
FL0, FLH = 4.2, 3.1  # ground floor, upper floors
L, D = 23.0, 14.0
FX = -D / 2  # the street front
COLS = [-9.1 + 2.6 * j for j in range(8)]
rnd = random.Random(11)


def floor_y(f):
    """bottom of floor f (0 = ground)"""
    return 0.0 if f == 0 else FL0 + (f - 1) * FLH


def quad_x(k, cat, col, x, y0, y1, z0, z1):
    k.p(cat, col).quad([(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y1, z0)])


def quad_z(k, cat, col, z, y0, y1, x0, x1):
    k.p(cat, col).quad([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)])


def win_col():
    """a random number per window: R = lit, G = tint (16 levels each, so the parts stay few)"""
    return (rnd.randrange(16) * 17) << 16 | (rnd.randrange(16) * 17) << 8 | 0x40


def window(k, x, y0, z, w=1.35, h=1.7, trim=0xF2EDE4, sill=0xD8D0C4, shutters=None, face=-1):
    """a window on a wall facing -x (face -1) at x: pane, trim, sill, optional shutters"""
    quad_x(k, P, trim, x + face * 0.012, y0 - 0.12, y0 + h + 0.12, z - w / 2 - 0.12, z + w / 2 + 0.12)
    quad_x(k, "Win", win_col(), x + face * 0.02, y0, y0 + h, z - w / 2, z + w / 2)
    k.box(P, sill, (0.28, 0.1, w + 0.3), (x + face * 0.12, y0 - 0.1, z))
    if shutters:
        for s in (-1, 1):
            quad_x(k, P, shutters, x + face * 0.016, y0, y0 + h, z + s * (w / 2 + 0.12), z + s * (w / 2 + 0.72))


def balcony(k, z, y, w=2.2, rail=DARK, slab=0xCFC8BE):
    k.box(P, slab, (1.1, 0.16, w), (FX - 0.55, y - 0.08, z))
    k.box(P, rail, (0.04, 0.95, w), (FX - 1.08, y + 0.48, z))
    for s in (-1, 1):
        k.box(P, rail, (1.05, 0.95, 0.04), (FX - 0.55, y + 0.48, z + s * w / 2))
    k.box(P, rail, (1.12, 0.05, w + 0.06), (FX - 0.55, y + 0.97, z))  # hand rail


def awning(k, z0, z1, y, cols, depth=1.6):
    """striped awning over the shop front, sloping down towards the road"""
    n = max(2, int((z1 - z0) / 0.9))
    for i in range(n):
        za, zb = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n
        k.prism(P, cols[i % len(cols)], [(FX, y), (FX - depth, y - 0.7), (FX - depth, y - 0.95), (FX, y - 0.3)], "z", za, zb)
    k.box(P, DARK, (0.05, 0.05, z1 - z0), (FX - depth, y - 0.95, (z0 + z1) / 2))


def sign_text(k, cat, text, size, x, y, z, face="x", half=0.08):
    """flat lettering: face 'x' = on the street front (reads from the road), 'z' = both faces of a
    blade sign (reads coming and going)"""
    me = text_mesh(text, size=size, extrude=0.0, res=3)
    if face == "x":
        k.mesh(cat, 0xFFFFFF, me, Matrix.Translation((x - 0.06, y, z)) @ Euler((0, -math.pi / 2, 0)).to_matrix().to_4x4())
    else:
        for s, rot in ((1, 0.0), (-1, math.pi)):
            k.mesh(cat, 0xFFFFFF, me, Matrix.Translation((x, y, z + s * (half + 0.012))) @ Euler((0, rot, 0)).to_matrix().to_4x4())


def vertical_text(k, cat, text, size, x, y_top, z, half=0.08):
    """letters stacked down a blade sign `half` thick (half its thickness), on both faces"""
    step = size * 1.15
    for i, ch_ in enumerate(text):
        sign_text(k, cat, ch_, size, x, y_top - i * step, z, face="z", half=half)


def shop_front(k, z0, z1, frame=DARK):
    """ground floor: pilasters, big lit windows, a door"""
    zs = [z0 + (z1 - z0) * i / 4 for i in range(5)]
    for i, (za, zb) in enumerate(zip(zs, zs[1:])):
        if i == 1:  # the door
            quad_x(k, "GlowShop", 0xFFFFFF, FX - 0.02, 0.1, 2.5, za + 0.4, zb - 0.4)
            k.box(P, frame, (0.12, 2.6, 0.1), (FX - 0.05, 1.3, za + 0.35))
            k.box(P, frame, (0.12, 2.6, 0.1), (FX - 0.05, 1.3, zb - 0.35))
        else:
            quad_x(k, "GlowShop", 0xFFFFFF, FX - 0.02, 0.6, 2.9, za + 0.25, zb - 0.25)
            k.box(P, frame, (0.14, 0.12, zb - za - 0.4), (FX - 0.06, 0.55, (za + zb) / 2))
    for z in zs:
        k.box(P, STONE, (0.35, FL0 - 0.6, 0.45), (FX - 0.15, (FL0 - 0.6) / 2, z))  # pilasters
    k.box(P, frame, (0.3, 0.75, z1 - z0 + 0.4), (FX - 0.18, 3.35, (z0 + z1) / 2))  # fascia board


def roof_clutter(k, H, seed):
    r = random.Random(seed)
    for _ in range(2):
        x, z = r.uniform(-3, 4), r.uniform(-8, 8)
        k.box(P, 0xB8B4AC, (1.6, 0.9, 1.1), (x, H + 0.45, z))  # AC units
        k.cyl(P, DARK, 0.35, 0.05, (x, H + 0.92, z), segs=10)
    x, z = r.uniform(1, 4), r.uniform(-6, 6)
    k.cyl(P, 0x8A6A50, 1.1, 1.8, (x, H + 1.6, z), segs=12)  # water tank on legs
    k.ball(P, 0x8A6A50, 1.1, (x, H + 2.5, z), scale=(1, 0.35, 1), segs=12, rings=4)
    for dx in (-0.7, 0.7):
        k.box(P, DARK, (0.12, 0.8, 0.12), (x + dx, H + 0.4, z))
    k.tube(P, DARK, [(r.uniform(-4, 0), H, r.uniform(-9, 9)), (0, H + 3.5, 0)], 0.04, segs=4)  # antenna
    ax, az = r.uniform(-5, 0), r.uniform(-9, 9)
    k.tube(P, DARK, [(ax, H, az), (ax, H + 3.2, az)], 0.04, segs=4)
    k.box(P, DARK, (1.2, 0.05, 0.05), (ax, H + 3.0, az))
    k.box(P, DARK, (0.8, 0.05, 0.05), (ax, H + 2.6, az))


def cornice(k, H, col, depth=0.6):
    k.box(P, col, (D + depth, 0.35, L + depth), (0, H - 0.25, 0), r=0.06)
    k.box(P, col, (D + depth * 0.6, 0.2, L + depth * 0.6), (0, H - 0.55, 0), r=0.04)
    k.box(P, col, (D + 0.2, 0.9, L + 0.2), (0, H + 0.45, 0), r=0.04)  # parapet
    k.box(P, 0xBDB5AA, (D + 0.35, 0.12, L + 0.35), (0, H + 0.95, 0), r=0.03)  # coping


def side_windows(k, floors, H, z_end):
    """a few windows on the gable ends (visible across the gaps)"""
    for f in range(1, floors):
        y0 = floor_y(f) + 0.75
        for x in (-3.5, 2.5):
            quad_z(k, P, 0xF2EDE4, z_end + 0.012 * math.copysign(1, z_end), y0 - 0.1, y0 + 1.7, x - 0.75, x + 0.75)
            quad_z(k, "Win", win_col(), z_end + 0.02 * math.copysign(1, z_end), y0, y0 + 1.6, x - 0.6, x + 0.6)


def drainpipes(k, H, col=0x6A6A72):
    for z in (-11.2, 11.2):
        k.cyl(P, col, 0.08, H, (FX - 0.12, H / 2, z), segs=6)


def house(name, floors, wall, trim, plinth, seed, extra):
    k = Kit(name, MATS, coll)
    H = floor_y(floors)
    k.box(P, wall, (D, H, L), (0, H / 2, 0))
    k.box(P, plinth, (D + 0.12, FL0, L + 0.12), (0, FL0 / 2, 0))
    for f in range(2, floors):  # string courses between the floors
        k.box(P, trim, (D + 0.16, 0.14, L + 0.16), (0, floor_y(f) - 0.05, 0))
    k.box(P, trim, (D + 0.3, 0.3, L + 0.3), (0, FL0, 0), r=0.04)
    cornice(k, H, trim)
    drainpipes(k, H)
    for z_end in (-L / 2, L / 2):
        side_windows(k, floors, H, z_end)
    roof_clutter(k, H + 0.9, seed)
    extra(k, floors, H)
    return k


# ---------------------------------------------------------------- HouseA: terracotta brick, cafe
def extra_a(k, floors, H):
    for f in range(1, floors):
        for j, z in enumerate(COLS):
            window(k, FX, floor_y(f) + 0.75, z, shutters=0x2F5A4A if j in (0, 7) else None)
            if f % 2 == 0 and j in (2, 5):
                balcony(k, z, floor_y(f) + 0.05, w=1.9, rail=0x2A2A30)
    shop_front(k, -10.5, 10.5)
    awning(k, -10.0, 10.0, 3.0, [0xFF6FAE, 0xF6EFE6])
    sign_text(k, "GlowSign", "КАФЕ", 0.6, FX - 0.33, 3.35, 0.0)
    # blade sign at the near corner: a coffee cup lettering, lit on the hats
    k.box(P, DARK, (1.5, 2.6, 0.14), (FX - 0.9, 7.0, 10.6))
    k.tube(P, DARK, [(FX, 8.4, 10.6), (FX - 1.6, 8.4, 10.6)], 0.03, segs=4)
    vertical_text(k, "GlowSign2", "КОФЕ", 0.45, FX - 0.9, 7.95, 10.6, half=0.07)


# ---------------------------------------------------------------- HouseB: sand stucco, bay windows, pharmacy
def extra_b(k, floors, H):
    bay = (3, 4)  # bay window columns (a two-column oriel up the middle)
    zb = (COLS[bay[0]] + COLS[bay[1]]) / 2
    for f in range(1, floors):
        for j, z in enumerate(COLS):
            if j in bay and 1 < f < floors - 1:
                continue
            window(k, FX, floor_y(f) + 0.75, z, trim=0xFFFFFF, sill=0xE8E0D2)
    y0, y1 = floor_y(2) - 0.3, floor_y(floors - 1)
    k.box(P, 0xE0C9A0, (1.0, y1 - y0, 4.6), (FX - 0.5, (y0 + y1) / 2, zb))
    for f in range(2, floors - 1):
        for dz in (-1.3, 0.0, 1.3):
            quad_x(k, P, 0xFFFFFF, FX - 1.012, floor_y(f) + 0.62, floor_y(f) + 2.55, zb + dz - 0.55, zb + dz + 0.55)
            quad_x(k, "Win", win_col(), FX - 1.02, floor_y(f) + 0.75, floor_y(f) + 2.45, zb + dz - 0.45, zb + dz + 0.45)
        k.box(P, 0xD8BE92, (1.15, 0.16, 4.75), (FX - 0.52, floor_y(f) + 0.4, zb))
    k.box(P, 0xD8BE92, (1.2, 0.3, 4.8), (FX - 0.55, y1, zb))
    shop_front(k, -10.5, 10.5, frame=0x2F4A3E)
    awning(k, -10.0, -1.0, 3.0, [0x3E7A5E, 0xF6EFE6])
    awning(k, 1.0, 10.0, 3.0, [0x3E7A5E, 0xF6EFE6])
    sign_text(k, "GlowSign", "АПТЕКА", 0.55, FX - 0.33, 3.35, 0.0)
    # a pharmacy cross on a bracket at the corner, both faces
    for (w, h) in ((0.5, 1.5), (1.5, 0.5)):
        k.box("GlowSign2", 0xFFFFFF, (0.08, h, w), (FX - 1.0, 6.4, 10.6), rot=(0, math.pi / 2, 0))
    k.box(P, DARK, (1.0, 0.08, 0.08), (FX - 0.5, 7.25, 10.6))


# ---------------------------------------------------------------- HouseC: dusty pink, mansard, bakery
def extra_c(k, floors, H):
    for f in range(1, floors):
        for j, z in enumerate(COLS):
            window(k, FX, floor_y(f) + 0.75, z, shutters=0xF2EDE4)
            if f == 1:
                k.box(P, 0x8A5A3A, (0.35, 0.3, 1.5), (FX - 0.2, floor_y(f) + 0.5, z))  # flower boxes
                k.box(P, rnd.choice([0xFF6FAE, 0xFFD166, 0xF6EFE6]), (0.3, 0.22, 1.4), (FX - 0.22, floor_y(f) + 0.75, z))
    # mansard: a sloped slate roof with dormers instead of the flat parapet
    m = 3.4
    k.prism(P, 0x4A4E5C, [(-D / 2 - 0.2, 0.0), (D / 2 + 0.2, 0.0), (D / 2 - 1.6, m), (-D / 2 + 1.6, m)], "z", -L / 2 - 0.1, L / 2 + 0.1)
    for z in COLS[1:-1:2]:
        k.box(P, 0xE6B8B4, (1.6, 1.8, 1.7), (FX + 0.9, H + 1.6, z))
        k.prism(P, 0x4A4E5C, [(-1.0, 0.0), (1.0, 0.0), (0.0, 0.8)], "x", FX + 0.05, FX + 1.8)
        quad_x(k, "Win", win_col(), FX + 0.08, H + 1.0, H + 2.2, z - 0.45, z + 0.45)
    shop_front(k, -10.5, 10.5, frame=0x5A3A2A)
    awning(k, -10.0, 10.0, 3.0, [0xC8283C, 0xF6EFE6])
    sign_text(k, "GlowSign", "ПЕКАРНЯ", 0.55, FX - 0.33, 3.35, 0.0)
    k.cyl(P, DARK, 0.03, 1.6, (FX - 0.8, 6.2, 10.6), axis="x", segs=4)
    k.ball(P, 0xD9A050, 0.5, (FX - 1.3, 5.8, 10.6), scale=(1.4, 0.7, 0.3), segs=10, rings=5)  # a gilded pretzel
    k.ball("GlowSign2", 0xFFFFFF, 0.12, (FX - 1.3, 6.25, 10.6), segs=6, rings=4)


# ---------------------------------------------------------------- HouseD: cream, cinema with a marquee
def extra_d(k, floors, H):
    for f in range(1, floors):
        for j, z in enumerate(COLS):
            window(k, FX, floor_y(f) + 0.75, z, trim=0xC9A77C, sill=0xC9A77C)
            if f == floors - 1 and j in (1, 2, 5, 6):
                balcony(k, z, floor_y(f) + 0.05, w=2.0, rail=0xC9A77C)
    shop_front(k, -10.5, 10.5, frame=0x3A2A3A)
    # marquee: a canopy box over the entrance, bulbs round its edge, the name on the front
    k.box(P, 0x3A2A3A, (2.6, 1.4, 14.0), (FX - 1.3, 3.6, 0.0))
    for z in [-6.6 + 0.6 * i for i in range(23)]:
        for y in (2.95, 4.25):
            k.ball("GlowSign2", 0xFFFFFF, 0.1, (FX - 2.62, y, z), segs=4, rings=2)
    sign_text(k, "GlowSign", "КИНО", 0.9, FX - 2.5, 3.6, 0.0)
    for s in (-1, 1):
        k.box(P, DARK, (0.08, 0.08, 1.4), (FX - 0.7, 5.6, s * 6.0), rot=(0.9 * s, 0, 0))  # tie rods
    # tall vertical blade sign up the corner
    k.box(P, 0x3A2A3A, (1.8, 9.0, 0.3), (FX - 1.05, floor_y(2) + 4.5, 10.4))
    vertical_text(k, "GlowSign2", "КИНО", 1.15, FX - 1.05, floor_y(2) + 7.6, 10.4, half=0.15)


TYPES = [
    ("HouseA", 6, 0xB5654A, 0xE8DCCB, 0x8C5A48, 1, extra_a),
    ("HouseB", 8, 0xD9BE92, 0xF4ECE0, 0x9A8A74, 2, extra_b),
    ("HouseC", 5, 0xD8A09A, 0xF4ECE6, 0x8A6A66, 3, extra_c),
    ("HouseD", 7, 0xEDE2CC, 0xC9A77C, 0x8C7A66, 4, extra_d),
]
built = {}
for name, floors, wall, trim, plinth, seed, extra in TYPES:
    k = house(name, floors, wall, trim, plinth, seed, extra)
    built[name] = k.build(ao=True, ao_distance=1.2, samples=16, ground=True, order=["Paint", "Win", "GlowShop", "GlowSign", "GlowSign2"])

# ================================================================ street furniture (right-hand pavement;
# the game turns the left-hand ones round). Origins on the ground.
#   TrafficLight_*  a mast-arm signal: pole on the kerb (origin), the arm reaching 6 m over the lanes
#                   (-x), a three-lamp head facing both ways; _GlowGo = the green lamps (the game: on
#                   steady, a little brighter on the kick); red / amber are dark glass
#   BusStop_*       shelter 4.4 m long (z), facing the road (-x): canopy, glass back, bench, a lit ad
#                   panel (_GlowAd, window channel), the stop sign on a post (_GlowSign, accent)
#   Kiosk_*         a little flower / newspaper kiosk: striped roof, lit window (_GlowAd), name (_GlowSign)
MATS.update({
    "GlowGo": mat("Glow_TownGo", 0x40FF90, emit=True),
    "GlowAd": mat("Glow_TownAd", 0xFFE2B8, emit=True),
})
tl = Kit("TrafficLight", MATS, coll)
tl.cyl(P, 0x3A3D46, 0.16, 0.5, (0, 0.25, 0), segs=10)
tl.cyl(P, 0x4A4E58, 0.11, 6.6, (0, 3.55, 0), r2=0.09, segs=10)
tl.tube(P, 0x4A4E58, [(0, 6.4, 0), (-2.0, 6.5, 0), (-6.2, 6.55, 0)], 0.08, segs=8)
tl.tube(P, 0x4A4E58, [(0, 5.3, 0), (-1.6, 6.45, 0)], 0.05, segs=6)  # strut
for hx in (-3.4, -6.0):
    tl.box(P, 0x24262C, (0.5, 1.45, 0.42), (hx, 5.75, 0), r=0.05)
    for y, col in ((6.2, 0x5A1418), (5.75, 0x5A4414)):
        for s in (-1, 1):
            tl.cyl(P, col, 0.15, 0.04, (hx, y, s * 0.215), axis="z", segs=10)
            tl.box(P, 0x24262C, (0.36, 0.05, 0.16), (hx, y + 0.19, s * 0.27))  # visors
    for s in (-1, 1):
        tl.cyl("GlowGo", 0xFFFFFF, 0.15, 0.04, (hx, 5.3, s * 0.215), axis="z", segs=10)
        tl.box(P, 0x24262C, (0.36, 0.05, 0.16), (hx, 5.49, s * 0.27))
    tl.box(P, 0x4A4E58, (0.08, 0.3, 0.08), (hx, 6.5, 0))
tl.box(P, 0xF2EDE4, (0.06, 0.4, 1.3), (-0.12, 4.2, 0.0))  # street name plate
tl.box(P, 0x2F5A4A, (0.07, 0.34, 1.24), (-0.14, 4.2, 0.0))
tl.box(P, 0x24262C, (0.3, 0.55, 0.25), (-0.2, 2.6, 0), r=0.04)  # push-button box / pedestrian signal
traffic = tl.build(ao=True, ao_distance=0.6, samples=16, ground=True)

bs = Kit("BusStop", MATS, coll)
for z in (-2.1, 2.1):
    bs.box(P, 0x4A4E58, (0.1, 2.6, 0.1), (0.6, 1.3, z))
    bs.box(P, 0x4A4E58, (0.1, 2.6, 0.1), (-0.6, 1.3, z))
bs.box(P, 0x3E7A5E, (1.9, 0.14, 4.7), (-0.05, 2.65, 0), r=0.05)  # canopy (painted green)
bs.box(P, 0xF2EDE4, (1.95, 0.06, 4.75), (-0.05, 2.75, 0))
bs.box(P, 0x9FB0B8, (0.04, 1.9, 3.9), (0.62, 1.45, 0))  # glass back (pale)
bs.box(P, 0x8A6440, (0.45, 0.08, 2.6), (0.3, 0.5, -0.4))  # bench
for z in (-1.5, 0.7):
    bs.box(P, 0x4A4E58, (0.06, 0.5, 0.06), (0.3, 0.25, z))
bs.box(P, 0x2C2D35, (0.2, 2.1, 1.3), (0.55, 1.4, 1.75), r=0.03)  # ad box at the end
bs.box("GlowAd", 0xFFFFFF, (0.02, 1.8, 1.05), (0.44, 1.45, 1.75))
bs.cyl(P, 0x4A4E58, 0.05, 3.1, (-0.75, 1.55, -2.6), segs=6)  # stop sign post
bs.box(P, 0x2C2D35, (0.08, 0.6, 0.6), (-0.75, 3.0, -2.6), r=0.03)
for s in (-1, 1):
    me = text_mesh("А", size=0.4, extrude=0.0, res=3)
    bs.mesh("GlowSign", 0xFFFFFF, me, Matrix.Translation((-0.75, 3.0, -2.6 + s * 0.05)) @ Euler((0, 0 if s > 0 else math.pi, 0)).to_matrix().to_4x4())
busstop = bs.build(ao=True, ao_distance=0.6, samples=16, ground=True)

kk = Kit("Kiosk", MATS, coll)
kk.box(P, 0xEDE2CC, (2.4, 2.4, 2.6), (0, 1.2, 0), r=0.05)
kk.box(P, 0x8A6440, (2.5, 0.3, 2.7), (0, 0.15, 0))
for i in range(6):  # striped roof
    za, zb = -1.5 + i * 0.5, -1.0 + i * 0.5
    kk.prism(P, 0xFF6FAE if i % 2 else 0xF6EFE6, [(-1.6, 2.4), (1.4, 2.4), (1.2, 3.1), (-1.4, 3.1)], "z", za, zb)
kk.box("GlowAd", 0xFFFFFF, (0.04, 1.0, 1.9), (-1.22, 1.45, 0))  # serving window, lit
kk.box(P, 0x8A6440, (0.5, 0.08, 2.1), (-1.45, 0.92, 0))  # counter
for dz in (-0.7, 0.0, 0.7):  # buckets of flowers
    kk.cyl(P, 0x6E717B, 0.18, 0.35, (-1.55, 0.18, dz), segs=8)
    kk.ball(P, rnd.choice([0xFF6FAE, 0xFFD166, 0xF6EFE6, 0xC8283C]), 0.26, (-1.55, 0.5, dz), segs=6, rings=4)
kk.box(P, 0x2C2D35, (0.1, 0.42, 2.2), (-1.42, 2.65, 0))
sign_text(kk, "GlowSign", "ЦВЕТЫ", 0.32, -1.38, 2.65, 0.0)
kiosk = kk.build(ao=True, ao_distance=0.6, samples=16, ground=True)

tris = export(coll, os.path.join(OUT_DIR, "downtown.glb"))
for o in coll.objects:
    print(f"  {o.name}: {sum(len(p.vertices) - 2 for p in o.data.polygons)} tris")
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "downtown.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)

if PREVIEW:
    for i, (name, objs) in enumerate(built.items()):
        for o in objs.values():
            o.location = G(0, 0, -i * 24.0)  # a street row, as in the game (right-hand side)
    look = workbench_preview(1600, 900)
    bpy.context.scene.camera.data.clip_end = 2000
    look(f"{PREVIEW}_street.png", (-22, 6, 16), (-6, 10, -30), 32)  # from the road, as we drive in
    look(f"{PREVIEW}_front.png", (-40, 14, -36), (-7, 12, -36), 30)
    look(f"{PREVIEW}_shops.png", (-12, 3, 4), (-7, 3, -8), 35)
    for objs in built.values():
        for o in objs.values():
            o.hide_render = True
    for i, objs in enumerate((traffic, busstop, kiosk)):
        for o in objs.values():
            o.location = G(-1.0, 0, -i * 7.0)
    look(f"{PREVIEW}_street_props.png", (-9, 4, 9), (-3, 2.5, -7), 35)
print(f"downtown: ~{tris} tris")
