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
    "GlowLed": mat("Glow_SkyLed", 0xFF7AC0, emit=True),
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


# ================================================================ birds and the paraglider (nose -z)
def foil_rev(chord, thick, z_le, y, x, segs=6, camber=0.25):
    """airfoil section at x, leading edge at z_le, trailing behind it towards +z (birds fly to -z)"""
    up, lo = [], []
    for i in range(segs + 1):
        u = (1 - math.cos(math.pi * i / segs)) / 2
        t = thick * 5 * (0.2969 * math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4)
        cb = camber * thick * math.sin(math.pi * u)
        z = z_le + u * chord
        up.append((x, y + cb + t, z))
        lo.append((x, y + cb - t, z))
    return up + list(reversed(lo[1:-1]))


def bird_wing(k, col, side, span, chord0, chord1, thick, z_le0=0.0, sweep=0.0, droop=0.0, tip=None, n=5, fs=6):
    """a wing from its hinge (x = 0) out to side * span: chord chord0 -> chord1, swept back by `sweep`
    at the tip, drooping by `droop`; tip=(colour, fraction) paints the outer part (primaries)"""
    secs = []
    for i in range(n + 1):
        f = i / n
        ch = chord0 + (chord1 - chord0) * f ** 1.4
        secs.append((f, foil_rev(max(ch, 0.01), thick * (1 - 0.5 * f), z_le0 + sweep * f * f, -droop * f * f, side * span * f, segs=fs)))
    if tip is None:
        k.loft(P, col, [s for _, s in secs])
    else:
        tcol, tf = tip
        m = max(1, min(n - 1, round(n * (1 - tf))))  # the split section is shared by both parts
        inner = [s for _, s in secs[: m + 1]]
        outer = [s for _, s in secs[m:]]
        k.loft(P, col, inner)
        k.loft(P, tcol, outer)


BROWN, CAP = 0x7A5642, 0x3A2A24
# ---- wire bird (sparrow): nose -z, feet at y 0, ~0.3 m; wings hinged at x = 0 (the game puts the
# hinges at x +-0.065, y 0.14 on the body and flaps them about z)
sp = Kit("Sparrow", MATS, coll)
# low poly: up to 160 of them sit on the wires
sp.ball(P, BROWN, 0.085, (0, 0.12, 0.01), scale=(0.85, 0.9, 1.45), segs=8, rings=5)
sp.ball(P, BROWN, 0.058, (0, 0.205, -0.11), segs=7, rings=4)
sp.cyl(P, 0xD9A050, 0.02, 0.06, (0, 0.2, -0.18), axis="z", r2=0.002, rot=(0, math.pi, 0), segs=4)
sp.box(P, CAP, (0.08, 0.015, 0.15), (0, 0.11, 0.18), rot=(-0.25, 0, 0))  # tail
sp.box(P, 0x5A4034, (0.05, 0.07, 0.02), (0, 0.035, 0.0))  # feet
sparrow = sp.build(ao=False)
for side, nm in ((-1, "SparrowWingL"), (1, "SparrowWingR")):
    w = Kit(nm, MATS, coll)
    bird_wing(w, BROWN, side, 0.3, 0.13, 0.07, 0.012, z_le0=-0.06, sweep=0.04, tip=(CAP, 0.34), n=3, fs=3)
    w.build(ao=False)

