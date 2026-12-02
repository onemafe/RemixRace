// End location: a beach diner at sunrise. We park next to the pink car (PARK_X, the stall to its
// left), facing the diner. Around it: palms in the lot, lot lamps, and across the road a boardwalk on
// the sand with a lifeguard tower, a volleyball net and a surfboard rack; gulls circle over the beach
// in front of the sun.
// After we stop, the lamps go out one by one on the beat (World.dawnOff, shared with the street lamps)
// and the diner's neon slowly fades as the day takes over.
// Local origin: z = 0 is our stall (s = end distance), x is world x (road centre = 0, lot on the right).
import * as THREE from 'three';
import { bendMaterial } from '../render/bend.js';
import { glowMat, loadModel, loadParts, makeLampParts, makePalmParts, makeParkedCar, makeTrafficVehicle, partOf, radialTexture, groundBanded } from './Factories.js';
import { PALETTE } from './palette.js';
import { makePier } from './Pier.js';
import { hash } from './road.js';
import { cssOf, isChannel, themedCanvas } from '../theme.js';

const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));
const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

// Neon lettering. A colour is a light-theme channel name ('accent', 'second'... see theme.js) or a fixed
// CSS colour; themed signs are redrawn when the theme changes.
function neonText(lines, w, h) {
  return themedCanvas(w, h, (g) => {
    for (const [text, y, size, colour, font] of lines) {
      const color = isChannel(colour) ? cssOf(colour) : colour;
      g.font = font ?? `italic 800 ${size}px "Segoe Script", "Brush Script MT", "Segoe UI", cursive`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = color;
      g.shadowBlur = 28;
      g.fillStyle = color;
      g.fillText(text, w / 2, y);
      g.shadowBlur = 0;
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.fillText(text, w / 2, y);
    }
  });
}

// Facade with a window grid: map = wall + glass, emissiveMap = the windows that are lit.
function facadeTextures(cols, floors, wall, seed) {
  const W = 64 * cols;
  const H = 96 * floors;
  const mk = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return c;
  };
  const a = mk();
  const e = mk();
  const ga = a.getContext('2d');
  const ge = e.getContext('2d');
  ga.fillStyle = '#' + new THREE.Color(wall).getHexString();
  ga.fillRect(0, 0, W, H);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, W, H);
  for (let r = 0; r < floors; r++) {
    for (let k = 0; k < cols; k++) {
      const x = k * 64 + 12;
      const y = r * 96 + 22;
      ga.fillStyle = '#2a2c3a';
      ga.fillRect(x, y, 40, 52);
      ga.fillStyle = 'rgba(255,255,255,0.18)';
      ga.fillRect(x, y + 44, 40, 8); // sill
      const lit = hash(k + r * 31, Math.floor(seed) & 1023) < 0.32;
      if (lit) {
        ge.fillStyle = hash(k, r + 7) < 0.5 ? '#ffd9a8' : '#ffe6c8';
        ge.fillRect(x + 2, y + 2, 36, 40);
      }
    }
  }
  const tex = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(a), emissiveMap: tex(e) };
}

// one gull: body + two wings hinged at the body (flap = rotation.z of the wing pivots)
export function makeGull(mat) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.7), mat);
  g.add(body);
  const wings = [];
  const parts = [[body, 'Gull_Paint']];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    const inner = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.03, 0.26).translate(side * 0.3, 0, 0), mat);
    const outer = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.18).translate(side * 0.25, 0, 0.04), mat);
    outer.position.x = side * 0.55;
    outer.rotation.z = side * -0.35; // drooping tips: the gull "M"
    pivot.add(inner, outer);
    pivot.userData.side = side;
    g.add(pivot);
    wings.push(pivot);
    const s = side > 0 ? 'R' : 'L';
    parts.push([inner, `GullWingIn${s}_Paint`], [outer, `GullWingOut${s}_Paint`]);
  }
  g.userData.wings = wings;
  g.scale.setScalar(1.7);
  // the Blender gull's shapes (skylife.glb, same pivots); it stays an unlit silhouette in `mat`
  loadParts('skylife.glb').then((set) => {
    for (const [mesh, name] of parts) {
      const p = partOf(set, name);
      if (p) mesh.geometry = p.geometry;
    }
  });
  return g;
}

