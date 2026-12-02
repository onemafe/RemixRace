"""Things in the sky of RemixRace, soft-detailed style (Kit: piece colours x AO in vertex colours).

    Plane_*      the small prop plane (SkyLife.makePropPlane): the banner plane at dawn and the stunt
                 plane over the bridge. A cosy high-wing taildragger in the old blocking's envelope:
                 nose to +z, span 11 m (wing at y ~0.75, chord centred at z 0.8), length 7 m, tail at
                 z -3.1. Cream with cherry-pink trim; cabin glass (Plane_Glass), wing struts, main gear
                 with spats, tailwheel, a tow hook under the tail; nav lights on the wing tips
                 (Plane_GlowRed on the left = +x, Plane_GlowGreen on the right = -x)
    PlaneProp_*  its propeller round its own pivot: the game puts it at (0, 0, 3.6) and spins it about z

Headless:
    blender -b --factory-startup -P tools/blender/build_skylife.py -- <glb_out_dir> [<preview_png_prefix>]
"""
import math
import os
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
coll = fresh_collection("SkyLife")
MATS = {
    "Paint": mat("Sky_Paint", 0xFFFFFF, metal=0.1, rough=0.45),
    "Glass": mat("Sky_Glass", 0xFFFFFF, metal=0.3, rough=0.15),
    "GlowRed": mat("Glow_SkyRed", 0xFF2030, emit=True),
    "GlowGreen": mat("Glow_SkyGreen", 0x30FF70, emit=True),
}
P = "Paint"
CREAM, PINK, DARK, STEEL, CHROME = 0xF4EFE6, 0xFF3D6A, 0x2C2D35, 0x6E717B, 0xCDD0D6
GLASS, RUBBER, WOOD = 0x4A5260, 0x1E1E22, 0x7A5232


def airfoil(chord, thick, z_le, y, x, segs=8):
    """closed section in the z-y plane at x: leading edge at z_le (nose = +z), trailing edge behind"""
    up, lo = [], []
    for i in range(segs + 1):
        u = (1 - math.cos(math.pi * i / segs)) / 2  # cosine spacing: round nose
        t = thick * 5 * (0.2969 * math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4)
        camber = 0.25 * thick * math.sin(math.pi * u)
        z = z_le - u * chord
        up.append((x, y + camber + t, z))
        lo.append((x, y + camber - t, z))
    return up + list(reversed(lo[1:-1]))


def wing(k, xs, chord_at, thick_at, y_at, z_le_at, col):
    k.loft(P, col, [airfoil(chord_at(x), thick_at(x), z_le_at(x), y_at(x), x) for x in xs])


# ================================================================ plane (nose +z)
pl = Kit("Plane", MATS, coll)
FUS = Hull([
    (-3.48, 0.05, 0.2, 0.06, 2.0),
    (-3.3, 0.14, 0.18, 0.18, 2.2),
    (-1.8, 0.3, 0.14, 0.34, 2.4),
    (-0.3, 0.47, 0.12, 0.52, 2.5),
    (0.4, 0.54, 0.13, 0.62, 2.7),
    (1.6, 0.56, 0.1, 0.62, 2.7),
    (2.2, 0.55, 0.04, 0.55, 2.5),
    (3.0, 0.5, 0.0, 0.5, 2.2),
    (3.33, 0.42, 0.0, 0.42, 2.0),
    (3.42, 0.3, 0.0, 0.3, 2.0),
])
FUS.body(pl, P, CREAM)
# cabin: windscreen, side windows (a pilot's cap shows through), doorframe seams
FUS.patch(pl, "Glass", GLASS, 1.62, 2.12, 30, 150, nth=12)
for a, b in ((8, 62), mirror_deg(8, 62)):
    FUS.patch(pl, "Glass", GLASS, 0.15, 1.5, a, b, nth=6)
for z in (0.08, 1.56):
    for a, b in ((-40, 70), mirror_deg(-40, 70)):
        FUS.patch(pl, P, DARK, z, z + 0.03, a, b, off=0.012, nth=6)