# ---- pelican: modelled at 1/1.7 (the game scales the group 1.7), nose -z; wings: inner from its pivot
# (x = 0) out to side * 0.75, outer from its own pivot (the game puts it at side * 0.75) out 0.7
PEL, PEL_HEAD, PEL_BEAK, PEL_DARK = 0x6E625C, 0xE8DCC4, 0xE0A050, 0x3A3436
pk = Kit("Pelican", MATS, coll)
PB = Hull([(-0.55, 0.06, 0.05, 0.06, 2.0), (-0.4, 0.18, 0.05, 0.18, 2.2), (0.0, 0.22, 0.0, 0.2, 2.3), (0.4, 0.16, 0.02, 0.14, 2.2), (0.66, 0.04, 0.05, 0.03, 2.0)])
PB.body(pk, P, PEL, segs=14)
pk.ball(P, PEL_HEAD, 0.12, (0, 0.2, -0.62), scale=(0.9, 0.85, 1.2), segs=10, rings=6)  # head on the tucked neck
pk.tube(P, PEL_HEAD, [(0, 0.06, -0.45), (0, 0.22, -0.52), (0, 0.2, -0.6)], 0.09, segs=8)
pk.tube(P, PEL_BEAK, [(0, 0.19, -0.72), (0, 0.15, -1.1), (0, 0.13, -1.45)], 0.035, segs=6, r1=0.02)
pk.ball(P, 0xD08A40, 0.07, (0, 0.11, -1.0), scale=(0.7, 0.8, 3.6), segs=8, rings=5)  # pouch
pk.ball(P, 0x141416, 0.018, (0.07, 0.24, -0.68), segs=6, rings=4)
pk.ball(P, 0x141416, 0.018, (-0.07, 0.24, -0.68), segs=6, rings=4)
pk.prism(P, PEL_DARK, [(-0.1, 0.0), (0.1, 0.0), (0.15, 0.3), (-0.15, 0.3)], "y", 0.02, 0.05)  # tail fan
pk.build(ao=False)
for side, s in ((-1, "L"), (1, "R")):
    wi = Kit(f"PelicanWingIn{s}", MATS, coll)
    bird_wing(wi, PEL, side, 0.75, 0.5, 0.46, 0.035, z_le0=-0.22, sweep=0.0)
    wi.build(ao=False)
    wo = Kit(f"PelicanWingOut{s}", MATS, coll)
    bird_wing(wo, PEL, side, 0.72, 0.42, 0.14, 0.03, z_le0=-0.2, sweep=0.12, tip=(PEL_DARK, 0.5))
    wo.build(ao=False)

# ---- gull (unlit silhouette in the game): modelled at 1/1.7, nose -z; inner wing from its pivot out
# to side * 0.55, outer from its own pivot (side * 0.55, drooped by the game) out 0.5
GULL = 0xE6E2DC
gk = Kit("Gull", MATS, coll)
GB = Hull([(-0.36, 0.03, 0.03, 0.03, 2.0), (-0.28, 0.07, 0.03, 0.07, 2.0), (-0.1, 0.085, 0.0, 0.08, 2.2), (0.15, 0.06, 0.0, 0.055, 2.2), (0.32, 0.02, 0.02, 0.015, 2.0)])
GB.body(gk, P, GULL, segs=8)
gk.cyl(P, 0xE0B040, 0.018, 0.09, (0, 0.03, -0.4), axis="z", r2=0.004, segs=6)
gk.prism(P, GULL, [(-0.05, 0.0), (0.05, 0.0), (0.11, 0.2), (0.0, 0.16), (-0.11, 0.2)], "y", 0.005, 0.025)  # tail
gk.build(ao=False)
for side, s in ((-1, "L"), (1, "R")):
    wi = Kit(f"GullWingIn{s}", MATS, coll)
    bird_wing(wi, GULL, side, 0.56, 0.26, 0.22, 0.02, z_le0=-0.12, sweep=0.02, n=2, fs=3)
    wi.build(ao=False)
    wo = Kit(f"GullWingOut{s}", MATS, coll)
    bird_wing(wo, GULL, side, 0.52, 0.22, 0.04, 0.016, z_le0=-0.1, sweep=0.16, tip=(0x2A2A30, 0.34), n=3, fs=3)
    wo.build(ao=False)

# ---- paraglider: canopy arc of radius 5.2 round the origin (0 = top, +-1.1 rad), chord along z with
# the leading edge at -z, the pilot hanging at y ~ -1.8; Glider_GlowLed = the LED strip under the
# leading edge (the game lights it in the theme's accent, pulsing)
gl = Kit("Glider", MATS, coll)
R = 5.2
A = 1.12
CELLS = 11
STRIPE = [PINK, CREAM, 0xFFB347]


def canopy_sec(a, chord, thick):
    u = (math.sin(a), math.cos(a), 0.0)
    pts = []
    for x, y, z in foil_rev(chord, thick, -chord / 2, 0.0, 0.0, segs=7, camber=0.6):
        pts.append((u[0] * (R + y), u[1] * (R + y), z))
    return pts


def chord_at(a):
    return 2.7 * (0.55 + 0.45 * math.cos(min(1.0, abs(a) / A) * math.pi / 2) ** 0.6)