export function makeEndLot(mats, PARK_X, map) {
  const lot = new THREE.Group();
  lot.name = 'EndLot';
  const box = (m, w, h, d, x, y, z, parent = lot) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  const lamps = []; // { mats: [glow...], light?, s } — switched off by World.dawnOff

  // ------------------------------------------------------------------ lot surface
  // (reaches back to z = +125, where we turn off the road, so we never drive in over bare ground)
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(38, 180, 2, 60).rotateX(-Math.PI / 2), mats.lot);
  pad.position.set(27, 0.01, 35);
  lot.add(pad);
  const lineGeo = new THREE.BoxGeometry(0.14, 0.02, 5.6);
  for (let k = -1; k <= 5; k++) {
    const l = new THREE.Mesh(lineGeo, mats.paint);
    l.position.set(PARK_X - 1.8 + k * 3.6, 0.02, 0);
    lot.add(l);
  }
  // wheel stops at the heads of the stalls
  const stopMat = std({ color: 0xd8c8b8, roughness: 0.8 });
  for (let k = 0; k <= 4; k++) box(stopMat, 1.6, 0.14, 0.25, PARK_X + k * 3.6, 0.07, -2.7);

  // parked cars: the pink car in the stall to our right + two others further along
  // (real models in ordinary paint, sedans nose-in like us, the van backed in)
  for (const [k, prefix, color, rot] of [[3, 'Sedan', 0x81b0c8, 0], [4, 'Van', 0xf2d0a4, Math.PI]]) {
    const c = makeTrafficVehicle(prefix, color, { tail: 0.08 });
    c.position.set(PARK_X + k * 3.6, 0, 0);
    c.rotation.y = rot;
    lot.add(c);
  }
  const pink = makeParkedCar(mats, PALETTE.neonPink);
  pink.name = 'PinkCar';
  loadModel(`${import.meta.env.BASE_URL}models/pink_car.glb`, pink);
  pink.position.set(PARK_X + 3.6, 0, 0);
  lot.add(pink);

  // ------------------------------------------------------------------ diner
  // facing the stalls (+Z), right of the power line (x = 21.5)
  const D0 = { x: 33.5, z: -14, w: 19, d: 9, h: 4.2 };
  const front = D0.z + D0.d / 2;
  const fx = (dx) => D0.x + dx;
  const steel = std({ color: 0xc9ccd6, roughness: 0.3, metalness: 0.7 });
  const mint = std({ color: 0x8fd3c4, roughness: 0.6 });
  const roof = std({ color: 0x2b2a33, roughness: 0.8 });
  const wood = std({ color: 0x8a6a52, roughness: 0.9 });
  box(steel, D0.w, D0.h, D0.d, D0.x, D0.h / 2, D0.z);
  box(mint, D0.w + 0.1, 1.0, D0.d + 0.1, D0.x, 0.5, D0.z); // pastel base band
  box(roof, D0.w + 0.5, 0.35, D0.d + 0.5, D0.x, D0.h + 0.15, D0.z);
  const stripe = glowMat('accentLight', 1);
  box(stripe, D0.w + 0.12, 0.12, D0.d + 0.12, D0.x, 3.55, D0.z); // neon stripe round the body
  box(glowMat('second', 1), D0.w + 0.12, 0.08, D0.d + 0.12, D0.x, 3.3, D0.z);
  // window band with mullions + interior silhouettes against the warm light
  const winMat = glowMat(0xffd9a8, 1.2);
  box(winMat, D0.w - 1.2, 1.4, 0.05, D0.x, 1.85, front + 0.01);
  for (let k = 0; k <= 12; k++) box(steel, 0.12, 1.45, 0.08, fx(-D0.w / 2 + 0.6 + (k * (D0.w - 1.2)) / 12), 1.85, front + 0.03);
  const inside = std({ color: 0x1a1218, roughness: 0.9 });
  box(inside, D0.w - 2, 1.05, 0.5, D0.x, 0.55, front - 1.6); // counter
  for (let k = 0; k < 10; k++) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.08, 0.75, 8), inside);
    st.position.set(fx(-7.5 + k * 1.65), 0.38, front - 0.9);
    lot.add(st);
  }
  box(inside, 0.9, 1.0, 0.8, fx(-3.2), 1.6, front - 2.6); // coffee machine
  box(inside, 0.5, 0.9, 0.4, fx(4.6), 1.55, front - 2.6); // cook silhouette
  box(glowMat(0xfff2d8, 1.4), D0.w - 2, 0.08, 0.6, D0.x, 3.0, front - 1.2); // ceiling light strip
  // entrance with an awning
  const door = glowMat(0xfff0dc, 1.1);
  box(door, 1.5, 2.3, 0.06, fx(-6.2), 1.2, front + 0.04);
  for (let k = 0; k < 6; k++) box(std({ color: k % 2 ? 0xf3f0ea : 0xe0507e, roughness: 0.7 }), 0.5, 0.08, 1.6, fx(-7.45 + k * 0.5), 2.75, front + 0.8);
  // sidewalk in front
  box(std({ color: 0x8a8790, roughness: 0.9 }), D0.w + 4, 0.14, 2.6, D0.x, 0.07, front + 1.3);
  // rooftop sign
  const signTex = neonText([
    ['Sunrise', 120, 150, 'accent'],
    ['DINER', 290, 140, 'second', '900 150px "Segoe UI", system-ui, sans-serif'],
  ], 1024, 400);
  const signMat = bendMaterial(new THREE.MeshBasicMaterial({ map: signTex, transparent: true, depthWrite: false, color: new THREE.Color(2, 2, 2) }));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.9), signMat);
  sign.position.set(fx(1), D0.h + 2.6, front - 1.5);
  lot.add(sign);
  for (const dx of [-3.5, 3.5]) box(roof, 0.15, 2.2, 0.15, fx(1 + dx), D0.h + 1.2, front - 1.6);
  // pole sign by the road, readable on the way in
  const poleTex = neonText([
    ['DINER', 110, 120, 'accent', '900 120px "Segoe UI", system-ui, sans-serif'],
    ['open 24h', 250, 90, '#ffd27a'],
  ], 512, 340);
  const poleMat = bendMaterial(new THREE.MeshBasicMaterial({ map: poleTex, transparent: true, depthWrite: false, color: new THREE.Color(2, 2, 2) }));
  box(roof, 0.35, 9, 0.35, 11.6, 4.5, -32);
  box(roof, 4.4, 2.9, 0.3, 11.6, 9.2, -32.2);
  const poleSign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.8), poleMat);
  poleSign.position.set(11.6, 9.2, -32);
  lot.add(poleSign);
  // warm light spilling from the windows onto the cars' noses
  const dinerL = new THREE.PointLight(0xffc890, 10, 16, 2);
  dinerL.position.set(D0.x - 3, 2.2, front + 2);
  lot.add(dinerL);

  // ------------------------------------------------------------------ palms in the lot
  const pp = makePalmParts();
  // (none between the stalls and the final crane camera, which rises to z ≈ 24 behind us, and none
  // along the lot edge at z 28..98: that's where we turn in from the road, from whichever lane)
  const palmSpots = [[11.6, -14], [44, 30], [46, 4], [45, -22], [19.6, -15], [46, -36], [11.6, -48],
    [11.6, 120], [45, 58], [45, 86], [45, 114]];
  // palms along the side street behind the lot
  for (let z = 132, k = 0; z > -270; z -= 21 + hash(k, 70) * 8, k++) palmSpots.push([58.5 + hash(k, 71) * 1.5, z]);
  // (the town below adds its palms to palmSpots before they're instanced)
  // ------------------------------------------------------------------ parked cars along the approach
  const APPROACH = [[1, 'Sedan', 0xe8e4dc], [3, 'Sedan', 0x9b2335], [8, 'Van', 0x6f8f72], [12, 'Sedan', 0x3b3f58], [13, 'Sedan', 0xd9a441]];
  for (const [k, prefix, color] of APPROACH) {
    const c = makeTrafficVehicle(prefix, color, { tail: 0.08 });
    c.position.set(41.5, 0, 53 + k * 3.6);
    c.rotation.y = -Math.PI / 2; // nose to the side street
    lot.add(c);
  }
  for (let k = 0; k <= 16; k++) box(mats.paint, 5.6, 0.02, 0.14, 41.5, 0.02, 51.2 + k * 3.6);

  // ------------------------------------------------------------------ the town behind the lot
  // A side street along the back of the lot, then a beach town: motel, surf shop, deco apartments, a
  // hotel tower, more blocks behind and low hills on the horizon. Windows are lit (kitchens waking up)
  // and go out with the diner's neon as the day takes over.
  const street = new THREE.Mesh(new THREE.PlaneGeometry(10, 420, 1, 60).rotateX(-Math.PI / 2), mats.lot);
  street.position.set(52, 0.012, -70);
  lot.add(street);
  box(std({ color: 0x8a8790, roughness: 0.9 }), 0.4, 0.16, 420, 46.9, 0.08, -70); // curb
  const town = []; // window materials, faded at dawn
  const building = ([x, z, w, d, h, wall, floors, band]) => {
    const wallMat = std({ color: wall, roughness: 0.85 });
    box(wallMat, w, h, d, x, h / 2, z);
    box(roof, w + 0.4, 0.3, d + 0.4, x, h + 0.15, z);
    if (band !== undefined) box(std({ color: band, roughness: 0.6 }), w + 0.08, 0.5, d + 0.08, x, h - 0.9, z);
    // facades towards the road (-x) and towards us (+z)
    for (const [fw, px, pz, ry] of [[d, x - w / 2 - 0.03, z, -Math.PI / 2], [w, x, z + d / 2 + 0.03, 0]]) {
      const cols = Math.max(2, Math.round(fw / 3.2));
      const { map, emissiveMap } = facadeTextures(cols, floors, wall, x * 7 + z + fw);
      const m = std({ map, emissiveMap, emissive: 0xffd2a0, emissiveIntensity: 1, roughness: 0.8 });
      town.push(m);
      const f = new THREE.Mesh(new THREE.PlaneGeometry(fw, h - 1.2), m);
      f.position.set(px, (h - 1.2) / 2 + 0.3, pz);
      f.rotation.y = ry;
      lot.add(f);
    }
  };
  [
    [68, 40, 14, 60, 7.5, 0xf2bccb, 2, 0x5ec8c0], // motel
    [65.5, -8, 10, 16, 4.6, 0xf2d27a, 1, 0xff6fae], // surf shop
    [72, -46, 18, 30, 16, 0xf0ece4, 4, 0x5ec8c0], // deco apartments
    [64.5, -80, 8, 10, 4.2, 0x8fd3c4, 1], // taco stand
    [76, -122, 20, 40, 22, 0xf6cbb0, 6, 0xf0ece4], // apartments
    [66, -174, 12, 40, 6.5, 0xcdbde8, 2], // shops
    [96, -238, 24, 28, 40, 0xeceaf2, 11, 0x9ad8e8], // hotel tower
    [116, 68, 18, 26, 12, 0xdcc4dc, 3],
    [122, 14, 16, 30, 18, 0xf2e2c8, 5, 0xff9ab8],
    [128, -58, 20, 24, 27, 0xcadde8, 7],
    [134, -150, 22, 30, 14, 0xf2cac2, 4, 0x5ec8c0],
    [154, 118, 20, 22, 9, 0xe8d8b8, 2],
    [168, -220, 26, 30, 32, 0xe2dcec, 9],
    [176, -40, 20, 26, 20, 0xf4d6c4, 5],
    [184, 60, 22, 24, 15, 0xd4e4dc, 4],
  ].forEach(building);
  // a seaside park between the road and the side street, past the diner: lawn, paths, benches, palms
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(33, 215, 1, 40).rotateX(-Math.PI / 2), std({ color: 0x5f7a5c, roughness: 0.95 }));
  lawn.position.set(29.5, 0.015, -167);
  lot.add(lawn);
  const pathMat = std({ color: 0xcdb8a8, roughness: 0.9 });
  box(pathMat, 2.4, 0.03, 215, 29.5, 0.03, -167);
  for (let z = -80; z > -270; z -= 48) box(pathMat, 33, 0.03, 2.2, 29.5, 0.03, z);
  for (let z = -92; z > -270; z -= 24) {
    box(wood, 0.6, 0.45, 1.8, 27.6, 0.25, z); // benches along the path
    box(wood, 0.1, 0.5, 1.8, 27.3, 0.6, z);
  }
  for (let k = 0; k < 40; k++) {
    const x = 16 + (k % 4) * 9.5 + hash(k, 80) * 3;
    const z = -72 - Math.floor(k / 4) * 20 - hash(k, 81) * 8;
    if (hash(k, 82) < 0.25 || Math.abs(x - 29.5) < 2.5) continue;
    palmSpots.push([x, z]);
  }

  // motel sign by the street
  const motelTex = neonText([['MOTEL', 170, 150, 'second', '900 150px "Segoe UI", system-ui, sans-serif'], ['vacancy', 330, 90, 'accent']], 512, 420);
  const motelMat = bendMaterial(new THREE.MeshBasicMaterial({ map: motelTex, transparent: true, depthWrite: false, color: new THREE.Color(2, 2, 2) }));
  box(roof, 0.35, 10, 0.35, 59.5, 5, 74);
  box(roof, 0.3, 4.2, 5.2, 59.5, 10.5, 74);
  const motelSign = new THREE.Mesh(new THREE.PlaneGeometry(5, 4.1), motelMat);
  motelSign.position.set(59.3, 10.5, 74);
  motelSign.rotation.y = -Math.PI / 2;
  lot.add(motelSign);
  // low hills behind the town (the sky fog melts them into the dawn haze)
  const hillMat = std({ color: 0x6e5f80, roughness: 1 });
  for (const [x, z, sx, sy, sz] of [[300, -120, 150, 42, 110], [420, -380, 220, 75, 150], [260, -520, 180, 55, 120], [380, 120, 170, 38, 140], [520, -40, 200, 90, 160]]) {
    const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), hillMat);
    hill.scale.set(sx, sy, sz);
    hill.position.set(x, -2, z);
    lot.add(hill);
  }

  const palmMeshes = [pp.trunk, pp.crown].map((geo) => new THREE.InstancedMesh(geo, mats.silhouette, palmSpots.length));
  const dm = new THREE.Object3D();
  palmSpots.forEach(([x, z], k) => {
    const s = 0.85 + hash(k, 3) * 0.35;
    dm.position.set(x, 0, z);
    dm.scale.setScalar(s);
    dm.rotation.set(0, hash(k, 4) * 6.28, (hash(k, 5) - 0.5) * 0.14);
    dm.updateMatrix();
    for (const m of palmMeshes) m.setMatrixAt(k, dm.matrix);
  });
  lot.add(...palmMeshes);
  lot.userData.palmMeshes = palmMeshes; // World swaps in the Blender palm once loaded

  // ------------------------------------------------------------------ lamps (lot + boardwalk)
  const lp = makeLampParts();
  const poolGeo = new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2);
  const addLamp = (x, z, reachRight, tall = true) => {
    const head = glowMat(0xffe0b0, 1.6);
    const pool = groundBanded(glowMat(0xffd2a0, 0.12, { map: radialTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    const g = new THREE.Group();
    if (tall) {
      g.add(new THREE.Mesh(lp.pole, mats.pole), new THREE.Mesh(lp.arm, mats.pole), new THREE.Mesh(lp.head, head));
      const p = new THREE.Mesh(poolGeo, pool);
      p.position.set(-2, 0.04, 0);
      g.add(p);
      g.rotation.y = reachRight ? Math.PI : 0;
    } else {
      // low boardwalk post lamp
      box(mats.pole, 0.12, 1.1, 0.12, 0, 0.55, 0, g);
      box(head, 0.3, 0.3, 0.3, 0, 1.2, 0, g);
      const p = new THREE.Mesh(poolGeo, pool);
      p.scale.setScalar(0.45);
      p.position.y = 0.36;
      g.add(p);
    }
    g.position.set(x, 0, z);
    lot.add(g);
    lamps.push({ mats: [head, pool], k: [1.6, 0.12], s: map.endDistance - z });
  };
  for (const z of [106, 22, -6, -34]) addLamp(11.2, z, true); // (gap at the turn-in, see palmSpots)
  for (const z of [20, -30]) addLamp(47, z, false);

  // ------------------------------------------------------------------ beach (left of the road)
  const BW = { x: -21.2, w: 2.6, z0: 60, z1: -220 };
  box(wood, BW.w, 0.25, BW.z0 - BW.z1, BW.x, 0.32, (BW.z0 + BW.z1) / 2);
  for (let z = BW.z0; z > BW.z1; z -= 4) box(wood, 0.12, 0.9, 0.12, BW.x - BW.w / 2 - 0.05, 0.75, z); // rail posts
  box(wood, 0.08, 0.08, BW.z0 - BW.z1, BW.x - BW.w / 2 - 0.05, 1.18, (BW.z0 + BW.z1) / 2); // rail
  for (let z = 48; z > BW.z1; z -= 16) addLamp(BW.x + BW.w / 2 - 0.2, z, false, false);
  for (const z of [-10, -58, -106]) {
    box(wood, 0.6, 0.45, 1.8, BW.x + 0.6, 0.65, z); // benches
    box(wood, 0.1, 0.5, 1.8, BW.x + 0.9, 1.0, z);
  }
  // surfboard rack on the boardwalk
  const boardCols = [0xff6fae, 0x6cc7c0, 0xffd27a, 0xf3f0ea, 0xe0507e]; // board paint (fixed)
  box(wood, 0.15, 1.2, 3.4, BW.x - 0.2, 0.9, -24);
  boardCols.forEach((c, k) => {
    const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 1.7, 4, 10).scale(1, 1, 0.18), std({ color: c, roughness: 0.4 }));
    b.position.set(BW.x - 0.45, 1.5, -25.4 + k * 0.7);
    b.rotation.set(0, Math.PI / 2, -0.18);
    lot.add(b);
  });
  // lifeguard tower near the water
  const tower = new THREE.Group();
  const white = std({ color: 0xf0ece4, roughness: 0.7 });
  for (const [dx, dz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) box(white, 0.16, 2.6, 0.16, dx, 1.3, dz, tower);
  box(white, 2.4, 0.15, 2.4, 0, 2.6, 0, tower);
  box(std({ color: 0x6cc7c0, roughness: 0.6 }), 2.0, 1.4, 2.0, 0, 3.35, 0, tower);
  box(std({ color: 0xff6fae, roughness: 0.6 }), 2.6, 0.18, 2.6, 0, 4.15, 0, tower);
  box(white, 0.12, 2.2, 3.2, 1.6, 1.2, 0, tower).rotation.z = 0.6; // ramp
  box(std({ color: 0xe0303a, roughness: 0.6 }), 0.04, 0.9, 0.6, 0, 5.1, 0, tower); // flag
  box(white, 0.05, 1.4, 0.05, 0, 4.6, -0.3, tower);
  tower.position.set(-25.5, 0, -64);
  tower.rotation.y = 0.5;
  lot.add(tower);
  // volleyball net
  const net = new THREE.Group();
  for (const dx of [-2.4, 2.4]) box(white, 0.1, 2.5, 0.1, dx, 1.25, 0, net);
  box(std({ color: 0x222228, roughness: 0.9, transparent: true, opacity: 0.6 }), 4.8, 0.9, 0.03, 0, 1.95, 0, net);
  box(white, 4.8, 0.06, 0.05, 0, 2.42, 0, net);
  net.position.set(-25.3, 0, -40);
  net.rotation.y = 0.15; // across the sand strip, boardwalk to the water
  lot.add(net);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), white);
  ball.position.set(-24.4, 0.11, -41.6);
  lot.add(ball);

  // ------------------------------------------------------------------ the pier with the Ferris wheel
  const pier = makePier();
  lot.add(pier.group);

  // ------------------------------------------------------------------ gulls
  const gullMat = bendMaterial(new THREE.MeshBasicMaterial({ color: 0x3a2e3a }));
  const gulls = [];
  // flocks spread over the whole final view: over the beach ahead, out over the sea by the pier, above
  // the town on the right and far ahead over the road (centre x, y, z; birds)
  const FLOCKS = [[-10, 22, -100, 7], [-70, 26, -170, 6], [55, 34, -60, 5], [8, 40, -260, 6], [-35, 18, -30, 4]];
  let k = 0;
  for (const [fx, fy, fz, n] of FLOCKS) for (let j = 0; j < n; j++, k++) {
    const gull = makeGull(gullMat);
    gull.userData.c = new THREE.Vector3(fx - 12 + hash(k, 50) * 24, fy - 5 + hash(k, 51) * 10, fz - 20 + hash(k, 52) * 40);
    gull.userData.r = 8 + hash(k, 53) * 16;
    gull.userData.w = (0.18 + hash(k, 54) * 0.15) * (hash(k, 55) < 0.5 ? -1 : 1);
    gull.userData.ph = hash(k, 56) * 6.28;
    gulls.push(gull);
    lot.add(gull);
  }

  lot.traverse((o) => (o.frustumCulled = false));

  // ------------------------------------------------------------------ update
  lot.userData.update = (c, dawnOff) => {
    const { beat, t } = c;
    for (const L of lamps) {
      const v = dawnOff(L.s, beat);
      L.mats.forEach((m, i) => m.color.copy(m.userData.baseColor).multiplyScalar(L.k[i] * v));
    }
    // diner neon fades with the day (a little buzz while it does)
    const stop = map.stopBeat;
    const fade = 1 - 0.8 * ss(stop + 8, stop + 60, beat);
    const buzz = fade < 0.98 && hash(Math.floor(t * 11), 93) < 0.06 ? 0.35 : 1;
    const k = 2 * fade * buzz;
    signMat.color.setScalar(k);
    poleMat.color.setScalar(k);
    stripe.color.copy(stripe.userData.baseColor).multiplyScalar(fade);
    dinerL.intensity = 10 * (0.4 + 0.6 * fade);
    for (const m of town) m.emissiveIntensity = 0.9 * fade;
    motelMat.color.setScalar(k);
    pier.update(t, beat, fade);
    // gulls: slow circles, flapping in bursts, gliding in between
    for (const g of gulls) {
      const u = g.userData;
      const a = t * u.w + u.ph;
      g.position.set(u.c.x + Math.cos(a) * u.r, u.c.y + Math.sin(t * 0.4 + u.ph) * 1.5, u.c.z + Math.sin(a) * u.r * 0.6);
      // face along the circle (model nose = -Z), banking into the turn
      const dx = -Math.sin(a) * u.w;
      const dz = Math.cos(a) * u.w * 0.6;
      g.rotation.set(0, Math.atan2(-dx, -dz), 0);
      g.rotateZ((u.w > 0 ? -1 : 1) * 0.3);
      const flapping = Math.sin(t * 0.7 + u.ph * 3) > 0.1;
      const f = flapping ? Math.sin(t * 9 + u.ph) * 0.55 : 0.12;
      for (const w of u.wings) w.rotation.z = w.userData.side * f;
    }
  };
  return lot;
}
