"""Shared helpers for the RemixRace Blender build scripts (exec'd by each script).

Units: metres. Front of vehicles = Blender +Y (game -Z after glTF export, +Y up). Pivot on the
ground at the object centre. Each exported object uses ONE material, so the game can treat every
object as one geometry (instancing).
"""
import math
import os

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector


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


def fresh_collection(name):
    coll = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if coll.name not in [c.name for c in bpy.context.scene.collection.children]:
        bpy.context.scene.collection.children.link(coll)
    for o in list(coll.objects):
        me = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if me is not None and me.users == 0:
            bpy.data.meshes.remove(me)
    return coll


class Part:
    """One single-material mesh object built with bmesh."""

    def __init__(self, coll, name, material):
        self.coll, self.name, self.material = coll, name, material
        self.bm = bmesh.new()
        # faces flagged here keep their winding through build() (see keep); made up front, as adding a
        # layer later invalidates the BMFace references held by the caller
        self._keep = self.bm.faces.layers.int.new("rr_keep")

    def box(self, size, loc, rot=(0, 0, 0)):
        mtx = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1))
        bmesh.ops.create_cube(self.bm, size=1.0, matrix=mtx)

    def cyl(self, r, depth, loc, segs=12, axis="X", r2=None, rot=None):
        base = {"X": Euler((0, math.pi / 2, 0)), "Y": Euler((math.pi / 2, 0, 0)), "Z": Euler((0, 0, 0))}[axis]
        e = rot if rot is not None else base
        mtx = Matrix.Translation(loc) @ e.to_matrix().to_4x4()
        bmesh.ops.create_cone(self.bm, cap_ends=True, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=depth, matrix=mtx)

    def loft(self, rings, cap=True):
        vr = [[self.bm.verts.new(p) for p in r] for r in rings]
        n = len(rings[0])
        for r0, r1 in zip(vr, vr[1:]):
            for k in range(n):
                self.bm.faces.new((r0[k], r0[(k + 1) % n], r1[(k + 1) % n], r1[k]))
        if cap:
            self.bm.faces.new(list(reversed(vr[0])))
            self.bm.faces.new(vr[-1])

    def quad(self, pts, keep=False):
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        if keep:
            self.keep(f)
        return f

    def keep(self, face):
        """exempt a face from build()'s normal recalculation: its winding is already outward. For open
        sheets (a lone windscreen quad, a cabin's glass strips), where recalc_face_normals can only
        guess and turns some of them inside out (back-face culled: a hole in the car)"""
        face[self._keep] = 1

    def build(self, location=(0, 0, 0)):
        me = bpy.data.meshes.new(self.name)
        faces = [f for f in self.bm.faces if not f[self._keep]]
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self.bm.faces.layers.int.remove(self._keep)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for p in me.polygons:
            p.use_smooth = False
        me.materials.append(self.material)
        ob = bpy.data.objects.new(self.name, me)
        ob.location = location
        self.coll.objects.link(ob)
        return ob


def chamfer_section(y, hw, zb, zs, zt, ch=0.1, sh=0.12):
    """8-point chamfered box cross-section at station y."""
    return [
        (-hw + ch, y, zb), (hw - ch, y, zb), (hw, y, zb + ch), (hw, y, zs),
        (hw - sh, y, zt), (-hw + sh, y, zt), (-hw, y, zs), (-hw, y, zb + ch),
    ]


def lerp_st(st, y):
    for a, b in zip(st, st[1:]):
        if a[0] <= y <= b[0]:
            f = (y - a[0]) / (b[0] - a[0])
            return tuple(a[i] + (b[i] - a[i]) * f for i in range(len(a)))
    return st[0] if y < st[0][0] else st[-1]


def export(coll, path):
    for o in bpy.context.scene.objects:
        if o is not None:
            o.select_set(False)
    for o in coll.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = coll.objects[0]
    try:
        # export_extras: object custom properties reach the game as userData (e.g. rr_normals)
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_vertex_color="ACTIVE", export_extras=True)
    except TypeError:
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True)
    tris = sum(len(p.vertices) - 2 for o in coll.objects for p in o.data.polygons)
    print(f"exported {path}: {len(coll.objects)} objects, ~{tris} tris")
    return tris


def render_views(out_png_prefix, views, objects_to_show=None):
    sc = bpy.context.scene
    cam = sc.camera or bpy.data.objects.get("Camera")
    sc.camera = cam
    hidden = []
    if objects_to_show is not None:
        for o in sc.objects:
            if o.type == "MESH" and o not in objects_to_show and not o.hide_render:
                o.hide_render = True
                hidden.append(o)
    for tag, loc, rot, lens in views:
        cam.location = loc
        cam.rotation_euler = tuple(math.radians(v) for v in rot)
        cam.data.lens = lens
        sc.render.filepath = f"{out_png_prefix}_{tag}.png"
        bpy.ops.render.render(write_still=True)
    for o in hidden:
        o.hide_render = False


