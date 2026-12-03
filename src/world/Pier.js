// The pier ahead of the end lot: a Ferris wheel on a boardwalk platform on the beach straight ahead of
// our stall, past the diner, and a wooden pier on piles running from the platform out to sea on the
// right. The wheel is what the final crane camera rises to reveal: right in front of us, over the
// diner's roof, filling the top half of the frame above the two parked cars.
// The wheel turns slowly; its rim lights chase round on the beat, and like the diner's neon they fade
// out as the day takes over. Built in the end lot's local frame (z = 0 is our stall, x = world x).
// Built from many boxes for clarity, then baked: the static parts are merged into one mesh per
// material and the gondolas are one instanced mesh, so the whole pier is ~15 draw calls. It casts
// and receives no shadows (World skips meshes marked userData.noShadow).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bendMaterial } from '../render/bend.js';
import { glowMat } from './Factories.js';

const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));

// built towards -x; the end lot mirrors the group (scale.x = -1) so it stands right of the road: the
// platform on the sand from x 12 (just off the road) to 44, 85 m past our stall, the wheel on it at
// x 22 (our stall is at 16-20), and the pier from the platform's far edge across the sand and over
// the water (from x 80) out to x 150
const PLAT = { x: -28, w: 32, d: 24 }; // centre x, size along x and across
const PIER = { x0: -44, x1: -150, z: -85, w: 7, y: 3.2 };
// hub height above the deck, x of the wheel. The final shot (camera ~125 m back, aimed almost level)
// has the wheel in its top half, clear of the letterbox
const WHEEL = { r: 18, hub: 23, gondolas: 16, spokes: 16, x: -22 };
const BULBS = 40; // rim lights

