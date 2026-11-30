"""Player car for RemixRace — angular modern sports coupe, built procedurally (data API only).

Interactive (Blender MCP / Text Editor): exec this file; it rebuilds the "PlayerCar" collection only.
Headless:
    blender --background --factory-startup --python tools/blender/build_player_car.py -- <out_dir>

Output objects (exported as separate glTF nodes so the game can animate the wheels):
    Car_Body                      — body, cabin, lights (pivot: ground, car centre)
    Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR — pivot at the wheel centre, axle along X

Conventions (docs/assets.md): 1 unit = 1 m, car front towards Blender +Y (= -Z in the game after
glTF export with +Y up). Glowing parts use Glow_* materials so the game can drive them.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else globals().get("OUT_DIR", "C:/Vibecoding/RemixRace/assets/blender")
# VARIANT "player" (pearl coupe) or "pink" (the companion car: pink shooting-brake, white stripe)
VARIANT = globals().get("VARIANT", "player")
PINK = VARIANT == "pink"
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- collection
COLL_NAME = "PinkCar" if PINK else "PlayerCar"
coll = bpy.data.collections.get(COLL_NAME) or bpy.data.collections.new(COLL_NAME)
if coll.name not in [c.name for c in bpy.context.scene.collection.children]:
    bpy.context.scene.collection.children.link(coll)
for o in list(coll.objects):
    me = o.data
    bpy.data.objects.remove(o, do_unlink=True)
    if me is not None and me.users == 0:
        bpy.data.meshes.remove(me)


# ---------------------------------------------------------------- materials
def srgb(h):
    c = [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def mat(name, hexcol, metal=0.0, rough=0.5, emit=False, coat=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    if not m.node_tree:
        m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    col = srgb(hexcol)
    p.inputs["Base Color"].default_value = (*col, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    if "Coat Weight" in p.inputs:
        p.inputs["Coat Weight"].default_value = coat
    if emit:
        p.inputs["Emission Color"].default_value = (*col, 1)
        p.inputs["Emission Strength"].default_value = 5.0
    m.diffuse_color = (*col, 1)
    return m


M = {
    "body": mat("Body_Pink", 0xFF5FA8, metal=0.3, rough=0.25, coat=1.0) if PINK else mat("Body_Pearl", 0xECEAF2, metal=0.35, rough=0.22, coat=1.0),
    "lower": mat("Body_Graphite", 0x2A2C34, metal=0.5, rough=0.35),
    "stripe": mat("Body_White", 0xF6F2F4, metal=0.2, rough=0.3, coat=0.6) if PINK else mat("Body_Coral", 0xFF6F59, metal=0.2, rough=0.3, coat=0.6),
    "glass": mat("Glass_Tint", 0x0D1220, metal=0.9, rough=0.05),
    "tyre": mat("Tyre", 0x141414, rough=0.85),
    "rim": mat("Rim", 0xD7DAE2, metal=0.4, rough=0.35),
    "tail": mat("Glow_Tail", 0xFF2A4A, emit=True),
    "head": mat("Glow_Head", 0xF4F8FF, emit=True),
    "neon": mat("Glow_NeonPink", 0xFFD0E8, emit=True) if PINK else mat("Glow_Neon", 0x3DE8FF, emit=True),
}


class Builder:
    def __init__(self, keys):
        self.bm = bmesh.new()
        self.keys = keys

    def tag(self, faces, key):
        idx = self.keys.index(key)
        for f in faces:
            f.material_index = idx
            f.smooth = False

    def ring_loft(self, rings, key_of_face, cap=True):
        """rings: list of lists of (x, y, z); flat-shaded faces between consecutive rings."""
        vr = [[self.bm.verts.new(p) for p in r] for r in rings]
        n = len(rings[0])
        for a, (r0, r1) in enumerate(zip(vr, vr[1:])):
            for k in range(n):
                f = self.bm.faces.new((r0[k], r0[(k + 1) % n], r1[(k + 1) % n], r1[k]))
                self.tag([f], key_of_face(a, k))
        if cap:
            self.tag([self.bm.faces.new(list(reversed(vr[0])))], key_of_face(-1, -1))
            self.tag([self.bm.faces.new(vr[-1])], key_of_face(-2, -1))

    def box(self, key, size, loc, rot=(0, 0, 0)):
        mtx = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1))
        res = bmesh.ops.create_cube(self.bm, size=1.0, matrix=mtx)
        self.tag({f for v in res["verts"] for f in v.link_faces}, key)

    def cyl(self, key, r, depth, loc, segs):
        mtx = Matrix.Translation(loc) @ Euler((0, math.pi / 2, 0)).to_matrix().to_4x4()
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=segs, radius1=r, radius2=r, depth=depth, matrix=mtx)
        self.tag({f for v in res["verts"] for f in v.link_faces}, key)

    def to_object(self, name):
        me = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for k in self.keys:
            me.materials.append(M[k])
        ob = bpy.data.objects.new(name, me)
        coll.objects.link(ob)
        return ob


def lerp(st, y):
    for a, b in zip(st, st[1:]):
        if a[0] <= y <= b[0]:
            f = (y - a[0]) / (b[0] - a[0])
            return tuple(a[i] + (b[i] - a[i]) * f for i in range(len(a)))
    return st[0] if y < st[0][0] else st[-1]


# ---------------------------------------------------------------- body: chamfered wedge
# station: (y, half_width, z_bottom, z_shoulder, z_top). Section = 8-point chamfered box.
BODY = [
    (-2.22, 0.84, 0.32, 0.70, 0.84),
    (-2.05, 0.95, 0.26, 0.74, 0.90),
    (-1.40, 0.99, 0.24, 0.72, 0.88),
    (-0.40, 0.95, 0.22, 0.70, 0.84),
    (0.60, 0.95, 0.22, 0.70, 0.80),
    (1.40, 0.99, 0.22, 0.70, 0.76),
    (1.95, 0.94, 0.24, 0.58, 0.64),
    (2.24, 0.80, 0.30, 0.44, 0.50),
]
CH = 0.12  # chamfer
SH = 0.14  # shoulder inset of the top face


def body_section(y, hw, zb, zs, zt):
    return [
        (-hw + CH, y, zb), (hw - CH, y, zb),
        (hw, y, zb + CH), (hw, y, zs),
        (hw - SH, y, zt), (-hw + SH, y, zt),
        (-hw, y, zs), (-hw, y, zb + CH),
    ]


# ---------------------------------------------------------------- cabin: faceted trapezoid INSIDE the shoulders
# station: (y, z_top); None = the glass meets the body (zero-height station)
CABIN = [(-1.95, None), (-1.15, 1.14), (-0.30, 1.28), (0.40, 1.27), (0.95, None)]
if PINK:  # shooting brake: long flat roof that ends in a near-vertical tailgate
    CABIN = [(-2.0, None), (-1.85, 1.24), (-0.30, 1.30), (0.40, 1.29), (0.95, None)]


def cabin_rings():
    rings = []
    for y, zt in CABIN:
        _, hw, zb, zs, zbt = lerp(BODY, y)
        base_hw = hw - SH - 0.06
        base_z = zbt - 0.02
        if zt is None:
            zt = base_z + 0.01
        top_hw = base_hw - 0.2 * min(1, (zt - base_z) / 0.4)
        rings.append([(-base_hw, y, base_z), (-top_hw, y, zt), (top_hw, y, zt), (base_hw, y, base_z)])
    return rings


def cabin_key(a, k):
    if a < 0:
        return "glass"
    (y0, z0), (y1, z1) = CABIN[a], CABIN[a + 1]
    steep = z0 is None or z1 is None
    if k == 1:  # top: roof in body colour, sloped windscreen / rear screen in glass
        return "glass" if steep else "body"
    return "glass"


# the body shell is its own closed mesh: the wheel arches are boolean-cut from it alone
shell = Builder(["body", "lower"])
shell.ring_loft([body_section(*s) for s in BODY], lambda a, k: "lower" if k == 0 else "body")
body = shell.to_object("Pink_Body" if PINK else "Car_Body")

b = Builder(["body", "lower", "stripe", "glass", "tail", "head", "neon"])
b.ring_loft(cabin_rings(), cabin_key)

ROOF = [(y, z) for y, z in CABIN if z is not None]


def ribbon(points, hw=0.17, lift=0.006):
    rings = [[(-hw, y, z + lift), (hw, y, z + lift), (hw, y, z + lift - 0.004), (-hw, y, z + lift - 0.004)] for y, z in points]
    b.ring_loft(rings, lambda a, k: "stripe")


# coral stripe on bonnet, roof and deck
ribbon([(y, lerp(BODY, y)[4]) for y in (1.0, 1.4, 1.95, 2.22)])
ribbon([(y, lerp(ROOF, y)[1]) for y in (-1.1, -0.30, 0.40)])
ribbon([(y, lerp(BODY, y)[4]) for y in (-2.2, -2.05, -1.85)])

# lower parts
b.box("lower", (0.04, 2.2, 0.12), (-0.965, 0.0, 0.30))
b.box("lower", (0.04, 2.2, 0.12), (0.965, 0.0, 0.30))
b.box("lower", (1.3, 0.14, 0.07), (0, -2.14, 0.33))
b.box("lower", (1.5, 0.16, 0.035), (0, 2.18, 0.29))
b.box("body", (1.55, 0.14, 0.03), (0, -2.12, 0.93), (math.radians(14), 0, 0))  # ducktail lip
# lights
b.box("tail", (1.4, 0.035, 0.045), (0, -2.235, 0.74))
b.box("tail", (0.2, 0.035, 0.1), (-0.62, -2.232, 0.72))
b.box("tail", (0.2, 0.035, 0.1), (0.62, -2.232, 0.72))
b.box("head", (0.42, 0.04, 0.045), (-0.46, 2.245, 0.44), (0, 0, math.radians(-10)))
b.box("head", (0.42, 0.04, 0.045), (0.46, 2.245, 0.44), (0, 0, math.radians(10)))
b.box("neon", (0.02, 2.1, 0.02), (-0.99, 0.0, 0.235))
b.box("neon", (0.02, 2.1, 0.02), (0.99, 0.0, 0.235))
detail = b.to_object("Pink_Detail" if PINK else "Car_Detail")

# ---------------------------------------------------------------- wheels: separate objects, pivot at centre
WHEEL_R = 0.35
WHEELS = {"Wheel_FL": (-0.84, 1.40), "Wheel_FR": (0.84, 1.40), "Wheel_RL": (-0.84, -1.42), "Wheel_RR": (0.84, -1.42)}
for name, (x, y) in WHEELS.items():
    w = Builder(["tyre", "rim"])
    side = 1 if x > 0 else -1
    w.cyl("tyre", WHEEL_R, 0.26, (0, 0, 0), segs=14)
    w.cyl("rim", 0.23, 0.02, (side * 0.125, 0, 0), segs=10)
    for k in range(5):  # dark spokes over the rim, so the spin reads
        a = 2 * math.pi * k / 5
        w.box("tyre", (0.03, 0.05, 0.2), (side * 0.137, math.sin(a) * 0.1, math.cos(a) * 0.1), (a, 0, 0))
    ob = w.to_object(("Pink_" if PINK else "") + name)
    ob.location = (x, y, WHEEL_R)

# ---------------------------------------------------------------- wheel arches: boolean cut-outs
# One short cylinder per wheel covering only the outer part of the body, so each arch becomes a
# wheel well. New faces take the graphite material (material_mode TRANSFER).
cutters = []
for name, (x, y) in WHEELS.items():
    c = Builder(["lower"])
    c.cyl("lower", 0.44, 0.62, (0, 0, 0), segs=18)
    ob = c.to_object("Cut_" + COLL_NAME + name)
    ob.location = (math.copysign(0.86, x), y, WHEEL_R + 0.02)
    ob.hide_render = True
    ob.display_type = "WIRE"
    cutters.append(ob)
    mod = body.modifiers.new("Arch_" + name, "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.object = ob
    mod.solver = "EXACT"
    mod.material_mode = "TRANSFER"
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
cut_mesh = bpy.data.meshes.new_from_object(body.evaluated_get(dg))
old = body.data
body.modifiers.clear()
body.data = cut_mesh
cut_mesh.name = body.name
bpy.data.meshes.remove(old)
for ob in cutters:
    me = ob.data
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me)
for poly in cut_mesh.polygons:
    poly.use_smooth = False

# ---------------------------------------------------------------- wipers (separate objects, animated in game)
# Each wiper lies flat on its glass: local X = blade direction at rest (across the car, to the right),
# local Y = up the glass, local Z = glass normal. The game rotates them about local Z (= glTF local Y).
from mathutils import Vector


def glass_frame(y0, y1, xdir=1):
    _, hw, zb, zs, zbt = lerp(BODY, y0)
    z0 = zbt - 0.02 + 0.01
    z1 = dict(CABIN)[CABIN[1][0] if y1 < 0 else CABIN[-2][0]]
    up = Vector((0, y1 - y0, z1 - z0)).normalized()
    x = Vector((xdir, 0, 0))  # chosen so that local Z (x cross up) points out of the glass
    return x, up, x.cross(up), z0


def wiper(name, pivot, frame, length):
    x, up, n, _ = frame
    w = Builder(["lower"])
    w.box("lower", (0.05, 0.05, 0.03), (0, 0, 0.015))  # hub
    w.box("lower", (length, 0.018, 0.016), (length / 2, 0.0, 0.03))  # arm
    w.box("lower", (length * 0.85, 0.03, 0.02), (length * 0.55, 0.012, 0.02))  # rubber blade
    ob = w.to_object(name)
    m = Matrix((x, up, n)).transposed().to_4x4()
    m.translation = pivot
    ob.matrix_world = m
    return ob


rear_y0, rear_y1 = CABIN[0][0], CABIN[1][0]
rf = glass_frame(rear_y0, rear_y1)
rp = Vector((0, rear_y0, rf[3])) + rf[1] * 0.07 + rf[2] * 0.015
wiper(("Pink_" if PINK else "") + "Wiper_Rear", rp, rf, 0.5)

front_y0, front_y1 = CABIN[-1][0], CABIN[-2][0]
ff = glass_frame(front_y0, front_y1, xdir=-1)  # blades rest pointing left, pivots on the right
for nm, px in (("Wiper_FL", -0.05), ("Wiper_FR", 0.55)):
    fp = Vector((px, front_y0, ff[3])) + ff[1] * 0.06 + ff[2] * 0.015
    wiper(("Pink_" if PINK else "") + nm, fp, ff, 0.56)

tris = sum(len(p.vertices) - 2 for o in coll.objects for p in o.data.polygons)
dims = tuple(round(d, 2) for d in body.dimensions)
print(f"PlayerCar: {len(coll.objects)} objects, ~{tris} tris, body dims {dims}")

# ---------------------------------------------------------------- export
glb = os.path.join(OUT, "pink_car.glb" if PINK else "player_car.glb")
for o in bpy.context.scene.objects:
    if o is not None:
        o.select_set(False)
for o in coll.objects:
    o.select_set(True)
bpy.context.view_layer.objects.active = detail
bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", use_selection=True, export_apply=True, export_yup=True)
print("exported", glb)
RESULT = {"tris": tris, "dims": dims, "glb": glb}