for i in range(CELLS):
    a0 = -A + 2 * A * i / CELLS
    a1 = -A + 2 * A * (i + 1) / CELLS
    secs = [canopy_sec(a0 + (a1 - a0) * j / 2, chord_at(a0 + (a1 - a0) * j / 2), 0.17) for j in range(3)]
    col = STRIPE[min(i, CELLS - 1 - i) % 3]
    gl.loft(P, col, secs)
    am = (a0 + a1) / 2  # cell intake: a dark slot under the leading edge
    c = chord_at(am)
    u = (math.sin(am), math.cos(am))
    gl.box(P, DARK, (0.55, 0.06, 0.05), (u[0] * (R - 0.05), u[1] * (R - 0.05), -c / 2 + 0.12), rot=(0, 0, -am), r=0.02)
# LED strip along the leading edge
led = []
for j in range(33):
    a = -A * 0.95 + 2 * A * 0.95 * j / 32
    c = chord_at(a)
    led.append((math.sin(a) * (R - 0.12), math.cos(a) * (R - 0.12), -c / 2 + 0.02))
gl.tube("GlowLed", 0xFFFFFF, led, 0.05, segs=6)
# lines: from four rows under the canopy to the two risers, risers to the harness
for sx in (-1, 1):
    riser = (sx * 0.3, -1.05, 0.05)
    for a in (0.15, 0.4, 0.65, 0.9, 1.05):
        for z in (-0.6, 0.2, 0.8):
            c = chord_at(a)
            if abs(z) > c / 2:
                continue
            top = (sx * math.sin(a) * (R - 0.1), math.cos(a) * (R - 0.1), z)
            gl.tube(P, 0x3A3A44, [top, riser], 0.012, segs=3)
    gl.tube(P, DARK, [riser, (sx * 0.24, -1.45, 0.08)], 0.025, segs=4)
# pilot sitting in the harness pod: helmet in the channel pink, arms up on the brakes
gl.box(P, 0x3A3F52, (0.5, 0.42, 0.9), (0, -1.85, 0.2), rot=(0.15, 0, 0), r=0.14)  # pod
gl.ball(P, 0xE39B3B, 0.22, (0, -1.5, 0.05), scale=(1.05, 1.35, 0.9), segs=10, rings=6)  # jacket
gl.ball(P, 0xE8B089, 0.12, (0, -1.15, 0.0), segs=10, rings=6)
gl.ball(P, PINK, 0.135, (0, -1.1, 0.02), scale=(1, 0.8, 1.05), segs=10, rings=6)
for sx in (-1, 1):
    gl.tube(P, 0xE39B3B, [(sx * 0.2, -1.4, 0.05), (sx * 0.3, -1.25, 0.1), (sx * 0.3, -1.08, 0.05)], 0.055, segs=6)
    gl.ball(P, 0xE8B089, 0.05, (sx * 0.3, -1.06, 0.05), segs=6, rings=4)
    gl.tube(P, 0x3A3F52, [(sx * 0.12, -1.95, -0.2), (sx * 0.14, -2.0, -0.6), (sx * 0.14, -2.3, -0.75)], 0.07, segs=6)
gl.box(P, PINK, (0.35, 0.3, 0.25), (0, -1.7, 0.6), r=0.08)  # reserve pack behind
glider = gl.build(ao=True, ao_distance=0.6, samples=16, ground=False, order=["Paint", "GlowLed"])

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
    for o in coll.objects:
        o.hide_render = not o.name.startswith(("Glider", "Sparrow", "Pelican", "Gull"))
    lay = {"Glider": (0, 0, 0), "Sparrow": (9, 0, 0), "Pelican": (12, 0, 0), "Gull": (15.5, 0, 0)}
    for o in coll.objects:
        for pre, (x, y, z) in lay.items():
            if o.name.startswith(pre):
                o.location = G(x + (0.065 * (1 if "WingR" in o.name else -1) if pre == "Sparrow" and "Wing" in o.name else 0) + (0.75 * (1 if o.name.endswith("R_Paint") else -1) if "Out" in o.name and pre == "Pelican" else 0) + (0.55 * (1 if o.name.endswith("R_Paint") else -1) if "Out" in o.name and pre == "Gull" else 0), y + (0.14 if pre == "Sparrow" and "Wing" in o.name else 0), z)
    look(f"{PREVIEW}_glider.png", (4, 1, -14), (0, 1.8, 0), 40)
    look(f"{PREVIEW}_birds.png", (12.5, 2.2, -6), (12.5, 0.2, 0), 35)
    look(f"{PREVIEW}_birds_top.png", (12.5, 5, 1), (12.5, 0, 0), 35)
print(f"skylife: ~{tris} tris")
