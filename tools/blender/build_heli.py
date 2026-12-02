"""The TV news helicopter of RemixRace (src/traffic/HeliChase.js), soft-detailed style.

Modelled in GAME axes round the helicopter's origin (nose towards -z, up +y), the same frame as the old
blocking, so the lights, the beam and the flight code stay as they were:
    Heli_Paint      fuselage, tail boom, fins, skids, cowling, the cameraman in the open left-hand
                    (-x) door (the side that faces us in the show) with his camera: vertex colours = piece colour x AO (material white).
                    Cream paint with the channel's pink stripe (fixed paint, not a light).
    Heli_Glass      canopy, chin and side windows (vertex colours, glossy material)
    Heli_GlowLamp   the searchlight lens under the nose (lamp at 0, -1.3, -1.6)
    Heli_GlowRed / Heli_GlowGreen   nav lights on the stabiliser tips + the red beacon on the cowling
    HeliRotor_Paint main rotor round its own pivot (the game puts it at 0, 1.55, 0 and spins it about y)
    HeliTail_Paint  tail rotor round its own pivot (the game puts it at 0.2, 1.0, 7.3, spins about x)

Headless:
    blender -b --factory-startup -P tools/blender/build_heli.py -- <glb_out_dir> [<preview_png_prefix>]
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
coll = fresh_collection("Heli")
MATS = {
    "Paint": mat("Heli_Paint", 0xFFFFFF, metal=0.15, rough=0.42),
    "Glass": mat("Heli_Glass", 0xFFFFFF, metal=0.3, rough=0.12),
    "GlowLamp": mat("Glow_HeliLamp", 0xFFF2DC, emit=True),
    "GlowRed": mat("Glow_HeliRed", 0xFF2030, emit=True),
    "GlowGreen": mat("Glow_HeliGreen", 0x30FF70, emit=True),
}

CREAM, PINK, DARK, STEEL, CHROME = 0xF4EFE6, 0xFF4FA3, 0x2C2D35, 0x6E717B, 0xCDD0D6
SHELL = 0xF4EFE7  # the cabin shell: same cream, its own piece (the doorway is cut out of it)
GLASS, INSIDE, SEAT = 0x4A5260, 0x1A1A20, 0x3A3540
JACKET, PANTS, SKIN, HAIR, SHOES = 0xE39B3B, 0x52607A, 0xE8B089, 0x2A2424, 0x5B3B2A
D2R = math.pi / 180


# ---------------------------------------------------------------- fuselage sections
# (z, half width, centre y, half height, superellipse exponent): rounded, slightly boxy rings
CABIN = [
    (-2.505, 0.06, -0.27, 0.05, 2.0),
    (-2.47, 0.28, -0.26, 0.26, 2.0),
    (-2.40, 0.70, -0.19, 0.64, 2.2),
    (-2.22, 1.02, -0.11, 0.92, 2.4),
    (-1.90, 1.26, -0.05, 1.10, 2.5),
    (-1.40, 1.42, 0.00, 1.20, 2.7),
    (-0.70, 1.50, 0.02, 1.25, 2.9),
    (0.40, 1.50, 0.05, 1.25, 2.9),
    (1.20, 1.42, 0.10, 1.18, 2.8),
    (1.80, 1.18, 0.22, 1.00, 2.6),
    (2.35, 0.80, 0.35, 0.72, 2.4),
    (2.80, 0.50, 0.45, 0.48, 2.2),
    (3.00, 0.42, 0.47, 0.42, 2.0),
]
BOOM = [(2.6, 0.46, 0.47, 0.44, 2.0), (5.0, 0.33, 0.6, 0.31, 2.0), (7.55, 0.2, 0.74, 0.2, 2.0), (7.68, 0.06, 0.74, 0.06, 2.0)]


def densify(st, sub=3):
    """Catmull-Rom through the stations, `sub` steps per span"""
    out = []
    n = len(st)
    for i in range(n - 1):
        p0, p1, p2, p3 = st[max(i - 1, 0)], st[i], st[i + 1], st[min(i + 2, n - 1)]
        for k in range(sub):
            t = k / sub
            out.append(tuple(0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3) for a, b, c, d in zip(p0, p1, p2, p3)))
    out.append(st[-1])
    return out


def at(st, z):
    for a, b in zip(st, st[1:]):
        if a[0] <= z <= b[0]:
            f = (z - a[0]) / (b[0] - a[0])
            return tuple(a[i] + (b[i] - a[i]) * f for i in range(5))
    return st[0] if z < st[0][0] else st[-1]


def sup(c, n):
    return math.copysign(abs(c) ** (2 / n), c)


def pt(s, th, off=0.0):
    z, hw, yc, hh, n = s
    return ((hw + off) * sup(math.cos(th), n), yc + (hh + off) * sup(math.sin(th), n), z)


def surf_x(st, z, y):
    """x of the right-hand surface at (z, y)"""
    _, hw, yc, hh, n = at(st, z)
    v = min(1.0, abs((y - yc) / hh))
    return hw * (1 - v ** n) ** (1 / n)


def body(k, cat, col, st, segs=32):
    rings = [[pt(s, 2 * math.pi * j / segs) for j in range(segs)] for s in st]
    k.loft(cat, col, rings, cap=True)


def patch(k, cat, col, st, z0, z1, th0, th1, off=0.025, inner=-0.03, nth=8):
    """a thin shell lying on the surface over z0..z1 and angles th0..th1 (degrees; 0 = right side,
    90 = top): windows, stripes, the doorway, seams"""
    # follow the loft's own stations (else a blunt nose bulges through the shell), max 0.3 m apart
    zs = sorted({z0, z1} | {q[0] for q in st if z0 < q[0] < z1})
    fine = [zs[0]]
    for za, zb in zip(zs, zs[1:]):
        n = max(1, int(math.ceil((zb - za) / 0.3)))
        fine += [za + (zb - za) * (i + 1) / n for i in range(n)]
    rings = []
    for z in fine:
        s = at(st, z)
        ths = [(th0 + (th1 - th0) * j / nth) * D2R for j in range(nth + 1)]
        rings.append([pt(s, t, off) for t in ths] + [pt(s, t, inner) for t in reversed(ths)])
    k.loft(cat, col, rings, cap=True)


def mirror_th(th0, th1):
    return 180 - th1, 180 - th0


H = Kit("Heli", MATS, coll)
# Written with the door on the right (+x); the whole hull is mirrored at the end, so the door ends up on
# the LEFT (-x): in the show the helicopter hangs ahead of us yawed nose-left, and that is the side
# that faces back at us. (The tail rotor stays on the right: its gearbox is written at -x.)
MIRROR = Matrix.Scale(-1, 4, (1, 0, 0))
CAB = densify(CABIN)
BM = densify(BOOM, 4)
body(H, "Paint", SHELL, CAB)
body(H, "Paint", CREAM, BM, segs=20)

# canopy: two big panes either side of the centre post, chin windows below
patch(H, "Glass", GLASS, CAB, -2.42, -1.0, -40, 220, nth=26)  # one bubble canopy
patch(H, "Paint", 0xD9D3CA, CAB, -2.2, 2.4, -122, -58, off=0.012, nth=8)  # belly panel
H.tube("Paint", CREAM, [pt(at(CAB, z), math.pi / 2, 0.03) for z in (-2.3, -2.0, -1.6, -1.2, -0.95)], 0.035, segs=6)  # centre post
# left side: pilot's door window + rear door window, door seams and handles
patch(H, "Glass", GLASS, CAB, -0.88, -0.1, *mirror_th(-12, 38))
patch(H, "Glass", GLASS, CAB, 0.05, 1.15, *mirror_th(-12, 36))
for z in (-0.97, -0.02, 1.25):
    patch(H, "Paint", DARK, CAB, z, z + 0.035, *mirror_th(-56, 40), off=0.012, nth=6)
for z in (-0.35, 0.85):
    H.box("Paint", CHROME, (0.05, 0.05, 0.22), (-surf_x(CAB, z, -0.35) - 0.03, -0.35, z), r=0.02)
# right side: pilot's door window, the open doorway (dark), the door slid back over the rear
patch(H, "Glass", GLASS, CAB, -0.88, -0.55, -12, 38)
patch(H, "Paint", DARK, CAB, -0.97, -0.935, -56, 40, off=0.012, nth=6)
H.cut("Paint", SHELL, (1.3, 1.8, 1.2), (1.4, -0.06, 0.15))  # doorway: a real opening into the cabin
H.box("Paint", INSIDE, (0.06, 1.9, 1.3), (0.76, -0.06, 0.15))  # cabin interior beyond it
H.box("Paint", INSIDE, (0.7, 0.05, 1.25), (1.1, -0.97, 0.15))  # floor
H.box("Paint", INSIDE, (0.7, 0.05, 1.25), (1.1, 0.85, 0.15))  # ceiling
H.box("Paint", SEAT, (0.42, 0.14, 1.1), (0.98, -0.62, 0.15), r=0.05)  # rear bench + backrest
H.box("Paint", SEAT, (0.14, 0.6, 1.1), (0.82, -0.25, 0.15), r=0.05)
H.box("Paint", SEAT, (0.2, 0.12, 0.3), (0.85, 0.55, -0.25), r=0.03)  # a headset hook
patch(H, "Paint", CREAM, CAB, 0.8, 1.95, -56, 40, off=0.07, inner=0.0)
patch(H, "Glass", GLASS, CAB, 0.95, 1.8, -10, 34, off=0.09)
for y in (0.98, -1.0):  # door rails above and below the doorway
    x = surf_x(CAB, 0.5, y)
    H.tube("Paint", STEEL, [(x + 0.02, y, -0.55), (x + 0.03, y, 2.0)], 0.025, segs=6)
H.box("Paint", DARK, (0.04, 0.5, 0.04), (surf_x(CAB, 0.15, 0.4) + 0.01, 0.4, -0.5), r=0.015)  # grab handle
# the channel's pink stripe (split round the doorway on the right; the slid door carries its own)
for a, b in ((-30, -17), mirror_th(-30, -17)):
    right = a < 0
    for z0, z1 in ([(-2.28, -0.5), (0.8, 2.95)] if right else [(-2.28, 2.95)]):
        patch(H, "Paint", PINK, CAB, z0, z1, a, b, off=0.03, nth=3)
patch(H, "Paint", PINK, CAB, 0.8, 1.95, -30, -17, off=0.095, nth=3)
for a, b in ((-18, 18), mirror_th(-18, 18)):
    patch(H, "Paint", PINK, BM, 2.7, 7.0, a, b, off=0.02, nth=4)
# channel badge on the rear cabin sides: pink disc, white letters
tv = text_mesh("TV", size=0.34, extrude=0.03)
for sx in (-1, 1):
    z, y = 2.38, 0.45
    x = surf_x(CAB, z, y)
    H.cyl("Paint", PINK, 0.3, 0.06, (sx * (x - 0.01), y, z), axis="x", segs=24)
    rot = Euler((0, sx * math.pi / 2, 0)).to_matrix().to_4x4()
    H.mesh("Paint", CREAM, tv, MIRROR @ Matrix.Translation((sx * (x + 0.04), y, z)) @ rot)  # pre-mirrored: reads right

# cowling, engine intakes, exhausts, mast, beacon, antennas
H.box("Paint", CREAM, (1.36, 0.46, 2.5), (0, 1.12, 0.6), r=0.2)
H.box("Paint", PINK, (1.4, 0.07, 2.3), (0, 1.0, 0.65), r=0.03)
for sx in (-1, 1):
    H.box("Paint", DARK, (0.06, 0.2, 0.62), (sx * 0.68, 1.16, 0.15), r=0.03)
    for i in range(4):
        H.box("Paint", STEEL, (0.08, 0.02, 0.56), (sx * 0.69, 1.09 + i * 0.045, 0.15))
    H.cyl("Paint", DARK, 0.12, 0.42, (sx * 0.34, 1.16, 1.95), axis="z", segs=12)
    H.cyl("Paint", CHROME, 0.135, 0.06, (sx * 0.34, 1.16, 2.14), axis="z", segs=12)
H.cyl("Paint", STEEL, 0.11, 0.22, (0, 1.42, 0), segs=12)
H.cyl("GlowRed", 0xFFFFFF, 0.09, 0.1, (0, 1.38, 1.55), segs=10)
H.box("Paint", DARK, (0.04, 0.3, 0.22), (0, 1.32, -0.75), rot=(0.3, 0, 0), r=0.015)
H.tube("Paint", CHROME, [(0.35, 0.55, -2.0), (0.38, 0.5, -2.62)], 0.018, segs=6)  # pitot
for sx in (-1, 1):  # wipers
    H.tube("Paint", DARK, [(sx * 0.3, -0.15, -2.33), (sx * 0.55, 0.5, -2.05)], 0.015, segs=5)
for z in (0.2, 1.2):  # whip antennas under the belly
    H.tube("Paint", DARK, [(-0.3, -1.1, z), (-0.32, -1.45, z + 0.25)], 0.012, segs=5)

# skids: upturned tubes on two arched cross tubes, a step on the cameraman's side
for sx in (-1, 1):
    x = sx * 1.15
    H.tube("Paint", STEEL, [(x, -1.32, -2.1), (x, -1.45, -1.95), (x, -1.53, -1.7), (x, -1.55, -1.3), (x, -1.55, 1.45), (x, -1.52, 1.65)], 0.055, segs=10)
    H.cyl("Paint", DARK, 0.058, 0.12, (x, -1.55, -0.2), axis="z", segs=10)
    H.cyl("Paint", DARK, 0.058, 0.12, (x, -1.55, 0.95), axis="z", segs=10)
for z in (-0.85, 0.82):
    H.tube("Paint", STEEL, [(-1.15, -1.55, z), (-1.08, -1.32, z), (-0.8, -1.12, z), (0.8, -1.12, z), (1.08, -1.32, z), (1.15, -1.55, z)], 0.06, segs=10)
H.box("Paint", DARK, (0.6, 0.05, 0.95), (1.48, -1.42, 0.15), r=0.02)
for z in (-0.25, 0.55):
    H.tube("Paint", STEEL, [(1.15, -1.5, z), (1.75, -1.44, z)], 0.025, segs=6)

# searchlight on a yoke under the nose (lamp at 0, -1.3, -1.6), the camera ball beside it
H.box("Paint", DARK, (0.36, 0.18, 0.22), (0, -1.12, -1.6), r=0.04)
for sx in (-1, 1):
    H.box("Paint", STEEL, (0.04, 0.26, 0.1), (sx * 0.3, -1.25, -1.6), r=0.015)
H.cyl("Paint", DARK, 0.27, 0.34, (0, -1.32, -1.6), segs=16)
H.cyl("Paint", CHROME, 0.29, 0.06, (0, -1.47, -1.6), segs=16)
H.cyl("GlowLamp", 0xFFFFFF, 0.23, 0.04, (0, -1.5, -1.6), segs=16)
H.box("Paint", DARK, (0.14, 0.14, 0.14), (-0.62, -1.1, -1.95), r=0.03)
H.ball("Paint", STEEL, 0.25, (-0.62, -1.3, -1.95), segs=12, rings=7)
H.cyl("Glass", GLASS, 0.11, 0.06, (-0.62, -1.3, -2.19), axis="z", segs=12)

# tail: drive-shaft cover, stabiliser with end plates and nav lights, fin, skid, gearbox
H.box("Paint", CREAM, (0.24, 0.14, 4.2), (0, 0.93, 4.9), rot=(-0.05, 0, 0), r=0.06)
H.box("Paint", CREAM, (2.0, 0.07, 0.6), (0, 0.66, 5.9), r=0.03)
for sx in (-1, 1):
    H.prism("Paint", PINK, [(5.62, 0.45), (6.12, 0.47), (6.22, 0.95), (5.85, 0.95)], "x", sx * 1.0 - 0.03, sx * 1.0 + 0.03, r=0.015)
    H.ball("GlowRed" if sx < 0 else "GlowGreen", 0xFFFFFF, 0.05, (sx * 1.04, 0.66, 6.1))
H.prism("Paint", PINK, [(6.75, 0.55), (7.6, 0.62), (8.0, 1.95), (7.62, 2.0), (7.05, 0.95)], "x", -0.06, 0.06, r=0.03)
H.prism("Paint", PINK, [(6.95, 0.58), (7.6, 0.55), (7.78, -0.02), (7.48, -0.05)], "x", -0.05, 0.05, r=0.02)
H.tube("Paint", STEEL, [(0, 0.0, 7.4), (0, -0.12, 7.0)], 0.03, segs=6)
H.box("Paint", CREAM, (0.26, 0.3, 0.36), (-0.05, 1.0, 7.3), r=0.08)
H.cyl("Paint", STEEL, 0.07, 0.12, (-0.17, 1.0, 7.3), axis="x", segs=10)
H.ball("GlowRed", 0xFFFFFF, 0.05, (0, 0.62, 7.62))

# the cameraman sitting in the doorway, feet on the step, camera on his right (+z) shoulder
H.ball("Paint", PANTS, 0.2, (1.3, -0.74, 0.1), scale=(1, 0.7, 1.15))
for sz in (-1, 1):
    z = 0.1 + sz * 0.13
    H.tube("Paint", PANTS, [(1.3, -0.72, z), (1.74, -0.7, z + sz * 0.03)], 0.1, segs=8)
    H.ball("Paint", PANTS, 0.1, (1.74, -0.7, z + sz * 0.03), segs=8, rings=6)
    H.tube("Paint", PANTS, [(1.74, -0.7, z + sz * 0.03), (1.7, -1.28, z + sz * 0.05)], 0.085, segs=8)
    H.box("Paint", SHOES, (0.28, 0.1, 0.13), (1.78, -1.34, z + sz * 0.05), r=0.04)
H.ball("Paint", JACKET, 0.24, (1.26, -0.32, 0.1), scale=(0.95, 1.5, 1.12), rot=(0, 0, -0.15))
H.ball("Paint", JACKET, 0.12, (1.32, -0.06, 0.1), scale=(1, 0.6, 1.9))  # shoulders
H.ball("Paint", SKIN, 0.15, (1.38, 0.13, 0.08), segs=12, rings=7)
H.ball("Paint", HAIR, 0.155, (1.35, 0.17, 0.08), scale=(1, 0.75, 1), segs=12, rings=7)
H.ball("Paint", PINK, 0.16, (1.38, 0.19, 0.08), scale=(1, 0.62, 1), segs=12, rings=6)  # the channel's cap
H.box("Paint", PINK, (0.2, 0.025, 0.2), (1.55, 0.17, 0.08), r=0.01)
H.tube("Paint", DARK, [(1.36, 0.12, -0.08), (1.38, 0.3, 0.08), (1.36, 0.12, 0.24)], 0.025, segs=6)  # headset
for sz in (-1, 1):
    H.ball("Paint", DARK, 0.065, (1.37, 0.12, 0.08 + sz * 0.16), scale=(1, 1, 0.6), segs=10, rings=6)
H.tube("Paint", DARK, [(1.36, 0.1, -0.08), (1.48, 0.02, 0.0)], 0.012, segs=5)  # mic boom
# camera: body on the shoulder, lens out of the door, viewfinder, handle
H.box("Paint", DARK, (0.62, 0.26, 0.2), (1.5, 0.03, 0.31), r=0.05)
H.cyl("Paint", DARK, 0.1, 0.28, (1.93, 0.03, 0.31), axis="x", segs=12)
H.cyl("Paint", STEEL, 0.115, 0.06, (2.08, 0.03, 0.31), axis="x", segs=12)
H.cyl("Glass", GLASS, 0.085, 0.03, (2.11, 0.03, 0.31), axis="x", segs=12)
H.box("Paint", DARK, (0.14, 0.1, 0.1), (1.45, 0.08, 0.17), r=0.03)
H.tube("Paint", DARK, [(1.3, 0.17, 0.31), (1.35, 0.24, 0.31), (1.6, 0.24, 0.31), (1.66, 0.17, 0.31)], 0.025, segs=6)
H.box("Paint", PINK, (0.4, 0.06, 0.01), (1.52, -0.02, 0.415))  # the channel's colour on the camera
# arms (jacket), hands on the camera grip and the lens
for pts in ([(1.3, -0.08, 0.27), (1.42, -0.3, 0.36), (1.6, -0.08, 0.36)], [(1.3, -0.08, -0.07), (1.55, -0.3, -0.03), (1.85, -0.07, 0.22)]):
    H.tube("Paint", JACKET, pts, 0.075, segs=8)
    H.ball("Paint", JACKET, 0.075, pts[1], segs=8, rings=6)
    H.ball("Paint", SKIN, 0.065, pts[2], segs=8, rings=6)
H.tube("Paint", DARK, [(1.2, -0.3, 0.1), (0.9, 0.2, 0.1), (0.7, 0.95, 0.15)], 0.02, segs=5)  # harness strap

# lights the game blinks (sprites) get small housings: tally lamp over the door, strobe under the belly
H.box("Paint", DARK, (0.1, 0.1, 0.16), (surf_x(CAB, 0.1, 1.05) + 0.02, 1.05, 0.1), r=0.02)
H.box("Paint", DARK, (0.16, 0.06, 0.3), (0, -1.2, 0.2), r=0.02)

for part in H.parts.values():
    bmesh.ops.transform(part.bm, matrix=MIRROR, verts=part.bm.verts)
for key, cuts in H.cuts.items():
    H.cuts[key] = [(size, (-loc[0], loc[1], loc[2])) for size, loc in cuts]
heli = H.build(ao=True, ao_distance=0.9, samples=32, ground=False, order=["Paint", "Glass", "GlowLamp", "GlowRed", "GlowGreen"])

# ---------------------------------------------------------------- rotors (round their pivots)
R = Kit("HeliRotor", MATS, coll)
R.cyl("Paint", STEEL, 0.22, 0.2, (0, 0.02, 0), segs=16)
R.cyl("Paint", DARK, 0.3, 0.06, (0, -0.1, 0), segs=16)  # swashplate
R.ball("Paint", CREAM, 0.17, (0, 0.16, 0), scale=(1, 0.6, 1), segs=12, rings=6)
for i in range(3):
    a = 2 * math.pi * i / 3
    ca, sa = math.cos(a), math.sin(a)

    def P(r, c, y):  # radius along the blade, chord offset, height -> game point
        return (r * ca - c * sa, y, -r * sa - c * ca)

    rings = []
    for r in (0.2, 0.55, 4.3, 4.9):
        ch = 0.15 if r < 0.5 else (0.17 if r < 4.5 else 0.15)
        th = 0.045 if r < 0.5 else 0.03
        tw = 0.05 * (1 - r / 5)
        rings.append([P(r, ch * math.cos(t), 0.04 + th * math.sin(t) + tw * math.cos(t)) for t in [2 * math.pi * k / 10 for k in range(10)]])
    R.loft("Paint", DARK, rings[:3])
    R.loft("Paint", PINK, rings[2:])
    R.tube("Paint", CHROME, [P(0.12, 0.1, -0.08), P(0.3, 0.12, 0.03)], 0.02, segs=5)  # pitch links
rotor = R.build(ao=False)

T = Kit("HeliTail", MATS, coll)
T.cyl("Paint", STEEL, 0.08, 0.14, (0.02, 0, 0), axis="x", segs=10)
T.ball("Paint", CREAM, 0.07, (0.09, 0, 0), scale=(0.8, 1, 1), segs=10, rings=6)
for sy in (-1, 1):
    rings = []
    for r in (0.05, 0.62, 0.9):
        rings.append([(0.02 + 0.018 * math.sin(t), sy * r, 0.07 * math.cos(t)) for t in [2 * math.pi * k / 8 for k in range(8)]])
    T.loft("Paint", DARK, rings[:2])
    T.loft("Paint", CREAM, rings[1:])
tail = T.build(ao=False)

for o in coll.objects:
    print(f"  {o.name}: {sum(len(p.vertices) - 2 for p in o.data.polygons)} tris")
tris = export(coll, os.path.join(OUT_DIR, "heli.glb"))
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "heli.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)

if PREVIEW:
    for o in rotor.values():
        o.location = G(0, 1.55, 0)
        o.rotation_euler = (0, 0, 0.4)
    for o in tail.values():
        o.location = G(0.2, 1.0, 7.3)
    look = workbench_preview(1400, 800)
    look(f"{PREVIEW}_front.png", (9, -5, -14), (0, 0, 1.5), 40)  # from below ahead, as we see it
    look(f"{PREVIEW}_door.png", (-14, 1, 2), (0, 0, 2.2), 35)  # side-on, the door to us (the show)
    look(f"{PREVIEW}_top.png", (-10, 9, 10), (0, 0, 2.0), 38)
    look(f"{PREVIEW}_crew.png", (-5.5, 0.2, -1.5), (-1.4, -0.4, 0.2), 45)
print(f"heli: ~{tris} tris")
