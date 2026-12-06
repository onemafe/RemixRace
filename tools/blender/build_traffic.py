"""Traffic vehicles for RemixRace, soft-detailed retro style: Sedan, Van, Truck.

Each vehicle = 4 single-material objects, so the game can instance them:
    <T>_Body  (Traffic_Paint, white: the game tints every instance a different colour) — the body shell
              with wheel wells, roof, pillars, door panels
    <T>_Dark  (Traffic_Dark) — everything that isn't paint, in one mesh: glass, tyres, rubber, chrome,
              plates, trims. Its vertex colours = the base colour of each piece x baked AO (the game
              material is white, so the vertex colours carry the colour)
    <T>_Tail  (Glow_Tail)
    <T>_Strip (Glow_Strip: the side moulding that lights up when overtaken)
Sizes match src/traffic/Traffic.js TYPES (L x W x H): Sedan 4.3x2.0x1.45, Van 6.2x2.1x2.1, Truck 12x2.4x2.7.
Front = Blender +Y (= -Z in the game), pivot on the ground at the centre.

Headless:
    blender -b --factory-startup -P tools/blender/build_traffic.py -- <out_dir> [<preview_png_prefix>]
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

M = {
    "paint": mat("Traffic_Paint", 0xF2F2F2, metal=0.25, rough=0.35, coat=0.6),
    "dark": mat("Traffic_Dark", 0xFFFFFF, metal=0.4, rough=0.3),
    "tail": mat("Glow_Tail", 0xFF2A4A, emit=True),
    "strip": mat("Glow_Strip", 0xFF9CCF, emit=True),
}
# base colours of the pieces in the Dark mesh (baked into its vertex colours)
TINT = {
    "glass": 0x15171E,
    "rubber": 0x111113,
    "trim": 0x34363E,
    "chrome": 0xB4B8C2,
    "plate": 0xD9D6CA,
    "lens": 0xE0E4EA,
    "amber": 0xF08A2A,
}
coll = fresh_collection("Traffic")


class Veh:
    """one vehicle: paint / tail / strip Parts, and one Part per tint for the dark pieces (joined into
    <T>_Dark after the AO bake)"""

    def __init__(self, name):
        self.name = name
        self.paint = Part(coll, f"{name}_Body", M["paint"])
        self.tail = Part(coll, f"{name}_Tail", M["tail"])
        self.strip = Part(coll, f"{name}_Strip", M["strip"])
        self.darks = {}

    def dk(self, tint):
        if tint not in self.darks:
            self.darks[tint] = Part(coll, f"{self.name}_Dark_{tint}", M["dark"])
        return self.darks[tint]

    def rbox(self, part, size, loc, rot=(0, 0, 0), r=0.0):
        mtx = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1))
        res = bmesh.ops.create_cube(part.bm, size=1.0, matrix=mtx)
        if r > 0:
            edges = list({e for v in res["verts"] for e in v.link_edges})
            bmesh.ops.bevel(part.bm, geom=edges, offset=min(r, 0.45 * min(size)), segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)

    def wheel(self, x, y, r, w):
        side = 1 if x > 0 else -1
        prof = [(r * 0.6, -w / 2), (r * 0.9, -w / 2 - 0.01), (r, -w * 0.35), (r, w * 0.35), (r * 0.9, w / 2 + 0.01), (r * 0.6, w / 2)]
        segs = 16
        rings = [[(x + ax * side, y + rr * math.cos(2 * math.pi * k / segs), r + rr * math.sin(2 * math.pi * k / segs)) for k in range(segs)] for rr, ax in prof]
        self.dk("rubber").loft(rings, cap=True)
        self.dk("chrome").cyl(r * 0.55, 0.03, (x + side * (w / 2 + 0.005), y, r), segs=14, axis="X")  # hubcap
        self.dk("trim").cyl(r * 0.18, 0.04, (x + side * (w / 2 + 0.02), y, r), segs=8, axis="X")

    def build(self, wells=()):
        body = self.paint.build()
        if wells:
            cutters = []
            for (x, y, r) in wells:
                c = Part(coll, "Cut", M["paint"])
                c.cyl(r + 0.07, 0.7, (0, 0, 0), segs=20, axis="X")
                ob = c.build()
                ob.location = (math.copysign(abs(x) + 0.05, x), y, r + 0.02)
                mod = body.modifiers.new("Well", "BOOLEAN")
                mod.operation = "DIFFERENCE"
                mod.object = ob
                mod.solver = "EXACT"
                cutters.append(ob)
            bpy.context.view_layer.update()
            dg = bpy.context.evaluated_depsgraph_get()
            me = bpy.data.meshes.new_from_object(body.evaluated_get(dg))
            old = body.data
            body.modifiers.clear()
            body.data = me
            me.name = body.name
            bpy.data.meshes.remove(old)
            for ob in cutters:
                m = ob.data
                bpy.data.objects.remove(ob, do_unlink=True)
                bpy.data.meshes.remove(m)
        for p in body.data.polygons:
            p.use_smooth = True
        try:
            body.data.set_sharp_from_angle(angle=math.radians(45))
        except AttributeError:
            pass
        darks = {t: p.build() for t, p in self.darks.items()}
        for ob in darks.values():
            for p in ob.data.polygons:
                p.use_smooth = True
            try:
                ob.data.set_sharp_from_angle(angle=math.radians(40))
            except AttributeError:
                pass
        return body, darks, self.tail.build(), self.strip.build()


def finish(v, body, darks, tail, strip):
    """bake AO over the whole vehicle, tint the dark pieces, join them into <T>_Dark"""
    bake_ao([body, *darks.values()], distance=0.6, samples=32)
    for tint, ob in darks.items():
        tint_vertex_colour(ob.data, TINT[tint])
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obs = list(darks.values())
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = f"{v.name}_Dark"
    joined.data.name = joined.name
    return [body, joined, tail, strip]


def rsection(y, hw, zb, zt, rt, rb=0.06, n=4):
    pts = []

    def corner(cx, cz, r, a0, a1):
        for k in range(n + 1):
            a = math.radians(a0 + (a1 - a0) * k / n)
            pts.append((cx + r * math.cos(a), y, cz + r * math.sin(a)))

    corner(-hw + rb, zb + rb, rb, 180, 270)
    corner(hw - rb, zb + rb, rb, 270, 360)
    corner(hw - rt, zt - rt, rt, 0, 90)
    corner(-hw + rt, zt - rt, rt, 90, 180)
    return pts


def lerp(st, y):
    for a, b in zip(st, st[1:]):
        if a[0] <= y <= b[0]:
            f = (y - a[0]) / (b[0] - a[0])
            return tuple(a[i] + (b[i] - a[i]) * f for i in range(len(a)))
    return st[0] if y < st[0][0] else st[-1]


def greenhouse(v, st, cab, inset=0.14, taper=0.2):
    """cabin: side / screen faces into the glass part, roof and its edges into the paint"""
    rings = []
    for y, zt in cab:
        _, hw, zb, zbt, _ = lerp(st, y)
        bh = hw - inset
        bz = zbt - 0.02
        if zt is None:
            zt = bz + 0.01
        k = min(1.0, (zt - bz) / 0.4)
        th = bh - taper * k
        c = 0.06 * k
        rings.append([(-bh, y, bz), (-th - c * 0.6, y, zt - c), (-th + c, y, zt), (th - c, y, zt), (th + c * 0.6, y, zt - c), (bh, y, bz)])
    # A / C pillars as wide at their foot as at the roof (parallel edges, not thin triangles)
    for i, (y, zt) in enumerate(cab):
        if zt is not None:
            continue
        nb = rings[i + 1 if i + 1 < len(rings) and cab[i + 1][1] is not None else i - 1]
        w = math.dist(nb[1], nb[2])
        x, _, z = rings[i][5]
        rings[i][1:5] = [(-x + 0.003, y, z + 0.008), (-x + w, y, z + 0.01), (x - w, y, z + 0.01), (x - 0.003, y, z + 0.008)]
    glass = v.dk("glass")
    caches = {}

    def vert(part, a, k):
        key = (id(part), a, k)
        if key not in caches:
            caches[key] = part.bm.verts.new(rings[a][k])
        return caches[key]

    for a in range(len(rings) - 1):
        steep = cab[a][1] is None or cab[a + 1][1] is None
        for k in range(6):
            part = v.paint if (k in (1, 3) or (k == 2 and not steep)) else glass
            k1 = (k + 1) % 6
            # wound outward by construction; kept out of the normal recalc, which flips some of these
            # open strips (the sedan's rear window faced inwards: a hole)
            part.keep(part.bm.faces.new((vert(part, a, k), vert(part, a, k1), vert(part, a + 1, k1), vert(part, a + 1, k))))
    return rings


# ================================================================ sedan
def sedan():
    v = Veh("Sedan")
    st = [
        (-2.15, 0.90, 0.30, 0.80, 0.08),
        (-2.05, 0.97, 0.27, 0.86, 0.10),
        (-1.55, 0.99, 0.25, 0.88, 0.12),
        (-0.6, 0.99, 0.24, 0.85, 0.14),
        (0.8, 0.99, 0.24, 0.82, 0.14),
        (1.7, 0.97, 0.25, 0.78, 0.12),
        (2.05, 0.94, 0.27, 0.72, 0.10),
        (2.15, 0.88, 0.30, 0.66, 0.07),
    ]
    v.paint.loft([rsection(*s) for s in st])
    cab = [(-1.55, None), (-1.05, 1.38), (0.35, 1.42), (1.0, None)]
    rings = greenhouse(v, st, cab)
    # B pillars: trim strips lying on the side glass, sill to roof edge
    fb = (-0.35 - cab[1][0]) / (cab[2][0] - cab[1][0])
    pb = [Vector(rings[1][k]).lerp(Vector(rings[2][k]), fb) for k in range(6)]
    for lo, hi, sx in ((pb[0], pb[1], -1), (pb[5], pb[4], 1)):
        out = Vector((sx * 0.012, 0, 0))
        v.dk("trim").loft([[tuple(lo + out + Vector((0, dy, 0))) for dy in (-0.05, 0.05)] + [tuple(lo + Vector((0, dy, 0))) for dy in (0.05, -0.05)],
                           [tuple(hi + out + Vector((0, dy, 0))) for dy in (-0.05, 0.05)] + [tuple(hi + Vector((0, dy, 0))) for dy in (0.05, -0.05)]], cap=True)
    # bumpers with rubber strips, grille, plates, lights
    for y, s in ((-2.17, -1), (2.17, 1)):
        v.rbox(v.dk("chrome"), (1.86, 0.14, 0.15), (0, y, 0.36), r=0.05)
        v.rbox(v.dk("rubber"), (1.88, 0.06, 0.05), (0, y + s * 0.06, 0.38), r=0.02)
    v.rbox(v.dk("trim"), (1.1, 0.04, 0.2), (0, 2.16, 0.56), r=0.02)  # grille
    for k in range(6):
        v.rbox(v.dk("chrome"), (1.06, 0.01, 0.012), (0, 2.185, 0.48 + k * 0.032))
    for sx in (-1, 1):
        v.rbox(v.dk("lens"), (0.3, 0.04, 0.14), (sx * 0.7, 2.16, 0.58), r=0.02)  # headlights
        v.rbox(v.dk("amber"), (0.12, 0.04, 0.06), (sx * 0.72, 2.17, 0.47), r=0.01)
    v.rbox(v.dk("plate"), (0.48, 0.02, 0.12), (0, -2.24, 0.5))
    v.rbox(v.dk("trim"), (1.6, 0.04, 0.16), (0, -2.15, 0.7), r=0.02)  # tail-light surround
    v.tail.box((0.48, 0.03, 0.11), (-0.55, -2.175, 0.7))
    v.tail.box((0.48, 0.03, 0.11), (0.55, -2.175, 0.7))
    v.rbox(v.dk("lens"), (0.2, 0.03, 0.1), (0, -2.175, 0.7), r=0.01)
    for sx in (-1, 1):  # sides: rub strip (the strip lights up), handles, mirrors, door seams
        v.strip.box((0.025, 1.8, 0.05), (sx * 1.0, -0.02, 0.52))  # between the wheel wells
        for y in (0.45, -0.75):
            v.rbox(v.dk("chrome"), (0.02, 0.14, 0.025), (sx * 0.995, y, 0.74))
        for y in (0.98, -0.25, -1.4):
            v.rbox(v.dk("trim"), (0.006, 0.01, 0.48), (sx * 0.992, y, 0.55))
        v.rbox(v.dk("trim"), (0.1, 0.06, 0.03), (sx * 0.95, 0.95, 0.86))
        v.rbox(v.dk("chrome"), (0.12, 0.1, 0.08), (sx * 1.02, 0.92, 0.92), r=0.025)
    wells = []
    for x in (-0.86, 0.86):
        for y in (-1.35, 1.3):
            v.wheel(x, y, 0.33, 0.22)
            wells.append((x, y, 0.33))
    return finish(v, *v.build(wells))


# ================================================================ van
def van():
    v = Veh("Van")
    st = [
        (-3.1, 0.98, 0.36, 2.02, 0.2),
        (-3.0, 1.04, 0.33, 2.08, 0.24),
        (1.9, 1.05, 0.32, 2.08, 0.26),
        (2.45, 1.03, 0.33, 1.95, 0.3),
        (2.85, 1.0, 0.34, 1.35, 0.25),
        (3.1, 0.96, 0.36, 1.0, 0.16),
    ]
    v.paint.loft([rsection(*s) for s in st])
    gl = v.dk("glass")
    # windscreen on the nose slope + side cab windows + small rear door windows
    # it lies on the slope between the sections at y 2.45 and 2.85, lifted 2 cm off it along the slope's
    # normal (it used to sit a centimetre or two under the paint, so the van had no windscreen)
    (ya, za), (yb, zb) = (st[3][0], st[3][3]), (st[4][0], st[4][3])
    ln = math.hypot(yb - ya, zb - za)
    ny, nz = -(zb - za) / ln * 0.02, (yb - ya) / ln * 0.02
    on = lambda f: (ya + (yb - ya) * f + ny, za + (zb - za) * f + nz)
    (yt, zt), (yw, zw) = on(0.06), on(0.94)
    gl.quad([(-0.86, yw, zw), (-0.82, yt, zt), (0.82, yt, zt), (0.86, yw, zw)], keep=True)  # (outward winding)
    for sx in (-1, 1):
        v.rbox(gl, (0.02, 1.0, 0.55), (sx * 1.055, 1.95, 1.55), r=0.03)
        v.rbox(gl, (0.02, 1.6, 0.4), (sx * 1.055, -1.6, 1.62), r=0.03)  # rear side windows
        v.rbox(v.dk("trim"), (0.008, 1.8, 0.012), (sx * 1.052, 0.5, 1.28))  # sliding door rail
        for y in (1.3, -0.4):
            v.rbox(v.dk("trim"), (0.008, 0.012, 1.0), (sx * 1.052, y, 0.85))  # sliding door seams
        v.rbox(v.dk("chrome"), (0.02, 0.18, 0.03), (sx * 1.06, -0.2, 1.0))
        v.rbox(v.dk("chrome"), (0.14, 0.1, 0.2), (sx * 1.12, 2.4, 1.6), r=0.03)  # mirrors
        v.strip.box((0.025, 3.2, 0.05), (sx * 1.06, -0.02, 0.66))  # between the wheel wells
    for sx in (-1, 1):
        v.rbox(gl, (0.7, 0.02, 0.42), (sx * 0.45, -3.105, 1.55), r=0.03)
    v.rbox(v.dk("trim"), (0.012, 0.03, 1.5), (0, -3.11, 1.15))  # rear door split
    v.dk("rubber").cyl(0.33, 0.18, (0, -3.2, 1.0), segs=16, axis="Y")
    v.dk("chrome").cyl(0.15, 0.04, (0, -3.3, 1.0), segs=12, axis="Y")
    for y, s in ((-3.13, -1), (3.13, 1)):
        v.rbox(v.dk("chrome"), (2.0, 0.14, 0.18), (0, y, 0.42), r=0.05)
    v.rbox(v.dk("trim"), (1.2, 0.04, 0.3), (0, 3.11, 0.7), r=0.03)  # grille
    for sx in (-1, 1):
        v.dk("lens").cyl(0.12, 0.05, (sx * 0.72, 3.1, 0.72), segs=14, axis="Y")  # round headlights
        v.dk("chrome").cyl(0.14, 0.03, (sx * 0.72, 3.09, 0.72), segs=14, axis="Y")
        v.tail.box((0.14, 0.04, 0.55), (sx * 0.9, -3.11, 1.0))
    v.rbox(v.dk("plate"), (0.48, 0.02, 0.12), (0, -3.21, 0.6))
    v.rbox(v.dk("trim"), (1.7, 1.6, 0.05), (0, -0.4, 2.11), r=0.02)  # roof rack
    for k in range(5):
        v.rbox(v.dk("chrome"), (1.8, 0.04, 0.04), (0, -1.2 + k * 0.4, 2.17))
    wells = []
    for x in (-0.9, 0.9):
        for y in (-2.1, 2.05):
            v.wheel(x, y, 0.36, 0.24)
            wells.append((x, y, 0.36))
    return finish(v, *v.build(wells))


# ================================================================ truck (cabover + box)
def truck():
    v = Veh("Truck")
    # box: y -6.0 .. 3.0, with vertical ribs (paint)
    v.paint.loft([rsection(y, 1.2, 1.0, 2.66, 0.08, rb=0.03) for y in (-6.0, 3.0)])
    for k in range(13):
        y = -5.7 + k * 0.7
        for sx in (-1, 1):
            v.rbox(v.paint, (0.05, 0.08, 1.6), (sx * 1.215, y, 1.83))
    # cab y 3.3 .. 6.0
    st = [(3.3, 1.18, 0.6, 2.5, 0.2), (5.5, 1.18, 0.6, 2.5, 0.24), (5.9, 1.15, 0.65, 2.25, 0.3), (6.02, 1.1, 0.7, 1.7, 0.2)]
    v.paint.loft([rsection(*s) for s in st])
    v.rbox(v.paint, (2.1, 0.9, 0.35), (0, 4.6, 2.72), rot=(math.radians(-14), 0, 0), r=0.08)  # air deflector
    gl = v.dk("glass")
    gl.quad([(-1.0, 5.98, 1.6), (-0.98, 5.86, 2.25), (0.98, 5.86, 2.25), (1.0, 5.98, 1.6)], keep=True)  # (outward winding)
    for sx in (-1, 1):
        v.rbox(gl, (0.02, 1.0, 0.65), (sx * 1.185, 5.0, 1.95), r=0.03)
        v.rbox(v.dk("trim"), (0.08, 0.06, 0.7), (sx * 1.3, 5.6, 1.9))  # mirror arms
        v.rbox(v.dk("chrome"), (0.1, 0.16, 0.42), (sx * 1.38, 5.55, 1.95), r=0.03)
        v.rbox(v.dk("trim"), (0.06, 0.5, 0.06), (sx * 1.17, 4.0, 1.4))  # grab rail
        v.dk("chrome").cyl(0.28, 1.2, (sx * 0.95, 1.5, 0.75), segs=14, axis="Y")  # fuel tank
        v.rbox(v.dk("trim"), (0.05, 5.6, 0.32), (sx * 1.17, -1.4, 0.72))  # side guard
        for y in (-4.4, 3.4):
            v.rbox(v.dk("rubber"), (0.4, 0.03, 0.4), (sx * 1.0, y, 0.38))  # mud flaps
        v.strip.box((0.025, 8.8, 0.06), (sx * 1.215, -1.5, 1.08))
    v.rbox(v.dk("trim"), (1.9, 0.05, 0.5), (0, 6.03, 1.1), r=0.03)  # grille
    for k in range(6):
        v.rbox(v.dk("chrome"), (1.8, 0.01, 0.015), (0, 6.06, 0.92 + k * 0.07))
    for sx in (-1, 1):
        v.rbox(v.dk("lens"), (0.32, 0.04, 0.16), (sx * 0.8, 6.04, 0.82), r=0.03)
    v.rbox(v.dk("chrome"), (2.3, 0.16, 0.22), (0, 6.04, 0.6), r=0.05)
    v.rbox(v.dk("trim"), (1.9, 7.6, 0.25), (0, -1.6, 0.8))  # chassis
    # rear: door split, hinges, locking bars, under-run bar, lights, plate
    v.rbox(v.dk("trim"), (0.02, 0.03, 1.62), (0, -6.02, 1.83))
    for sx in (-1, 1):
        for z in (1.25, 1.85, 2.45):
            v.rbox(v.dk("chrome"), (0.14, 0.04, 0.06), (sx * 1.12, -6.03, z))
        for x in (0.32, 0.82):
            v.dk("chrome").cyl(0.025, 1.62, (sx * x, -6.04, 1.83), segs=6, axis="Z")
        v.tail.box((0.3, 0.05, 0.14), (sx * 0.95, -6.1, 0.82))
    v.rbox(v.dk("trim"), (2.3, 0.12, 0.14), (0, -6.06, 0.6), r=0.03)
    v.rbox(v.dk("plate"), (0.48, 0.02, 0.12), (0, -6.14, 0.8))
    v.tail.box((2.2, 0.04, 0.05), (0, -6.02, 2.66))  # marker bar on top
    wells = []
    for x in (-1.0, 1.0):
        for y in (-5.0, -3.9, 4.9):
            v.wheel(x, y, 0.5, 0.34)
    return finish(v, *v.build())


groups = {"Sedan": sedan(), "Van": van(), "Truck": truck()}
tris = export(coll, os.path.join(OUT_DIR, "traffic.glb"))
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "traffic.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)

if PREVIEW:
    offs = {"Sedan": -4.0, "Van": 0.0, "Truck": 4.5}
    for name, objs in groups.items():
        for o in objs:
            o.location.x = offs[name]
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "VERTEX"
    sc.display.shading.show_cavity = True
    sc.render.resolution_x, sc.render.resolution_y = 1400, 700
    cam = bpy.data.objects.get("Camera")
    sc.camera = cam

    def look(tag, eye, target, lens):
        cam.location = eye
        cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        sc.render.filepath = f"{PREVIEW}_{tag}.png"
        bpy.ops.render.render(write_still=True)

    look("rear", (3.0, -16.0, 4.0), (0.5, 0, 1.0), 35)
    look("front", (-6.0, 14.0, 3.5), (0.5, 0, 1.0), 35)
print(f"traffic: ~{tris} tris")
