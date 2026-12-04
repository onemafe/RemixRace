// Special road users, built from boxes in code and drawn instanced (a few draw calls per type):
//   carrier : a car-carrier truck with its rear ramp down. Drive up the ramp, ride the top deck over
//             the traffic, drop off the front over a little kicker
//   tow     : a flatbed tow truck with its bed tilted down to the road: a ramp, we jump over its cab
//   mound   : road works: a dirt ramp with planks, cones and blinking lamps (static on the road)
//   party   : an open convertible covered in speakers (no people in it): the speaker cones pump on the
//             kick, the car bounces on its hydraulics and the rings glow on the hats
// No neon outlines: the trucks wear what real trucks wear (amber clearance lamps, red / white
// reflective tape on the ramp edges); the party car is a cherry convertible with a wooden jukebox-like
// sound system, its speaker rings lit like bulbs.
// Lights: `glow` parts keep their own colour (tail lights, clearance lamps, tape...); `accent` parts (the
// chevrons up the ramps) take the light theme's accent colour (theme.js), so they turn pink or amber.
// Shapes are described by a height profile along the vehicle (u = metres from its rear): Traffic uses
// it for both riding on top and for collisions. Local model space: rear at z = +L/2, front at -L/2.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bendMaterial } from '../render/bend.js';
import { glowMat, loadParts, partOf, radialTexture, groundBanded } from '../world/Factories.js';

export const SPECIAL = {
  // self: own speed as a fraction of ours at the meeting beat (traffic is 0.5)
  carrier: { L: 18, w: 2.6, h: 3.1, self: 0.72 },
  tow: { L: 9, w: 2.5, h: 2.5, self: 0.5 },
  mound: { L: 4.6, w: 3.0, h: 1.3, self: 0 },
  party: { L: 4.6, w: 2.0, h: 1.2, self: 0.5 },
};

// Height profile segments: h0 -> h1 over [u0, u1]. ramp: drive up it from below (forgiving), kick:
// vertical launch speed (m/s) when we leave its top edge, tol: how far below the surface we may be
// before touching it counts as a crash.
// gravity in our jumps (m/s^2: a bit more than real, so jumps land with the music; player/Player.js)
export const JUMP_G = 26;

export const PROFILE = {
  carrier: [
    { u0: 0, u1: 5, h0: 0.2, h1: 2.8, ramp: true, tol: 1.3 },
    { u0: 5, u1: 16.8, h0: 2.8, h1: 2.8, tol: 1.3 },
    { u0: 16.8, u1: 18, h0: 2.8, h1: 3.1, ramp: true, tol: 1.3, kick: 6 },
  ],
  tow: [
    { u0: 0, u1: 6.2, h0: 0.15, h1: 2.5, ramp: true, tol: 1.3, kick: 10 },
    { u0: 6.2, u1: 9, h0: 2.3, h1: 2.3, tol: 1.0 },
  ],
  mound: [{ u0: 0, u1: 4.6, h0: 0, h1: 1.3, ramp: true, tol: 1.3, kick: 8 }],
};

// surface of a vehicle at u (metres from its rear); plain vehicles are a solid block of height h
const _seg = { h: 0, tol: 0.4, ramp: false, kick: 0 };
export function surfaceAt(v, u) {
  const P = PROFILE[v.type];
  if (!P) {
    _seg.h = v.h;
    _seg.tol = 0.4;
    _seg.ramp = false;
    _seg.kick = 0;
    return _seg;
  }
  let s = P[P.length - 1];
  for (const q of P) if (u <= q.u1) { s = q; break; }
  const k = THREE.MathUtils.clamp((u - s.u0) / (s.u1 - s.u0), 0, 1);
  _seg.h = s.h0 + (s.h1 - s.h0) * k;
  _seg.tol = s.tol ?? 0.4;
  _seg.ramp = !!s.ramp;
  _seg.kick = s.kick ?? 0;
  return _seg;
}

