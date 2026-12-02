"""Roadside props for RemixRace, soft-detailed style (rounded profiles, chamfers, small details in
geometry; AO baked into vertex colours).

Objects (single material each; the game swaps them into its instanced rows by name):
    Parapet_Body   — one 6 m section of the low concrete parapet along the road edge: plinth, sloped
                     face, rounded coping, expansion joints at the ends, frames for the lights
    Parapet_Light  — its lights: a strip along the plinth + two square lamps in frames per section
                     (material Glow_Accent: the light theme's accent colour, pulsed by the music)
    Rail_Post      — metal railing that sits on the parapet's coping where the road needs a barrier
                     (cliff edge, bridge): base plates, posts every 2 m with caps, a lower tube
    Rail_Bar       — its top rail (Glow material in game: a faint reflector glow, theme channel)
    Lamp_Pole      — street lamp: tapered round pole on a chamfered plinth with a service hatch and
                     collars, a swan-neck arm reaching towards the road (-X), a rounded cobra-head
                     housing; height ~8.1 m, the head over x = -2.1
    Lamp_Head      — the lamp's convex lens under the housing (Glow_Lamp: the game drives it)
    Palm_Trunk     — curved trunk with swollen bark rings, flared foot, coconuts under the crown
    Palm_Crown     — 12 arching fronds (leaflets hanging in a V, saw-toothed edges) + a few young upright
                     ones; centred over the trunk top (~9.3 m); drawn double-sided

Conventions (docs/assets.md): metres, +Z up in Blender (= +Y in the game), the section runs along
Blender Y (= the road direction), the side facing the road is -X, pivot on the ground at the centre.

Headless:
    blender -b --factory-startup -P tools/blender/build_roadside.py -- <glb_out_dir> [<preview_png_prefix>]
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

# start from an empty scene (factory startup has a cube, a light and a camera)
for o in list(bpy.data.objects):
    if o.type == "MESH":
        bpy.data.objects.remove(o, do_unlink=True)

M = {
    "concrete": mat("Parapet_Concrete", 0xB8B0A4, rough=0.85),
    "light": mat("Glow_Accent", 0xFF4FA3, emit=True),
    "metal": mat("Street_Metal", 0x4A4C5A, metal=0.5, rough=0.45),
    "lamp": mat("Glow_Lamp", 0xFFE6C8, emit=True),
    "bark": mat("Palm_Bark", 0x5A4636, rough=0.9),
    "leaf": mat("Palm_Leaf", 0x2F6A4E, rough=0.7),
}
coll = fresh_collection("Roadside")

SEG = 6.0  # section length (the game's edge row spacing)
JOINT = 0.03  # half of the expansion joint between sections


def arc(cx, cz, r, a0, a1, n):
    """points on a circular arc in the XZ plane (angles in degrees, counter-clockwise)"""
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * k / n)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * k / n))) for k in range(n + 1)]


# ---------------------------------------------------------------- cross-section (X, Z), road side = -X
# plinth -> small step -> face leaning back slightly -> drip groove -> rounded coping, mirrored behind
H = 0.78  # top of the coping
road_side = [
    (-0.31, 0.0),
    (-0.31, 0.13),
    *arc(-0.29, 0.13, 0.02, 180, 90, 2)[1:],  # rounded plinth edge
    (-0.265, 0.16),
    (-0.255, 0.19),  # step up to the face
    (-0.225, 0.60),  # the face leans back a little
    (-0.235, 0.61),  # drip groove under the coping
    (-0.265, 0.615),  # coping overhangs the face
    (-0.265, H - 0.06),
    *arc(-0.205, H - 0.06, 0.06, 180, 90, 4)[1:],  # rounded top edge
]
section = road_side + [(-x, z) for (x, z) in reversed(road_side)]
# drop near-duplicate points where the halves meet
pts = []
for p in section:
    if not pts or (abs(p[0] - pts[-1][0]) > 1e-4 or abs(p[1] - pts[-1][1]) > 1e-4):
        pts.append(p)
if abs(pts[0][0] - pts[-1][0]) < 1e-4 and abs(pts[0][1] - pts[-1][1]) < 1e-4:
    pts.pop()

body = Part(coll, "Parapet_Body", M["concrete"])
# loft along Y; the ends are chamfered inwards so neighbouring sections show a clean joint
y0, y1 = -SEG / 2 + JOINT, SEG / 2 - JOINT
ch = 0.025
rings = []
for y, inset in [(y0, ch), (y0 + ch, 0.0), (y1 - ch, 0.0), (y1, ch)]:
    ring = []
    for x, z in pts:
        # shrink the section towards its middle at the chamfered ends (not the ground line)
        sx = x * (1 - inset * 2.2) if z > 0.001 else x
        sz = z - inset * 0.6 if z > H - 0.1 else z
        ring.append((sx, y, sz))
    rings.append(ring)
body.loft(rings, cap=True)

# frames for the two lamps: a raised, chamfered surround on the road face
LAMPS_Y = (-1.5, 1.5)
LZ0, LZ1 = 0.30, 0.52  # lamp opening, height
LW = 0.17  # half width of the opening
for ly in LAMPS_Y:
    fz0, fz1 = LZ0 - 0.05, LZ1 + 0.05
    fw = LW + 0.05
    # the face leans back, so the frame is a wedge that sits flush on it
    fx_back = -0.24
    body.loft(
        [
            [(fx_back, ly - fw, fz0), (fx_back, ly + fw, fz0), (fx_back + 0.01, ly + fw, fz1), (fx_back + 0.01, ly - fw, fz1)],
            [(-0.272, ly - fw + 0.012, fz0 + 0.012), (-0.272, ly + fw - 0.012, fz0 + 0.012), (-0.268, ly + fw - 0.012, fz1 - 0.012), (-0.268, ly - fw + 0.012, fz1 - 0.012)],
        ],
        cap=True,
    )
    # a small hood over each lamp
    body.box((0.07, 2 * fw, 0.025), (-0.285, ly, fz1 + 0.005), rot=(0, math.radians(-12), 0))

body_ob = body.build()

# ---------------------------------------------------------------- lights
light = Part(coll, "Parapet_Light", M["light"])
for ly in LAMPS_Y:
    # the lamp panel, a few mm proud of the frame's inner face
    light.box((0.012, 2 * LW, LZ1 - LZ0), (-0.268, ly, (LZ0 + LZ1) / 2))
# the strip along the plinth step (broken at the joints)
light.box((0.02, SEG - 0.5, 0.025), (-0.262, 0.0, 0.175))
light_ob = light.build()

# soft shading on the body (smooth normals on the rounded profile, flat where it's angular)
me = body_ob.data
for p in me.polygons:
    p.use_smooth = True
try:
    me.set_sharp_from_angle(angle=math.radians(40))
except AttributeError:
    me.use_auto_smooth = True
    me.auto_smooth_angle = math.radians(40)

# ---------------------------------------------------------------- railing on top of the parapet
# One 6 m section like the parapet (posts at -2, 0, +2: 2 m apart across sections too); the tubes
# run the full 6 m so neighbouring sections join seamlessly.
RZ = H  # top of the coping
railp = Part(coll, "Rail_Post", M["metal"])
for py in (-2.0, 0.0, 2.0):
    railp.box((0.2, 0.16, 0.02), (0.0, py, RZ + 0.01))  # base plate
    railp.cyl(0.035, 0.46, (0.0, py, RZ + 0.25), segs=8, axis="Z")  # post
    railp.cyl(0.05, 0.03, (0.0, py, RZ + 0.49), segs=8, axis="Z", r2=0.03)  # cap
    for bx in (-0.07, 0.07):  # bolts
        railp.cyl(0.012, 0.02, (bx, py, RZ + 0.03), segs=6, axis="Z")
railp.cyl(0.022, SEG, (0.0, 0.0, RZ + 0.2), segs=8, axis="Y")  # lower tube
railp_ob = railp.build()
for p in railp_ob.data.polygons:
    p.use_smooth = True
rail_bar = Part(coll, "Rail_Bar", M["metal"])
rail_bar.cyl(0.04, SEG, (0.0, 0.0, RZ + 0.42), segs=10, axis="Y")  # the top rail
rail_bar_ob = rail_bar.build()
for p in rail_bar_ob.data.polygons:
    p.use_smooth = True

# ---------------------------------------------------------------- street lamp
def ring_pts(c, n_vec, b_vec, r, segs, ry=None):
    """circle of radius r around centre c in the plane spanned by n_vec, b_vec (ry: other radius)"""
    ry = r if ry is None else ry
    return [
        tuple(c[i] + r * math.cos(2 * math.pi * k / segs) * n_vec[i] + ry * math.sin(2 * math.pi * k / segs) * b_vec[i] for i in range(3))
        for k in range(segs)
    ]


pole = Part(coll, "Lamp_Pole", M["metal"])
# plinth: a chamfered octagonal block with a raised service hatch on the road side
pole.cyl(0.26, 0.08, (0, 0, 0.04), segs=8, axis="Z", rot=Euler((0, 0, math.pi / 8)))
pole.cyl(0.24, 0.42, (0, 0, 0.29), segs=8, axis="Z", r2=0.2, rot=Euler((0, 0, math.pi / 8)))
pole.cyl(0.2, 0.05, (0, 0, 0.525), segs=8, axis="Z", r2=0.16, rot=Euler((0, 0, math.pi / 8)))
pole.box((0.04, 0.16, 0.24), (-0.215, 0, 0.3))
# the shaft: tapered, round (smooth), with two collars
PH = 7.55
shaft_rings = []
for k in range(6):
    t = k / 5
    shaft_rings.append(ring_pts((0, 0, 0.55 + t * (PH - 0.55)), (1, 0, 0), (0, 1, 0), 0.115 - 0.05 * t, 14))
pole.loft(shaft_rings, cap=True)
for z, r in [(0.75, 0.13), (3.2, 0.105), (PH - 0.05, 0.08)]:
    pole.cyl(r, 0.07, (0, 0, z), segs=14, axis="Z")
# swan-neck arm: a quadratic curve from the pole top over to the head, as a tube
P0, P1, P2 = (0.0, 0.0, PH - 0.1), (0.0, 0.0, 8.25), (-1.55, 0.0, 8.12)
arm_rings = []
N_ARM = 12
for k in range(N_ARM + 1):
    t = k / N_ARM
    c = tuple((1 - t) ** 2 * P0[i] + 2 * (1 - t) * t * P1[i] + t * t * P2[i] for i in range(3))
    d = tuple(2 * (1 - t) * (P1[i] - P0[i]) + 2 * t * (P2[i] - P1[i]) for i in range(3))
    L = math.sqrt(d[0] ** 2 + d[2] ** 2) or 1
    nrm = (-d[2] / L, 0, d[0] / L)  # in the XZ plane, perpendicular to the curve
    arm_rings.append(ring_pts(c, nrm, (0, 1, 0), 0.06 - 0.015 * t, 10))
pole.loft(arm_rings, cap=True)
# cobra-head housing: rounded sections along X (upper half-ellipse + flat underside)
HX = [(-1.45, 0.07, 0.07), (-1.6, 0.13, 0.11), (-1.85, 0.2, 0.15), (-2.15, 0.24, 0.16), (-2.45, 0.22, 0.13), (-2.65, 0.15, 0.08), (-2.74, 0.06, 0.035)]
HZ = 7.96  # underside of the housing
hous_rings = []
for x, w, h in HX:
    ring = [(x, w * math.cos(math.pi * k / 8), HZ + h * math.sin(math.pi * k / 8)) for k in range(9)]
    ring += [(x, -w * 0.7, HZ - 0.02), (x, w * 0.7, HZ - 0.02)]  # a shallow lip round the lens
    hous_rings.append(ring)
pole.loft(hous_rings, cap=True)
pole_ob = pole.build()
for p in pole_ob.data.polygons:
    p.use_smooth = True
try:
    pole_ob.data.set_sharp_from_angle(angle=math.radians(35))
except AttributeError:
    pole_ob.data.use_auto_smooth = True
    pole_ob.data.auto_smooth_angle = math.radians(35)

# the lens: a shallow convex dome under the housing, so it also reads from the side
head = Part(coll, "Lamp_Head", M["lamp"])
LX = [(-1.72, 0.08, 0.01), (-1.85, 0.15, 0.03), (-2.1, 0.17, 0.045), (-2.35, 0.15, 0.035), (-2.52, 0.08, 0.012)]
lens_rings = []
for x, w, d in LX:
    lens_rings.append([(x, w * math.cos(math.pi * k / 8), HZ - 0.025 - d * math.sin(math.pi * k / 8)) for k in range(9)])
head.loft(lens_rings, cap=True)
head_ob = head.build()

# ---------------------------------------------------------------- palm
import random

rnd = random.Random(7)
trunk = Part(coll, "Palm_Trunk", M["bark"])
TH, LEAN = 9.0, 0.7
N_T = 18


def trunk_at(t):
    """centre of the trunk at height fraction t: a gentle S-curve leaning towards +x"""
    return (LEAN * t * t - 0.12 * math.sin(t * math.pi), 0.08 * math.sin(t * math.pi * 1.3), t * TH)


t_rings = []
for i in range(N_T + 1):
    t = i / N_T
    c = trunk_at(t)
    r = 0.27 - 0.09 * t + 0.18 * max(0.0, 0.12 - t) / 0.12  # tapering, with a flared foot
    r *= 1.1 if (i % 2 and 0.1 < t < 0.97) else 1.0  # swollen bark rings
    t_rings.append(ring_pts(c, (1, 0, 0), (0, 1, 0), r, 10))
trunk.loft(t_rings, cap=True)
top = trunk_at(1.0)
# coconuts in a cluster just under the crown
for k in range(5):
    a = k / 5 * 2 * math.pi + 0.3
    trunk.cyl(0.13, 0.22, (top[0] + 0.24 * math.cos(a), top[1] + 0.24 * math.sin(a), top[2] - 0.25 - 0.06 * (k % 2)), segs=8, axis="Z", r2=0.09)
trunk_ob = trunk.build()
for p in trunk_ob.data.polygons:
    p.use_smooth = True

crown = Part(coll, "Palm_Crown", M["leaf"])


def frond(yaw, pitch, length, width, droop, segs=16):
    """one frond: a rib along an arching, drooping curve with leaflets hanging down both sides (a deep
    V); the leaflet edge is saw-toothed, each tooth leaning towards the tip, so the silhouette reads
    as a feather"""
    side = (-math.sin(yaw), math.cos(yaw), 0.0)  # across the frond

    def centre(u):
        out = length * u
        up = math.sin(pitch) * out - droop * (u ** 1.8) * length
        return (top[0] + out * math.cos(yaw), top[1] + out * math.sin(yaw), top[2] + 0.1 + up)

    rib, left, right = [], [], []
    for i in range(segs + 1):
        u = i / segs
        cx, cy, cz = centre(u)
        env = math.sin(math.pi * min(1.0, 0.08 + u * 0.98)) ** 0.6  # narrow at the base and the tip
        tooth = i % 2 == 1
        w = width * env * (1.0 if tooth else 0.45)
        # a tooth's tip sits a little further along the frond than its base
        ut = min(1.0, u + (0.5 / segs if tooth else 0.0))
        tx, ty, tz = centre(ut)
        hang = (0.75 if tooth else 0.35) * w  # leaflets hang below the rib
        rib.append((cx, cy, cz + 0.03))
        left.append((tx - side[0] * w, ty - side[1] * w, tz - hang))
        right.append((tx + side[0] * w, ty + side[1] * w, tz - hang))
    vl = [crown.bm.verts.new(p) for p in left]
    vr = [crown.bm.verts.new(p) for p in rib]
    vg = [crown.bm.verts.new(p) for p in right]
    for i in range(segs):
        crown.bm.faces.new((vl[i], vr[i], vr[i + 1], vl[i + 1]))
        crown.bm.faces.new((vr[i], vg[i], vg[i + 1], vr[i + 1]))


N_F = 12
for k in range(N_F):
    yaw = k / N_F * 2 * math.pi + rnd.uniform(-0.18, 0.18)
    frond(yaw, pitch=rnd.uniform(0.35, 0.6), length=rnd.uniform(3.4, 4.4), width=rnd.uniform(0.42, 0.5), droop=rnd.uniform(0.7, 0.95))
for k in range(4):  # young fronds standing up in the middle
    frond(k / 4 * 2 * math.pi + 0.4, pitch=1.15, length=2.0, width=0.24, droop=0.3, segs=8)
crown_ob = crown.build()
for p in crown_ob.data.polygons:
    p.use_smooth = True

# ---------------------------------------------------------------- AO + export
bake_ao([body_ob], distance=0.6, samples=48)
bake_ao([pole_ob], distance=0.4, samples=32)
bake_ao([railp_ob], distance=0.2, samples=16, ground=False)
bake_ao([trunk_ob, crown_ob], distance=0.8, samples=32)
tris = export(coll, os.path.join(OUT_DIR, "roadside.glb"))
# the .blend next to the other sources (assets/blender), to open and tweak by hand
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "roadside.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
    print(f"saved {blend}")

if PREVIEW:
    # a quick look: three sections in a row, from the driver's side and from above-behind
    sc = bpy.context.scene
    for k in (-1, 1):
        for src in (body_ob, light_ob):
            dup = src.copy()
            dup.data = src.data
            dup.location.y = k * SEG
            coll.objects.link(dup)
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "VERTEX" if body_ob.data.color_attributes else "MATERIAL"
    sc.display.shading.show_cavity = True
    sc.render.resolution_x, sc.render.resolution_y = 1200, 700
    cam = bpy.data.objects.get("Camera")
    if cam is None:
        cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
        sc.collection.objects.link(cam)
    sc.camera = cam
    for o in (pole_ob, head_ob):
        o.location.x += 1.2  # stand the lamp behind the parapet, as in the game
    from mathutils import Vector

    def look(tag, eye, target, lens):
        cam.location = eye
        cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        sc.render.filepath = f"{PREVIEW}_{tag}.png"
        bpy.ops.render.render(write_still=True)

    look("road", (-3.2, -6.5, 1.3), (0.2, 4.0, 0.3), 35)
    look("close", (-1.3, -2.6, 0.75), (0.0, 1.0, 0.4), 30)
    look("lamp", (-7.5, -9.0, 3.5), (0.5, 0.0, 4.0), 30)
    look("lamphead", (-3.2, -2.8, 6.6), (-0.9, 0.0, 8.0), 40)
    for o in (trunk_ob, crown_ob):
        o.location.x += 30  # the palm on its own
    look("palm", (22.0, -14.0, 4.0), (30.5, 0.0, 5.5), 35)
    look("crown", (25.5, -6.0, 6.5), (30.6, 0.0, 9.0), 35)
print(f"roadside: ~{tris} tris")