def _ao_attr(me):
    """the vertex colour attribute "AO" (exported as COLOR_0), created white if missing, made active"""
    if "AO" not in me.color_attributes:
        me.color_attributes.new("AO", "FLOAT_COLOR", "POINT")
        for d in me.color_attributes["AO"].data:
            d.color = (1, 1, 1, 1)
    me.color_attributes.active_color = me.color_attributes["AO"]
    return me.color_attributes["AO"]


def tint_vertex_colour(me, hexcol):
    """piece colour into RGB, keeping the baked AO in alpha (see bake_ao)"""
    c = srgb(hexcol)
    for d in _ao_attr(me).data:
        d.color = (c[0], c[1], c[2], d.color[3])


def bake_ao(objects, distance=1.2, samples=48, ground=True):
    """Bake ambient occlusion into the ALPHA of the vertex colour attribute "AO" on each object
    (exported as COLOR_0); RGB stays white for the piece colour (tint_vertex_colour). Colour and AO
    stay separate, so the game decides how much AO to keep (render/stylize.js, look.bakedAO).
    Only `objects` (plus a temporary ground plane) are visible to the bake."""
    sc = bpy.context.scene
    prev_engine = sc.render.engine
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    sc.world.light_settings.distance = distance
    hidden = []
    for o in sc.objects:
        if o not in objects and not o.hide_render:
            o.hide_render = True
            hidden.append(o)
    plane = None
    if ground:
        me = bpy.data.meshes.new("AO_Ground")
        me.from_pydata([(-30, -30, 0), (30, -30, 0), (30, 30, 0), (-30, 30, 0)], [], [(0, 1, 2, 3)])
        plane = bpy.data.objects.new("AO_Ground", me)
        sc.collection.objects.link(plane)
    for o in sc.objects:
        o.select_set(False)
    for o in objects:
        me = o.data
        if "AO" not in me.color_attributes:
            me.color_attributes.new("AO", "FLOAT_COLOR", "POINT")
        me.color_attributes.active_color = me.color_attributes["AO"]
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    if plane:
        me = plane.data
        bpy.data.objects.remove(plane, do_unlink=True)
        bpy.data.meshes.remove(me)
    for o in hidden:
        o.hide_render = False
    sc.render.engine = prev_engine
    for o in objects:  # AO (grey) -> alpha, RGB white
        for d in o.data.color_attributes["AO"].data:
            d.color = (1, 1, 1, d.color[0])


# ---------------------------------------------------------------- modelling in game axes
def G(x, y, z):
    """game axes -> Blender axes"""
    return (x, -z, y)


