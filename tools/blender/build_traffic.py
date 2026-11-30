"""Traffic vehicles for RemixRace: Sedan, Van, Truck (angular style, AO baked into vertex colours).

Each vehicle = 4 single-material objects, so the game can instance them:
    <T>_Body  (Traffic_Paint, white: the game tints every instance a different colour)
    <T>_Dark  (Traffic_Dark: glass, tyres, bumpers)
    <T>_Tail  (Glow_Tail)
    <T>_Strip (Glow_Strip: the side strip that lights up when overtaken)
Sizes match src/traffic/Traffic.js TYPES (L x W x H): Sedan 4.3x2.0x1.45, Van 6.2x2.1x2.1, Truck 12x2.4x2.7.
Exec with OUT_DIR / __file__ set (MCP) or headless: blender -b -P build_traffic.py -- <out_dir>
"""
import math
import os
import sys

HERE = os.path.dirname(globals().get("__file__") or "C:/Vibecoding/RemixRace/tools/blender/x.py")
if "--" in sys.argv:
    OUT_DIR = sys.argv[sys.argv.index("--") + 1]
exec(open(os.path.join(HERE, "rr_common.py"), encoding="utf-8").read())

M = {
    "paint": mat("Traffic_Paint", 0xF2F2F2, metal=0.25, rough=0.35, coat=0.6),
    "dark": mat("Traffic_Dark", 0x16171D, metal=0.4, rough=0.3),
    "tail": mat("Glow_Tail", 0xFF2A4A, emit=True),
    "strip": mat("Glow_Strip", 0xFF9CCF, emit=True),
}
coll = fresh_collection("Traffic")


def parts(prefix):
    return {k: Part(coll, f"{prefix}_{n}", M[k]) for k, n in (("paint", "Body"), ("dark", "Dark"), ("tail", "Tail"), ("strip", "Strip"))}


def wheels(p, xs, ys, r, w):
    for x in xs:
        for y in ys:
            p["dark"].cyl(r, w, (x, y, r), segs=12)


def finish(p):
    return [p[k].build() for k in ("paint", "dark", "tail", "strip")]


# ---------------------------------------------------------------- sedan
def sedan():
    p = parts("Sedan")
    L, W = 4.3, 2.0
    st = [(-2.15, 0.88, 0.3, 0.72, 0.82), (-1.9, 0.98, 0.26, 0.76, 0.86), (0.8, 0.98, 0.24, 0.72, 0.8), (1.85, 0.96, 0.26, 0.6, 0.68), (2.15, 0.86, 0.3, 0.5, 0.58)]
    p["paint"].loft([chamfer_section(*s) for s in st])
    # cabin: trapezoid, roof paint + dark glass band
    cab = [(-1.55, 0.86, 0.84), (-0.95, 0.86, 1.42), (0.45, 0.86, 1.42), (1.05, 0.86, 0.80)]
    rings = []
    for y, hw, zt in cab:
        base = lerp_st(st, y)[4] - 0.02
        rings.append([(-hw + 0.08, y, base), (-hw + 0.22, y, zt), (hw - 0.22, y, zt), (hw - 0.08, y, base)])
    p["dark"].loft(rings)
    p["paint"].box((1.36, 1.36, 0.06), (0, -0.25, 1.43))  # roof
    wheels(p, (-0.86, 0.86), (-1.35, 1.3), 0.34, 0.24)
    p["dark"].box((1.8, 0.12, 0.16), (0, -2.17, 0.34))
    p["dark"].box((1.8, 0.12, 0.14), (0, 2.17, 0.34))
    p["tail"].box((1.5, 0.05, 0.09), (0, -2.18, 0.7))
    for s in (-1, 1):
        p["strip"].box((0.03, 3.4, 0.06), (s * 1.0, 0.0, 0.5))
    return finish(p)


# ---------------------------------------------------------------- van
def van():
    p = parts("Van")
    L, W, H = 6.2, 2.1, 2.1
    st = [(-3.1, 1.0, 0.36, 1.9, 2.08), (2.2, 1.04, 0.32, 1.9, 2.08), (2.75, 1.0, 0.34, 1.2, 1.6), (3.1, 0.96, 0.36, 0.9, 1.05)]
    p["paint"].loft([chamfer_section(*s, ch=0.08, sh=0.08) for s in st])
    # windscreen + side window band (dark), slightly proud of the body
    p["dark"].quad([(-0.86, 2.79, 1.12), (0.86, 2.79, 1.12), (0.86, 2.3, 1.82), (-0.86, 2.3, 1.82)])
    for s in (-1, 1):
        p["dark"].box((0.02, 1.2, 0.5), (s * 1.045, 1.6, 1.5))
    wheels(p, (-0.9, 0.9), (-2.1, 2.05), 0.38, 0.26)
    p["dark"].box((2.0, 0.12, 0.2), (0, -3.12, 0.42))
    p["dark"].box((2.0, 0.12, 0.18), (0, 3.12, 0.42))
    for s in (-1, 1):
        p["tail"].box((0.14, 0.05, 0.6), (s * 0.9, -3.12, 1.05))
        p["strip"].box((0.03, 5.4, 0.06), (s * 1.06, -0.2, 0.62))
    return finish(p)


# ---------------------------------------------------------------- truck (cab + container)
def truck():
    p = parts("Truck")
    # container: y -6.0 .. 3.0
    p["paint"].loft([chamfer_section(y, 1.2, 1.0, 2.62, 2.7, ch=0.05, sh=0.06) for y in (-6.0, 3.0)])
    # cab: y 3.3 .. 6.0
    st = [(3.3, 1.18, 0.55, 2.45, 2.6), (5.55, 1.18, 0.55, 2.45, 2.6), (6.0, 1.14, 0.6, 1.4, 2.2)]
    p["paint"].loft([chamfer_section(*s, ch=0.1, sh=0.12) for s in st])
    p["dark"].quad([(-1.0, 5.83, 1.55), (1.0, 5.83, 1.55), (1.0, 5.6, 2.35), (-1.0, 5.6, 2.35)])
    for s in (-1, 1):
        p["dark"].box((0.02, 1.2, 0.6), (s * 1.19, 4.7, 1.9))
    p["dark"].box((1.9, 7.6, 0.25), (0, -1.6, 0.8))  # chassis
    wheels(p, (-1.0, 1.0), (-5.0, -3.9, 4.9), 0.5, 0.36)
    p["dark"].box((2.3, 0.12, 0.25), (0, -6.02, 0.75))
    for s in (-1, 1):
        p["tail"].box((0.3, 0.05, 0.14), (s * 0.95, -6.04, 0.95))
        p["strip"].box((0.03, 8.8, 0.07), (s * 1.215, -1.5, 1.08))
    p["tail"].box((2.2, 0.04, 0.05), (0, -6.02, 2.66))  # marker bar on top
    return finish(p)


groups = {"Sedan": sedan(), "Van": van(), "Truck": truck()}
for name, objs in groups.items():
    bake_ao(objs, distance=1.2)
tris = export(coll, os.path.join(OUT_DIR, "traffic.glb"))

# preview: line the three up side by side (render only), then put them back at the origin
offs = {"Sedan": -4.0, "Van": 0.0, "Truck": 4.5}
for name, objs in groups.items():
    for o in objs:
        o.location.x = offs[name]
RESULT = {"tris": tris, "objects": [o.name for o in coll.objects]}