pl.ball(P, PINK, 0.2, (0.0, 0.42, 1.0), scale=(1, 0.75, 1.1))  # the pilot's cap
pl.ball(P, 0xE8B089, 0.17, (0.0, 0.3, 1.0))
# cherry-pink trim: a stripe that sweeps back along the sides, a pink cowl ring, tail tip
for a, b in ((-12, 2), mirror_deg(-12, 2)):
    FUS.patch(pl, P, PINK, -3.3, 2.15, a, b, off=0.02, nth=3)
FUS.patch(pl, P, PINK, 2.9, 3.33, -180, 180, off=0.015, nth=32)
# cowl: intakes, cylinder heads, exhaust, oil cooler
pl.box(P, DARK, (0.5, 0.18, 0.05), (0, -0.12, 3.42), r=0.04)
for sx in (-1, 1):
    pl.ball(P, STEEL, 0.13, (sx * 0.5, 0.08, 2.75), scale=(0.7, 1, 1.2))
    for i in range(3):
        pl.box(P, DARK, (0.05, 0.2, 0.02), (sx * 0.555, 0.08, 2.62 + i * 0.12))
pl.tube(P, STEEL, [(-0.35, -0.38, 2.6), (-0.4, -0.5, 2.3), (-0.4, -0.52, 2.0)], 0.04, segs=6)
pl.box(P, DARK, (0.3, 0.12, 0.25), (0, -0.48, 2.65), r=0.04)
# high wing on top of the cabin: round tips, pink tip caps, flaps / aileron seams
WY, WZ, CH = 0.76, 1.55, 1.5
xs = [-5.5, -5.42, -5.2, -4.7]
tipc = lambda x: CH * (0.55 + 0.45 * math.sqrt(max(0.0, 1 - ((abs(x) - 4.7) / 0.85) ** 2))) if abs(x) > 4.7 else CH
tipt = lambda x: 0.13 * tipc(x) / CH
tipz = lambda x: WZ - (CH - tipc(x)) * 0.35
for sx in (-1, 1):
    wing(pl, [sx * v for v in (4.7, 5.0, 5.25, 5.42, 5.5)][::sx], tipc, tipt, lambda x: WY + 0.02, tipz, PINK)
wing(pl, [-4.7, -2.4, 0.0, 2.4, 4.7], lambda x: CH, lambda x: 0.13, lambda x: WY + 0.02 * abs(x) / 4.7, lambda x: WZ, CREAM)
for sx in (-1, 1):
    for x0, x1 in ((0.7, 2.6), (2.7, 4.6)):  # control-surface seams on the top
        pl.box(P, DARK, (x1 - x0, 0.012, 0.02), (sx * (x0 + x1) / 2, WY + 0.105, WZ - CH + 0.38))
    # V struts from the lower fuselage to the wing
    for dz in (0.3, 1.25):
        pl.tube(P, STEEL, [(sx * 0.5, -0.25, dz + 0.15), (sx * 2.9, WY - 0.06, dz)], 0.035, segs=6)
    pl.tube(P, STEEL, [(sx * 1.5, 0.2, 0.85), (sx * 1.5, WY - 0.05, 0.85)], 0.02, segs=5)  # jury strut
    pl.cyl("GlowRed" if sx > 0 else "GlowGreen", 0xFFFFFF, 0.06, 0.1, (sx * 5.47, WY + 0.02, WZ - 0.4), axis="x", segs=8)
# fin, rudder seam, stabiliser with pink tips
pl.prism(P, PINK, [(-3.5, 0.25), (-2.6, 0.3), (-3.0, 0.75), (-3.25, 1.55), (-3.62, 1.58), (-3.72, 0.5)], "x", -0.05, 0.05, r=0.03)
pl.box(P, DARK, (0.11, 1.0, 0.015), (0, 0.85, -3.36), rot=(0.1, 0, 0))
pl.prism(P, CREAM, [(-1.8, -2.65), (1.8, -2.65), (1.8, -3.45), (-1.8, -3.45)], "y", 0.13, 0.21, r=0.03)
for sx in (-1, 1):
    pl.box(P, PINK, (0.3, 0.085, 0.82), (sx * 1.7, 0.17, -3.05), r=0.035)
