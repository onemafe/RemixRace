"""Player car for RemixRace: a soft-detailed 1980s coupe, built procedurally.

We see it from behind all game (and from the side in the intro and the orbit shot), so the rear carries
the detail: full-width segmented tail lights, reversing lights, plate, bumper, twin exhausts, louvres
over the rear glass, a wing on stalks. Pop-up headlights stand raised (night driving).

Headless:
    blender -b --factory-startup -P tools/blender/build_player_car.py -- <out_dir> [<preview_png_prefix>]

Output objects (separate glTF nodes; the game animates the wheels and wipers):
    Car_Body                       — the body shell with wheel wells (pivot: ground, car centre)
    Car_Detail                     — cabin, glass, trim, lights, wing, bumpers...
    Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR — pivot at the wheel centre, axle along X
    Wiper_FL, Wiper_FR, Wiper_Rear — lie on their glass; the game rotates them about their local Z

Conventions (docs/assets.md): metres, car front towards Blender +Y (= -Z in the game), +Z up. Glow_Tail
/ Glow_Head are driven by the game. AO is baked into vertex colours. Size ~1.9 x 1.3 x 4.4 m.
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
coll = fresh_collection("PlayerCar")

M = {
    "body": mat("Body_Pearl", 0xECEAF2, metal=0.35, rough=0.22, coat=1.0),
    "lower": mat("Body_Graphite", 0x2A2C34, metal=0.5, rough=0.35),
    "stripe": mat("Body_Coral", 0xFF6F59, metal=0.2, rough=0.3, coat=0.6),
    "glass": mat("Glass_Tint", 0x0D1220, metal=0.9, rough=0.05),
    "chrome": mat("Trim_Chrome", 0xD8DAE0, metal=0.95, rough=0.25),
    "tyre": mat("Tyre", 0x161616, rough=0.85),
    "rim": mat("Rim", 0xD7DAE2, metal=0.4, rough=0.35),
    "plate": mat("Plate_White", 0xEDEBE4, rough=0.6),
    "clear": mat("Lens_Clear", 0xC8CCD4, metal=0.3, rough=0.2),
    "amber": mat("Lens_Amber", 0xFF8A1E, rough=0.3),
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

    def tube(self, key, pts, r, segs=8, ref=None):
        """ref: a fixed reference axis for the ring frames (a curve that turns vertical, like an arch lip,
        must not switch axes halfway: the rings would twist)"""
        P = [Vector(p) for p in pts]
        rings = []
        for i, c in enumerate(P):
            d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
            a = Vector(ref) if ref else Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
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
# station: (y, half width, z bottom, z top, top corner radius)
BODY = [
    (-2.22, 0.84, 0.31, 0.80, 0.10),
    (-2.14, 0.92, 0.27, 0.88, 0.13),
    (-1.85, 0.965, 0.24, 0.90, 0.15),
    (-1.20, 0.975, 0.23, 0.87, 0.17),
    (-0.40, 0.965, 0.22, 0.84, 0.18),
    (0.40, 0.965, 0.22, 0.81, 0.18),
    (1.05, 0.975, 0.22, 0.80, 0.16),  # front fenders sit up round the wheels
    (1.60, 0.965, 0.23, 0.77, 0.14),
    (2.00, 0.925, 0.25, 0.63, 0.12),
    (2.18, 0.86, 0.28, 0.52, 0.09),
    (2.245, 0.78, 0.32, 0.46, 0.05),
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
# graphite underside: both bottom corners and the floor between them (faces 0..2*QUARTER-2), the same on
# both sides (it used to stop after the left corner, so the right sill was pearl)
shell.loft([section(*s) for s in BODY], lambda a, k: "lower" if k < 2 * QUARTER - 1 else "body")
body = shell.to_object("Car_Body", smooth_angle=50)

# ---------------------------------------------------------------- cabin (greenhouse)
# station: (y, z top or None where the glass meets the body)
CABIN = [(-1.98, None), (-1.30, 1.10), (-0.85, 1.24), (-0.20, 1.29), (0.35, 1.27), (1.02, None)]
d = Builder(["body", "lower", "stripe", "glass", "chrome", "plate", "clear", "amber", "tail", "head"])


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
        c = 0.07 * k  # rounded roof edge
        rings.append([(-base_hw, y, base_z), (-top_hw - c * 0.6, y, zt - c), (-top_hw + c, y, zt), (top_hw - c, y, zt), (top_hw + c * 0.6, y, zt - c), (base_hw, y, base_z)])
    return pillar_feet(rings, [zt is None for _, zt in CABIN])


def pillar_feet(rings, foot):
    """A / C pillars: where the glass meets the body (a `foot` ring) the roof-edge strip used to close to a
    point, so the pillars read as thin triangles. Keep it as wide at its foot as at the roof: the pillar's
    two edges run parallel down to the body, and the screen / rear glass between them narrows instead."""
    for i, r in enumerate(rings):
        if not foot[i]:
            continue
        nb = rings[i + 1 if i + 1 < len(rings) and not foot[i + 1] else i - 1]
        w = math.dist(nb[1], nb[2])  # the strip's width up at the roof
        x, y, z = r[5]
        r[1] = (-x + 0.003, y, z + 0.008)
        r[2] = (-x + w, y, z + 0.01)
        r[3] = (x - w, y, z + 0.01)
        r[4] = (x - 0.003, y, z + 0.008)
    return rings


def cabin_key(a, k):
    if a < 0:
        return "glass"
    z0, z1 = CABIN[a][1], CABIN[a + 1][1]
    steep = z0 is None or z1 is None
    if k in (1, 3):  # roof edges: body colour (they read as the A / C pillars on the screens)
        return "body"
    if k == 2:
        return "glass" if steep else "body"
    return "glass"


d.loft(cabin_rings(), cabin_key)
ROOF = [(y, z) for y, z in CABIN if z is not None]
# B pillars: a slim body-colour post lying on each side glass, from the sill to the roof edge
BY = -0.55
ring_b = cabin_rings()
ia = max(i for i, (y, _) in enumerate(CABIN) if y <= BY)
fb = (BY - CABIN[ia][0]) / (CABIN[ia + 1][0] - CABIN[ia][0])
pa = [Vector(ring_b[ia][k]).lerp(Vector(ring_b[ia + 1][k]), fb) for k in range(6)]
for lo, hi, sx in ((pa[0], pa[1], -1), (pa[5], pa[4], 1)):
    out = Vector((sx * 0.012, 0, 0))
    d.tube("body", [lo + out, hi + out], 0.035, segs=4)


# centre stripe on deck, roof and bonnet (coral), like the old car (our silhouette from behind)
def ribbon(points, hw=0.17, lift=0.006):
    rings = [[(-hw, y, z + lift), (hw, y, z + lift), (hw, y, z + lift - 0.004), (-hw, y, z + lift - 0.004)] for y, z in points]
    d.loft(rings, lambda a, k: "stripe")


ribbon([(y, lerp(BODY, y)[3]) for y in (1.1, 1.6, 2.0, 2.18)])
ribbon([(y, lerp(ROOF, y)[1]) for y in (-1.28, -0.85, -0.2, 0.35)])
ribbon([(y, lerp(BODY, y)[3]) for y in (-2.12, -1.85, -2.0)][:2] and [(-2.13, lerp(BODY, -2.13)[3]), (-1.98, lerp(BODY, -1.98)[3])])
# side pinstripe
for sx in (-1, 1):  # between the arches
    d.box("stripe", (0.006, 1.86, 0.03), (sx * 0.968, -0.03, 0.66))

# louvres over the rear glass
y0, y1 = CABIN[0][0], CABIN[1][0]
z0 = lerp(BODY, y0)[3] - 0.015
z1 = CABIN[1][1]
for k in range(6):
    f = (k + 0.5) / 6
    y = y0 + (y1 - y0) * f
    z = z0 + (z1 - z0) * f + 0.03
    _, hw, _, _, _ = lerp(BODY, y)
    d.box("lower", (2 * (hw - 0.3), 0.06, 0.02), (0, y, z), rot=(math.atan2(z1 - z0, y1 - y0) - 0.6, 0, 0), r=0.006)

# wing on two stalks over the deck
wz = 1.06
d.box("body", (1.62, 0.3, 0.045), (0, -2.0, wz), rot=(math.radians(-6), 0, 0), r=0.02)
for sx in (-1, 1):
    d.box("body", (0.03, 0.34, 0.16), (sx * 0.82, -2.0, wz - 0.02), r=0.012)  # end plates
    d.box("lower", (0.05, 0.12, 0.17), (sx * 0.5, -2.02, wz - 0.11), r=0.015)  # stalks

# raised pop-up headlights
for sx in (-1, 1):
    x = sx * 0.56
    y = 1.78
    zt = lerp(BODY, y)[3]
    d.box("body", (0.44, 0.22, 0.17), (x, y, zt + 0.07), rot=(math.radians(8), 0, 0), r=0.025)
    d.box("lower", (0.4, 0.03, 0.13), (x, y + 0.115, zt + 0.075), r=0.01)
    d.box("head", (0.17, 0.02, 0.1), (x - 0.095, y + 0.13, zt + 0.075))
    d.box("head", (0.17, 0.02, 0.1), (x + 0.095, y + 0.13, zt + 0.075))

# front: bumper, grille slot, indicators
d.box("lower", (1.62, 0.16, 0.16), (0, 2.2, 0.33), r=0.05)
d.box("lower", (0.9, 0.04, 0.05), (0, 2.25, 0.43), r=0.01)
for sx in (-1, 1):
    d.box("amber", (0.2, 0.03, 0.05), (sx * 0.62, 2.235, 0.45), r=0.01)

# rear: segmented full-width tail lights in a dark surround, reversing lights, plate, bumper, exhausts
d.box("lower", (1.62, 0.04, 0.17), (0, -2.235, 0.72), r=0.02)
d.box("tail", (1.5, 0.035, 0.11), (0, -2.25, 0.72))
for k in range(-6, 7):
    if k == 0:
        continue
    d.box("lower", (0.012, 0.03, 0.12), (k * 0.115, -2.268, 0.72))  # dividers over the lens
for sx in (-1, 1):
    d.box("clear", (0.12, 0.03, 0.09), (sx * 0.3, -2.262, 0.72))  # reversing lights
d.box("lower", (0.52, 0.03, 0.15), (0, -2.24, 0.53), r=0.01)  # plate recess
d.box("plate", (0.46, 0.02, 0.11), (0, -2.255, 0.53))
for k in range(5):
    d.box("lower", (0.045, 0.006, 0.06), (-0.14 + k * 0.07, -2.266, 0.53))  # its characters
d.box("lower", (1.7, 0.18, 0.15), (0, -2.18, 0.34), r=0.05)  # rear bumper
d.box("chrome", (1.5, 0.02, 0.02), (0, -2.272, 0.38))  # bumper trim
for sx in (-1, 1):
    d.cyl("chrome", 0.045, 0.16, (sx * 0.42, -2.25, 0.24), 12, axis="Y")
    d.cyl("lower", 0.032, 0.17, (sx * 0.42, -2.25, 0.24), 10, axis="Y")

# wheels and their wells: everything on the sides keeps clear of the arch (ARCH_R round the arch centre)
WHEEL_R = 0.35
WHEELS = {"Wheel_FL": (-0.84, 1.40), "Wheel_FR": (0.84, 1.40), "Wheel_RL": (-0.84, -1.42), "Wheel_RR": (0.84, -1.42)}
ARCH_R = 0.395  # well cut radius: 4.5 cm round the tyre, and the top (0.75) stays under the front wing line (0.79)
ARCH_Z = WHEEL_R + 0.005
ARCH_SEGS = 40  # a round arch, not a polygon


def arch_edge_y(y_wheel, z, toward):
    """y where the arch opening crosses height z, on the side of the wheel given by toward (+1 front, -1 rear)"""
    dz = z - ARCH_Z
    return y_wheel + toward * math.sqrt(max(0.0, ARCH_R * ARCH_R - dz * dz))


def body_x(y, z):
    """half width of the shell surface at station y, height z (rounded top / bottom corners included)"""
    _, hw, zb, zt, rt = lerp(BODY, y)
    if z > zt - rt:
        return hw - rt + math.sqrt(max(0.0, rt * rt - (z - (zt - rt)) ** 2))
    if z < zb + RB:
        return hw - RB + math.sqrt(max(0.0, RB * RB - (zb + RB - z) ** 2))
    return hw


FRONT_Y, REAR_Y = 1.40, -1.42
# sides: skirts, door seams, handles, mirrors, a side intake
SKIRT_Z = (0.24, 0.34)
skirt_y0 = min(arch_edge_y(REAR_Y, z, 1) for z in SKIRT_Z) + 0.02  # between the arches, not into them
skirt_y1 = max(arch_edge_y(FRONT_Y, z, -1) for z in SKIRT_Z) - 0.02
INTAKE_Z, INTAKE_H, INTAKE_L = 0.58, 0.12, 0.28
intake_y = min(arch_edge_y(REAR_Y, z, 1) for z in (INTAKE_Z - INTAKE_H / 2, INTAKE_Z + INTAKE_H / 2)) + 0.07 + INTAKE_L / 2
for sx in (-1, 1):
    x = sx * 0.972
    d.box("lower", (0.04, skirt_y1 - skirt_y0, 0.1), (sx * 0.955, (skirt_y0 + skirt_y1) / 2, 0.29), r=0.015)  # skirt
    for sy in (0.95, -0.42):
        d.box("lower", (0.006, 0.012, 0.5), (x, sy, 0.56))  # door seams
    d.box("lower", (0.006, 1.37, 0.012), (x, 0.265, 0.31))
    d.box("chrome", (0.02, 0.16, 0.03), (x + sx * 0.008, -0.25, 0.7), r=0.008)  # handle
    # intake ahead of the rear arch (7 cm clear of the opening, so the arch lip never crosses it)
    d.box("lower", (0.012, INTAKE_L, INTAKE_H), (x, intake_y, INTAKE_Z), r=0.01)
    for k in range(3):
        d.box("body", (0.016, INTAKE_L - 0.02, 0.012), (x + sx * 0.004, intake_y, INTAKE_Z - 0.035 + k * 0.035))
    # mirror on a stalk at the base of the A pillar
    mz = lerp(BODY, 0.85)[3]
    d.box("lower", (0.12, 0.04, 0.03), (sx * 0.92, 0.85, mz + 0.03))
    d.box("body", (0.16, 0.08, 0.1), (sx * 1.0, 0.82, mz + 0.08), r=0.03)

# wheel-arch lips: graphite tubes lying on the cut edge, the whole way round from sill to sill. They follow
# the body (over the rounded wing top too) and never skip points: a skipped point turns the arch top into a
# straight chord (the old squared front arch).
LIP_R = 0.022
LIP_RAD = ARCH_R + 0.012  # tube centre just outside the cut: it covers the cut edge
for name, (x, y) in WHEELS.items():
    sx = 1 if x > 0 else -1
    a0 = math.asin((SKIRT_Z[1] - ARCH_Z) / LIP_RAD)  # ends on the skirt top
    n = 28
    arc = []
    for k in range(n + 1):
        a = a0 + (math.pi - 2 * a0) * k / n
        py = y + LIP_RAD * math.cos(a)
        pz = ARCH_Z + LIP_RAD * math.sin(a)
        arc.append((sx * (body_x(py, pz) - 0.006), py, pz))
    d.tube("lower", arc, LIP_R, segs=8, ref=(1, 0, 0))  # the arch lies across X: X never runs along it
detail = d.to_object("Car_Detail")

# ---------------------------------------------------------------- wheels: lathe tyres, spoked rims
for name, (x, y) in WHEELS.items():
    w = Builder(["tyre", "rim", "chrome"])
    side = 1 if x > 0 else -1
    prof = [(0.2, -0.12), (0.31, -0.13), (0.345, -0.1), (0.35, -0.04), (0.35, 0.04), (0.345, 0.1), (0.31, 0.13), (0.2, 0.12)]  # (radius, axial)
    segs = 20
    rings = [[(ax * side, r * math.cos(2 * math.pi * k / segs), r * math.sin(2 * math.pi * k / segs)) for k in range(segs)] for r, ax in prof]
    w.loft(rings, lambda a, k: "tyre", cap=False)
    w.cyl("rim", 0.21, 0.06, (side * 0.08, 0, 0), 18)  # dish
    for k in range(5):
        a = 2 * math.pi * k / 5
        w.box("rim", (0.035, 0.07, 0.19), (side * 0.115, math.sin(a) * 0.1, math.cos(a) * 0.1), (a, 0, 0), r=0.01)
        w.cyl("chrome", 0.014, 0.02, (side * 0.125, math.sin(a + 0.63) * 0.055, math.cos(a + 0.63) * 0.055), 6)  # lug nuts
    w.cyl("chrome", 0.04, 0.03, (side * 0.13, 0, 0), 12)  # centre cap
    w.cyl("tyre", 0.2, 0.2, (0, 0, 0), 12)  # inner barrel (dark)
    ob = w.to_object(name)
    ob.location = (x, y, WHEEL_R)

# ---------------------------------------------------------------- wheel wells: boolean cut-outs
cutters = []
for name, (x, y) in WHEELS.items():
    c = Builder(["lower"])
    c.cyl("lower", ARCH_R, 0.62, (0, 0, 0), ARCH_SEGS)
    ob = c.to_object("Cut_" + name)
    ob.location = (math.copysign(0.86, x), y, ARCH_Z)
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

# Shell normals from the shape itself, not from the triangles. The shell is a loft of 11 sections, so a
# door is one 0.8 m quad and the boolean arches fan long slivers out of single vertices. Averaged face
# normals (Blender's, or the game's crease pass) tilt the vertices of that flat side by +-5 deg (towards
# the rounded top / bottom corners) but leave the arch-cut vertices straight, and the toon ramp and the
# painted horizon in the paint turn that small tilt into dark diagonal wedges across the door. Here
# every shell vertex gets the exact normal of the rounded-rectangle section at its station (plus the
# body's taper along the car), so a flat panel is flat whatever the triangulation. The game keeps these
# normals (custom property rr_normals = "authored", see loadModel in Factories.js).
def shell_normal(p, h=0.03):
    x, y, z = p
    sx = 1.0 if x >= 0 else -1.0
    ax = abs(x)

    def frame(yy):
        _, hw, zb, zt, rt = lerp(BODY, yy)
        return hw, zb, zt, rt

    hw, zb, zt, rt = frame(y)
    if z > zt - rt and ax > hw - rt:  # top corner
        a = math.atan2(z - (zt - rt), ax - (hw - rt))
        m = Vector((math.cos(a), math.sin(a)))
        pt = lambda f: Vector((f[0] - f[3], f[2] - f[3])) + f[3] * m
    elif z < zb + RB and ax > hw - RB:  # bottom corner
        a = math.atan2(z - (zb + RB), ax - (hw - RB))
        m = Vector((math.cos(a), math.sin(a)))
        pt = lambda f: Vector((f[0] - RB, f[1] + RB)) + RB * m
    else:  # one of the flats: the nearest of side, top, floor
        side, top, floor = abs(ax - hw), abs(z - zt), abs(z - zb)
        if side <= min(top, floor):
            m, pt = Vector((1.0, 0.0)), (lambda f: Vector((f[0], z)))
        elif top <= floor:
            m, pt = Vector((0.0, 1.0)), (lambda f: Vector((ax, f[2])))
        else:
            m, pt = Vector((0.0, -1.0)), (lambda f: Vector((ax, f[1])))
    grow = (pt(frame(y + h)) - pt(frame(y - h))).dot(m) / (2 * h)  # outward growth per metre along the car
    return Vector((sx * m.x, -grow, m.y)).normalized()


SMOOTH = math.radians(40)  # caps, the arch walls and the well floor stay flat (their own face normal)
for p in cut_mesh.polygons:
    p.use_smooth = True
try:
    cut_mesh.set_sharp_from_angle(angle=SMOOTH)  # separates the flat faces' corners from the shell's
except AttributeError:
    pass
def well_normal(p, fn):
    """the round wall of a wheel well: normal towards the wheel axis (smooth, not 40 facets); None elsewhere"""
    if abs(fn.x) > 0.5:
        return None
    for _, (wx, wy) in WHEELS.items():
        if wx * p.x <= 0:
            continue
        dy, dz = wy - p.y, ARCH_Z - p.z
        r = math.hypot(dy, dz)
        if abs(r - ARCH_R) < 0.01:
            return Vector((0.0, dy / r, dz / r))
    return None


loop_n = [None] * len(cut_mesh.loops)
for poly in cut_mesh.polygons:
    for li in poly.loop_indices:
        co = cut_mesh.vertices[cut_mesh.loops[li].vertex_index].co
        n = shell_normal(co)
        if n.dot(poly.normal) > math.cos(SMOOTH):
            loop_n[li] = n
        else:
            loop_n[li] = well_normal(co, poly.normal) or poly.normal.copy()
cut_mesh.normals_split_custom_set([tuple(n) for n in loop_n])
body["rr_normals"] = "authored"


# ---------------------------------------------------------------- wipers (animated in game)
# Each lies flat on its glass: local X = blade direction at rest, local Y = up the glass, local Z =
# the glass normal. The game rotates them about local Z (= glTF local Y).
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
wiper("Wiper_Rear", Vector((0, CABIN[0][0], rf[3])) + rf[1] * 0.07 + rf[2] * 0.06, rf, 0.5)  # (over the louvres)
ff = glass_frame(CABIN[-1][0], CABIN[-2][0], CABIN[-2][1], xdir=-1)
for nm, px in (("Wiper_FL", -0.05), ("Wiper_FR", 0.55)):
    wiper(nm, Vector((px, CABIN[-1][0], ff[3])) + ff[1] * 0.06 + ff[2] * 0.015, ff, 0.56)

# ---------------------------------------------------------------- AO + export
everything = list(coll.objects)
bake_ao(everything, distance=0.5, samples=48)
tris = export(coll, os.path.join(OUT_DIR, "player_car.glb"))
dims = tuple(round(v, 2) for v in body.dimensions)
print(f"PlayerCar: ~{tris} tris, body dims {dims}")
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "player_car.blend"))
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

    look("rear", (1.6, -7.5, 2.4), (0, 0, 0.6), 40)  # the game's chase view, a little off-axis
    look("side", (-6.5, 1.0, 1.2), (0, 0, 0.6), 40)
    look("front34", (4.0, 5.5, 2.0), (0, 0, 0.6), 40)