class Obj:
    """one modelled object = one Part per material, all in game axes (the script sets OBJ_MATS =
    {name: material} and OBJ_COLL before building)"""

    def __init__(self, name):
        self.name = name
        self.parts = {}

    def p(self, m):
        if m not in self.parts:
            self.parts[m] = Part(OBJ_COLL, f"{self.name}_{m}", OBJ_MATS[m])
        return self.parts[m]

    def box(self, m, w, h, d, x, y, z, r=0.0, rot_z=0.0):
        """box w (x) x h (y) x d (z) centred at (x, y, z); r > 0 rounds its edges; rot_z: tilt about
        the game z axis (radians)"""
        part = self.p(m)
        mtx = Matrix.Translation(G(x, y, z)) @ Euler((0, -rot_z, 0)).to_matrix().to_4x4() @ Matrix.Diagonal((w, d, h, 1))
        ret = bmesh.ops.create_cube(part.bm, size=1.0, matrix=mtx)
        if r > 0:
            verts = ret["verts"]
            edges = list({e for v in verts for e in v.link_edges})
            bmesh.ops.bevel(part.bm, geom=edges, offset=min(r, 0.45 * min(w, h, d)), segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)

    def vcyl(self, m, r, h, x, y, z, segs=12, r2=None):
        """vertical cylinder (or cone with top radius r2) centred at (x, y, z)"""
        self.p(m).cyl(r, h, G(x, y, z), segs=segs, axis="Z", r2=r2)

    def tube(self, m, pts, r, segs=8):
        """tube through game-axis points"""
        part = self.p(m)
        P = [Vector(G(*p)) for p in pts]
        rings = []
        for i, c in enumerate(P):
            d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
            a = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
            n = d.cross(a).normalized()
            b = d.cross(n).normalized()
            rings.append([tuple(c + r * (math.cos(2 * math.pi * k / segs) * n + math.sin(2 * math.pi * k / segs) * b)) for k in range(segs)])
        part.loft(rings, cap=True)

    def xcyl(self, m, r, length, x, y, z, segs=12):
        """cylinder along the game x axis"""
        self.p(m).cyl(r, length, G(x, y, z), segs=segs, axis="X")

    def zcyl(self, m, r, length, x, y, z, segs=12):
        """cylinder along the game z axis (= Blender Y)"""
        self.p(m).cyl(r, length, G(x, y, z), segs=segs, axis="Y")

    def prism(self, m, poly, z0, z1):
        """a flat polygon in the game x-y plane (list of (x, y), may be concave, no holes) extruded
        from z0 to z1"""
        bm = self.p(m).bm
        back = [bm.verts.new(G(x, y, z0)) for x, y in poly]
        front = [bm.verts.new(G(x, y, z1)) for x, y in poly]
        bm.faces.new(front)
        bm.faces.new(list(reversed(back)))
        n = len(poly)
        for k in range(n):
            bm.faces.new((back[k], back[(k + 1) % n], front[(k + 1) % n], front[k]))

    def loft(self, m, rings, cap=True):
        """loft through rings of game-axis points"""
        self.p(m).loft([[G(*p) for p in r] for r in rings], cap=cap)

    def build(self):
        obs = []
        for part in self.parts.values():
            ob = part.build()
            for poly in ob.data.polygons:
                poly.use_smooth = True
            try:
                ob.data.set_sharp_from_angle(angle=math.radians(35))
            except AttributeError:
                pass
            obs.append(ob)
        return obs


# ---------------------------------------------------------------- colour-kit modelling (game axes)
_G2B = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # game -> Blender (= G())
_AXIS = {"x": Euler((0, math.pi / 2, 0)), "y": Euler((-math.pi / 2, 0, 0)), "z": Euler((0, 0, 0))}


def text_mesh(body, size=1.0, extrude=0.02, align="CENTER", res=None):
    """a Blender mesh of `body` written in the x-y plane (facing +z), centred on the origin; res = curve
    resolution (lower = fewer triangles, for lettering seen from afar)"""
    cu = bpy.data.curves.new("rr_text", "FONT")
    if res is not None:
        cu.resolution_u = res
    cu.body = body
    cu.size = size
    cu.extrude = extrude
    cu.align_x = align
    cu.align_y = "CENTER"
    ob = bpy.data.objects.new("rr_text", cu)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.curves.remove(cu)
    return me


