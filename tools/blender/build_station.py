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
cn.box("White", 13.8, 0.08, 16.8, 0, 5.25, 0)  # soffit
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
cn.box("Dark", 13.9, 0.04, 16.9, 0, 5.88, 0)  # roof membrane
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

# ---------------------------------------------------------------- AO + export
for group in (canopy, island, pump, shop):
    bake_ao(group, distance=0.8, samples=32)
tris = export(coll, os.path.join(OUT_DIR, "station.glb"))
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "station.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
    print(f"saved {blend}")

if PREVIEW:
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