pl.ball("GlowRed", 0xFFFFFF, 0.05, (0, 1.6, -3.5))  # tail light under the strobe
# main gear with spats, tailwheel, tow hook
for sx in (-1, 1):
    pl.tube(P, STEEL, [(sx * 0.3, -0.45, 2.15), (sx * 0.78, -0.92, 1.95)], 0.04, segs=6)
    pl.tube(P, STEEL, [(sx * 0.3, -0.45, 1.55), (sx * 0.78, -0.92, 1.9)], 0.035, segs=6)
    pl.cyl(P, RUBBER, 0.3, 0.16, (sx * 0.85, -0.95, 1.92), axis="x", segs=16)
    pl.cyl(P, CHROME, 0.12, 0.17, (sx * 0.85, -0.95, 1.92), axis="x", segs=10)
    pl.ball(P, PINK, 0.34, (sx * 0.85, -0.85, 1.95), scale=(0.32, 0.7, 1.35))  # spat over the wheel
pl.tube(P, STEEL, [(0, 0.05, -3.2), (0, -0.15, -3.35)], 0.025, segs=6)
pl.cyl(P, RUBBER, 0.08, 0.05, (0, -0.18, -3.38), axis="x", segs=10)
pl.tube(P, CHROME, [(0, 0.08, -3.42), (0, -0.02, -3.52), (0, 0.03, -3.6)], 0.018, segs=5)
# registration on the rear fuselage
reg = text_mesh("RR-25", size=0.3, extrude=0.015)
for sx in (-1, 1):
    x = FUS.surf_x(-1.2, 0.3)
    rot = Euler((0, sx * math.pi / 2, 0)).to_matrix().to_4x4()
    pl.mesh(P, DARK, reg, Matrix.Translation((sx * (x + 0.012), 0.33, -1.25)) @ rot)
plane = pl.build(ao=True, ao_distance=0.8, samples=32, ground=False, order=["Paint", "Glass", "GlowRed", "GlowGreen"])

# ---------------------------------------------------------------- propeller (pivot at the origin)
pp = Kit("PlaneProp", MATS, coll)
pp.cyl(P, PINK, 0.19, 0.36, (0, 0, 0.1), axis="z", r2=0.03, segs=16)  # spinner
pp.cyl(P, CREAM, 0.2, 0.06, (0, 0, -0.1), axis="z", segs=16)
for sy in (-1, 1):
    rings = []
    for r, ch, th, tw in ((0.12, 0.1, 0.05, 0.5), (0.4, 0.16, 0.04, 0.35), (0.9, 0.12, 0.025, 0.15), (1.1, 0.06, 0.02, 0.1)):
        rings.append([(ch * math.cos(t) * math.cos(tw) * sy, sy * r, ch * math.cos(t) * math.sin(tw) + th * math.sin(t)) for t in [2 * math.pi * k / 10 for k in range(10)]])
    pp.loft(P, WOOD, rings[:3])
    pp.loft(P, CREAM, rings[2:])
prop = pp.build(ao=False)

tris = export(coll, os.path.join(OUT_DIR, "skylife.glb"))
for o in coll.objects:
    print(f"  {o.name}: {sum(len(p.vertices) - 2 for p in o.data.polygons)} tris")
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "skylife.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)

if PREVIEW:
    for o in prop.values():
        o.location = G(0, 0, 3.6)
    look = workbench_preview(1400, 800)
    look(f"{PREVIEW}_plane_side.png", (-14, 2, 1), (0, 0.3, 0), 35)  # the banner plane, side-on
    look(f"{PREVIEW}_plane_front.png", (9, 5, 13), (0, 0.3, 0.3), 35)
    look(f"{PREVIEW}_plane_below.png", (6, -7, -9), (0, 0.2, 0), 35)
print(f"skylife: ~{tris} tris")