class Kit:
    """One object modelled in GAME axes (x right, y up, z towards the camera / back), every piece
    coloured through vertex colours (= piece colour x baked AO), like <T>_Dark in build_special.py.
    Pieces are Parts keyed by (category, colour); build() bakes AO, joins them per category and names
    the results <name>_<category>, each with the category's material from `mats` (keep the material
    white for vertex-coloured categories; Glow* categories are replaced by the game)."""

    def __init__(self, name, mats, coll):
        self.name, self.mats, self.coll = name, mats, coll
        self.parts = {}
        self.cuts = {}

    def p(self, cat, col):
        k = (cat, col)
        if k not in self.parts:
            self.parts[k] = Part(self.coll, f"{self.name}_{cat}_{col:06x}", self.mats[cat])
        return self.parts[k]

    def cut(self, cat, col, size, loc):
        """boolean-subtract a box (game axes) from the (cat, col) piece at build time (solver EXACT):
        doorways, recesses"""
        self.cuts.setdefault((cat, col), []).append((size, loc))

    def _apply_cuts(self, ob, cuts):
        for size, loc in cuts:
            me = bpy.data.meshes.new("rr_cutter")
            bm = bmesh.new()
            mtx = Matrix.Translation(G(*loc)) @ Matrix.Diagonal((size[0], size[2], size[1], 1))
            bmesh.ops.create_cube(bm, size=1.0, matrix=mtx)
            bm.to_mesh(me)
            bm.free()
            cutter = bpy.data.objects.new("rr_cutter", me)
            bpy.context.scene.collection.objects.link(cutter)
            md = ob.modifiers.new("cut", "BOOLEAN")
            md.operation, md.solver, md.object = "DIFFERENCE", "EXACT", cutter
            dg = bpy.context.evaluated_depsgraph_get()
            new = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
            ob.modifiers.remove(md)
            old = ob.data
            ob.data = new
            new.name = old.name
            bpy.data.meshes.remove(old)
            bpy.data.objects.remove(cutter, do_unlink=True)
            bpy.data.meshes.remove(me)

    def bm(self, cat, col):
        return self.p(cat, col).bm

    @staticmethod
    def _round(bm, verts, r, dims, segs=2):
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=min(r, 0.45 * min(dims)), segments=segs, profile=0.5, affect="EDGES", clamp_overlap=True)

    def box(self, cat, col, size, loc, rot=(0, 0, 0), r=0.0, segs=2):
        """box size (w, h, d) centred at loc, rotated by the game-axis Euler `rot`; r rounds its edges"""
        bm = self.bm(cat, col)
        mtx = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1))
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mtx)
        if r > 0:
            self._round(bm, ret["verts"], r, size, segs)

    def cyl(self, cat, col, r, length, loc, axis="y", r2=None, segs=12, rot=None):
        """cylinder (cone with end radius r2) along a game axis, optionally rotated further by `rot`"""
        m = _AXIS[axis].to_matrix()
        if rot is not None:
            m = Euler(rot).to_matrix() @ m
        mtx = Matrix.Translation(loc) @ m.to_4x4()
        bmesh.ops.create_cone(self.bm(cat, col), cap_ends=True, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=length, matrix=mtx)

    def ball(self, cat, col, r, loc, scale=(1, 1, 1), rot=(0, 0, 0), segs=10, rings=6):
        mtx = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1))
        bmesh.ops.create_uvsphere(self.bm(cat, col), u_segments=segs, v_segments=rings, radius=r, matrix=mtx)

    def tube(self, cat, col, pts, r, segs=8, r1=None, cap=True):
        """tube through game-axis points; the radius goes from r to r1 along it"""
        P = [Vector(q) for q in pts]
        rings = []
        for i, c in enumerate(P):
            d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
            a = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))
            n = d.cross(a).normalized()
            b = d.cross(n).normalized()
            rr = r if r1 is None else r + (r1 - r) * i / (len(P) - 1)
            rings.append([tuple(c + rr * (math.cos(2 * math.pi * k / segs) * n + math.sin(2 * math.pi * k / segs) * b)) for k in range(segs)])
        self.p(cat, col).loft(rings, cap=cap)

    def loft(self, cat, col, rings, cap=True):
        self.p(cat, col).loft(rings, cap=cap)

    def prism(self, cat, col, poly, axis, t0, t1, r=0.0):
        """flat polygon extruded along a game axis from t0 to t1. poly is in the plane across that
        axis: axis 'z' -> (x, y), 'x' -> (z, y), 'y' -> (x, z)"""
        bm = self.bm(cat, col)
        P = {"z": lambda a, b, t: (a, b, t), "x": lambda a, b, t: (t, b, a), "y": lambda a, b, t: (a, t, b)}[axis]
        v0 = [bm.verts.new(P(a, b, t0)) for a, b in poly]
        v1 = [bm.verts.new(P(a, b, t1)) for a, b in poly]
        bm.faces.new(v1)
        bm.faces.new(list(reversed(v0)))
        n = len(poly)
        for k in range(n):
            bm.faces.new((v0[k], v0[(k + 1) % n], v1[(k + 1) % n], v1[k]))
        if r > 0:
            span = abs(t1 - t0)
            self._round(bm, v0 + v1, r, (span, span, span))

    def mesh(self, cat, col, me, mtx):
        """append a Blender mesh (e.g. text_mesh()) transformed by mtx (game axes)"""
        bm = self.bm(cat, col)
        tmp = bmesh.new()
        tmp.from_mesh(me)
        bmesh.ops.transform(tmp, matrix=mtx, verts=tmp.verts)
        tmp.verts.index_update()
        vmap = [bm.verts.new(v.co) for v in tmp.verts]
        for f in tmp.faces:
            try:
                bm.faces.new([vmap[v.index] for v in f.verts])
            except ValueError:
                pass
        tmp.free()

    def build(self, ao=True, ao_distance=0.8, samples=32, ground=False, sharp=35, order=None):
        """-> {category: joined object}. Glow* categories are not AO-baked (their colour is the light)."""
        obs = {}
        for (cat, col), part in self.parts.items():
            bmesh.ops.transform(part.bm, matrix=_G2B, verts=part.bm.verts)
            ob = part.build()
            if (cat, col) in self.cuts:
                self._apply_cuts(ob, self.cuts[(cat, col)])
            if os.environ.get("RR_VERBOSE"):
                print(f"    {ob.name}: {sum(len(p.vertices) - 2 for p in ob.data.polygons)} tris")
            for poly in ob.data.polygons:
                poly.use_smooth = True
            try:
                ob.data.set_sharp_from_angle(angle=math.radians(sharp))
            except AttributeError:
                pass
            obs[(cat, col)] = ob
        solid = [o for (cat, _), o in obs.items() if not cat.startswith("Glow")]
        if ao and solid:
            bake_ao(solid, distance=ao_distance, samples=samples, ground=ground)
        for (cat, col), ob in obs.items():
            if cat.startswith("Glow"):
                for dd in _ao_attr(ob.data).data:
                    dd.color = (1, 1, 1, 1)
            tint_vertex_colour(ob.data, col)
        out = {}
        cats = order or list(dict.fromkeys(cat for cat, _ in obs))
        for cat in cats:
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
            out[cat] = j
        return out


