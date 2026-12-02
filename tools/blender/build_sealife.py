"""Things on the sea of RemixRace, soft-detailed style (Kit: piece colours in vertex colours, AO in alpha).

    Yacht_*      the party motor yacht (BridgeLife.makeYacht: on the bridge in the break and along the
                 coast), bow to -z, in the old blocking's envelope: hull 7 m wide from the stern at
                 z 14 to the bow at z -23, waterline about y -0.5, decks at y 2.6 / 4.6, mast top at
                 y 12.4 (the game's string-light bulbs hang from it to the bow and the stern; the wires
                 are modelled). Cream hull with the cherry-pink boot stripe, teak decks, railings,
                 portholes, lifebuoys, swim platform, "PAYTA" on the transom.
                 Yacht_GlowWin = cabin windows and portholes (the game lights them: window channel)
    Lighthouse_* the lighthouse on its crag island (BridgeLife), origin = rock centre, the game puts it
                 at y -6: a 31 m crag with a grassy top (tall enough to stand clear of the bridge's
                 30 m hump), tapered cream tower with two red bands, door and steps, small windows,
                 gallery with railing, the lantern frame round the game's lamp (r 2, y 58..61; the
                 beam pivots at y 59.5), red dome, vane; a keeper's cottage.
                 Lighthouse_GlowWin = its windows (window channel)

Headless:
    blender -b --factory-startup -P tools/blender/build_sealife.py -- <glb_out_dir> [<preview_png_prefix>]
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
coll = fresh_collection("SeaLife")
MATS = {
    "Paint": mat("Sea_Paint", 0xFFFFFF, metal=0.1, rough=0.5),
    "Rock": mat("Sea_Rock", 0xFFFFFF, metal=0.0, rough=0.95),
    "GlowWin": mat("Glow_Window", 0xFFE2B8, emit=True),
}
P = "Paint"
CREAM, PINK, DARK, STEEL, CHROME = 0xF4EFE6, 0xFF3D6A, 0x2C2D35, 0x6E717B, 0xCDD0D6
TEAK, NAVY, RED, WHITE = 0xB07A48, 0x2A3040, 0xC8283C, 0xF8F6F2
random.seed(7)


def ring_loft(k, cat, col, R, r, loc, axis="y", segs=20, rsegs=8):
    """a torus (lifebuoy, railing ring) round a game axis"""
    cx, cy, cz = loc
    rings = []
    for i in range(segs + 1):
        a = 2 * math.pi * i / segs
        ring = []
        for j in range(rsegs):
            b = 2 * math.pi * j / rsegs
            rr = R + r * math.cos(b)
            h = r * math.sin(b)
            if axis == "y":
                ring.append((cx + rr * math.cos(a), cy + h, cz + rr * math.sin(a)))
            elif axis == "x":
                ring.append((cx + h, cy + rr * math.cos(a), cz + rr * math.sin(a)))
            else:
                ring.append((cx + rr * math.cos(a), cy + rr * math.sin(a), cz + h))
        rings.append(ring)
    k.loft(cat, col, rings, cap=False)
    bm = k.bm(cat, col)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)


# ================================================================ yacht (bow -z)
yk = Kit("Yacht", MATS, coll)
HULL = Hull([
    (-23.0, 0.12, 1.35, 0.35, 2.0),
    (-21.5, 1.0, 1.05, 1.05, 2.2),
    (-17.0, 2.4, 0.75, 1.3, 2.5),
    (-10.0, 3.25, 0.5, 1.3, 2.8),
    (0.0, 3.5, 0.4, 1.25, 3.0),
    (10.0, 3.45, 0.4, 1.2, 3.0),
    (14.0, 3.35, 0.45, 1.15, 3.0),
])
HULL.body(yk, P, CREAM)
for a, b in ((-28, -18), mirror_deg(-28, -18)):  # boot stripe
    HULL.patch(yk, P, PINK, -22.2, 14.0, a, b, off=0.03, nth=3, step=1.5)
for a, b in ((-15, -13), mirror_deg(-15, -13)):  # a thin navy line over it
    HULL.patch(yk, P, NAVY, -22.0, 14.0, a, b, off=0.025, nth=2, step=1.5)
HULL.patch(yk, P, TEAK, -21.0, 14.0, 62, 118, off=0.02, nth=8, step=1.5)  # teak deck
for sx in (-1, 1):  # rub rail along the sheer
    yk.tube(P, CHROME, [HULL.point(z, 90 - sx * 52, 0.05) for z in (-22.0, -19, -14, -8, 0, 8, 14)], 0.06, segs=6)
    for z in range(-12, 10, 3):  # portholes (lit) in chrome rims
        x = sx * HULL.surf_x(z, 0.7)
        yk.cyl(P, CHROME, 0.24, 0.06, (x + sx * 0.01, 0.7, z), axis="x", segs=12)
        yk.cyl("GlowWin", 0xFFFFFF, 0.17, 0.07, (x + sx * 0.03, 0.7, z), axis="x", segs=12)
# transom: name, swim platform with a ladder, lifebuoys
name = text_mesh("PAYTA", size=0.9, extrude=0.04)
yk.mesh(P, NAVY, name, Matrix.Translation((0, 0.6, 14.03)))
yk.box(P, TEAK, (6.4, 0.18, 1.6), (0, -0.25, 14.9), r=0.06)
for x in (-2.4, 2.4):
    yk.tube(P, CHROME, [(x, 0.0, 15.5), (x, 1.2, 15.5), (x, 1.4, 14.6)], 0.035, segs=6)
for sx in (-1, 1):  # a lifebuoy on each stern quarter
    ring_loft(yk, P, PINK, 0.42, 0.11, (sx * 2.7, 2.35, 13.6), axis="z", segs=16, rsegs=6)
# superstructure: lower deck house with a sloped windscreen, windows lit from inside
yk.box(P, CREAM, (5.6, 2.2, 15.0), (0, 2.6, 2.5), r=0.25)
yk.prism(P, CREAM, [(-6.4, 1.5), (-5.0, 1.5), (-5.0, 3.7), (-5.6, 3.7)], "x", -2.75, 2.75, r=0.15)  # sloped front
yk.prism("GlowWin", 0xFFFFFF, [(-6.25, 2.2), (-5.75, 3.5), (-5.5, 3.5), (-6.0, 2.2)], "x", -2.4, 2.4)  # windscreen
for sx in (-1, 1):
    yk.box("GlowWin", 0xFFFFFF, (0.06, 0.9, 12.4), (sx * 2.81, 2.75, 2.8))
    for z in (-3.0, 0.2, 3.4, 6.6):  # mullions
        yk.box(P, DARK, (0.08, 0.95, 0.12), (sx * 2.84, 2.75, z))
    yk.box(P, NAVY, (0.08, 0.12, 12.6), (sx * 2.84, 2.25, 2.8))
yk.box(P, CREAM, (5.9, 0.12, 16.0), (0, 3.76, 2.4), r=0.05)  # roof edge
# flybridge with its windscreen, railing, a canvas bimini
yk.box(P, CREAM, (4.4, 1.6, 9.0), (0, 4.5, 3.5), r=0.25)
for sx in (-1, 1):
    yk.box("GlowWin", 0xFFFFFF, (0.06, 0.6, 7.0), (sx * 2.21, 4.6, 3.6))
yk.box("GlowWin", 0xFFFFFF, (3.6, 0.6, 0.06), (0, 4.6, -1.01))
for sx in (-1, 1):
    pts = [(sx * 2.05, 5.95, z) for z in (-0.8, 2.0, 4.8, 7.8)]
    yk.tube(P, CHROME, pts, 0.04, segs=6)
    for p in pts:
        yk.tube(P, CHROME, [(p[0], 5.3, p[2]), p], 0.03, segs=5)
yk.box(P, 0xE9DFCF, (4.2, 0.12, 4.5), (0, 7.4, 5.5), r=0.05)  # bimini top on its frame
for sx in (-1, 1):
    for z in (3.5, 7.5):
        yk.tube(P, CHROME, [(sx * 1.9, 5.3, z), (sx * 1.95, 7.35, z)], 0.03, segs=5)
# mast (top at y 12.4, z 1) with a spreader, radar, navigation lamp, a pink pennant
yk.cyl(P, CREAM, 0.16, 7.2, (0, 8.8, 1.0), r2=0.09, segs=10)
yk.box(P, CREAM, (2.4, 0.12, 0.2), (0, 10.0, 1.0), r=0.05)
yk.box(P, DARK, (1.4, 0.18, 0.35), (0, 7.0, 1.0), r=0.08)  # radar bar
yk.cyl(P, CREAM, 0.35, 0.5, (0, 6.35, 1.0), segs=12)
yk.ball(P, WHITE, 0.2, (0, 12.5, 1.0))
yk.prism(P, PINK, [(1.05, 12.2), (1.05, 11.7), (2.2, 11.95)], "x", -0.02, 0.02)
# string-light wires: bow -> mast top -> stern (the bulbs are the game's)
yk.tube(P, DARK, [(0, 1.6, -20.0), (0, 12.4, 1.0)], 0.025, segs=4)
yk.tube(P, DARK, [(0, 12.4, 1.0), (0, 1.6, 14.0)], 0.025, segs=4)
# foredeck: rails on stanchions, a hatch, cleats, anchor
for sx in (-1, 1):
    zs = [-20.5, -17, -13, -9, -5.5]
    rail = [HULL.point(z, 90 - sx * 48, 0.0) for z in zs]
    rail = [(x * 0.97, y + 0.85, z) for x, y, z in rail]
    yk.tube(P, CHROME, rail, 0.035, segs=6)
    for x, y, z in rail:
        yk.tube(P, CHROME, [(x, y - 0.85, z), (x, y, z)], 0.025, segs=5)
yk.tube(P, CHROME, [(-0.4, 2.2, -21.4), (0, 2.25, -22.3), (0.4, 2.2, -21.4)], 0.035, segs=6)
yk.box(P, CREAM, (1.6, 0.25, 1.6), (0, 1.95, -12.0), r=0.08)
yk.box(P, DARK, (1.2, 0.05, 1.2), (0, 2.09, -12.0))
yk.box(P, STEEL, (0.4, 0.35, 0.12), (-0.9, 1.0, -20.5), rot=(0, 0.4, 0), r=0.04)  # anchor
yacht = yk.build(ao=True, ao_distance=1.2, samples=24, ground=False, order=["Paint", "GlowWin"])


# ================================================================ lighthouse (origin: rock centre)
lk = Kit("Lighthouse", MATS, coll)
# rock: lumpy rings from under the water up to a grassy plateau
rings = []
SEG = 28
for y, R, j in ((-3.0, 26.0, 2.6), (2.0, 24.0, 2.6), (9.0, 20.0, 2.4), (16.0, 16.5, 2.2), (22.0, 13.5, 1.8), (26.8, 11.0, 1.0), (28.0, 10.4, 0.2)):
    ring = []
    for i in range(SEG):
        a = 2 * math.pi * i / SEG
        n = math.sin(a * 3 + y) * 0.5 + math.sin(a * 7 + 1.3 * y) * 0.3 + random.uniform(-0.3, 0.3)
        rr = R + j * n
        ring.append((rr * math.cos(a), y + (0.3 * j * math.sin(a * 5) if y > 0 else 0), rr * math.sin(a)))
    rings.append(ring)
lk.loft("Rock", 0x6B6560, rings[:6])
lk.loft("Rock", 0x5E6E48, rings[5:])  # grass on the top
for i in range(9):  # a few boulders round the foot
    a = random.uniform(0, 2 * math.pi)
    r = random.uniform(22, 26)
    lk.ball("Rock", 0x645E5A, random.uniform(1.6, 3.2), (r * math.cos(a), random.uniform(-0.5, 1.0), r * math.sin(a)), scale=(1, 0.6, 1.2), rot=(0, a, 0), segs=8, rings=5)
# tower: tapered, cream, two red bands, plinth, door with steps, small windows
TY0, TY1 = 28.0, 58.0
r_at = lambda y: 3.8 + (2.6 - 3.8) * (y - TY0) / (TY1 - TY0)
lk.cyl(P, 0xCFC8BE, 4.6, 1.2, (0, TY0 + 0.4, 0), segs=24)
lk.cyl(P, CREAM, 3.8, TY1 - TY0, (0, (TY0 + TY1) / 2, 0), r2=2.6, segs=24)
for yb in (37.0, 49.0):
    lk.cyl(P, RED, r_at(yb - 2) + 0.04, 4.0, (0, yb, 0), r2=r_at(yb + 2) + 0.04, segs=24)
lk.box(P, TEAK, (0.08, 2.2, 1.3), (r_at(TY0 + 1.5) * 0.98, TY0 + 1.6, 0), rot=(0, 0, -0.04))  # door (+x side)
lk.box(P, DARK, (0.12, 2.5, 1.6), (r_at(TY0 + 1.5) * 0.96, TY0 + 1.7, 0))
for i in range(3):
    lk.box(P, 0xCFC8BE, (1.0 - i * 0.2, 0.25, 1.8), (r_at(TY0 + 1) + 0.7 - i * 0.3, TY0 + 0.15 + i * 0.25 - 0.4, 0), r=0.04)
for y, a in ((33.0, 0.6), (42.0, -0.9), (45.5, 2.4), (53.5, 1.2)):
    r = r_at(y)
    ca, sa = math.cos(a), math.sin(a)
    lk.box("GlowWin", 0xFFFFFF, (0.1, 1.0, 0.6), (r * ca, y, r * sa), rot=(0, -a, 0))
    lk.box(P, DARK, (0.12, 0.12, 0.8), ((r + 0.05) * ca, y - 0.56, (r + 0.05) * sa), rot=(0, -a, 0))
# gallery: platform on brackets, railing
lk.cyl(P, 0xCFC8BE, 3.7, 0.35, (0, TY1 + 0.17, 0), segs=24)
for i in range(12):
    a = 2 * math.pi * i / 12
    lk.tube(P, DARK, [(2.5 * math.cos(a), TY1 - 1.2, 2.5 * math.sin(a)), (3.5 * math.cos(a), TY1, 3.5 * math.sin(a))], 0.08, segs=5)
for i in range(16):
    a = 2 * math.pi * i / 16
    lk.tube(P, DARK, [(3.55 * math.cos(a), TY1 + 0.35, 3.55 * math.sin(a)), (3.55 * math.cos(a), TY1 + 1.35, 3.55 * math.sin(a))], 0.04, segs=4)
ring_loft(lk, P, DARK, 3.55, 0.06, (0, TY1 + 1.35, 0), axis="y", segs=32, rsegs=5)
# lantern room round the game's lamp (r 2, y 41..44): sill, mullions, top ring, dome, vent, rod
lk.cyl(P, RED, 2.25, 0.5, (0, TY1 + 0.55, 0), segs=20)
for i in range(8):
    a = 2 * math.pi * i / 8 + math.pi / 8
    lk.box(P, DARK, (0.1, 3.0, 0.1), (2.12 * math.cos(a), TY1 + 2.3, 2.12 * math.sin(a)), rot=(0, -a, 0))
ring_loft(lk, P, DARK, 2.15, 0.09, (0, TY1 + 3.05, 0), axis="y", segs=24, rsegs=5)
lk.cyl(P, RED, 2.6, 0.3, (0, TY1 + 3.25, 0), segs=24)
lk.ball(P, RED, 2.35, (0, TY1 + 3.4, 0), scale=(1, 0.62, 1), segs=20, rings=8)
lk.ball(P, DARK, 0.42, (0, TY1 + 5.0, 0), segs=10, rings=6)
lk.tube(P, DARK, [(0, TY1 + 5.3, 0), (0, TY1 + 7.0, 0)], 0.05, segs=5)
lk.prism(P, DARK, [(0.0, TY1 + 6.4), (0.9, TY1 + 6.6), (0.0, TY1 + 6.8)], "z", -0.02, 0.02)  # vane
# keeper's cottage on the plateau: walls, pitched roof, chimney, lit windows, a path
cx, cz = 5.6, -4.0
lk.box(P, 0xEDE4D3, (5.0, 3.0, 3.8), (cx, TY0 + 1.5, cz), r=0.08)
lk.prism(P, RED, [(cz - 2.15, TY0 + 3.0), (cz + 2.15, TY0 + 3.0), (cz, TY0 + 4.7)], "x", cx - 2.8, cx + 2.8, r=0.05)
lk.box(P, 0xA05A40, (0.6, 1.6, 0.6), (cx + 1.4, TY0 + 4.2, cz + 0.8), r=0.05)
for dx in (-1.3, 1.3):
    lk.box("GlowWin", 0xFFFFFF, (0.9, 1.0, 0.06), (cx + dx, TY0 + 1.7, cz + 1.92))
    lk.box(P, DARK, (1.05, 0.08, 0.1), (cx + dx, TY0 + 1.15, cz + 1.95))
lk.box(P, TEAK, (0.9, 2.0, 0.06), (cx, TY0 + 1.0, cz + 1.92))
for i in range(6):
    lk.box(P, 0xCFC8BE, (0.7, 0.08, 0.5), (cx - 0.2 - i * 0.45, TY0 + 0.05, cz + 2.4 + i * 0.6), r=0.03)
lighthouse = lk.build(ao=True, ao_distance=2.5, samples=24, ground=False, order=["Paint", "Rock", "GlowWin"])

# ================================================================ dolphin (nose -z, ~4.4 m, instanced)
dk = Kit("Dolphin", MATS, coll)
DB = Hull([
    (-2.55, 0.04, -0.1, 0.04, 2.0),
    (-2.35, 0.1, -0.1, 0.08, 2.0),
    (-2.0, 0.14, -0.08, 0.12, 2.0),
    (-1.75, 0.3, -0.02, 0.32, 2.1),
    (-1.4, 0.46, 0.05, 0.46, 2.2),
    (-0.6, 0.56, 0.02, 0.52, 2.2),
    (0.3, 0.5, 0.0, 0.46, 2.2),
    (1.1, 0.3, 0.03, 0.28, 2.1),
    (1.75, 0.12, 0.04, 0.12, 2.0),
    (2.0, 0.06, 0.04, 0.06, 2.0),
])
DB.body(dk, P, 0x5E7590, segs=16)
DB.patch(dk, P, 0xDCE2E8, -2.3, 1.2, -150, -30, off=0.012, nth=6, step=0.4)  # pale belly
for sx in (-1, 1):
    dk.ball(P, 0x141418, 0.045, (sx * 0.27, 0.06, -1.55), segs=6, rings=4)
    # pectoral flippers, swept back
    dk.prism(P, 0x52677F, [(sx * 0.38, -1.15), (sx * 0.38, -0.75), (sx * 0.95, -0.42), (sx * 0.88, -0.68)], "y", -0.27, -0.22)
dk.prism(P, 0x4E6380, [(-0.2, 0.45), (0.5, 0.45), (0.55, 1.05), (0.3, 0.95)], "x", -0.05, 0.05, r=0.02)  # dorsal fin
dk.prism(P, 0x4E6380, [(-0.08, 1.8), (0.08, 1.8), (0.85, 2.35), (0.6, 2.45), (0.0, 2.2), (-0.6, 2.45), (-0.85, 2.35)], "y", 0.02, 0.07, r=0.015)  # flukes
dolphin = dk.build(ao=True, ao_distance=0.4, samples=16, ground=False)

tris = export(coll, os.path.join(OUT_DIR, "sealife.glb"))
for o in coll.objects:
    print(f"  {o.name}: {sum(len(p.vertices) - 2 for p in o.data.polygons)} tris")
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "sealife.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)

if PREVIEW:
    look = workbench_preview(1400, 800)
    bpy.context.scene.camera.data.clip_end = 2000
    for o in list(lighthouse.values()) + list(dolphin.values()):
        o.hide_render = True
    look(f"{PREVIEW}_yacht_stern.png", (-18, 9, 34), (0, 3, 0), 35)
    look(f"{PREVIEW}_yacht_side.png", (-42, 6, -4), (0, 4, -4), 35)
    for o in lighthouse.values():
        o.hide_render = False
    for o in yacht.values():
        o.hide_render = True
    look(f"{PREVIEW}_lighthouse.png", (80, 35, 95), (0, 30, 0), 35)
    look(f"{PREVIEW}_lighthouse_top.png", (14, 61, 16), (0, 58, 0), 35)
    for o in lighthouse.values():
        o.hide_render = True
    for o in dolphin.values():
        o.hide_render = False
    look(f"{PREVIEW}_dolphin.png", (5, 2.5, -5), (0, 0, 0), 35)
    look(f"{PREVIEW}_dolphin_side.png", (8, 0.3, 0), (0, 0, 0), 35)
print(f"sealife: ~{tris} tris")
