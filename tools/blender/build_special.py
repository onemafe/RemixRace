"""Special road users of RemixRace (src/traffic/SpecialCars.js), soft-detailed retro style:
    Carrier — a car-carrier truck, rear ramp down: drive up, ride the top deck, off the front kicker
    Tow     — a flatbed tow truck, its bed tilted down to the road: a ramp over its cab
    Mound   — road works: a dirt ramp with planks, cones, a striped barrier, blinking lamps
    Party   — a cherry 50s-style convertible with fins and a walnut jukebox sound system (the speaker
              cones and their lit rings are drawn by the game at SpecialCars.PARTY_CONES)

The surfaces we drive on follow SpecialCars.PROFILE exactly (ramp plates, the carrier's deck, the tow
bed), so gameplay is unchanged. Each type = 4 single-material objects, instanced by the game:
    <T>_Body   paint: vertex colours = piece colour x AO; the game tints each type (white pieces take
               the type colour: carrier silver, tow yellow, party cherry)
    <T>_Dark   tyres, glass, chrome, wood...: vertex colours = piece colour x AO (material white)
    <T>_Glow   fixed-colour lights (tail lights, clearance lamps, reflective tape, beacons): vertex
               colours = the light colour; the game sets the brightness per instance
    <T>_Accent the chevrons up the ramps: white; the game colours them with the light theme's accent
Local space in GAME axes (x across, y up, z = back): rear at z = +L/2, front at -L/2 (Blender = game
via G(); after the glTF export they land back in game axes).

Headless:
    blender -b --factory-startup -P tools/blender/build_special.py -- <out_dir> [<preview_png_prefix>]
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
coll = fresh_collection("Special")
MAT = {
    "Body": mat("Special_Paint", 0xFFFFFF, metal=0.25, rough=0.4),
    "Dark": mat("Special_Dark", 0xFFFFFF, metal=0.2, rough=0.55),
    "Glow": mat("Glow_Special", 0xFFFFFF, emit=True),
    "Accent": mat("Glow_Accent", 0xFFFFFF, emit=True),
}
SIZE = {"Carrier": (18, 2.6), "Tow": (9, 2.5), "Mound": (4.6, 3.0), "Party": (4.6, 2.0)}

WHITE, GREY, SILVER = 0xFFFFFF, 0x9A9AA6, 0xD8D8E0
RUBBER, GLASS, STEEL, CHROME = 0x141416, 0x14161D, 0x3A3C44, 0xB8BCC4
WOOD, WALNUT, BRASS, DIRT = 0xC29A62, 0x6A3F22, 0xD9A050, 0x6B4A33
AMBER, RED, TAPE_W, YELLOW = 0xFFA043, 0xFF2030, 0xFFF4E4, 0xFFCF5A


class Veh:
    """one special vehicle: Parts keyed by (category, colour), joined per category after the bake"""

    def __init__(self, name):
        self.name = name
        self.L, self.w = SIZE[name]
        self.parts = {}

    def p(self, cat, col):
        k = (cat, col)
        if k not in self.parts:
            self.parts[k] = Part(coll, f"{self.name}_{cat}_{col:06x}", MAT[cat])
        return self.parts[k]

    def z(self, u):
        return self.L / 2 - u

    def box(self, cat, col, x0, x1, y0, y1, z0, z1, r=0.0):
        part = self.p(cat, col)
        sx, sy, sz = x1 - x0, y1 - y0, z1 - z0
        mtx = Matrix.Translation(G((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)) @ Matrix.Diagonal((sx, sz, sy, 1))
        ret = bmesh.ops.create_cube(part.bm, size=1.0, matrix=mtx)
        if r > 0:
            edges = list({e for v in ret["verts"] for e in v.link_edges})
            bmesh.ops.bevel(part.bm, geom=edges, offset=min(r, 0.45 * min(sx, sy, sz)), segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)

    def plate(self, cat, col, u0, h0, u1, h1, w, th, x=0.0):
        """a plate whose top surface runs from (u0, h0) to (u1, h1) along the vehicle (u from its rear)"""
        bm = self.p(cat, col).bm
        zr, zf = self.z(u0), self.z(u1)
        d = Vector((0, h1 - h0, zf - zr)).normalized()
        n = Vector((0, -d.z, d.y))  # up-normal in the y-z plane
        top = [(x - w / 2, h0, zr), (x + w / 2, h0, zr), (x + w / 2, h1, zf), (x - w / 2, h1, zf)]
        bot = [(px, py - n.y * th, pz - n.z * th) for px, py, pz in top]
        vt = [bm.verts.new(G(*q)) for q in top]
        vb = [bm.verts.new(G(*q)) for q in bot]
        bm.faces.new(vt)
        bm.faces.new(list(reversed(vb)))
        for k in range(4):
            bm.faces.new((vb[k], vb[(k + 1) % 4], vt[(k + 1) % 4], vt[k]))

    def tape(self, u0, h0, u1, h1, x, n=8):
        """red / white reflective tape along a ramp edge"""
        for i in range(n):
            a, b = i / n, (i + 1) / n
            self.plate("Glow", TAPE_W if i % 2 else RED, u0 + (u1 - u0) * a, h0 + (h1 - h0) * a + 0.04, u0 + (u1 - u0) * b, h0 + (h1 - h0) * b + 0.04, 0.1, 0.06, x)

    def cyl(self, cat, col, r, length, x, y, z, axis="x", segs=12, r2=None):
        ax = {"x": "X", "y": "Z", "z": "Y"}[axis]
        self.p(cat, col).cyl(r, length, G(x, y, z), segs=segs, axis=ax, r2=r2)

    def wheel(self, x, u, r, wd, white_wall=False):
        z = self.z(u)
        side = 1 if x > 0 else -1
        prof = [(r * 0.6, -wd / 2), (r * 0.9, -wd / 2 - 0.01), (r, -wd * 0.35), (r, wd * 0.35), (r * 0.9, wd / 2 + 0.01), (r * 0.6, wd / 2)]
        segs = 16
        rings = [[G(x + ax * side, r + rr * math.sin(2 * math.pi * k / segs), z + rr * math.cos(2 * math.pi * k / segs)) for k in range(segs)] for rr, ax in prof]
        self.p("Dark", RUBBER).loft(rings, cap=True)
        if white_wall:
            self.cyl("Dark", TAPE_W, r * 0.78, 0.02, x + side * (wd / 2 + 0.006), r, z)
        self.cyl("Dark", CHROME, r * 0.55, 0.03, x + side * (wd / 2 + 0.012), r, z, segs=14)
        self.cyl("Dark", STEEL, r * 0.18, 0.04, x + side * (wd / 2 + 0.03), r, z, segs=8)

    def tube(self, cat, col, pts, r, segs=8):
        P = [Vector(G(*q)) for q in pts]
        rings = []
        for i, c in enumerate(P):
            d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
            a = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
            nn = d.cross(a).normalized()
            b = d.cross(nn).normalized()
            rings.append([tuple(c + r * (math.cos(2 * math.pi * k / segs) * nn + math.sin(2 * math.pi * k / segs) * b)) for k in range(segs)])
        self.p(cat, col).loft(rings, cap=True)

    def loft(self, cat, col, rings):
        self.p(cat, col).loft([[G(*q) for q in r] for r in rings], cap=True)

    def build(self):
        obs = {}
        for (cat, col), part in self.parts.items():
            ob = part.build()
            for poly in ob.data.polygons:
                poly.use_smooth = True
            try:
                ob.data.set_sharp_from_angle(angle=math.radians(40))
            except AttributeError:
                pass
            obs[(cat, col)] = ob
        solid = [o for (cat, _), o in obs.items() if cat in ("Body", "Dark")]
        bake_ao(solid, distance=0.7, samples=32)
        for (cat, col), ob in obs.items():
            c = srgb(col)
            me = ob.data
            if "AO" not in me.color_attributes:
                me.color_attributes.new("AO", "FLOAT_COLOR", "POINT")
                for dd in me.color_attributes["AO"].data:
                    dd.color = (1, 1, 1, 1)
            me.color_attributes.active_color = me.color_attributes["AO"]
            for dd in me.color_attributes["AO"].data:
                ao = dd.color
                dd.color = (ao[0] * c[0], ao[1] * c[1], ao[2] * c[2], 1.0)
        out = []
        for cat in ("Body", "Dark", "Glow", "Accent"):
            group = [o for (k, _), o in obs.items() if k == cat]
            if not group:
                continue
            for o in bpy.context.scene.objects:
                o.select_set(False)
            for o in group:
                o.select_set(True)
            bpy.context.view_layer.objects.active = group[0]
            if len(group) > 1:
                bpy.ops.object.join()
            j = bpy.context.view_layer.objects.active
            j.name = f"{self.name}_{cat}"
            j.data.name = j.name
            out.append(j)
        return out


def cab(v, u_back, u_front, y0, y1, hw, col=WHITE):
    """a rounded truck cab facing -z, windscreen + side windows, grille, bumper, lamps, mirrors"""
    zb, zf = v.z(u_back), v.z(u_front)
    rings = []
    for z, s, top in ((zb, 1.0, y1), (zf + 0.45, 1.0, y1), (zf + 0.12, 0.97, y1 - 0.25), (zf, 0.93, y1 - 0.6)):
        ring = []
        for k in range(5):  # rounded top corners
            a = math.pi / 2 * k / 4
            ring.append((s * (hw - 0.22 * (1 - math.cos(a))), top - 0.22 * (1 - math.sin(a)), z))
        ring = [(-x, y, zz) for x, y, zz in reversed(ring)] + ring
        ring = [(-s * hw, y0, z)] + ring + [(s * hw, y0, z)]
        rings.append(ring)
    v.loft("Body", col, rings)
    v.p("Dark", GLASS).quad([G(-hw * 0.85, y1 - 1.05, zf + 0.06), G(hw * 0.85, y1 - 1.05, zf + 0.06), G(hw * 0.82, y1 - 0.45, zf + 0.2), G(-hw * 0.82, y1 - 0.45, zf + 0.2)])
    for sx in (-1, 1):
        v.box("Dark", GLASS, sx * hw - 0.02, sx * hw + 0.02, y1 - 1.0, y1 - 0.4, zf + 0.6, zf + 1.4, r=0.03)
        v.box("Dark", STEEL, sx * (hw + 0.05), sx * (hw + 0.12), y1 - 1.1, y1 - 0.4, zf + 0.35, zf + 0.42)  # mirror arm
        v.box("Dark", CHROME, sx * (hw + 0.08), sx * (hw + 0.2), y1 - 1.05, y1 - 0.6, zf + 0.3, zf + 0.45, r=0.03)
        v.box("Glow", 0xFFF4E0, sx * hw * 0.55 - 0.18, sx * hw * 0.55 + 0.18, y0 + 0.25, y0 + 0.42, zf - 0.04, zf + 0.02, r=0.02)  # headlights
    v.box("Dark", STEEL, -hw * 0.6, hw * 0.6, y0 + 0.5, y0 + 0.95, zf - 0.03, zf + 0.04, r=0.03)  # grille
    for k in range(5):
        v.box("Dark", CHROME, -hw * 0.58, hw * 0.58, y0 + 0.55 + k * 0.08, y0 + 0.57 + k * 0.08, zf - 0.05, zf - 0.02)
    v.box("Dark", CHROME, -hw - 0.05, hw + 0.05, y0 - 0.1, y0 + 0.12, zf - 0.12, zf + 0.06, r=0.05)  # bumper


# ================================================================ carrier (L 18, w 2.6)
def carrier():
    v = Veh("Carrier")
    L, w = v.L, v.w
    hw = w / 2
    z = v.z
    cab(v, 14.2, 18.0, 0.55, 2.5, 1.2)
    v.box("Dark", STEEL, -0.8, 0.8, 0.45, 0.85, z(17.5), z(1.4))  # chassis (stops where the ramp rises above it)
    for u in (16.6, 12.8, 11.4, 3.2, 1.8):
        for sx in (-1, 1):
            v.wheel(sx * (hw - 0.25), u, 0.5, 0.36)
    # top deck (drive surface 2.8 from u 5 to 16.8) + nose kicker to 3.1 at u 18
    v.box("Body", WHITE, -hw, hw, 2.62, 2.8, z(16.8), z(5), r=0.03)
    v.plate("Body", WHITE, 16.8, 2.8, 18, 3.1, w, 0.18)
    for sx in (-1, 1):
        for u in (5.1, 10.9, 16.5):  # posts down to the lower deck
            v.box("Dark", STEEL, sx * hw - 0.08, sx * hw + 0.08, 0.9, 2.62, z(u + 0.1), z(u - 0.1))
        v.tube("Dark", STEEL, [(sx * (hw - 0.05), 3.35, z(5.2)), (sx * (hw - 0.05), 3.35, z(16.6))], 0.035)  # deck rails
        for u in (5.2, 8.0, 10.8, 13.6, 16.5):
            v.cyl("Dark", STEEL, 0.03, 0.55, sx * (hw - 0.05), 3.08, z(u), axis="y", segs=6)
        for u in [5.4 + 1.9 * k for k in range(6)]:
            v.box("Glow", AMBER, sx * hw - 0.07, sx * hw + 0.07, 2.8, 2.95, z(u + 0.2), z(u))  # clearance lamps
        v.tape(16.8, 2.8, 18, 3.1, sx * (hw - 0.06), n=3)
        v.tube("Dark", CHROME, [(sx * 0.6, 1.0, z(4.2)), (sx * 0.6, 2.55, z(6.2))], 0.07)  # hydraulic rams
    v.box("Glow", YELLOW, -hw + 0.1, hw - 0.1, 3.1, 3.18, z(18) + 0.02, z(18) + 0.1)  # kicker lip
    # lower deck carrying two cars
    v.box("Body", GREY, -hw, hw, 0.85, 1.0, z(16.6), z(1.0))
    for u, c in ((7.5, 0xC9283E), (12.5, 0x2F6F8F)):
        v.box("Body", c, -0.85, 0.85, 1.0, 1.55, z(u + 2), z(u - 2), r=0.12)
        v.box("Body", c, -0.72, 0.72, 1.55, 2.0, z(u + 1), z(u - 1.1), r=0.12)
        v.box("Dark", GLASS, -0.74, 0.74, 1.6, 1.92, z(u + 1.05), z(u - 1.15), r=0.08)
        for sx in (-1, 1):
            for wu in (u - 1.3, u + 1.3):
                v.cyl("Dark", RUBBER, 0.3, 0.2, sx * 0.78, 1.25, z(wu), segs=12)
    # rear ramp (0.2 -> 2.8 over u 0..5) with tread ribs, chevrons, tape edges
    v.plate("Body", SILVER, 0, 0.2, 5, 2.8, w - 0.1, 0.16)
    for k in range(10):
        u = 0.25 + k * 0.48
        h = 0.2 + (u / 5) * 2.6
        v.plate("Dark", STEEL, u, h + 0.015, u + 0.08, h + 0.015 + 0.08 * 2.6 / 5, w - 0.3, 0.03)
    for u in (0.4, 1.2, 2.0, 2.8, 3.6, 4.4):
        h = 0.2 + (u / 5) * 2.6 + 0.03
        v.plate("Accent", WHITE, u, h, u + 0.35, h + 0.18, w - 0.5, 0.04)
    for sx in (-1, 1):
        v.tape(0, 0.2, 5, 2.8, sx * (hw - 0.06))
    v.box("Glow", RED, -hw, -hw + 0.3, 0.5, 0.75, z(0.3), z(0.1))
    v.box("Glow", RED, hw - 0.3, hw, 0.5, 0.75, z(0.3), z(0.1))
    return v.build()


# ================================================================ tow (L 9, w 2.5)
def tow():
    v = Veh("Tow")
    L, w = v.L, v.w
    hw = w / 2
    z = v.z
    cab(v, 6.4, 9.0, 0.5, 2.3, 1.2)
    v.box("Dark", STEEL, -0.8, 0.8, 2.3, 2.38, z(7.9), z(7.5))  # beacon base
    v.box("Glow", AMBER, -0.8, 0.8, 2.38, 2.52, z(7.88), z(7.52), r=0.04)  # beacon bar
    v.box("Dark", STEEL, -0.8, 0.8, 0.4, 0.8, z(8.8), z(1.9))  # chassis (stops where the bed rises above it)
    for u in (8.1, 2.6, 1.4):
        for sx in (-1, 1):
            v.wheel(sx * (hw - 0.25), u, 0.48, 0.34)
    # tilted bed: the ramp from the road over the back of the cab (0.15 -> 2.5 over u 0..6.2)
    v.plate("Body", WHITE, 0, 0.15, 6.2, 2.5, w, 0.2)
    for k in range(12):
        u = 0.25 + k * 0.5
        h = 0.15 + (u / 6.2) * 2.35
        v.plate("Dark", STEEL, u, h + 0.015, u + 0.08, h + 0.015 + 0.08 * 2.35 / 6.2, w - 0.3, 0.03)
    for sx in (-1, 1):
        v.plate("Body", WHITE, 0.0, 0.25, 6.2, 2.6, 0.08, 0.12, sx * (hw - 0.04))  # side rails
        v.tape(0.1, 0.2, 6.1, 2.53, sx * (hw - 0.05))
        v.tube("Dark", CHROME, [(sx * 0.7, 0.85, z(3.6)), (sx * 0.7, 2.0, z(5.3))], 0.07)  # rams
    for u in (1.0, 2.4, 3.8, 5.2):
        h = 0.15 + (u / 6.2) * 2.35 + 0.03
        v.plate("Accent", WHITE, u, h, u + 0.35, h + 0.13, w - 0.6, 0.04)
    v.cyl("Dark", STEEL, 0.18, 0.9, 0, 2.62, z(6.25))  # winch drum at the top of the bed
    v.box("Glow", RED, -hw, -hw + 0.3, 0.25, 0.45, z(0.15), z(0.0))
    v.box("Glow", RED, hw - 0.3, hw, 0.25, 0.45, z(0.15), z(0.0))
    return v.build()


# ================================================================ mound (L 4.6, w 3.0)
def mound():
    v = Veh("Mound")
    L, w = v.L, v.w
    hw = w / 2
    z = v.z
    # dirt: up the ramp (0 -> 1.3 over u 0..4.6), steep down the back, lumpy sides
    rings = []
    for x in [-hw + i * (w / 6) for i in range(7)]:
        lump = 0.06 * math.sin(x * 5.0)
        rings.append([(x, 0.0, z(-0.1)), (x, 1.3 + lump * 0.3, z(L)), (x, 1.25 + lump, z(L + 0.5)), (x, 0.0, z(L + 2.2 + lump * 3))])
    v.loft("Body", DIRT, rings)
    for x in (-0.9, 0.0, 0.9):  # planks up the face
        v.plate("Body", WOOD, 0.1, 0.06, L, 1.33, 0.7, 0.07, x)
    for k in range(4):
        u = 0.6 + k
        h = (u / L) * 1.3 + 0.08
        v.plate("Accent", WHITE, u, h, u + 0.3, h + 0.09, w - 0.7, 0.03)
    for sx in (-1, 1):
        v.plate("Glow", AMBER, 0.05, 0.1, L, 1.37, 0.1, 0.06, sx * (hw - 0.15))  # edge strips
    v.box("Glow", YELLOW, -hw + 0.1, hw - 0.1, 1.33, 1.43, z(L), z(L) + 0.1)  # lip
    for sx in (-1, 1):  # cones (with white bands) and blinking lamps on them
        for u in (-1.2, 2.2, 5.6):
            x = sx * (hw + 0.35)
            v.cyl("Dark", 0xFF7A1A, 0.24, 0.72, x, 0.36, z(u), axis="y", r2=0.05, segs=12)
            v.cyl("Dark", TAPE_W, 0.17, 0.1, x, 0.42, z(u), axis="y", r2=0.13, segs=12)
            v.box("Dark", RUBBER, x - 0.28, x + 0.28, 0.0, 0.05, z(u) - 0.28, z(u) + 0.28, r=0.02)
            v.box("Glow", AMBER, x - 0.07, x + 0.07, 0.74, 0.86, z(u) - 0.07, z(u) + 0.07, r=0.02)
    for k in range(5):  # striped barrier on two legs
        v.box("Dark", TAPE_W if k % 2 else 0xFF5A1A, -hw + k * (w / 5), -hw + (k + 1) * (w / 5), 0.55, 0.85, z(-1.5) - 0.06, z(-1.5) + 0.06)
    for sx in (-1, 1):
        v.box("Dark", STEEL, sx * hw - 0.04, sx * hw + 0.04, 0.0, 0.85, z(-1.5) - 0.04, z(-1.5) + 0.04)
        v.box("Dark", STEEL, sx * hw - 0.25, sx * hw + 0.25, 0.0, 0.06, z(-1.5) - 0.3, z(-1.5) + 0.3)
    return v.build()


# ================================================================ party car (L 4.6, w 2.0)
def party():
    v = Veh("Party")
    L, w = v.L, v.w
    hw = w / 2
    # rounded open body with tail fins (u measured from the rear, z = L/2 - u)
    st = [(L / 2 - 0.05, 0.86, 0.32, 0.82), (L / 2 - 0.4, 0.98, 0.3, 0.9), (0.0, 1.0, 0.3, 0.88), (-1.6, 0.98, 0.3, 0.86), (-L / 2 + 0.35, 0.9, 0.32, 0.74), (-L / 2 + 0.05, 0.8, 0.36, 0.62)]
    rings = []
    for zc, hwb, yb, yt in st:
        ring = []
        for k in range(5):
            a = math.pi / 2 * k / 4
            ring.append((hwb - 0.12 * (1 - math.cos(a)), yt - 0.12 * (1 - math.sin(a)), zc))
        ring = [(-x, y, zz) for x, y, zz in reversed(ring)] + ring
        ring = [(-hwb + 0.05, yb, zc)] + ring + [(hwb - 0.05, yb, zc)]
        rings.append(ring)
    v.loft("Body", WHITE, rings)
    for sx in (-1, 1):  # tail fins
        v.loft("Body", WHITE, [
            [(sx * 0.9, 0.86, 2.25), (sx * 0.98, 0.86, 2.25), (sx * 0.98, 0.86, 0.9), (sx * 0.9, 0.86, 0.9)],
            [(sx * 0.92, 1.12, 2.28), (sx * 0.96, 1.12, 2.28), (sx * 0.96, 0.88, 1.2), (sx * 0.92, 0.88, 1.2)],
        ])
        v.box("Glow", RED, sx * 0.94 - 0.05, sx * 0.94 + 0.05, 0.86, 1.08, 2.27, 2.31, r=0.02)  # fin lamps
    v.box("Dark", CHROME, -hw - 0.04, hw + 0.04, 0.3, 0.46, 2.28, 2.42, r=0.06)  # bumpers
    v.box("Dark", CHROME, -hw - 0.04, hw + 0.04, 0.32, 0.48, -2.42, -2.28, r=0.06)
    v.box("Dark", CHROME, -0.45, 0.45, 0.5, 0.72, -2.32, -2.27, r=0.03)  # grille
    for sx in (-1, 1):
        v.cyl("Dark", 0xF0F0E8, 0.11, 0.05, sx * 0.68, 0.66, -2.31, axis="z", segs=14)  # round headlamps
        v.box("Dark", CHROME, sx * hw - 0.01, sx * hw + 0.01, 0.6, 0.66, -1.9, 1.9)  # side trim
    # windscreen in a chrome frame, seats, steering wheel
    v.box("Dark", GLASS, -0.82, 0.82, 0.9, 1.32, -0.66, -0.62)
    v.tube("Dark", CHROME, [(-0.84, 0.88, -0.62), (-0.84, 1.34, -0.66), (0.84, 1.34, -0.66), (0.84, 0.88, -0.62)], 0.025, segs=6)
    for sx in (-1, 1):
        v.box("Dark", 0xF2EEE6, sx * 0.48 - 0.36, sx * 0.48 + 0.36, 0.55, 0.9, -0.1, 0.5, r=0.08)  # cream seats
        v.box("Dark", 0xF2EEE6, sx * 0.48 - 0.36, sx * 0.48 + 0.36, 0.85, 1.25, 0.4, 0.55, r=0.08)
    v.cyl("Dark", RUBBER, 0.18, 0.03, -0.45, 1.05, -0.35, axis="z", segs=14)
    # walnut sound system: the stack on the boot + side boxes for the door speakers (cones = game)
    v.box("Dark", WALNUT, -0.95, 0.95, 0.88, 2.0, 1.1, 2.3, r=0.06)
    v.box("Dark", WALNUT, -0.24, 0.24, 2.0, 2.3, 2.0, 2.3, r=0.04)
    v.box("Dark", BRASS, -0.97, 0.97, 1.96, 2.02, 1.08, 2.32, r=0.02)
    v.box("Dark", BRASS, -0.97, 0.97, 0.86, 0.9, 1.08, 2.32, r=0.01)
    for sx in (-1, 1):
        v.box("Dark", WALNUT, sx * 0.97 - 0.05, sx * 0.97 + 0.05, 0.36, 0.88, -1.45, 0.55, r=0.02)
    for x in (-hw + 0.2, hw - 0.2):
        for zz in (-1.45, 1.45):
            v.wheel(x, L / 2 - zz, 0.34, 0.28, white_wall=True)
    return v.build()


built = {"Carrier": carrier(), "Tow": tow(), "Mound": mound(), "Party": party()}
tris = export(coll, os.path.join(OUT_DIR, "special.glb"))
if bpy.app.background:
    blend = os.path.normpath(os.path.join(HERE, "..", "..", "assets", "blender", "special.blend"))
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)

if PREVIEW:
    offs = {"Carrier": -8.0, "Tow": -3.0, "Mound": 1.5, "Party": 5.0}
    for name, objs in built.items():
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
        cam.location = G(*eye)
        cam.rotation_euler = (Vector(G(*target)) - Vector(G(*eye))).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        sc.render.filepath = f"{PREVIEW}_{tag}.png"
        bpy.ops.render.render(write_still=True)

    look("rear", (2, 6, 26), (-1.5, 1.2, 0), 32)  # from behind, as we approach them
    look("side", (-24, 5, -3), (-1.5, 1.2, 0), 30)
print(f"special: ~{tris} tris")
