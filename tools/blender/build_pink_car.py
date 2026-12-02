"""Pink companion car for RemixRace: a soft-detailed late-80s wedge hatchback with pop-up headlights,
built procedurally. Generic design of the era, not a copy of any real model. Same style and machinery
as the player car (build_player_car.py), her own character: a big glass hatch with a roof spoiler, a
pair of white pinstripes, black bumpers wrapping the corners, four round tail lamps on a black panel,
white turbo-fan rims.

Headless:
    blender -b --factory-startup -P tools/blender/build_pink_car.py -- <out_dir> [<preview_png_prefix>]

Output objects (separate glTF nodes so the game can animate them):
    Pink_Body, Pink_Detail                     — shell (wheel wells cut) and the rest of the body
    Pink_Wheel_FL/FR/RL/RR                     — pivot at the wheel centre, axle along X
    Pink_Wiper_FL/FR/Rear                      — lie on their glass, rotated about local Z in game
    Pink_Popup_L, Pink_Popup_R                 — pop-up headlights. Pivot on the hinge (rear edge,
        axis along X). Rotation 0 = OPEN (pod stands up, lamps facing forward). Exported CLOSED: the
        node's X rotation is the closed angle (lid flush with the bonnet, lamps hidden underneath), so
        the game opens a pod by easing rotation.x from that value towards 0.

Conventions (docs/assets.md): metres, car front towards Blender +Y (= -Z in the game), +Z up.
Glow_Tail / Glow_Head are driven by the game; AO is baked into vertex colours.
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
coll = fresh_collection("PinkCar")

M = {
    "body": mat("Body_Pink", 0xFF5FA8, metal=0.3, rough=0.25, coat=1.0),
    "lower": mat("Body_Graphite", 0x22232A, metal=0.4, rough=0.45),
    "stripe": mat("Body_White", 0xF6F2F4, metal=0.2, rough=0.3, coat=0.6),
    "glass": mat("Glass_Tint", 0x0D1220, metal=0.9, rough=0.05),
    "chrome": mat("Trim_Chrome", 0xD8DAE0, metal=0.95, rough=0.25),
    "tyre": mat("Tyre", 0x161616, rough=0.85),
    "rim": mat("Rim_White", 0xF2F0EC, metal=0.2, rough=0.35),
    "plate": mat("Plate_White", 0xEDEBE4, rough=0.6),
    "amber": mat("Lens_Amber", 0xFF9A2E, metal=0.1, rough=0.3),
    "tail": mat("Glow_Tail", 0xFF2A4A, emit=True),
    "head": mat("Glow_Head", 0xF4F8FF, emit=True),
}


class Builder:
    """one multi-material mesh (material per face), Blender axes"""

    def __init__(self, keys):
        self.bm = bmesh.new()
        self.keys = keys

    def tag(self, faces, key):
        idx = self.keys.index(key)
        for f in faces:
            f.material_index = idx

    def loft(self, rings, key_of_face, cap=True):
        vr = [[self.bm.verts.new(p) for p in r] for r in rings]
        n = len(rings[0])
        for a, (r0, r1) in enumerate(zip(vr, vr[1:])):
            for k in range(n):
                f = self.bm.faces.new((r0[k], r0[(k + 1) % n], r1[(k + 1) % n], r1[k]))
                self.tag([f], key_of_face(a, k))
        if cap:
            self.tag([self.bm.faces.new(list(reversed(vr[0])))], key_of_face(-1, -1))
            self.tag([self.bm.faces.new(vr[-1])], key_of_face(-2, -1))

    def box(self, key, size, loc, rot=(0, 0, 0), r=0.0):
        mtx = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1))
        res = bmesh.ops.create_cube(self.bm, size=1.0, matrix=mtx)
        faces = {f for v in res["verts"] for f in v.link_faces}
        self.tag(faces, key)
        if r > 0:
            edges = list({e for v in res["verts"] for e in v.link_edges})
            out = bmesh.ops.bevel(self.bm, geom=edges, offset=min(r, 0.45 * min(size)), segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
            self.tag(out.get("faces", []), key)

    def cyl(self, key, r, depth, loc, segs, axis="X", r2=None):
        rot = {"X": Euler((0, math.pi / 2, 0)), "Y": Euler((math.pi / 2, 0, 0)), "Z": Euler((0, 0, 0))}[axis]
        mtx = Matrix.Translation(loc) @ rot.to_matrix().to_4x4()
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=depth, matrix=mtx)
        self.tag({f for v in res["verts"] for f in v.link_faces}, key)

    def tube(self, key, pts, r, segs=8):
        P = [Vector(p) for p in pts]
        rings = []
        for i, c in enumerate(P):
            d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
            a = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
            n = d.cross(a).normalized()
            b = d.cross(n).normalized()
            rings.append([tuple(c + r * (math.cos(2 * math.pi * k / segs) * n + math.sin(2 * math.pi * k / segs) * b)) for k in range(segs)])
        self.loft(rings, lambda a, k: key)

    def to_object(self, name, smooth_angle=35):
        me = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for k in self.keys:
            me.materials.append(M[k])
        for p in me.polygons:
            p.use_smooth = True
        try:
            me.set_sharp_from_angle(angle=math.radians(smooth_angle))
        except AttributeError:
            pass
        ob = bpy.data.objects.new(name, me)
        coll.objects.link(ob)
        return ob



def lerp(st, y):
    for a, b in zip(st, st[1:]):
        if a[0] <= y <= b[0]:
            f = (y - a[0]) / (b[0] - a[0])
            return tuple(a[i] + (b[i] - a[i]) * f for i in range(len(a)))
    return st[0] if y < st[0][0] else st[-1]


# ---------------------------------------------------------------- body shell: rounded sections
# station: (y, half width, z bottom, z top, top corner radius): a low wedge, the bonnet falling to a
# sharp low nose, a short tail with a vertical panel for the lamps
BODY = [
    (-2.20, 0.86, 0.30, 0.80, 0.10),
    (-2.10, 0.93, 0.26, 0.85, 0.13),
    (-1.60, 0.955, 0.23, 0.86, 0.15),
    (-0.60, 0.955, 0.21, 0.82, 0.17),
    (0.50, 0.955, 0.21, 0.79, 0.17),
    (1.05, 0.96, 0.21, 0.79, 0.16),  # front fenders up round the wheels
    (1.60, 0.95, 0.22, 0.75, 0.14),
    (2.00, 0.92, 0.24, 0.62, 0.11),
    (2.24, 0.85, 0.27, 0.48, 0.07),
    (2.29, 0.78, 0.31, 0.42, 0.04),
]
RB = 0.07  # bottom corner radius


def section(y, hw, zb, zt, rt, n=5):
    """rounded-rectangle cross-section at station y, counter-clockwise seen from the front"""
    pts = []

    def corner(cx, cz, r, a0, a1):
        for k in range(n + 1):
            a = math.radians(a0 + (a1 - a0) * k / n)
            pts.append((cx + r * math.cos(a), y, cz + r * math.sin(a)))

    corner(-hw + RB, zb + RB, RB, 180, 270)
    corner(hw - RB, zb + RB, RB, 270, 360)
    corner(hw - rt, zt - rt, rt, 0, 90)
    corner(-hw + rt, zt - rt, rt, 90, 180)
    return pts



N_SEC = len(section(0, 1, 0, 1, 0.1))
QUARTER = N_SEC // 4
shell = Builder(["body", "lower"])
shell.loft([section(*s) for s in BODY], lambda a, k: "lower" if k < QUARTER else "body")
body = shell.to_object("Pink_Body", smooth_angle=50)

# ---------------------------------------------------------------- cabin: low glasshouse, fastback hatch
CABIN = [(-1.95, None), (-1.00, 1.15), (-0.15, 1.22), (0.30, 1.21), (1.02, None)]
d = Builder(["body", "lower", "stripe", "glass", "chrome", "plate", "amber", "tail"])


def cabin_rings():
    rings = []
    for y, zt in CABIN:
        _, hw, zb, zbt, _ = lerp(BODY, y)
        base_hw = hw - 0.16
        base_z = zbt - 0.025
        if zt is None:
            zt = base_z + 0.01
        k = min(1.0, (zt - base_z) / 0.4)
        top_hw = base_hw - 0.2 * k
        c = 0.07 * k
        rings.append([(-base_hw, y, base_z), (-top_hw - c * 0.6, y, zt - c), (-top_hw + c, y, zt), (top_hw - c, y, zt), (top_hw + c * 0.6, y, zt - c), (base_hw, y, base_z)])
    return rings


def cabin_key(a, k):
    if a < 0:
        return "glass"
    z0, z1 = CABIN[a][1], CABIN[a + 1][1]
    steep = z0 is None or z1 is None
    if k in (1, 3):
        return "body"
    if k == 2:
        return "glass" if steep else "body"
    return "glass"  # one dark glass band down the side (the 80s look: no visible B pillar)


d.loft(cabin_rings(), cabin_key)
# roof spoiler over the top of the hatch glass
d.box("body", (1.18, 0.22, 0.04), (0, -1.06, 1.15), rot=(math.radians(-10), 0, 0), r=0.015)

# pair of white pinstripes along the flanks, falling slightly towards the nose (the wedge line)
for sx in (-1, 1):
    for dz in (0.0, 0.055):
        # in three runs: behind the rear wheel, between the wheels, ahead of the front wheel
        for y0, y1 in ((-2.06, -1.84), (-0.96, 0.96), (1.84, 2.2)):
            rings = []
            for k in range(7):
                y = y0 + (y1 - y0) * k / 6
                hw = lerp(BODY, y)[1]
                zc = 0.52 - 0.05 * (y + 2.1) / 4.2 + dz
                x0, x1 = sx * (hw + 0.002), sx * (hw + 0.006)
                rings.append([(x0, y, zc - 0.011), (x1, y, zc - 0.011), (x1, y, zc + 0.011), (x0, y, zc + 0.011)])
            d.loft(rings, lambda a, k: "stripe")

# black bumpers wrapping the corners, air dam, grille slot, turn signals
d.box("lower", (1.84, 0.2, 0.17), (0, -2.2, 0.36), r=0.06)
d.box("lower", (1.72, 0.14, 0.14), (0, 2.27, 0.31), r=0.05)
d.box("lower", (0.9, 0.02, 0.05), (0, 2.29, 0.4), r=0.01)
for sx in (-1, 1):
    d.box("amber", (0.24, 0.03, 0.05), (sx * 0.56, 2.34, 0.31), r=0.01)
    d.box("lower", (0.06, 0.5, 0.15), (sx * 0.935, -1.98, 0.36), r=0.04)  # rear bumper wrapping round

# tail: four round lamps on a black panel, a plate between, exhaust tips
d.box("lower", (1.68, 0.03, 0.22), (0, -2.205, 0.63), r=0.02)
for sx in (-1, 1):
    for x in (0.45, 0.68):
        d.cyl("chrome", 0.085, 0.02, (sx * x, -2.222, 0.63), 16, axis="Y")
        d.cyl("tail", 0.07, 0.03, (sx * x, -2.228, 0.63), 16, axis="Y")
d.box("plate", (0.42, 0.02, 0.1), (0, -2.225, 0.63))
for k in range(4):
    d.box("lower", (0.045, 0.006, 0.055), (-0.105 + k * 0.07, -2.236, 0.63))
for sx in (-1, 1):
    d.cyl("chrome", 0.035, 0.12, (sx * 0.4, -2.28, 0.25), 10, axis="Y")

# sides: sills, door seams, handles, mirrors
for sx in (-1, 1):
    x = sx * 0.957
    d.box("lower", (0.05, 2.3, 0.12), (sx * 0.945, 0.0, 0.29), r=0.02)
    for sy in (0.95, -0.55):
        d.box("lower", (0.006, 0.012, 0.48), (x, sy, 0.55))
    d.box("lower", (0.006, 1.5, 0.012), (x, 0.2, 0.3))
    d.box("chrome", (0.02, 0.15, 0.03), (x + sx * 0.008, -0.35, 0.68), r=0.008)
    mz = lerp(BODY, 0.85)[3]
    d.box("lower", (0.11, 0.04, 0.03), (sx * 0.9, 0.85, mz + 0.03))
    d.box("body", (0.16, 0.08, 0.1), (sx * 0.98, 0.82, mz + 0.08), r=0.03)

# wheel-arch lips hugging the body
WHEEL_R = 0.33
WHEELS = {"Wheel_FL": (-0.84, 1.40), "Wheel_FR": (0.84, 1.40), "Wheel_RL": (-0.84, -1.40), "Wheel_RR": (0.84, -1.40)}
for name, (x, y) in WHEELS.items():
    sx = 1 if x > 0 else -1
    arc = []
    for k in range(13):
        a = math.radians(5 + 170 * k / 12)
        py = y + 0.41 * math.cos(a)
        pz = WHEEL_R + 0.02 + 0.41 * math.sin(a)
        _, hw, _, zt, rt = lerp(BODY, py)
        bw = hw - (rt - math.sqrt(max(0.0, rt * rt - (pz - (zt - rt)) ** 2)) if pz > zt - rt else 0.0)
        if pz < zt - 0.03:
            arc.append((sx * (bw - 0.005), py, pz))
    if len(arc) > 1:
        d.tube("lower", arc, 0.024, segs=6)
detail = d.to_object("Pink_Detail")

# ---------------------------------------------------------------- pop-up headlights
# Pod, in its OPEN pose (rotation 0): a rounded box standing on the hinge line, lamps on the front
# face (+Y), body-colour lid on the back face (-Y). Folding it forward by 90 deg + the bonnet slope
# lays the lid flush on the bonnet and buries the lamps underneath.
POD_W, POD_D, POD_H = 0.40, 0.09, 0.22
HINGE_Y = 1.50
POD_X = 0.50
slope = (lerp(BODY, HINGE_Y)[3] - lerp(BODY, HINGE_Y + POD_H)[3]) / POD_H
CLOSED = -(math.pi / 2 + math.atan(slope))
hinge_z = lerp(BODY, HINGE_Y)[3] + 0.006
pods = []
for side, s in (("L", -1), ("R", 1)):
    p = Builder(["body", "lower", "head"])
    p.box("body", (POD_W, POD_D, POD_H), (0, POD_D / 2, POD_H / 2), r=0.02)
    p.box("lower", (POD_W - 0.04, 0.01, POD_H - 0.05), (0, POD_D + 0.003, POD_H / 2), r=0.008)
    for lx in (-0.09, 0.09):
        p.cyl("head", 0.065, 0.014, (lx, POD_D + 0.009, POD_H / 2), 14, axis="Y")
    ob = p.to_object(f"Pink_Popup_{side}")
    ob.location = (s * POD_X, HINGE_Y, hinge_z)
    ob.rotation_euler = (CLOSED, 0, 0)
    pods.append(ob)

# ---------------------------------------------------------------- wheels: white turbo-fan rims
for name, (x, y) in WHEELS.items():
    w = Builder(["tyre", "rim", "chrome"])
    side = 1 if x > 0 else -1
    prof = [(0.19, -0.11), (0.29, -0.12), (0.325, -0.09), (0.33, -0.035), (0.33, 0.035), (0.325, 0.09), (0.29, 0.12), (0.19, 0.11)]
    segs = 20
    rings = [[(ax * side, r * math.cos(2 * math.pi * k / segs), r * math.sin(2 * math.pi * k / segs)) for k in range(segs)] for r, ax in prof]
    w.loft(rings, lambda a, k: "tyre", cap=False)
    w.cyl("rim", 0.2, 0.05, (side * 0.08, 0, 0), 20)
    for k in range(10):  # the fan blades: dark slots round a white disc
        a = 2 * math.pi * k / 10
        w.box("tyre", (0.02, 0.035, 0.08), (side * 0.108, math.sin(a) * 0.135, math.cos(a) * 0.135), (a + 0.35, 0, 0))
    w.cyl("chrome", 0.045, 0.03, (side * 0.115, 0, 0), 12)
    w.cyl("tyre", 0.19, 0.18, (0, 0, 0), 12)
    ob = w.to_object("Pink_" + name)
    ob.location = (x, y, WHEEL_R)

# ---------------------------------------------------------------- wheel wells: boolean cut-outs
cutters = []
for name, (x, y) in WHEELS.items():
    c = Builder(["lower"])
    c.cyl("lower", 0.39, 0.62, (0, 0, 0), 20)
    ob = c.to_object("Cut_" + name)
    ob.location = (math.copysign(0.86, x), y, WHEEL_R + 0.02)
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
for p in cut_mesh.polygons:
    p.use_smooth = True
try:
    cut_mesh.set_sharp_from_angle(angle=math.radians(50))
except AttributeError:
    pass


# ---------------------------------------------------------------- wipers (animated in game)
def glass_frame(y_base, y_top, z_top, xdir=1):
    z_base = lerp(BODY, y_base)[3] - 0.025 + 0.01
    up = Vector((0, y_top - y_base, z_top - z_base)).normalized()
    xv = Vector((xdir, 0, 0))
    return xv, up, xv.cross(up), z_base


def wiper(name, pivot, frame, length):
    xv, up, n, _ = frame
    w = Builder(["lower"])
    w.box("lower", (0.05, 0.05, 0.03), (0, 0, 0.015), r=0.01)
    w.box("lower", (length, 0.018, 0.016), (length / 2, 0.0, 0.03))
    w.box("lower", (length * 0.85, 0.03, 0.02), (length * 0.55, 0.012, 0.02))
    ob = w.to_object(name)
    m = Matrix((xv, up, n)).transposed().to_4x4()
    m.translation = pivot
    ob.matrix_world = m
    return ob



rf = glass_frame(CABIN[0][0], CABIN[1][0], CABIN[1][1])
wiper("Pink_Wiper_Rear", Vector((0, CABIN[0][0], rf[3])) + rf[1] * 0.07 + rf[2] * 0.015, rf, 0.5)
ff = glass_frame(CABIN[-1][0], CABIN[-2][0], CABIN[-2][1], xdir=-1)
for nm, px in (("Pink_Wiper_FL", -0.05), ("Pink_Wiper_FR", 0.55)):
    wiper(nm, Vector((px, CABIN[-1][0], ff[3])) + ff[1] * 0.06 + ff[2] * 0.015, ff, 0.56)

# ---------------------------------------------------------------- AO + export
bake_ao(list(coll.objects), distance=0.5, samples=48)
tris = export(coll, os.path.join(OUT_DIR, "pink_car.glb"))
print(f"PinkCar: ~{tris} tris, body dims {tuple(round(v, 2) for v in body.dimensions)}")
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "pink_car.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)

if PREVIEW:
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "MATERIAL"
    sc.display.shading.show_cavity = True
    sc.render.resolution_x, sc.render.resolution_y = 1200, 700
    cam = bpy.data.objects.get("Camera")
    sc.camera = cam

    def look(tag, eye, target, lens):
        cam.location = eye
        cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        sc.render.filepath = f"{PREVIEW}_{tag}.png"
        bpy.ops.render.render(write_still=True)

    look("rear", (2.0, -7.0, 2.2), (0, 0, 0.6), 40)
    for o in pods:
        o.rotation_euler = (0, 0, 0)  # lamps up for the front views
    look("front34", (4.0, 5.5, 2.0), (0, 0, 0.6), 40)
    look("side", (-6.5, 1.0, 1.2), (0, 0, 0.6), 40)
