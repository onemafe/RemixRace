"""First part of the RemixRace route (gas station -> mountain road -> serpentine -> tunnel), soft-detailed
style. AO baked into vertex colours. Written in GAME axes (x right, y up, z towards the camera) via
Obj / G from rr_common.py. Each object is a set of meshes named <Object>_<Material>; materials named
Glow* are lights the game drives.

    Gantry_*    lyric-board gantry over the road (origin: road centre). Lattice masts on footings at
                x = +-10.6, a space truss across at 13.1-14.1 m, hangers, the board frame (the board
                itself, 21 x 6 m centred at y 9.8, z 0, is drawn by the game), a catwalk with a low
                railing, three floodlights over the board (Gantry_Glow)
    TrainLoco_* lead car of the night train (origin: car centre on the rails, nose towards -z): 22 m
                body with a rounded roof, a sloped nose with a windscreen, headlights (Glow_Head),
                window band (GlowWin), accent stripe (GlowStripe), bogies, pantograph
    TrainCar_*  the other cars: same body, gangways at both ends, roof units
    Viaduct_*   one 24 m section of the railway viaduct (road-facing side = -x, deck top y = 0): box
                girder with cornices, low walls, ballast + rails, a catenary mast, a hammerhead pier
                cap; Viaduct_Pier = the pier shaft, 1 m tall (the game scales it to the pier height);
                Viaduct_GlowEdge = the light strip along the road-facing wall
    Portal_*    tunnel portal facade (origin: road centre at the mouth, front = +z): voussoir arch
                ring with a keystone round the opening (half width 11.8 m, springing at y 6, rise 3.6),
                a concrete headwall with a cornice and buttresses, a name plate, two wall lamps
                (Portal_GlowLamp)
    Pole_*      power-line pole (origin: ground): tapered wooden pole, two cross-arms at 8.9 / 10.1 m,
                steel braces, insulator stacks at dx +-0.9, climbing pegs
    Spruce_Pine a spruce ~7 m: five drooping, star-edged tiers on a short trunk (one mesh, instanced)
    Rock_Stone  a boulder in a unit box (x, z in -0.5..0.5, y 0..1; the game scales it per instance):
                lumpy, faceted, with horizontal strata ledges

Headless:
    blender -b --factory-startup -P tools/blender/build_firstpart.py -- <glb_out_dir> [<preview_png_prefix>]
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
    if o.type == "MESH":
        bpy.data.objects.remove(o, do_unlink=True)

OBJ_MATS = {
    "Metal": mat("FP_Metal", 0x8E9098, metal=0.6, rough=0.4),
    "Dark": mat("FP_Dark", 0x2A2B33, metal=0.3, rough=0.5),
    "Concrete": mat("FP_Concrete", 0x8C8882, rough=0.9),
    "Stone": mat("FP_Stone", 0x9A938A, rough=0.85),
    "Body": mat("FP_TrainBody", 0xD9DBE6, metal=0.3, rough=0.35),
    "Wood": mat("FP_Wood", 0x5A4636, rough=0.9),
    "Ceramic": mat("FP_Ceramic", 0xB8D0C8, rough=0.3),
    "Pine": mat("FP_Pine", 0x1E3A34, rough=0.9),
    "Glow": mat("Glow_Lamp", 0xFFE6C8, emit=True),
    "GlowWin": mat("Glow_Window", 0xFFE2B8, emit=True),
    "GlowStripe": mat("Glow_Accent", 0xFF4FA3, emit=True),
    "GlowHead": mat("Glow_Head", 0xFFFFFF, emit=True),
    "GlowEdge": mat("Glow_Edge", 0xFFC8DE, emit=True),
    "GlowLamp": mat("Glow_PortalLamp", 0xFFE6C8, emit=True),
}
OBJ_COLL = fresh_collection("FirstPart")
built = {}

# ================================================================ gantry
g = Obj("Gantry")
MX, MZ = 10.6, -0.4  # mast centres
for sx in (-1, 1):
    x = sx * MX
    g.box("Concrete", 1.4, 0.6, 1.4, x, 0.3, MZ, r=0.06)
    g.box("Metal", 0.9, 0.04, 0.9, x, 0.62, MZ)  # base plate
    corners = [(x + dx, MZ + dz) for dx in (-0.3, 0.3) for dz in (-0.3, 0.3)]
    for cx, cz in corners:
        g.vcyl("Metal", 0.07, 13.8, cx, 7.5, cz, segs=8)
    # ties and zigzag braces on the faces we see (front / back), ties on the sides
    for k in range(10):
        y0 = 0.9 + k * 1.35
        y1 = y0 + 1.35
        for dz in (-0.3, 0.3):
            g.box("Metal", 0.6, 0.06, 0.06, x, y0, MZ + dz)
            a, b = (-0.3, 0.3) if k % 2 else (0.3, -0.3)
            g.tube("Metal", [(x + a, y0, MZ + dz), (x + b, y1, MZ + dz)], 0.03, segs=6)
        for dx in (-0.3, 0.3):
            g.box("Metal", 0.06, 0.06, 0.6, x + dx, y0, MZ)
# the truss across the road: four chords, verticals and diagonals
TY0, TY1 = 13.1, 14.1
for y in (TY0, TY1):
    for dz in (-0.35, 0.35):
        g.xcyl("Metal", 0.07, 2 * MX + 0.6, 0, y, MZ + dz, segs=8)
n = 14
for k in range(n + 1):
    x = -MX + 2 * MX * k / n
    for dz in (-0.35, 0.35):
        g.box("Metal", 0.06, TY1 - TY0, 0.06, x, (TY0 + TY1) / 2, MZ + dz)
        if k < n:
            x2 = -MX + 2 * MX * (k + 1) / n
            ya, yb = (TY0, TY1) if k % 2 else (TY1, TY0)
            g.tube("Metal", [(x, ya, MZ + dz), (x2, yb, MZ + dz)], 0.03, segs=6)
    g.box("Metal", 0.06, 0.06, 0.7, x, TY0, MZ)
# board frame + a border round the board face, hangers up to the truss
g.box("Dark", 21.4, 6.4, 0.3, 0, 9.8, -0.2, r=0.05)
for sy in (-1, 1):
    g.box("Metal", 21.6, 0.16, 0.14, 0, 9.8 + sy * 3.12, 0.02, r=0.03)
for sx in (-1, 1):
    g.box("Metal", 0.16, 6.4, 0.14, sx * 10.62, 9.8, 0.02, r=0.03)
for hx in (-8.0, -2.7, 2.7, 8.0):
    g.box("Metal", 0.08, TY0 - 12.95, 0.08, hx, (TY0 + 12.95) / 2, -0.3)
# catwalk under the board with a low railing
g.box("Dark", 21.0, 0.06, 0.8, 0, 6.6, 0.35)
for k in range(11):
    g.box("Metal", 0.05, 0.05, 0.8, -10 + 2 * k, 6.55, 0.35)  # brackets
    g.vcyl("Metal", 0.025, 0.55, -10 + 2 * k, 6.9, 0.72, segs=6)
g.xcyl("Metal", 0.03, 21.0, 0, 7.15, 0.72, segs=6)
# floodlights on arms over the board, shining down onto it
for lx in (-6.5, 0.0, 6.5):
    g.tube("Metal", [(lx, TY0, MZ + 0.35), (lx, 13.3, 1.2), (lx, 13.15, 1.6)], 0.04, segs=6)
    g.box("Dark", 0.8, 0.2, 0.42, lx, 13.05, 1.7, r=0.05, rot_z=0.0)
    g.box("Glow", 0.66, 0.03, 0.3, lx, 12.94, 1.7)
built["gantry"] = g.build()

# ================================================================ train
CAR_L = 22.0
HW = 1.55  # half width


def car_section(z, s=1.0, roof_drop=0.0):
    """cross-section ring of the body at z (s scales it, roof_drop lowers the roof for the nose)"""
    pts = [(-1.4 * s, 0.95), (-HW * s, 1.35), (-HW * s, 3.95 - roof_drop * 0.6)]
    for k in range(1, 6):  # rounded roof shoulder
        a = math.pi / 2 * k / 6
        pts.append((-(HW - 0.5 * (1 - math.cos(a))) * s, 3.95 - roof_drop * 0.6 + 0.65 * math.sin(a) - roof_drop * 0.4 * math.sin(a)))
    pts.append((-0.6 * s, 4.62 - roof_drop))
    full = pts + [(-x, y) for x, y in reversed(pts)]
    return [(x, y, z) for x, y in full]


def train_body(o, nose=False):
    rings = []
    z0 = -CAR_L / 2
    if nose:
        # the nose: sections shrink and the roof drops towards the front (windscreen slope)
        for k, (dz, s, drop) in enumerate([(-3.6, 0.72, 1.9), (-3.3, 0.85, 1.6), (-2.6, 0.95, 1.05), (-1.6, 0.99, 0.45), (-0.6, 1.0, 0.1)]):
            rings.append(car_section(z0 + dz, s, drop))
    else:
        rings.append(car_section(z0 + 0.1, 0.97))
    rings.append(car_section(z0 + 0.3))
    rings.append(car_section(CAR_L / 2 - 0.3))
    rings.append(car_section(CAR_L / 2 - 0.1, 0.97))
    o.loft("Body", rings)
    # skirt, bogies, wheels
    o.box("Dark", 2.9, 0.4, CAR_L - 1.2, 0, 0.95, 0, r=0.05)
    for bz in (-7.5, 7.5):
        o.box("Dark", 2.5, 0.45, 3.2, 0, 0.55, bz, r=0.08)
        for wz in (-0.9, 0.9):
            for sx in (-1, 1):
                o.xcyl("Metal", 0.42, 0.14, sx * 1.0, 0.45, bz + wz, segs=12)
    # window band (glows) + door outlines + the accent stripe
    for k in range(-5, 6):
        z = k * 1.65
        if abs(z - 7.0) < 0.9 or abs(z + 7.0) < 0.9:
            continue
        o.box("GlowWin", 2 * HW + 0.04, 0.85, 1.25, 0, 3.1, z)
    for dz in (-7.0, 7.0):
        for sx in (-1, 1):
            o.box("Dark", 0.04, 2.3, 1.3, sx * (HW + 0.005), 2.25, dz, r=0.02)
    o.box("GlowStripe", 2 * HW + 0.06, 0.14, CAR_L - 0.8, 0, 1.6, 0)
    # roof units
    for rz in (-5.5, 5.5):
        o.box("Metal", 1.6, 0.32, 3.0, 0, 4.75, rz, r=0.08)


loco = Obj("TrainLoco")
train_body(loco, nose=True)
z0 = -CAR_L / 2
# windscreen on the nose slope (a few cm proud of the body)
loco.p("Dark").quad([G(-0.9, 3.22, z0 - 3.15), G(0.9, 3.22, z0 - 3.15), G(1.0, 4.14, z0 - 1.75), G(-1.0, 4.14, z0 - 1.75)])
for sx in (-1, 1):
    loco.box("GlowHead", 0.42, 0.18, 0.1, sx * 0.75, 1.65, z0 - 3.62, r=0.03)
loco.box("Dark", 2.6, 0.5, 0.3, 0, 1.0, z0 - 3.4, r=0.08)  # coupler fairing
# pantograph
loco.box("Dark", 1.2, 0.12, 0.8, 0, 4.7, -3.0)
loco.tube("Metal", [(0, 4.75, -3.0), (0, 5.6, -2.0), (0, 6.2, -2.8)], 0.04, segs=6)
loco.xcyl("Metal", 0.04, 1.6, 0, 6.2, -2.8, segs=6)
built["loco"] = loco.build()

car = Obj("TrainCar")
train_body(car)
for gz in (-CAR_L / 2 - 0.25, CAR_L / 2 + 0.25):
    car.box("Dark", 2.3, 3.0, 0.55, 0, 2.6, gz, r=0.1)  # gangway bellows
built["car"] = car.build()

# ================================================================ viaduct section (24 m)
VL = 24.0
v = Obj("Viaduct")
girder = []
for z in (-VL / 2, VL / 2):
    girder.append([(-3.0, 0.0, z), (-3.0, -0.35, z), (-2.1, -1.7, z), (2.1, -1.7, z), (3.0, -0.35, z), (3.0, 0.0, z)])
v.loft("Concrete", girder)
for sx in (-1, 1):
    v.box("Concrete", 0.4, 0.4, VL, sx * 3.1, -0.15, 0, r=0.05)  # cornice
    v.box("Concrete", 0.22, 0.55, VL - 0.1, sx * 3.05, 0.27, 0, r=0.04)  # low wall
v.box("Dark", 3.4, 0.18, VL, 0, 0.09, 0, r=0.06)  # ballast
for sx in (-1, 1):
    v.box("Metal", 0.08, 0.14, VL, sx * 0.72, 0.25, 0)  # rails
for k in range(12):
    v.box("Wood", 2.5, 0.08, 0.25, 0, 0.2, -VL / 2 + 1 + 2 * k)  # sleepers
# catenary mast on the far side, arm over the track
v.vcyl("Metal", 0.12, 6.2, 2.75, 3.1, 0, segs=8)
v.tube("Metal", [(2.75, 5.8, 0), (-0.2, 5.9, 0)], 0.05, segs=6)
v.tube("Metal", [(2.75, 5.0, 0), (0.2, 5.8, 0)], 0.035, segs=6)
v.xcyl("Metal", 0.015, 0.4, 0.0, 5.75, 0, segs=4)
# hammerhead pier cap under the deck (the shaft below is Viaduct_Pier)
v.box("Concrete", 4.6, 1.1, 2.8, 0, -2.25, 0, r=0.12)
v.box("GlowEdge", 0.1, 0.1, VL - 0.2, -3.05, 0.6, 0)
built["viaduct"] = v.build()
vp = Obj("ViaductPier")
vp.p("Concrete").cyl(1.45, 1.0, G(0, -0.5, 0), segs=8, axis="Z", r2=1.2, rot=Euler((0, 0, math.pi / 8)))
built["pier"] = vp.build()

# ================================================================ tunnel portal
OW, SPR, RISE = 11.8, 6.0, 3.6  # opening half width, springing height, rise of the arch
OWO, RISEO = OW + 1.6, RISE + 1.6  # outside of the ring
p = Obj("Portal")
N_V = 21
for k in range(N_V):
    t0 = math.pi * k / N_V + 0.012
    t1 = math.pi * (k + 1) / N_V - 0.012
    key = k == N_V // 2
    ro = 0.5 if key else 0.0
    quad = [
        (OW * math.cos(t0), SPR + RISE * math.sin(t0)),
        ((OWO + ro) * math.cos(t0), SPR + (RISEO + ro) * math.sin(t0)),
        ((OWO + ro) * math.cos(t1), SPR + (RISEO + ro) * math.sin(t1)),
        (OW * math.cos(t1), SPR + RISE * math.sin(t1)),
    ]
    p.prism("Stone", quad, 0.1, 1.9 if key else 1.6)
for sx in (-1, 1):  # the legs of the ring: three stacked blocks each side
    for k in range(3):
        y0 = -1 + k * (SPR + 1) / 3 + 0.03
        y1 = -1 + (k + 1) * (SPR + 1) / 3 - 0.03
        xa, xb = sorted((sx * OW, sx * OWO))
        p.prism("Stone", [(xa, y0), (xb, y0), (xb, y1), (xa, y1)], 0.1, 1.6)
# headwall: a U-shaped facade round the ring, up to y 15
HW_X, HW_Y = 17.0, 15.0
face = [(-HW_X, -1), (-OWO, -1), (-OWO, SPR)]
for k in range(1, 24):
    t = math.pi - math.pi * k / 24
    face.append((OWO * math.cos(t), SPR + RISEO * math.sin(t)))
face += [(OWO, SPR), (OWO, -1), (HW_X, -1), (HW_X, HW_Y), (-HW_X, HW_Y)]
p.prism("Concrete", face, 0.05, 1.1)
p.box("Concrete", 2 * HW_X + 1.0, 0.6, 1.8, 0, HW_Y + 0.1, 0.75, r=0.08)  # cornice
p.box("Concrete", 2 * HW_X + 0.6, 0.25, 1.5, 0, HW_Y - 0.4, 0.75, r=0.05)
for sx in (-1, 1):
    p.box("Concrete", 1.5, HW_Y + 1.2, 1.9, sx * (HW_X + 0.3), (HW_Y - 1.2) / 2, 0.75, r=0.08)  # buttresses
    p.box("Metal", 0.5, 0.3, 0.5, sx * (OWO + 3.0), 8.6, 1.3, r=0.06)  # wall lamps
    p.box("GlowLamp", 0.4, 0.04, 0.4, sx * (OWO + 3.0), 8.44, 1.3)
    p.box("Metal", 0.08, 0.08, 0.45, sx * (OWO + 3.0), 8.75, 0.95)
p.box("Dark", 7.0, 1.3, 0.16, 0, 12.9, 1.15, r=0.05)  # name plate
p.box("Metal", 7.2, 1.5, 0.08, 0, 12.9, 1.1, r=0.03)
built["portal"] = p.build()

# ================================================================ power-line pole
pl = Obj("Pole")
pl.vcyl("Wood", 0.21, 10.9, 0, 5.45, 0, segs=10, r2=0.14)
for y in (8.9, 10.1):
    pl.box("Wood", 2.7, 0.15, 0.17, 0, y, 0, r=0.03)
    for sx in (-1, 1):
        pl.tube("Metal", [(sx * 0.07, y - 0.85, 0), (sx * 0.75, y - 0.08, 0)], 0.025, segs=6)
        for dx in (0.9, 0.45):
            if dx == 0.45 and y > 9:
                continue
            for k in range(3):  # insulator stack
                pl.vcyl("Ceramic", 0.085 - 0.012 * (k % 2), 0.05, sx * dx, y + 0.12 + 0.07 * k, 0, segs=10)
            pl.vcyl("Metal", 0.015, 0.25, sx * dx, y + 0.14, 0, segs=4)
for k in range(9):  # climbing pegs
    yy = 2.4 + k * 0.6
    pl.zcyl("Metal", 0.02, 0.3, 0, yy, 0.25 if k % 2 else -0.25, segs=4)
built["pole"] = pl.build()

# ================================================================ spruce
rnd = random.Random(11)
sp = Obj("Spruce")  # (one material: one instanced mesh in the game)
sp.vcyl("Pine", 0.14, 1.6, 0, 0.8, 0, segs=6, r2=0.1)
TIERS = [(1.0, 1.9, 1.5), (2.1, 1.6, 1.4), (3.2, 1.3, 1.3), (4.3, 0.95, 1.2), (5.3, 0.6, 1.1)]  # base y, radius, height
for yb, r, h in TIERS:
    n = 14
    outer = []
    for k in range(n):
        a = 2 * math.pi * k / n + rnd.uniform(-0.08, 0.08)
        rr = r * (1.0 if k % 2 == 0 else 0.72) * rnd.uniform(0.9, 1.08)
        droop = 0.25 if k % 2 == 0 else 0.05
        outer.append((rr * math.cos(a), yb - droop, rr * math.sin(a)))
    mid = [(0.55 * x, yb + 0.35 * h, 0.55 * z) for x, _, z in outer]
    sp.loft("Pine", [outer, mid, [(0.06 * x, yb + h, 0.06 * z) for x, _, z in outer]], cap=True)
sp.vcyl("Pine", 0.06, 0.9, 0, 6.6, 0, segs=6, r2=0.0)  # leader
built["spruce"] = sp.build()

# ================================================================ rock (unit box)
from mathutils import noise  # noqa: E402

rk = Obj("Rock")
part = rk.p("Stone")
ret = bmesh.ops.create_cube(part.bm, size=1.0, matrix=Matrix.Translation((0, 0, 0.5)))
bmesh.ops.subdivide_edges(part.bm, edges=part.bm.edges[:], cuts=5, use_grid_fill=True)
for vt in part.bm.verts:
    x, y, z = vt.co
    c = Vector((x, y, z - 0.5))
    c = c.lerp(c.normalized() * 0.5, 0.72)  # a rounded block
    p0 = Vector((x, y, z)) * 2.1 + Vector((3.1, 1.7, 0.4))
    c *= 1.0 + 0.24 * noise.noise(p0) + 0.07 * noise.noise(p0 * 4.3)  # big lumps + small facets
    zz = c.z + 0.5
    if (zz * 3.2) % 1.0 < 0.16 and 0.08 < zz < 0.92:  # strata: the sides step in in bands
        c.x *= 0.9
        c.y *= 0.9
    c.z = max(c.z, -0.5 + 0.02 * noise.noise(p0 * 3))  # sits flat on the ground
    vt.co = c
# fit the result into the unit box (x, y in -0.5..0.5, height 0..1) by scaling, not clipping
xs = [v.co.x for v in part.bm.verts]
ys = [v.co.y for v in part.bm.verts]
zs = [v.co.z for v in part.bm.verts]
for vt in part.bm.verts:
    vt.co = Vector((
        (vt.co.x - (min(xs) + max(xs)) / 2) / (max(xs) - min(xs)),
        (vt.co.y - (min(ys) + max(ys)) / 2) / (max(ys) - min(ys)),
        (vt.co.z - min(zs)) / (max(zs) - min(zs)),
    ))
built["rock"] = rk.build()
for o in built["rock"]:
    try:
        o.data.set_sharp_from_angle(angle=math.radians(28))  # faceted, but soft within a facet
    except AttributeError:
        pass

# ================================================================ AO + export
for group in built.values():
    bake_ao(group, distance=0.8, samples=24)
tris = export(OBJ_COLL, os.path.join(OUT_DIR, "firstpart.glb"))
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "firstpart.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
    print(f"saved {blend}")

if PREVIEW:
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "MATERIAL"
    sc.display.shading.show_cavity = True
    sc.render.resolution_x, sc.render.resolution_y = 1200, 700
    cam = bpy.data.objects.get("Camera")
    sc.camera = cam
    every = [o for grp in built.values() for o in grp]

    def solo(keys, offset=(0, 0, 0)):
        show = [o for k in keys for o in built[k]]
        for o in every:
            o.hide_render = o not in show

    def look(tag, eye, target, lens):
        cam.location = G(*eye)
        cam.rotation_euler = (Vector(G(*target)) - Vector(G(*eye))).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        sc.render.filepath = f"{PREVIEW}_{tag}.png"
        bpy.ops.render.render(write_still=True)

    solo(["gantry"])
    look("gantry", (-4, 3.5, 30), (0, 9, 0), 30)
    solo(["loco"])
    look("loco", (-9, 4, -24), (0, 2.5, -6), 30)
    solo(["car", "viaduct", "pier"])
    look("viaduct", (-14, 3, 22), (0, 0, 0), 28)
    solo(["portal"])
    look("portal", (-6, 4, 40), (0, 8, 0), 30)
    solo(["rock"])
    look("rock", (2.2, 1.2, 2.2), (0, 0.45, 0), 35)
    solo(["pole", "spruce"])
    for o in built["spruce"]:
        o.location.x += 4
    look("pole", (-6, 4, 12), (1.5, 5.5, 0), 30)
print(f"firstpart: ~{tris} tris")