// ------------------------------------------------------------------ geometry helpers
const _col = new THREE.Color();
function paint(g, color) {
  _col.set(color);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([_col.r, _col.g, _col.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}
// box by its extents in local space (x0..x1, y0..y1, z0..z1)
function box(x0, x1, y0, y1, z0, z1, color) {
  return paint(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color);
}
// a plate along a ramp: from (u0, h0) to (u1, h1) in vehicle terms, width w, thickness th
function rampPlate(L, u0, h0, u1, h1, w, th, color, x = 0) {
  const len = Math.hypot(u1 - u0, h1 - h0);
  const g = new THREE.BoxGeometry(w, th, len).translate(0, -th / 2, 0);
  g.rotateX(Math.atan2(h1 - h0, u1 - u0)); // rear end down
  g.translate(x, (h0 + h1) / 2, L / 2 - (u0 + u1) / 2);
  return paint(g, color);
}
function wheel(x, z, r = 0.5, wd = 0.4) {
  const g = new THREE.CylinderGeometry(r, r, wd, 12).rotateZ(Math.PI / 2).translate(x, r, z);
  return paint(g, 0x14141a);
}
// red / white reflective tape along a ramp edge, cut into segments
function tapeEdge(L, u0, h0, u1, h1, x, out) {
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = i / n;
    const b = (i + 1) / n;
    out.push(rampPlate(L, u0 + (u1 - u0) * a, h0 + (h1 - h0) * a, u0 + (u1 - u0) * b, h0 + (h1 - h0) * b, 0.1, 0.06, i % 2 ? 0xfff4e4 : 0xff2a2a, x));
  }
}
const merge = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));

// ------------------------------------------------------------------ models
function carrierParts() {
  const { L, w } = SPECIAL.carrier;
  const z = (u) => L / 2 - u;
  const hw = w / 2;
  const body = [];
  const dark = [];
  const glow = [];
  const accent = [];
  // tractor cab at the front, tucked under the top deck's nose
  body.push(box(-1.2, 1.2, 0.55, 2.5, z(18), z(14.2), 0xffffff));
  dark.push(box(-1.12, 1.12, 1.55, 2.3, z(18) - 0.02, z(17.4), 0x0c0d14)); // windscreen
  glow.push(box(-1.05, -0.6, 0.75, 0.95, z(18) - 0.04, z(17.9), 0xfff4e0), box(0.6, 1.05, 0.75, 0.95, z(18) - 0.04, z(17.9), 0xfff4e0));
  // chassis, wheels
  dark.push(box(-0.8, 0.8, 0.45, 0.85, z(17.5), z(0.4), 0x1b1c24));
  for (const u of [16.6, 12.8, 11.4, 3.2, 1.8]) dark.push(wheel(-hw + 0.25, z(u), 0.5), wheel(hw - 0.25, z(u), 0.5));
  // top deck with rails, posts down to the lower deck
  body.push(box(-hw, hw, 2.62, 2.8, z(16.8), z(5), 0xffffff));
  body.push(rampPlate(L, 16.8, 2.8, 18, 3.1, w, 0.18, 0xffffff));
  for (const s of [-1, 1]) {
    dark.push(box(s * hw - 0.08, s * hw + 0.08, 0.9, 2.62, z(5.2), z(5)), box(s * hw - 0.08, s * hw + 0.08, 0.9, 2.62, z(11), z(10.8)), box(s * hw - 0.08, s * hw + 0.08, 0.9, 2.62, z(16.6), z(16.4)));
    for (let u = 5.4; u < 16.8; u += 1.9) glow.push(box(s * hw - 0.07, s * hw + 0.07, 2.8, 2.95, z(u + 0.2), z(u), 0xffa043)); // clearance lamps
  }
  // lower deck with two cars being carried
  body.push(box(-hw, hw, 0.85, 1.0, z(16.6), z(1.0), 0x9a9aa6));
  for (const [u, c] of [[7.5, 0xc9283e], [12.5, 0x2f6f8f]]) {
    body.push(box(-0.85, 0.85, 1.0, 1.55, z(u + 2), z(u - 2), c), box(-0.75, 0.75, 1.55, 2.05, z(u + 1), z(u - 1.2), c));
    dark.push(box(-0.76, 0.76, 1.6, 1.95, z(u + 1.05), z(u - 1.25), 0x0c0d14));
  }
  // rear ramp down to the road + chevrons on it
  body.push(rampPlate(L, 0, 0.2, 5, 2.8, w - 0.1, 0.16, 0xd8d8e0));
  for (const u of [0.4, 1.2, 2.0, 2.8, 3.6, 4.4]) {
    const h = 0.2 + (u / 5) * 2.6 + 0.02;
    accent.push(rampPlate(L, u, h, u + 0.35, h + 0.18, w - 0.5, 0.04, 0xffffff));
  }
  for (const s of [-1, 1]) tapeEdge(L, 0, 0.24, 5, 2.84, s * (hw - 0.06), glow); // ramp edges
  for (const s of [-1, 1]) glow.push(rampPlate(L, 16.8, 2.84, 18, 3.14, 0.1, 0.06, 0xffcf5a, s * (hw - 0.06))); // nose kicker
  glow.push(box(-hw, -hw + 0.3, 0.5, 0.75, z(0.3), z(0.1), 0xff2030), box(hw - 0.3, hw, 0.5, 0.75, z(0.3), z(0.1), 0xff2030)); // tail lights
  return { body: merge(body), dark: merge(dark), glow: merge(glow), accent: merge(accent) };
}