class Hull:
    """A lofted body along the game z axis (fuselages, hulls): stations (z, half width, centre y, half
    height, superellipse exponent), smoothed with Catmull-Rom. Angles are degrees round the body:
    0 = right side (+x), 90 = top."""

    def __init__(self, stations, sub=3):
        st = stations
        out = []
        n = len(st)
        for i in range(n - 1):
            p0, p1, p2, p3 = st[max(i - 1, 0)], st[i], st[i + 1], st[min(i + 2, n - 1)]
            for k in range(sub):
                t = k / sub
                out.append(tuple(0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3) for a, b, c, d in zip(p0, p1, p2, p3)))
        out.append(st[-1])
        self.st = out

    def at(self, z):
        st = self.st
        for a, b in zip(st, st[1:]):
            if a[0] <= z <= b[0]:
                f = (z - a[0]) / (b[0] - a[0])
                return tuple(a[i] + (b[i] - a[i]) * f for i in range(5))
        return st[0] if z < st[0][0] else st[-1]

    @staticmethod
    def pt(s, th, off=0.0):
        """point on section s at angle th (radians), pushed out by off"""
        z, hw, yc, hh, n = s
        sup = lambda c: math.copysign(abs(c) ** (2 / n), c)
        return ((hw + off) * sup(math.cos(th)), yc + (hh + off) * sup(math.sin(th)), z)

    def point(self, z, deg, off=0.0):
        return self.pt(self.at(z), math.radians(deg), off)

    def surf_x(self, z, y):
        """x of the right-hand surface at (z, y)"""
        _, hw, yc, hh, n = self.at(z)
        v = min(1.0, abs((y - yc) / hh))
        return hw * (1 - v ** n) ** (1 / n)

    def body(self, kit, cat, col, segs=32):
        kit.loft(cat, col, [[self.pt(s, 2 * math.pi * j / segs) for j in range(segs)] for s in self.st], cap=True)

    def patch(self, kit, cat, col, z0, z1, th0, th1, off=0.025, inner=-0.03, nth=8, step=0.3):
        """a thin shell on the surface over z0..z1 and angles th0..th1 (degrees): windows, stripes,
        seams. Follows the loft's own stations (plus extra rings at most `step` apart) so it never
        sinks under the surface."""
        zs = sorted({z0, z1} | {q[0] for q in self.st if z0 < q[0] < z1})
        fine = [zs[0]]
        for za, zb in zip(zs, zs[1:]):
            n = max(1, int(math.ceil((zb - za) / step)))
            fine += [za + (zb - za) * (i + 1) / n for i in range(n)]
        rings = []
        for z in fine:
            s = self.at(z)
            ths = [math.radians(th0 + (th1 - th0) * j / nth) for j in range(nth + 1)]
            rings.append([self.pt(s, t, off) for t in ths] + [self.pt(s, t, inner) for t in reversed(ths)])
        kit.loft(cat, col, rings, cap=True)


def mirror_deg(th0, th1):
    """the same patch on the left side"""
    return 180 - th1, 180 - th0


def workbench_preview(width=1400, height=800):
    """Workbench + vertex colours; returns look(path, eye, target, lens) with eye / target in GAME axes"""
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "VERTEX"
    sc.display.shading.show_cavity = True
    sc.render.resolution_x, sc.render.resolution_y = width, height
    cam = bpy.data.objects.get("Camera")
    if cam is None:
        cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
        sc.collection.objects.link(cam)
    sc.camera = cam

    def look(path, eye, target, lens):
        cam.location = G(*eye)
        cam.rotation_euler = (Vector(G(*target)) - Vector(G(*eye))).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)

    return look


OUT_DIR =globals().get("OUT_DIR", "C:/Vibecoding/RemixRace/assets/blender")
os.makedirs(OUT_DIR, exist_ok=True)
