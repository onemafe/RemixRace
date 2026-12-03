"""Start location of RemixRace: the mountain gas station, soft-detailed style (rounded boxes, layered
trims, small details in geometry; AO baked into vertex colours).

Only the solid parts are modelled here. Everything that lights up (canopy tube panels, the fascia
neon contour, pump screens, shop windows, signs) stays in GasStation.js, which drives it with the
music; the models keep the old blocking's envelope so those lights sit where they did.

Objects, each modelled around its own origin (on the ground) and placed by GasStation.js. A
multi-colour object is split into one mesh per material, named <Object>_<Material>:
    Canopy_*   — canopy centred on its columns: 4 columns on plinths, soffit, frames round the tube
                 panels, layered fascia (white / red / white) under a lip; 14 x 17 m, underside 5.2 m
    Island_*   — pump island 1.2 x 9 m with rounded ends, crash bollards, a bin
    Pump_*     — one fuel pump (the game places four): plinth, rounded body, screen bezels on both
                 sides (the glowing screens come from the game), red header, holsters, nozzles, hoses
    Shop_*     — the shop 9 x 18 m: plinth, walls, window frames with mullions and sills, door frame,
                 awning, sign board, roof coping, AC units, downpipes; the road side (-X) is the front

Coordinates: written in GAME axes (x right, y up, z towards the camera) and converted to Blender
(x, -z, y), so the glTF export (+Y up) lands back in game axes.

Headless:
    blender -b --factory-startup -P tools/blender/build_station.py -- <glb_out_dir> [<preview_png_prefix>]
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
    if o.type == "MESH":
        bpy.data.objects.remove(o, do_unlink=True)

MAT = {
    "White": mat("Station_White", 0xE8E4DC, rough=0.5, metal=0.1),
    "Red": mat("Station_Red", 0xC8283C, rough=0.45, metal=0.1),
    "Dark": mat("Station_Dark", 0x2A2B33, rough=0.5, metal=0.4),
    "Metal": mat("Station_Metal", 0x9A9CA6, rough=0.4, metal=0.6),
    "Concrete": mat("Station_Concrete", 0x6E6A66, rough=0.9),
    "Yellow": mat("Station_Yellow", 0xE8B830, rough=0.5),
    "Wall": mat("Station_Wall", 0x6A5A66, rough=0.85),
}
coll = fresh_collection("Station")


OBJ_MATS = MAT  # Obj (rr_common) builds with these
OBJ_COLL = coll

# ---------------------------------------------------------------- canopy (origin: canopy centre)
cn = Obj("Canopy")
for cx in (-4.5, 4.5):
    for cz in (-6.0, 6.0):
        cn.box("Concrete", 0.9, 0.5, 0.9, cx, 0.25, cz, r=0.06)
        cn.box("White", 0.46, 4.75, 0.46, cx, 2.85, cz, r=0.07)
        cn.box("Red", 0.5, 0.32, 0.5, cx, 1.05, cz, r=0.05)
        cn.box("White", 0.7, 0.18, 0.7, cx, 5.13, cz, r=0.05)  # capital
# soffit: its underside 1 cm below the fascia box's (5.21). Flush, the two white faces z-fought (the
# ceiling flickered as the camera moved)
cn.box("White", 13.8, 0.08, 16.8, 0, 5.24, 0)  # soffit
for dx in (-3.2, 0.0, 3.2):  # frames round the tube panels (the panels themselves glow in the game)
    for dz in (-5.0, 0.0, 5.0):
        for sx in (-1, 1):
            cn.box("Dark", 0.12, 0.06, 3.5, dx + sx * 0.88, 5.19, dz)
        for sz in (-1, 1):
            cn.box("Dark", 1.88, 0.06, 0.12, dx, 5.19, dz + sz * 1.68)
cn.box("White", 14.0, 0.11, 17.0, 0, 5.265, 0, r=0.02)  # fascia: white / red / white, then a lip
cn.box("Red", 14.02, 0.26, 17.02, 0, 5.45, 0, r=0.02)
cn.box("White", 14.0, 0.28, 17.0, 0, 5.72, 0, r=0.02)
cn.box("White", 14.06, 0.05, 17.06, 0, 5.875, 0, r=0.015)
cn.box("Dark", 13.9, 0.03, 16.9, 0, 5.905, 0)  # roof membrane, 1 cm proud of the lip (flush, it z-fought too)
canopy = cn.build()

# ---------------------------------------------------------------- pump island (origin: island centre)
isl = Obj("Island")
isl.box("Concrete", 1.2, 0.2, 7.8, 0, 0.1, 0, r=0.04)
for z in (-3.9, 3.9):
    isl.vcyl("Concrete", 0.6, 0.2, 0, 0.1, z, segs=16)
for bx in (-0.36, 0.36):
    for bz in (-4.3, 4.3):
        isl.vcyl("Yellow", 0.09, 0.85, bx, 0.62, bz, segs=10)
        isl.vcyl("Yellow", 0.1, 0.04, bx, 1.06, bz, segs=10, r2=0.05)
        isl.vcyl("Red", 0.095, 0.08, bx, 0.9, bz, segs=10)  # reflector band
isl.vcyl("Dark", 0.27, 0.78, 0, 0.6, -3.9, segs=14, r2=0.24)  # bin
isl.vcyl("Metal", 0.29, 0.06, 0, 1.0, -3.9, segs=14)
isl.box("Dark", 0.2, 0.06, 0.12, 0, 1.0, -3.65)  # its flap
island = isl.build()

# ---------------------------------------------------------------- pump (origin: pump centre)
pm = Obj("Pump")
pm.box("Concrete", 0.8, 0.12, 1.15, 0, 0.26, 0, r=0.03)
pm.box("White", 0.66, 1.38, 0.95, 0, 1.01, 0, r=0.06)
pm.box("Dark", 0.7, 0.4, 0.6, 0, 1.4, 0, r=0.03)  # screen bezels (screens glow in the game)
pm.box("Dark", 0.69, 0.18, 0.4, 0, 0.85, 0, r=0.02)  # card reader / keypad panel
pm.box("Red", 0.72, 0.34, 1.02, 0, 1.86, 0, r=0.06)
pm.box("White", 0.6, 0.06, 0.9, 0, 2.05, 0, r=0.02)
for sx in (-1, 1):
    pm.box("Dark", 0.1, 0.26, 0.18, sx * 0.38, 1.05, 0.3, r=0.02)  # holster
    pm.box("Dark", 0.07, 0.28, 0.07, sx * 0.44, 1.05, 0.3, r=0.015, rot_z=sx * 0.35)  # nozzle grip
    pm.tube("Dark", [(sx * 0.33, 1.62, -0.32), (sx * 0.5, 1.2, -0.38), (sx * 0.55, 0.55, -0.2), (sx * 0.5, 0.6, 0.15), (sx * 0.45, 0.95, 0.3)], 0.03)
pump = pm.build()

# ---------------------------------------------------------------- shop (origin: shop centre, front = -x)
sh = Obj("Shop")
F = -4.5  # front wall
sh.box("Concrete", 9.06, 0.45, 18.06, 0, 0.225, 0, r=0.03)
sh.box("Wall", 9.0, 3.95, 18.0, 0, 2.425, 0)
sh.box("Dark", 9.3, 0.3, 18.3, 0, 4.55, 0, r=0.04)  # coping
for wz in (-0.4, 2.7, 5.8):  # window frames: the glazing glows in the game
    sh.box("Dark", 0.12, 0.1, 2.6, F - 0.03, 2.65, wz)
    sh.box("Dark", 0.12, 2.1, 0.1, F - 0.03, 1.6, wz - 1.25)
    sh.box("Dark", 0.12, 2.1, 0.1, F - 0.03, 1.6, wz + 1.25)
    sh.box("Dark", 0.1, 2.0, 0.06, F - 0.03, 1.6, wz)  # mullion
    sh.box("White", 0.26, 0.08, 2.7, F - 0.08, 0.56, wz, r=0.02)  # sill
sh.box("Dark", 0.12, 0.1, 1.6, F - 0.03, 2.3, -3.4)  # door frame
for sz in (-1, 1):
    sh.box("Dark", 0.12, 2.3, 0.1, F - 0.03, 1.15, -3.4 + sz * 0.75)
sh.box("Dark", 1.25, 0.07, 12.0, F - 0.55, 2.92, 1.5, r=0.02, rot_z=-0.18)  # awning
sh.box("White", 0.06, 0.18, 12.0, F - 1.14, 2.75, 1.5)  # its valance
for az in (-4.0, 1.5, 7.0):
    sh.box("Metal", 0.04, 0.04, 0.04, F - 0.6, 2.9, az)
    sh.tube("Metal", [(F, 3.45, az), (F - 1.1, 2.85, az)], 0.02, segs=6)  # tie rods
sh.box("Dark", 0.08, 1.95, 7.3, F - 0.02, 3.7, 2.7, r=0.02)  # sign board (the sign glows in front)
for dz in (-8.95, 8.95):
    sh.vcyl("Metal", 0.055, 4.3, F - 0.05, 2.3, dz, segs=8)  # downpipes
for az in (-4.0, 3.0):
    sh.box("Metal", 1.4, 0.7, 1.0, 1.5, 5.05, az, r=0.06)  # AC units on the roof
    sh.vcyl("Dark", 0.32, 0.04, 1.5, 5.41, az, segs=14)
sh.vcyl("Metal", 0.08, 0.8, 2.6, 5.0, 6.0, segs=8)  # vent pipes
sh.vcyl("Metal", 0.12, 0.08, 2.6, 5.42, 6.0, segs=8)
shop = sh.build()

# ---------------------------------------------------------------- AO for the material-coloured pieces
for group in (canopy, island, pump, shop):
    bake_ao(group, distance=0.8, samples=32)

# ================================================================ small props (Kit: colour x AO in
# vertex colours, one white material). Each is modelled round its own origin on the ground and placed
# by GasStation.js; their lights / faces stay in the game:
#   Pylon_*  price pylon (the game puts it at X - 4.5, 16, turned -0.7): plinth, post, cabinet whose
#            front (+z) is the game's price face (2.6 x 2.4 at y 8.2, z 0.215), red crown, lamp arms
#   Booth_*  phone booth 1.1 x 1.1: red posts and roof, glazing bars, door handle, the phone with its
#            handset, cord and keypad on the +z wall, a shelf with a directory (glass, the lit header
#            at y 2.15 and the bulb come from the game)
#   VendA_*, VendB_*  drinks machines 0.8 x 1.95 x 1.0, front = -x: bezels round the game's glowing
#            panel (y 0.5..1.8, z +-0.4) and header strip (y 1.88), pickup bay, coin plate, side stripes
#   Ice_*    ice chest 0.85 x 1.16 x 1.8, front = -x: lid with handles and hasp, frame round the
#            game's ICE plate (1.5 x 0.6 at y 0.75), hinges, corner bumpers, drain
#   Tyre_*   one used tyre centred on its origin (axis = y, outer radius 0.55, 0.34 thick), treaded;
#            the game stacks them
KMAT = {"Paint": mat("Station_Paint", 0xFFFFFF, rough=0.55, metal=0.1), "Rubber": mat("Station_Rubber", 0xFFFFFF, rough=0.95, metal=0.0)}
P = "Paint"
CREAM, RED, DARKG, STEELG, CONC = 0xE8E4DC, 0xC8283C, 0x2A2B33, 0x8E9098, 0x8A857E
CHROMEG, WOOD, BRASS, RUBBERG = 0xC8CCD2, 0x8A6440, 0xD9A050, 0x26262A

pk = Kit("Pylon", KMAT, coll)
pk.box(P, CONC, (1.0, 0.5, 1.0), (0, 0.25, 0), r=0.06)
pk.box(P, STEELG, (0.7, 0.04, 0.7), (0, 0.52, 0), r=0.01)
for bx in (-0.27, 0.27):
    for bz in (-0.27, 0.27):
        pk.cyl(P, DARKG, 0.03, 0.06, (bx, 0.56, bz), segs=6)
pk.box(P, CREAM, (0.36, 6.4, 0.36), (0, 3.72, 0), r=0.05)
pk.box(P, RED, (0.4, 0.32, 0.4), (0, 1.05, 0), r=0.05)
pk.box(P, STEELG, (0.6, 0.3, 0.5), (0, 6.88, 0), r=0.05)  # collar under the cabinet
pk.box(P, CREAM, (2.84, 2.64, 0.4), (0, 8.2, 0), r=0.06)  # cabinet; the price face lies on its front
pk.box(P, DARKG, (2.64, 2.44, 0.02), (0, 8.2, 0.2))
pk.box(P, RED, (2.7, 2.5, 0.02), (0, 8.2, -0.205))  # back panel
pk.box(P, CREAM, (3.06, 0.06, 0.6), (0, 9.55, 0), r=0.02)  # crown: lip, red band, cap
pk.box(P, RED, (3.0, 0.36, 0.52), (0, 9.76, 0), r=0.05)
pk.box(P, CREAM, (2.9, 0.06, 0.44), (0, 9.96, 0), r=0.02)
for sx in (-1, 1):  # lamp arms aimed up at the face
    pk.tube(P, STEELG, [(sx * 0.9, 6.86, 0.18), (sx * 0.9, 6.86, 0.55), (sx * 0.9, 6.95, 0.75)], 0.025, segs=6)
    pk.box(P, DARKG, (0.3, 0.12, 0.16), (sx * 0.9, 7.0, 0.8), rot=(0.6, 0, 0), r=0.03)
pylon_k = pk.build(ao=True, ao_distance=0.8, samples=24, ground=True)

bk = Kit("Booth", KMAT, coll)
bk.box(P, CONC, (1.16, 0.08, 1.16), (0, 0.04, 0), r=0.02)
for sx in (-1, 1):
    for sz in (-1, 1):
        bk.box(P, RED, (0.09, 2.2, 0.09), (sx * 0.5, 1.18, sz * 0.5), r=0.025)
bk.box(P, RED, (1.18, 0.14, 1.18), (0, 2.35, 0), r=0.05)
bk.ball(P, RED, 0.56, (0, 2.42, 0), scale=(1, 0.2, 1), segs=16, rings=6)
for y in (2.03, 2.27):  # white plates above / below the lit header
    bk.box(P, CREAM, (1.08, 0.035, 1.08), (0, y, 0), r=0.01)
for y in (0.55, 1.75):  # glazing bars
    for sz in (-1, 1):
        bk.box(P, RED, (1.0, 0.04, 0.035), (0, y, sz * 0.5))
    bk.box(P, RED, (0.035, 0.04, 1.0), (0.5, y, 0))
bk.box(P, RED, (0.035, 0.04, 1.0), (-0.5, 0.55, 0))  # the door (-x, road side): kick rail + handle
bk.tube(P, CHROMEG, [(-0.52, 0.9, 0.32), (-0.56, 0.95, 0.32), (-0.56, 1.3, 0.32), (-0.52, 1.35, 0.32)], 0.015, segs=6)
bk.box(P, STEELG, (0.5, 0.75, 0.03), (0, 1.35, 0.47), r=0.01)  # phone back plate on the +z wall
bk.box(P, DARKG, (0.32, 0.46, 0.14), (0, 1.42, 0.39), r=0.03)
bk.box(P, DARKG, (0.08, 0.34, 0.08), (-0.11, 1.48, 0.3), r=0.03)  # handset on its hook
bk.ball(P, DARKG, 0.05, (-0.11, 1.65, 0.29))
bk.ball(P, DARKG, 0.05, (-0.11, 1.31, 0.29))
bk.tube(P, DARKG, [(-0.11, 1.3, 0.3), (-0.14, 1.15, 0.28), (-0.08, 1.05, 0.29), (0.0, 1.12, 0.31), (0.05, 1.22, 0.32)], 0.01, segs=5)
for i in range(4):
    for j in range(3):
        bk.box(P, CREAM, (0.04, 0.035, 0.015), (0.03 + j * 0.05, 1.33 + i * 0.05, 0.317))
bk.box(P, CHROMEG, (0.06, 0.02, 0.02), (0.08, 1.6, 0.317))  # coin slot
bk.box(P, WOOD, (0.5, 0.04, 0.24), (0, 1.0, 0.37), r=0.01)  # shelf + directory
bk.box(P, 0xE8C040, (0.24, 0.05, 0.18), (0.05, 1.045, 0.37), r=0.01)
booth_k = bk.build(ao=True, ao_distance=0.5, samples=24, ground=True)


def vend(name, body, stripe):
    v = Kit(name, KMAT, coll)
    v.box(P, DARKG, (0.74, 0.05, 0.94), (0, 0.025, 0))
    v.box(P, body, (0.8, 1.9, 1.0), (0, 1.0, 0), r=0.05)
    v.box(P, body, (0.84, 0.08, 1.04), (0, 1.99, 0), r=0.03)
    for y, h in ((1.81, 0.025), (0.475, 0.04)):  # bezel round the glowing panel
        v.box(P, DARKG, (0.03, h, 0.88), (-0.405, y, 0))
    for sz in (-1, 1):
        v.box(P, DARKG, (0.03, 1.36, 0.04), (-0.405, 1.14, sz * 0.43))
    v.box(P, DARKG, (0.03, 0.02, 0.88), (-0.405, 1.955, 0))  # over the header strip
    v.box(P, 0x141418, (0.04, 0.22, 0.7), (-0.39, 0.27, 0))  # pickup bay with its flap
    v.box(P, STEELG, (0.02, 0.15, 0.66), (-0.42, 0.3, 0), rot=(0, 0, -0.15), r=0.005)
    v.box(P, STEELG, (0.03, 0.2, 0.06), (-0.41, 0.3, 0.44), r=0.01)  # coin plate
    v.box(P, DARKG, (0.035, 0.05, 0.015), (-0.425, 0.35, 0.44))
    for sz in (-1, 1):  # side stripes
        v.box(P, stripe, (0.82, 0.2, 0.02), (0, 1.25, sz * 0.5))
        v.box(P, stripe, (0.82, 0.05, 0.02), (0, 0.98, sz * 0.5))
    v.box(P, DARKG, (0.02, 0.5, 0.7), (0.405, 1.4, 0))  # vent panel on the back
    return v.build(ao=True, ao_distance=0.5, samples=24, ground=True)


venda_k = vend("VendA", RED, CREAM)
vendb_k = vend("VendB", 0xEDE4D3, 0xE39B3B)

ik = Kit("Ice", KMAT, coll)
ik.box(P, 0x55575F, (0.8, 0.08, 1.74), (0, 0.04, 0))
ik.box(P, 0xF2F0EC, (0.85, 1.0, 1.8), (0, 0.58, 0), r=0.06)
ik.box(P, 0xF2F0EC, (0.9, 0.08, 1.86), (0, 1.12, 0), r=0.03)
ik.box(P, 0x9A9690, (0.86, 0.015, 1.82), (0, 1.075, 0))  # lid seam
for z in (-0.5, 0.5):
    ik.tube(P, STEELG, [(-0.44, 1.11, z - 0.12), (-0.5, 1.11, z - 0.12), (-0.5, 1.11, z + 0.12), (-0.44, 1.11, z + 0.12)], 0.016, segs=6)
    ik.cyl(P, STEELG, 0.03, 0.18, (0.44, 1.08, z), axis="z", segs=8)  # hinges
ik.box(P, STEELG, (0.03, 0.12, 0.08), (-0.44, 1.02, 0), r=0.01)  # hasp + padlock
ik.box(P, BRASS, (0.05, 0.1, 0.08), (-0.46, 0.91, 0), r=0.02)
ik.tube(P, BRASS, [(-0.46, 0.95, -0.025), (-0.46, 1.0, -0.025), (-0.46, 1.0, 0.025), (-0.46, 0.95, 0.025)], 0.008, segs=5)
for y in (0.43, 1.07):  # frame round the ICE plate
    ik.box(P, 0xC9C2B8, (0.03, 0.03, 1.6), (-0.435, y, 0))
for z in (-0.785, 0.785):
    ik.box(P, 0xC9C2B8, (0.03, 0.67, 0.03), (-0.435, 0.75, z))
for z in (-0.9, 0.9):  # corner bumpers
    ik.box(P, RUBBERG, (0.06, 0.95, 0.06), (-0.42, 0.58, z), r=0.02)
ik.cyl(P, STEELG, 0.025, 0.12, (-0.3, 0.15, 0.93), axis="z", segs=6)  # drain
ice_k = ik.build(ao=True, ao_distance=0.5, samples=24, ground=True)

tk = Kit("Tyre", KMAT, coll)
prof = [(0.22, -0.1), (0.25, -0.155), (0.36, -0.17), (0.48, -0.16), (0.535, -0.12), (0.55, -0.05), (0.55, 0.05), (0.535, 0.12), (0.48, 0.16), (0.36, 0.17), (0.25, 0.155), (0.22, 0.1)]
SEG = 36
rings = []
for k in range(SEG + 1):
    a = 2 * math.pi * k / SEG
    groove = 0.018 if k % 2 else 0.0  # tread blocks across the running surface
    ring = []
    for r, y in prof:
        rr = r - (groove if r > 0.53 else 0.0)
        ring.append((rr * math.cos(a), y, rr * math.sin(a)))
    rings.append(ring)
tk.p("Rubber", RUBBERG).loft(rings, cap=False)  # matte: no sky glints on the rubber
bmesh.ops.remove_doubles(tk.bm("Rubber", RUBBERG), verts=tk.bm("Rubber", RUBBERG).verts, dist=1e-5)
tyre_k = tk.build(ao=False, sharp=50)

# ---------------------------------------------------------------- export
for o in coll.objects:
    if o.name.split("_")[0] in ("Pylon", "Booth", "VendA", "VendB", "Ice", "Tyre"):
        print(f"  {o.name}: {sum(len(p.vertices) - 2 for p in o.data.polygons)} tris")
tris = export(coll, os.path.join(OUT_DIR, "station.glb"))
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "station.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
    print(f"saved {blend}")

if PREVIEW:
    # the small props in a row, vertex colours
    props = {"pylon": (pylon_k, -6.0), "booth": (booth_k, -2.5), "venda": (venda_k, -0.8), "vendb": (vendb_k, 0.4), "ice": (ice_k, 2.2), "tyre": (tyre_k, 4.0)}
    solid_all = [o for o in coll.objects]
    shown = []
    for key, (objs, px) in props.items():
        for o in objs.values():
            o.location = G(px, 0.19 if key == "tyre" else 0, 0)
            o.rotation_euler = (0, 0, math.pi / 2 if key in ("venda", "vendb", "ice") else 0)  # their fronts (-x) to the camera
            shown.append(o)
    for o in solid_all:
        o.hide_render = o not in shown
    look_k = workbench_preview(1400, 800)
    look_k(f"{PREVIEW}_props.png", (-1, 3.2, 9), (-0.5, 2.0, 0), 30)
    look_k(f"{PREVIEW}_props_close.png", (1.5, 1.6, 4.0), (1.2, 0.8, 0), 32)
    look_k(f"{PREVIEW}_pylon.png", (-4, 8, 9), (-6, 8, 0), 30)
    for o in shown:
        o.location = (0, 0, 0)
        o.rotation_euler = (0, 0, 0)
    for o in solid_all:
        o.hide_render = o in shown
    sc = bpy.context.scene
    # lay the pieces out as in the game (station-local, x right, z towards us), PARK_X = 16
    X = 16.0
    place = {id(canopy): (X + 3.2, 0), id(shop): (X + 16, 2)}
    for group, (gx, gz) in place.items():
        pass
    for o in canopy:
        o.location = G(X + 3.2, 0, 0)
    for o in shop:
        o.location = G(X + 16, 0, 2)
    for ix in (X + 2.3, X + 6.6):
        for o in island:
            d = o.copy()
            d.data = o.data
            d.location = G(ix, 0, 0)
            coll.objects.link(d)
        for dz in (-2.4, 2.4):
            for o in pump:
                d = o.copy()
                d.data = o.data
                d.location = G(ix, 0.0, dz)
                coll.objects.link(d)
    for o in island + pump:
        o.hide_render = True
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "MATERIAL"
    sc.display.shading.show_cavity = True
    sc.render.resolution_x, sc.render.resolution_y = 1200, 700
    cam = bpy.data.objects.get("Camera")
    sc.camera = cam

    def look(tag, eye, target, lens):
        cam.location = G(*eye)
        cam.rotation_euler = (Vector(G(*target)) - Vector(G(*eye))).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        sc.render.filepath = f"{PREVIEW}_{tag}.png"
        bpy.ops.render.render(write_still=True)

    look("wide", (-6, 4, 26), (X + 8, 2.5, 0), 24)
    look("pumps", (X - 3, 1.6, 5), (X + 4.5, 1.2, -1), 28)
print(f"station: ~{tris} tris")