function towParts() {
  const { L, w } = SPECIAL.tow;
  const z = (u) => L / 2 - u;
  const hw = w / 2;
  const body = [];
  const dark = [];
  const glow = [];
  const accent = [];
  body.push(box(-1.2, 1.2, 0.5, 2.3, z(9), z(6.4), 0xffffff)); // cab
  dark.push(box(-1.12, 1.12, 1.45, 2.15, z(9) - 0.02, z(8.4), 0x0c0d14), box(-1.22, 1.22, 1.5, 2.1, z(8.2), z(6.8), 0x0c0d14));
  glow.push(box(-0.8, 0.8, 2.3, 2.45, z(7.9), z(7.5), 0xffa21f)); // beacon bar
  glow.push(box(-1.05, -0.6, 0.7, 0.9, z(9) - 0.04, z(8.9), 0xfff4e0), box(0.6, 1.05, 0.7, 0.9, z(9) - 0.04, z(8.9), 0xfff4e0));
  dark.push(box(-0.8, 0.8, 0.4, 0.8, z(8.8), z(0.6), 0x1b1c24)); // chassis
  for (const u of [8.1, 2.6, 1.4]) dark.push(wheel(-hw + 0.25, z(u), 0.48), wheel(hw - 0.25, z(u), 0.48));
  // tilted bed: a ramp from the road up over the back of the cab, with hydraulic rams and a winch
  body.push(rampPlate(L, 0, 0.15, 6.2, 2.5, w, 0.2, 0xffffff));
  for (const s of [-1, 1]) {
    dark.push(rampPlate(L, 3.4, 0.8, 5.4, 2.0, 0.18, 0.18, 0x2a2b33, s * 0.7));
    tapeEdge(L, 0.1, 0.2, 6.1, 2.53, s * (hw - 0.05), glow); // edge tape
  }
  for (const u of [1.0, 2.4, 3.8, 5.2]) {
    const h = 0.15 + (u / 6.2) * 2.35 + 0.02;
    accent.push(rampPlate(L, u, h, u + 0.35, h + 0.13, w - 0.6, 0.04, 0xffffff));
  }
  glow.push(box(-hw, -hw + 0.3, 0.25, 0.45, z(0.15), z(0), 0xff2030), box(hw - 0.3, hw, 0.25, 0.45, z(0.15), z(0), 0xff2030));
  return { body: merge(body), dark: merge(dark), glow: merge(glow), accent: merge(accent) };
}

