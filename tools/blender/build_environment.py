"""Roadside props for RemixRace (angular style, AO baked into vertex colours).

Objects (single material each; the game swaps them into its instanced rows by name):
    Palm_Trunk, Palm_Crown          — height ~9.5 m, crown centred over the trunk top
    Lamp_Pole                       — pole + arm; the arm reaches towards the road = -X
    Lamp_Head                       — the luminaire at x -2.0, height 7.9 (Glow material in game)
    Pole_Body                       — power-line pole 10.6 m, cross-arms at 8.9 and 10.1 m (2.6 m wide)
Exec with OUT_DIR / __file__ set (MCP) or headless: blender -b -P build_environment.py -- <out_dir>
"""
import math
import os
import sys

HERE = os.path.dirname(globals().get("__file__") or "C:/Vibecoding/RemixRace/tools/blender/x.py")
if "--" in sys.argv:
    OUT_DIR = sys.argv[sys.argv.index("--") + 1]
exec(open(os.path.join(HERE, "rr_common.py"), encoding="utf-8").read())

M = {
    "trunk": mat("Palm_Bark", 0x3A2E36, rough=0.9),
    "leaf": mat("Palm_Leaf", 0x1F4A44, rough=0.7),
    "metal": mat("Street_Metal", 0x3A3C48, metal=0.6, rough=0.4),
    "lamp": mat("Glow_Lamp", 0xFFE6C8, emit=True),
    "wood": mat("Pole_Wood", 0x2E2A2C, rough=0.85),
}
coll = fresh_collection("Environment")
objs = []

# ---------------------------------------------------------------- palm
trunk = Part(coll, "Palm_Trunk", M["trunk"])
segs, H = 9, 9.0
lean = 0.6
rings = []
for i in range(segs + 1):
    t = i / segs
    z = t * H
    x = lean * t * t  # gentle curve
    r = 0.28 - 0.12 * t
    # every other ring slightly wider: the stepped bark of a palm
    r *= 1.08 if i % 2 else 1.0
    rings.append([(x + r * math.cos(a), r * math.sin(a), z) for a in [2 * math.pi * k / 6 for k in range(6)]])
trunk.loft(rings)
objs.append(trunk.build())

crown = Part(coll, "Palm_Crown", M["leaf"])
top = (lean, 0.0, H)
N = 9
for k in range(N):
    yaw = 2 * math.pi * k / N + (0.17 if k % 2 else 0)
    droop = 0.15 + 0.25 * ((k * 37) % 5) / 5
    L = 3.0 + 0.6 * ((k * 53) % 3) / 2
    # frond: a bent, tapering blade in 3 segments (flat, faceted)
    pts = []
    for j in range(4):
        u = j / 3
        d = L * u
        h = 0.6 * u - (droop + 0.9) * u * u * 1.4
        w = 0.42 * (1 - u) + 0.05
        cx, cy = math.cos(yaw), math.sin(yaw)
        px, py = -cy, cx
        base = (top[0] + cx * d, top[1] + cy * d, top[2] + h)
        pts.append(((base[0] + px * w, base[1] + py * w, base[2]), (base[0] - px * w, base[1] - py * w, base[2]), (base[0], base[1], base[2] + 0.12 * (1 - u))))
    for a, b in zip(pts, pts[1:]):
        crown.quad([a[0], b[0], b[2], a[2]])
        crown.quad([a[2], b[2], b[1], a[1]])
crown.cyl(0.32, 0.5, (top[0], 0, top[2] - 0.1), segs=6, axis="Z")
objs.append(crown.build())

# ---------------------------------------------------------------- street lamp
pole = Part(coll, "Lamp_Pole", M["metal"])
pole.cyl(0.13, 8.0, (0, 0, 4.0), segs=8, axis="Z", r2=0.08)
pole.box((0.5, 0.5, 0.5), (0, 0, 0.25))  # base
# arm: rises at an angle then runs out over the road (-X)
pole.box((0.9, 0.12, 0.12), (-0.38, 0, 7.82), (0, math.radians(-25), 0))
pole.box((1.5, 0.12, 0.1), (-1.5, 0, 8.02))
objs.append(pole.build())

head = Part(coll, "Lamp_Head", M["lamp"])
head.box((1.3, 0.44, 0.12), (-2.0, 0, 7.92))
objs.append(head.build())

# ---------------------------------------------------------------- power-line pole
pp = Part(coll, "Pole_Body", M["wood"])
pp.cyl(0.2, 10.6, (0, 0, 5.3), segs=7, axis="Z", r2=0.14)
for z in (8.9, 10.1):
    pp.box((2.6, 0.14, 0.16), (0, 0, z))
    for dx in (-0.9, 0.9):
        pp.cyl(0.06, 0.25, (dx, 0, z + 0.2), segs=6, axis="Z")  # insulators
    pp.box((0.08, 0.08, 1.0), (-0.6, 0, z - 0.4), (0, math.radians(40), 0))  # braces
    pp.box((0.08, 0.08, 1.0), (0.6, 0, z - 0.4), (0, math.radians(-40), 0))
objs.append(pp.build())

for o in objs:
    bake_ao([o], distance=1.5)
tris = export(coll, os.path.join(OUT_DIR, "environment.glb"))
RESULT = {"tris": tris, "objects": [o.name for o in coll.objects]}