export function makePier() {
  const g = new THREE.Group();
  g.name = 'Pier';
  const wood = std({ color: 0x8a6a52, roughness: 0.9 });
  const pile = std({ color: 0x4a3b36, roughness: 0.95 });
  const steel = std({ color: 0xf2eef2, roughness: 0.4, metalness: 0.5 });
  const box = (m, w, h, d, x, y, z, parent = g) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };

  // ---------------------------------------------------------------- pier deck, piles, rails, lamps
  const len = PIER.x0 - PIER.x1;
  const mid = (PIER.x0 + PIER.x1) / 2;
  box(wood, len, 0.4, PIER.w, mid, PIER.y, PIER.z);
  for (let x = PIER.x0 - 2; x > PIER.x1; x -= 6) {
    for (const dz of [-PIER.w / 2 + 0.4, PIER.w / 2 - 0.4]) box(pile, 0.45, PIER.y + 4, 0.45, x, (PIER.y - 4) / 2, PIER.z + dz);
  }
  for (const dz of [-PIER.w / 2, PIER.w / 2]) {
    box(wood, len, 0.12, 0.12, mid, PIER.y + 1.1, PIER.z + dz);
    for (let x = PIER.x0 - 1; x > PIER.x1; x -= 3) box(wood, 0.12, 1.1, 0.12, x, PIER.y + 0.6, PIER.z + dz);
  }
  // lamp posts along the pier (warm globes, they go out with the dawn)
  const lampMat = glowMat(0xffd9a0, 1.6);
  const globe = new THREE.SphereGeometry(0.35, 10, 8);
  for (let x = PIER.x0 - 8, k = 0; x > PIER.x1 + 4; x -= 12, k++) {
    const dz = (k % 2 ? 1 : -1) * (PIER.w / 2 - 0.3);
    box(steel, 0.12, 4, 0.12, x, PIER.y + 2.2, PIER.z + dz);
    const b = new THREE.Mesh(globe, lampMat);
    b.position.set(x, PIER.y + 4.3, PIER.z + dz);
    g.add(b);
  }

  // a lamp and a bench at the far end of the pier
  box(steel, 0.12, 4, 0.12, PIER.x1 + 1.5, PIER.y + 2.2, PIER.z);
  const endLamp = new THREE.Mesh(globe, lampMat);
  endLamp.position.set(PIER.x1 + 1.5, PIER.y + 4.3, PIER.z);
  g.add(endLamp);
  box(wood, 0.6, 0.5, 3, PIER.x1 + 3.5, PIER.y + 0.45, PIER.z);

  // ---------------------------------------------------------------- platform on the beach, with steps
  const px = PLAT.x;
  box(wood, PLAT.w, 0.5, PLAT.d, px, PIER.y, PIER.z);
  // steps down to the sand on the near side, under the wheel (towards the lot)
  for (let k = 0; k < 4; k++) box(wood, 8, 0.25, 1, WHEEL.x, PIER.y - 0.6 - k * 0.8, PIER.z + PLAT.d / 2 + 0.5 + k);
  for (let x = px + PLAT.w / 2 - 1; x > px - PLAT.w / 2; x -= 6) {
    for (let dz = -PLAT.d / 2 + 1; dz < PLAT.d / 2; dz += 6) box(pile, 0.5, PIER.y + 4, 0.5, x, (PIER.y - 4) / 2, PIER.z + dz);
  }
  // a little arcade hut with a striped awning and a neon strip, beside the foot of the wheel
  const hx = WHEEL.x - 13;
  box(std({ color: 0xf3e6d8, roughness: 0.7 }), 8, 3.4, 5, hx, PIER.y + 1.95, PIER.z + 6);
  const awning = std({ color: 0xff6fae, roughness: 0.6 });
  box(awning, 8.6, 0.25, 1.6, hx, PIER.y + 3.6, PIER.z + 9.2).rotation.x = 0.25;
  const hutNeon = glowMat('second', 1.6);
  box(hutNeon, 7.6, 0.12, 0.12, hx, PIER.y + 3.85, PIER.z + 8.85);

  // ---------------------------------------------------------------- Ferris wheel
  // Faces +z (towards the road and the camera), turning about the z axis.
  const wheel = new THREE.Group();
  const hubY = PIER.y + WHEEL.hub;
  wheel.position.set(WHEEL.x, hubY, PIER.z);
  g.add(wheel);
  // A-frame legs on both faces of the wheel, from the deck to the hub
  for (const dz of [-2.2, 2.2]) {
    for (const s of [-1, 1]) {
      const leg = box(steel, 0.7, WHEEL.hub + 1.5, 0.7, WHEEL.x + s * 6.5, PIER.y + WHEEL.hub / 2, PIER.z + dz);
      leg.rotation.z = -s * Math.atan2(6.5, WHEEL.hub);
    }
  }
  box(steel, 0.9, 0.9, 5.4, WHEEL.x, hubY, PIER.z); // axle
  const turn = new THREE.Group(); // the rotating part
  wheel.add(turn);
  const rimGeo = new THREE.TorusGeometry(WHEEL.r, 0.28, 6, 72);
  for (const dz of [-1.4, 1.4]) {
    const rim = new THREE.Mesh(rimGeo, steel);
    rim.position.z = dz;
    turn.add(rim);
  }
  for (let k = 0; k < WHEEL.spokes; k++) {
    const a = (k / WHEEL.spokes) * Math.PI * 2;
    for (const dz of [-1.4, 1.4]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.14, WHEEL.r, 0.14), steel);
      sp.position.set((Math.cos(a) * WHEEL.r) / 2, (Math.sin(a) * WHEEL.r) / 2, dz);
      sp.rotation.z = a - Math.PI / 2;
      turn.add(sp);
    }
  }
  // rim lights: one glow material per colour, so the chase is a handful of material updates
  const COLS = ['accent', 0xffcf5a, 'second', 'third']; // bulbs: theme channels + a fixed gold
  const bulbMats = COLS.map((c) => glowMat(c, 2));
  const bulb = new THREE.SphereGeometry(0.36, 8, 6);
  for (let k = 0; k < BULBS; k++) {
    const a = (k / BULBS) * Math.PI * 2;
    for (const dz of [-1.6, 1.6]) {
      const b = new THREE.Mesh(bulb, bulbMats[k % COLS.length]);
      b.position.set(Math.cos(a) * WHEEL.r, Math.sin(a) * WHEEL.r, dz);
      turn.add(b);
    }
  }
  const hubLight = new THREE.Mesh(new THREE.CircleGeometry(2.2, 20), glowMat(0xfff1c9, 2.4));
  hubLight.position.z = 2.9;
  wheel.add(hubLight);
  // bake the static parts (before the gondolas, which move every frame)
  mergeStatic(turn);
  mergeStatic(g);

  // gondolas: hung between the rims, kept upright as the wheel turns. One instanced mesh per part,
  // the cabin colour per instance.
  const N = WHEEL.gondolas;
  const cabCols = [0xff8fbf, 0x8fd3c4, 0xffd27a, 0xf3efe6].map((c) => new THREE.Color(c)); // cabin paint (fixed)
  const parts = [
    new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 1.6, 2.4).translate(0, -1.6, 0), std({ color: 0xffffff, roughness: 0.5 }), N), // cabin
    new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.2, 2.8).translate(0, -0.7, 0), std({ color: 0xf0ece4, roughness: 0.6 }), N), // roof
    new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.8, 0.1).translate(0, -0.35, 0), steel, N), // hanger
  ];
  for (let k = 0; k < N; k++) parts[0].setColorAt(k, cabCols[k % cabCols.length]);
  for (const m of parts) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    turn.add(m);
  }
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const _z = new THREE.Vector3(0, 0, 1);

  g.traverse((o) => {
    o.frustumCulled = false;
    if (o.isMesh) {
      o.castShadow = o.receiveShadow = false;
      o.userData.noShadow = true;
    }
  });

  // t: song time, beat: song beat, fade: 1 = night lights on, 0 = daylight (from the end lot)
  const update = (t, beat, fade) => {
    const rot = t * 0.045; // about one turn every 2 minutes 20
    turn.rotation.z = rot;
    _q.setFromAxisAngle(_z, -rot); // hang upright
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      _m.compose(_p.set(Math.cos(a) * WHEEL.r, Math.sin(a) * WHEEL.r, 0), _q, _s);
      for (const m of parts) m.setMatrixAt(k, _m);
    }
    for (const m of parts) m.instanceMatrix.needsUpdate = true;
    // chase: the lit colour steps on every beat, a faint glow on the rest
    const step = Math.floor(beat);
    bulbMats.forEach((m, k) => {
      const on = (k + step) % COLS.length === 0 ? 1 : 0.3;
      m.color.copy(m.userData.baseColor).multiplyScalar((0.15 + 0.85 * on) * (0.25 + 0.75 * fade));
    });
    lampMat.color.copy(lampMat.userData.baseColor).multiplyScalar(fade);
    hutNeon.color.copy(hutNeon.userData.baseColor).multiplyScalar(0.3 + 0.7 * fade);
  };
  return { group: g, update };
}

// Merge every mesh below `root` (not inside its child groups' own merged results) into one mesh per
// material, in root's local space, and drop the originals.
function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const byMat = new Map();
  const meshes = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o === root) return;
    // only meshes whose chain up to root is plain groups we own (a nested rotating group bakes itself)
    for (let p = o.parent; p !== root; p = p.parent) if (p.userData.ownMerge) return;
    meshes.push(o);
  });
  for (const o of meshes) {
    const geo = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(geo);
    o.parent.remove(o);
  }
  for (const [mat, geos] of byMat) root.add(new THREE.Mesh(mergeGeometries(geos), mat));
  root.userData.ownMerge = true;
}
