"""Pink companion car for RemixRace — a late-80s wedge hatchback with pop-up headlights, built
procedurally (data API only). Generic design of the era, not a copy of any real model.

Interactive (Blender MCP / Text Editor): exec this file; it rebuilds the "PinkCar" collection only.
Headless:
    blender --background --factory-startup --python tools/blender/build_pink_car.py -- <out_dir>

Output objects (separate glTF nodes so the game can animate them):
    Pink_Body, Pink_Detail                     — shell (arches cut) and the rest of the body
    Pink_Wheel_FL/FR/RL/RR                     — pivot at the wheel centre, axle along X
    Pink_Wiper_FL/FR/Rear                      — see build_player_car.py
    Pink_Popup_L, Pink_Popup_R                 — pop-up headlights. Pivot on the hinge (rear edge,
        axis along X). Rotation 0 = OPEN (pod stands up, lamp facing forward). Exported CLOSED: the
        node's X rotation is the closed angle (lid flush with the bonnet, lamp hidden underneath), so
        the game opens a pod by easing rotation.x from that value towards 0.

Conventions (docs/assets.md): 1 unit = 1 m, car front towards Blender +Y (= -Z in the game after
glTF export with +Y up). Glowing parts use Glow_* materials so the game can drive them.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else globals().get("OUT_DIR", "C:/Vibecoding/PaytaRemix/assets/blender")
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- collection
COLL_NAME = "PinkCar"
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
    "body": mat("Body_Pink", 0xFF5FA8, metal=0.3, rough=0.25, coat=1.0),
    "lower": mat("Body_Graphite", 0x22232A, metal=0.4, rough=0.45),
    "stripe": mat("Body_White", 0xF6F2F4, metal=0.2, rough=0.3, coat=0.6),
    "amber": mat("Lens_Amber", 0xFF9A2E, metal=0.1, rough=0.3),
    "glass": mat("Glass_Tint", 0x0D1220, metal=0.9, rough=0.05),
    "tyre": mat("Tyre", 0x141414, rough=0.85),
    "rim": mat("Rim", 0xD7DAE2, metal=0.4, rough=0.35),
    "tail": mat("Glow_Tail", 0xFF2A4A, emit=True),
    "head": mat("Glow_Head", 0xF4F8FF, emit=True),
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


# ---------------------------------------------------------------- body: low wedge
# station: (y, half_width, z_bottom, z_shoulder, z_top). Section = 8-point chamfered box.
# Long flat bonnet falling to a sharp low nose; short tail with a vertical panel for the light bar.
BODY = [
    (-2.20, 0.88, 0.30, 0.76, 0.84),
    (-2.08, 0.94, 0.25, 0.78, 0.88),
    (-1.40, 0.96, 0.22, 0.77, 0.87),
    (-0.40, 0.95, 0.20, 0.74, 0.83),
    (0.60, 0.95, 0.20, 0.71, 0.78),
    (1.40, 0.95, 0.20, 0.66, 0.72),
    (2.00, 0.92, 0.22, 0.54, 0.60),
    (2.26, 0.86, 0.26, 0.42, 0.46),
]
CH = 0.11  # chamfer
SH = 0.14  # shoulder inset of the top face


def body_section(y, hw, zb, zs, zt):
    return [
        (-hw + CH, y, zb), (hw - CH, y, zb),
        (hw, y, zb + CH), (hw, y, zs),
        (hw - SH, y, zt), (-hw + SH, y, zt),
        (-hw, y, zs), (-hw, y, zb + CH),
    ]


# ---------------------------------------------------------------- cabin: low glasshouse, fastback hatch
# station: (y, z_top); None = the glass meets the body (zero-height station)
CABIN = [(-1.80, None), (-0.95, 1.17), (-0.15, 1.23), (0.25, 1.22), (1.00, None)]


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
    if k == 1:  # top: roof in body colour, raked windscreen / hatch glass
        return "glass" if steep else "body"
    return "glass"  # sides: one dark glass band, no visible pillars (the 80s look)


shell = Builder(["body", "lower"])
shell.ring_loft([body_section(*s) for s in BODY], lambda a, k: "lower" if k == 0 else "body")
body = shell.to_object("Pink_Body")

b = Builder(["body", "lower", "stripe", "amber", "glass", "tail"])
b.ring_loft(cabin_rings(), cabin_key)

# white pinstripe pair along the flanks, falling slightly towards the nose (wedge line)
for s in (-1, 1):
    for dz in (0.0, 0.055):
        rings = []
        for y in [st[0] for st in BODY[1:-1]] + [2.12]:
            hw = lerp(BODY, y)[1]
            zc = 0.50 - 0.05 * (y + 2.1) / 4.2 + dz
            x0, x1 = s * (hw + 0.002), s * (hw + 0.006)
            rings.append([(x0, y, zc - 0.012), (x1, y, zc - 0.012), (x1, y, zc + 0.012), (x0, y, zc + 0.012)])
        b.ring_loft(rings, lambda a, k: "stripe")

# graphite sills and bumpers (80s: black bumpers wrapping the corners)
b.box("lower", (0.05, 2.3, 0.14), (-0.955, 0.0, 0.29))
b.box("lower", (0.05, 2.3, 0.14), (0.955, 0.0, 0.29))
b.box("lower", (1.78, 0.12, 0.16), (0, -2.24, 0.36))  # rear bumper
b.box("lower", (1.62, 0.10, 0.12), (0, 2.29, 0.30))  # front bumper / air dam
b.box("lower", (0.9, 0.02, 0.05), (0, 2.268, 0.40))  # grille slot in the nose
for s in (-1, 1):  # amber turn signals in the front bumper
    b.box("amber", (0.24, 0.02, 0.05), (s * 0.56, 2.345, 0.31))
# tail: full-width light bar on a black panel
b.box("lower", (1.70, 0.02, 0.18), (0, -2.205, 0.62))
b.box("tail", (1.62, 0.03, 0.08), (0, -2.215, 0.64))
# rear wing on two posts
b.box("body", (1.66, 0.30, 0.035), (0, -1.98, 1.02), (math.radians(-6), 0, 0))
for s in (-1, 1):
    b.box("lower", (0.05, 0.12, 0.16), (s * 0.62, -1.98, 0.93))
# door mirrors
for s in (-1, 1):
    b.box("lower", (0.06, 0.06, 0.06), (s * 0.86, 0.82, 0.83))
    b.box("body", (0.16, 0.08, 0.10), (s * 0.93, 0.80, 0.86))
detail = b.to_object("Pink_Detail")

# ---------------------------------------------------------------- pop-up headlights
# Pod, in its OPEN pose (rotation 0): a box standing on the hinge line, lamp on the front face
# (+Y), body-colour lid on the back face (-Y). Folding it forward by 90° + bonnet slope lays the
# lid flush on the bonnet and buries the lamp underneath.
POD_W, POD_D, POD_H = 0.40, 0.09, 0.22
HINGE_Y = 1.50
POD_X = 0.50
y_a, y_b = HINGE_Y, HINGE_Y + POD_H
slope = (lerp(BODY, y_a)[4] - lerp(BODY, y_b)[4]) / POD_H  # bonnet falls towards the nose
CLOSED = -(math.pi / 2 + math.atan(slope))
hinge_z = lerp(BODY, HINGE_Y)[4] + 0.006
for side, s in (("L", -1), ("R", 1)):
    p = Builder(["body", "lower", "head"])
    p.box("body", (POD_W, POD_D, POD_H), (0, POD_D / 2, POD_H / 2))
    p.box("lower", (POD_W - 0.04, 0.008, POD_H - 0.05), (0, POD_D + 0.003, POD_H / 2))  # bezel
    p.box("head", (POD_W - 0.10, 0.012, POD_H - 0.10), (0, POD_D + 0.007, POD_H / 2))  # lamp
    ob = p.to_object(f"Pink_Popup_{side}")
    ob.location = (s * POD_X, HINGE_Y, hinge_z)
    ob.rotation_euler = (CLOSED, 0, 0)

# ---------------------------------------------------------------- wheels: separate objects, pivot at centre
WHEEL_R = 0.33
WHEELS = {"Wheel_FL": (-0.84, 1.40), "Wheel_FR": (0.84, 1.40), "Wheel_RL": (-0.84, -1.40), "Wheel_RR": (0.84, -1.40)}
for name, (x, y) in WHEELS.items():
    w = Builder(["tyre", "rim"])
    side = 1 if x > 0 else -1
    w.cyl("tyre", WHEEL_R, 0.24, (0, 0, 0), segs=14)
    w.cyl("rim", 0.22, 0.02, (side * 0.115, 0, 0), segs=12)
    for k in range(8):  # many thin spokes: period mesh-style rims, and the spin still reads
        a = 2 * math.pi * k / 8
        w.box("tyre", (0.03, 0.025, 0.2), (side * 0.127, math.sin(a) * 0.1, math.cos(a) * 0.1), (a, 0, 0))
    ob = w.to_object("Pink_" + name)
    ob.location = (x, y, WHEEL_R)

# ---------------------------------------------------------------- wheel arches: boolean cut-outs
# Only the outer flank is cut (x >= 0.78), so the low bonnet keeps its surface over the wheels.
cutters = []
for name, (x, y) in WHEELS.items():
    c = Builder(["lower"])
    c.cyl("lower", 0.40, 0.44, (0, 0, 0), segs=18)
    ob = c.to_object("Cut_" + COLL_NAME + name)
    ob.location = (math.copysign(1.0, x), y, WHEEL_R + 0.02)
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
wiper("Pink_Wiper_Rear", rp, rf, 0.5)

front_y0, front_y1 = CABIN[-1][0], CABIN[-2][0]
ff = glass_frame(front_y0, front_y1, xdir=-1)  # blades rest pointing left, pivots on the right
for nm, px in (("Wiper_FL", -0.05), ("Wiper_FR", 0.55)):
    fp = Vector((px, front_y0, ff[3])) + ff[1] * 0.06 + ff[2] * 0.015
    wiper("Pink_" + nm, fp, ff, 0.56)

tris = sum(len(p.vertices) - 2 for o in coll.objects for p in o.data.polygons)
dims = tuple(round(d, 2) for d in body.dimensions)
print(f"PinkCar: {len(coll.objects)} objects, ~{tris} tris, body dims {dims}, pod closed {math.degrees(CLOSED):.1f} deg")

# ---------------------------------------------------------------- export
glb = os.path.join(OUT, "pink_car.glb")
for o in bpy.context.scene.objects:
    if o is not None:
        o.select_set(False)
for o in coll.objects:
    o.select_set(True)
bpy.context.view_layer.objects.active = detail
bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", use_selection=True, export_apply=True, export_yup=True)
print("exported", glb)
RESULT = {"tris": tris, "dims": dims, "glb": glb, "closed": CLOSED}