function moundParts() {
  const { L, w } = SPECIAL.mound;
  const hw = w / 2;
  // dirt: a wedge (up the ramp, steep down the back), extruded across the lane
  const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(L, 1.3), new THREE.Vector2(L + 0.5, 1.25), new THREE.Vector2(L + 2.2, 0)]);
  const dirt = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  // shape (u, h) extruded along z -> vehicle space: x = extrusion - w/2, y = h, z = L/2 - u
  dirt.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, -hw, 0, 1, 0, 0, -1, 0, 0, L / 2, 0, 0, 0, 1));
  paint(dirt, 0x6b4a33);
  const body = [dirt.index ? dirt.toNonIndexed() : dirt];
  // planks on the ramp face
  for (const x of [-0.9, 0, 0.9]) body.push(rampPlate(L, 0.1, 0.06, L, 1.33, 0.7, 0.07, 0xc29a62, x));
  const dark = [];
  const glow = [];
  const accent = [];
  for (const s of [-1, 1]) glow.push(rampPlate(L, 0.05, 0.1, L, 1.37, 0.1, 0.06, 0xffa21f, s * (hw - 0.15))); // edges
  for (const u of [0.6, 1.6, 2.6, 3.6]) {
    const h = (u / L) * 1.3 + 0.08;
    accent.push(rampPlate(L, u, h, u + 0.3, h + 0.09, w - 0.7, 0.03, 0xffffff));
  }
  glow.push(box(-hw + 0.1, hw - 0.1, 1.33, 1.43, L / 2 - L, L / 2 - L + 0.1, 0xffcf5a)); // lip
  // cones and a striped barrier beside it, blinking lamps on top
  for (const s of [-1, 1]) {
    for (const u of [-1.2, 2.2, 5.6]) {
      dark.push(paint(new THREE.ConeGeometry(0.22, 0.7, 8).translate(s * (hw + 0.35), 0.35, L / 2 - u), 0xff7a1a));
      glow.push(box(s * (hw + 0.35) - 0.07, s * (hw + 0.35) + 0.07, 0.72, 0.84, L / 2 - u - 0.07, L / 2 - u + 0.07, 0xffa21f));
    }
  }
  for (let k = 0; k < 5; k++) dark.push(box(-hw + k * (w / 5), -hw + (k + 1) * (w / 5), 0.55, 0.85, L / 2 + 1.5, L / 2 + 1.62, k % 2 ? 0xffffff : 0xff5a1a));
  dark.push(box(-hw, -hw + 0.08, 0, 0.55, L / 2 + 1.52, L / 2 + 1.6, 0x2a2b33), box(hw - 0.08, hw, 0, 0.55, L / 2 + 1.52, L / 2 + 1.6, 0x2a2b33));
  return { body: merge(body), dark: merge(dark), glow: merge(glow), accent: merge(accent) };
}

// speaker cones on the party car: [x, y, z, normal axis ('x' | 'z'), sign, radius]
export const PARTY_CONES = [
  [-0.45, 1.25, 2.31, 'z', 1, 0.32], // rear stack, facing back at us
  [0.45, 1.25, 2.31, 'z', 1, 0.32],
  [-0.45, 1.75, 2.31, 'z', 1, 0.22],
  [0.45, 1.75, 2.31, 'z', 1, 0.22],
  [0, 2.12, 2.31, 'z', 1, 0.14],
  [-1.01, 0.62, 0.3, 'x', -1, 0.24], // doors
  [1.01, 0.62, 0.3, 'x', 1, 0.24],
  [-1.01, 0.62, -1.2, 'x', -1, 0.18],
  [1.01, 0.62, -1.2, 'x', 1, 0.18],
];

