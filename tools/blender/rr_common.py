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

    def quad(self, pts):
        self.bm.faces.new([self.bm.verts.new(p) for p in pts])

    def build(self, location=(0, 0, 0)):
        me = bpy.data.meshes.new(self.name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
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
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_vertex_color="ACTIVE")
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


def bake_ao(objects, distance=1.2, samples=48, ground=True):
    """Bake ambient occlusion into a vertex colour attribute "AO" on each object (exported as COLOR_0).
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



OUT_DIR = globals().get("OUT_DIR", "C:/Vibecoding/RemixRace/assets/blender")
os.makedirs(OUT_DIR, exist_ok=True)