function partyParts() {
  const { L, w } = SPECIAL.party;
  const hw = w / 2;
  const body = [];
  const dark = [];
  const glow = [];
  // low open body with rounded-ish nose and tail, no roof
  body.push(box(-hw, hw, 0.3, 0.88, -L / 2 + 0.4, L / 2 - 0.3, 0xffffff));
  body.push(rampPlate(L, L - 0.45, 0.85, L, 0.55, w - 0.1, 0.4, 0xffffff)); // nose slope (u from rear)
  body.push(box(-hw + 0.08, hw - 0.08, 0.88, 0.98, -1.95, -0.7, 0xffffff)); // hood top
  dark.push(box(-hw + 0.15, hw - 0.15, 0.88, 1.3, -0.68, -0.6, 0x0c0d14)); // windscreen
  dark.push(box(-0.85, -0.1, 0.6, 1.1, -0.2, 0.5, 0x1a1a22), box(0.1, 0.85, 0.6, 1.1, -0.2, 0.5, 0x1a1a22)); // seats
  for (const [x, z] of [[-hw + 0.2, -1.45], [hw - 0.2, -1.45], [-hw + 0.2, 1.45], [hw - 0.2, 1.45]]) dark.push(wheel(x, z, 0.34, 0.3));
  // speaker stack on the trunk + the door / side speaker boxes
  const cab = 0x6a3f22; // walnut cabinets
  dark.push(box(-0.95, 0.95, 0.88, 2.0, 1.1, 2.3, cab));
  dark.push(box(-0.24, 0.24, 2.0, 2.3, 2.0, 2.3, cab));
  const trim = 0xd9a050; // brass
  glow.push(box(-0.97, 0.97, 1.98, 2.02, 1.08, 2.32, trim), box(-0.97, 0.97, 0.86, 0.9, 1.08, 2.32, trim)); // stack edges
  glow.push(box(-hw, -hw + 0.35, 0.55, 0.72, L / 2 - 0.32, L / 2 - 0.28, 0xff2030), box(hw - 0.35, hw, 0.55, 0.72, L / 2 - 0.32, L / 2 - 0.28, 0xff2030));
  dark.push(box(-hw - 0.01, hw + 0.01, 0.6, 0.66, -L / 2 + 0.4, L / 2 - 0.3, 0xd8d2c6)); // chrome side trim
  return { body: merge(body), dark: merge(dark), glow: merge(glow) }; // (its accent: the speaker rings)
}

// One InstancedMesh per part and type. Body is tinted per instance (vertex colours x instance colour),
// glow parts get a brightness per instance.
export function buildSpecialModels(scene, max = 8) {
  const paintMat = bendMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.25, vertexColors: true }));
  const darkMat = bendMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.2, vertexColors: true }));
  const glow = glowMat(0xffffff, 1, { vertexColors: true });
  const accent = glowMat('accent', 1, { vertexColors: true }); // white vertex colour x the theme accent
  const mk = (g, m, shadow, n = max) => {
    const mesh = new THREE.InstancedMesh(g, m, n);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.castShadow = shadow;
    mesh.receiveShadow = false; // no self-shadowing on cars
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    scene.add(mesh);
    return mesh;
  };
  const out = {};
  for (const [type, fn] of Object.entries({ carrier: carrierParts, tow: towParts, mound: moundParts, party: partyParts })) {
    const p = fn();
    out[type] = { body: mk(p.body, paintMat, true), dark: mk(p.dark, darkMat, true), glow: mk(p.glow, glow, false) };
    if (p.accent) out[type].accent = mk(p.accent, accent, false);
  }
  // the Blender models (tools/blender/build_special.py -> special.glb) replace the box geometry once
  // loaded: same four slots per type, colours in the vertex colours (piece colour x AO), same drive
  // surfaces (PROFILE)
  const PREFIX = { carrier: 'Carrier', tow: 'Tow', mound: 'Mound', party: 'Party' };
  const CAT = { body: 'Body', dark: 'Dark', glow: 'Glow', accent: 'Accent' };
  loadParts('special.glb').then((parts) => {
    for (const [type, pre] of Object.entries(PREFIX)) {
      for (const [slot, mesh] of Object.entries(out[type])) {
        const p = partOf(parts, `${pre}_${CAT[slot]}`);
        if (p) mesh.geometry = p.geometry;
      }
    }
  });
  // party speaker cones: a dark cone with a glowing surround, facing +z in their own space
  const coneGeo = new THREE.CylinderGeometry(0.62, 1, 0.12, 16, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.04);
  const ringGeo = new THREE.TorusGeometry(1, 0.1, 6, 20);
  const nCones = max * PARTY_CONES.length;
  const coneMat = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x22222c, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }));
  out.cones = mk(coneGeo, coneMat, false, nCones);
  out.rings = mk(ringGeo, glowMat(0xffffff, 1), false, nCones);
  // light pools on the road: a runway glow leading into each ramp
  const poolMat = groundBanded(bendMaterial(new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
  out.pool = mk(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolMat, false, max * 2);
  out.pool.renderOrder = 1;
  return out;
}
