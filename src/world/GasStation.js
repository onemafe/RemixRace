// Start location: a night-time mountain gas station. Our car waits at the pump under a lit canopy.
// Local origin = our stall (car centre, see PARK_X); the road is to the left (-X).
//
// The station "wakes up" with the intro: every guitar note switches something on (a broken tube first,
// then the canopy panels row by row, the neon contour runs round the canopy, OPEN, the truck's marker
// lights); afterwards the contour pulses on each guitar note. Plus life (vending machines, ice chest,
// tyres, bins, phone booth, parked cars, a truck, pines and peaks behind) and atmosphere (moths round
// the lights, rain dripping off the canopy edge, puddles). All a function of song position.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bendMaterial } from '../render/bend.js';
import { glowMat, loadParts, makeTrafficVehicle, partOf, radialTexture } from './Factories.js';
import { mountainGeometry } from './Mountains.js';
import { hash } from './road.js';
import { cssOf, isChannel, themedCanvas } from '../theme.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Solid parts modelled in Blender (tools/blender/build_station.py -> public/models/station.glb): each
// object is a set of meshes named <Object>_<Material>, modelled round its own origin on the ground.
// They replace the blocking boxes below once loaded; everything that glows stays here.
function loadStationModels(onLoad) {
  new GLTFLoader().load(
    `${import.meta.env.BASE_URL}models/station.glb`,
    (gltf) => {
      gltf.scene.updateMatrixWorld(true);
      const groups = {};
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const name = o.name.split('_')[0] || o.parent?.name.split('_')[0];
        const m = o.material;
        if (m.isMeshStandardMaterial) m.envMapIntensity = 0.55;
        const mesh = new THREE.Mesh(o.geometry.clone().applyMatrix4(o.matrixWorld), bendMaterial(m));
        mesh.name = o.name;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        (groups[name] ??= new THREE.Group()).add(mesh);
      });
      onLoad(groups);
    },
    undefined,
    (e) => console.warn('station models failed, keeping blocking', e),
  );
}

const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));
const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

// Sign lettering on a backing. A colour is a light-theme channel name (theme.js) or a fixed CSS colour;
// themed signs are redrawn when the theme changes.
function signTexture(lines, w = 512, h = 512, bg = '#101018') {
  return themedCanvas(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    for (const [text, y, size, colour, font] of lines) {
      const color = isChannel(colour) ? cssOf(colour) : colour;
      g.font = `${font || 800} ${size}px "Segoe UI", system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = color;
      g.shadowBlur = 24;
      g.fillStyle = color;
      g.fillText(text, w / 2, y);
    }
  });
}

// fluorescent tube switching on at beat b0: a few stutters, then steady
const STUTTER = [1, 0.1, 0.9, 0.05, 0.6, 1.1, 0.3, 1];
function tubeOn(beat, b0) {
  if (beat < b0) return 0;
  const d = (beat - b0) * 12;
  return d < STUTTER.length ? STUTTER[Math.floor(d)] : 1;
}

// dark pine: three stacked cones + trunk, pivot on the ground
function pineGeometry() {
  const parts = [new THREE.CylinderGeometry(0.12, 0.18, 1.6, 5).translate(0, 0.8, 0)];
  for (const [r, h, y] of [[1.6, 3.2, 1.2], [1.25, 2.8, 2.7], [0.85, 2.4, 4.1]]) parts.push(new THREE.ConeGeometry(r, h, 7).translate(0, y + h / 2, 0));
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

export function makeGasStation(mats, PARK_X, map) {
  const st = new THREE.Group();
  st.name = 'GasStation';
  const X = PARK_X;
  const concrete = std({ color: 0x2a2a33, roughness: 0.85 });
  const white = std({ color: 0xd8d8e0, roughness: 0.5, metalness: 0.2 });
  const red = std({ color: 0xc8283c, roughness: 0.45, metalness: 0.2 });
  const dark = std({ color: 0x1a1b22, roughness: 0.5, metalness: 0.4 });
  const box = (m, w, h, d, x, y, z, parent = st) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  const blk = []; // blocking that the Blender models replace
  const bbox = (...a) => (blk.push(box(...a)), blk[blk.length - 1]);

  // guitar notes of the intro switch the station on
  const G = map.data.guitar.map((e) => e.b);
  const g = (k, fallback) => G[k] ?? fallback;
  const sched = { broken: g(0, 1.6), mid: g(1, 7.6), rest: g(2, 9.6), contour: g(3, 16.1), open: g(4, 17.6), truck: g(5, 23.6) };

  // forecourt slab
  box(concrete, 34, 0.04, 46, X + 8, 0.0, 2);

  // ------------------------------------------------------------------ canopy
  const cx = X + 3.2;
  for (const dx of [-4.5, 4.5]) for (const dz of [-6, 6]) bbox(white, 0.5, 5.2, 0.5, cx + dx, 2.6, dz);
  bbox(white, 14, 0.7, 17, cx, 5.55, 0);
  bbox(red, 14.1, 0.32, 17.1, cx, 5.45, 0);
  // fluorescent panels, each its own material so they can switch on one by one
  const panels = [];
  for (const dx of [-3.2, 0, 3.2]) {
    for (const dz of [-5, 0, 5]) {
      const m = glowMat(0xeaf2ff, 0);
      box(m, 1.6, 0.06, 3.2, cx + dx, 5.17, dz);
      const broken = dx === 3.2 && dz === -5;
      const on = broken ? sched.broken : dz === 0 ? sched.mid + (dx + 3.2) * 0.03 : sched.rest + (dx + 3.2) * 0.05 + (dz > 0 ? 0.25 : 0);
      panels.push({ m, on, broken, k: panels.length });
    }
  }
  // neon contour round the canopy fascia (under and over the red band): runs round once, then pulses
  // on the guitar
  const per = [];
  const x0 = cx - 7.08;
  const x1 = cx + 7.08;
  const z0 = -8.58;
  const z1 = 8.58;
  const corners = [[x0, z1], [x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const SEG = 1.4;
  for (let c = 0; c < 4; c++) {
    const [ax, az] = corners[c];
    const [bx, bz] = corners[c + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.round(len / SEG);
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n;
      per.push({ x: ax + (bx - ax) * f, z: az + (bz - az) * f, along: bx !== ax ? 'x' : 'z', len: len / n });
    }
  }
  const contourMat = glowMat('accent', 1);
  const contour = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.07, 0.07), contourMat, per.length * 2);
  const dm = new THREE.Object3D();
  per.forEach((p, i) => {
    for (const [j, y] of [[0, 5.27], [1, 5.92]]) {
      dm.position.set(p.x, y, p.z);
      dm.scale.set(p.along === 'x' ? p.len * 0.92 : 1, 1, 1);
      dm.rotation.y = p.along === 'x' ? 0 : Math.PI / 2;
      dm.updateMatrix();
      contour.setMatrixAt(i * 2 + j, dm.matrix);
    }
  });
  contour.setColorAt(0, new THREE.Color());
  st.add(contour);

  // pump islands with two pumps each (screens glow), a bin at the end of each island
  const screen = glowMat(0x7fe3ff, 1.1);
  const binMat = std({ color: 0x2a3a34, roughness: 0.6, metalness: 0.3 });
  const ISLANDS = [X + 2.3, X + 6.6];
  const PUMP_Z = [-2.4, 2.4];
  for (const ix of ISLANDS) {
    bbox(concrete, 1.2, 0.22, 9, ix, 0.11, 0);
    for (const dz of PUMP_Z) {
      bbox(white, 0.7, 1.8, 1.0, ix, 1.1, dz);
      bbox(red, 0.72, 0.35, 1.02, ix, 1.85, dz);
      box(screen, 0.74, 0.28, 0.5, ix, 1.4, dz);
      bbox(dark, 0.08, 0.6, 0.08, ix + 0.4, 1.0, dz + 0.3); // nozzle
    }
    const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.25, 0.85, 10), binMat);
    bin.position.set(ix, 0.65, -3.9);
    st.add(bin);
    blk.push(bin);
  }

  // ------------------------------------------------------------------ shop
  const shopX = X + 16;
  const front = shopX - 4.53;
  bbox(std({ color: 0x3a3442, roughness: 0.8 }), 9, 4.4, 18, shopX, 2.2, 2);
  bbox(std({ color: 0x24202c, roughness: 0.7 }), 9.3, 0.5, 18.3, shopX, 4.6, 2); // roof trim
  const win = glowMat(0xffe2b8, 0.9);
  for (const dz of [1.6, 4.7, 7.8]) box(win, 0.06, 2.0, 2.4, front, 1.6, dz);
  box(glowMat(0xffffff, 1), 0.06, 2.2, 1.4, front, 1.15, -1.4); // door
  // shelves and a fridge seen through the windows (dark silhouettes against the warm light)
  const shelf = std({ color: 0x15121a, roughness: 0.9 });
  for (const dz of [1.6, 4.7]) box(shelf, 0.5, 1.2, 2.0, front + 1.2, 0.6, dz);
  box(shelf, 0.6, 1.0, 2.2, front + 0.9, 0.5, 7.8); // counter
  const fridge = glowMat(0x9fe8ff, 0.7);
  box(fridge, 0.06, 1.6, 2.0, front + 3.4, 1.2, 4.7);
  const signTex = signTexture([['24/7  CAFE', 128, 150, 'accent']], 1024, 256);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.75), bendMaterial(new THREE.MeshBasicMaterial({ map: signTex, color: new THREE.Color(2, 2, 2) })));
  sign.position.set(front - 0.05, 3.7, 4.7);
  sign.rotation.y = -Math.PI / 2;
  st.add(sign);
  // OPEN sign in the window
  const openTex = signTexture([['OPEN', 128, 150, '#ff3b4f']], 512, 256, '#000000');
  const openMat = bendMaterial(new THREE.MeshBasicMaterial({ map: openTex, color: new THREE.Color(0, 0, 0), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  const open = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8), openMat);
  open.position.set(front - 0.06, 2.1, 1.6);
  open.rotation.y = -Math.PI / 2;
  st.add(open);

  // vending machines + ice chest along the shop front (the panels glow in the theme's colours)
  const VENDS = [['VendA', -3.9, 'accent'], ['VendB', -5.1, 'window']];
  for (const [, dz, col] of VENDS) {
    bbox(std({ color: 0x1c1c26, roughness: 0.5, metalness: 0.3 }), 0.8, 1.95, 1.0, front - 0.45, 0.98, dz);
    box(glowMat(col, 1.4), 0.04, 1.3, 0.8, front - 0.87, 1.15, dz);
    box(glowMat('second', 0.9), 0.04, 0.12, 0.8, front - 0.87, 1.88, dz);
  }
  const iceTex = signTexture([['ICE', 128, 150, '#6fb8e0']], 512, 256, '#e8eef6');
  bbox(std({ color: 0xe8eef6, roughness: 0.4 }), 0.85, 1.15, 1.8, front - 0.5, 0.58, 10.0);
  const ice = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.6), bendMaterial(new THREE.MeshBasicMaterial({ map: iceTex, color: new THREE.Color(1.3, 1.3, 1.3) })));
  ice.position.set(front - 0.94, 0.75, 10.0);
  ice.rotation.y = -Math.PI / 2;
  st.add(ice);
  // tyre stacks at the corner
  const tyre = new THREE.TorusGeometry(0.38, 0.17, 6, 12).rotateX(Math.PI / 2);
  const tyreMat = std({ color: 0x111114, roughness: 0.9 });
  const TYRES = [];
  for (const [tx, tz, n] of [[front - 0.6, 12.2, 4], [front + 0.3, 12.9, 3], [front - 0.4, 13.3, 2]]) {
    for (let k = 0; k < n; k++) {
      const t = new THREE.Mesh(tyre, tyreMat);
      t.position.set(tx, 0.19 + k * 0.33, tz);
      st.add(t);
      blk.push(t);
      // the model's stacks are a little untidy: each tyre nudged and turned
      TYRES.push([tx + (hash(TYRES.length, 61) - 0.5) * 0.08, 0.17 + k * 0.335, tz + (hash(TYRES.length, 62) - 0.5) * 0.08, hash(TYRES.length, 63) * 6.28]);
    }
  }

  // ------------------------------------------------------------------ roadside
  // tall price pylon
  const pylonTex = signTexture([
    ['FUEL', 70, 70, '#ffffff'],
    ['92   58.90', 190, 62, '#ffcf5a', 700],
    ['95   63.40', 290, 62, '#ffcf5a', 700],
    ['DT   67.10', 390, 62, '#ffffff', 700],
  ], 512, 460);
  const pylonMat = bendMaterial(new THREE.MeshBasicMaterial({ map: pylonTex, color: new THREE.Color(0.5, 0.5, 0.5) }));
  const pylon = new THREE.Group(); // turned towards the road; the price face is the cabinet's front (+z)
  pylon.position.set(X - 4.5, 0, 16);
  pylon.rotation.y = -0.7;
  st.add(pylon);
  bbox(white, 0.4, 7, 0.4, 0, 3.5, 0, pylon);
  bbox(dark, 2.6, 2.4, 0.4, 0, 8.2, 0, pylon);
  const pylonFace = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.4), pylonMat);
  pylonFace.position.set(0, 8.2, 0.215);
  pylon.add(pylonFace);
  // phone booth by the road: glass box, lit header, a dim bulb inside
  const booth = new THREE.Group();
  const glassM = std({ color: 0x8fa8c8, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.25, depthWrite: false });
  bbox(dark, 1.1, 0.15, 1.1, 0, 2.35, 0, booth);
  box(glassM, 1.0, 2.2, 1.0, 0, 1.15, 0, booth);
  box(glowMat('second', 1.6), 1.02, 0.22, 1.02, 0, 2.15, 0, booth); // lit header: the theme's white
  bbox(dark, 0.35, 0.5, 0.2, 0, 1.4, 0.38, booth); // phone
  box(glowMat(0xffe6b0, 0.8), 0.25, 0.06, 0.25, 0, 2.0, 0, booth);
  booth.position.set(X - 4.8, 0, 10.5);
  st.add(booth);

  // ------------------------------------------------------------------ vehicles
  const sedan = makeTrafficVehicle('Sedan', 0x2f6f8f);
  sedan.position.set(X + 6.6 + 1.9, 0, -1);
  const van = makeTrafficVehicle('Van', 0xd9a441);
  van.position.set(shopX - 1, 0, -10.5);
  van.rotation.y = -Math.PI / 2 + 0.08;
  // a truck parked at the back of the lot, its marker lights wake up with the music
  const truck = makeTrafficVehicle('Truck', 0xc9c9cf, { tail: 0.6 });
  truck.position.set(X + 7, 0, 17.5);
  truck.rotation.y = 0.04;
  st.add(sedan, van, truck);
  const amber = glowMat(0xffa030, 0);
  const marker = new THREE.BoxGeometry(0.06, 0.12, 0.22);
  for (const side of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const m = new THREE.Mesh(marker, amber);
      m.position.set(side * 1.24, 0.95, -4.5 + k * 1.9);
      truck.add(m);
    }
    const top = new THREE.Mesh(marker, amber);
    top.position.set(side * 1.0, 2.75, -5.9);
    top.rotation.y = Math.PI / 2;
    truck.add(top);
  }

  // ------------------------------------------------------------------ backdrop: pines + peaks
  const pineMat = std({ color: 0x14202a, roughness: 0.95, flatShading: true });
  const pines = [];
  for (let i = 0; i < 140 && pines.length < 70; i++) {
    const across = hash(i, 1) < 0.4;
    const x = across ? -17 - hash(i, 2) * 30 : X + 22 + hash(i, 2) * 40;
    const z = across ? -10 + hash(i, 3) * 80 : -40 + hash(i, 3) * 100;
    if (!across && x < X + 28 && z < 14) continue; // keep the shop and the forecourt clear
    pines.push([x, z, 0.8 + hash(i, 4) * 0.9]);
  }
  // a row behind the forecourt, behind the truck
  for (let k = 0; k < 14; k++) pines.push([X - 2 + k * 3.4 + hash(k, 9) * 2, 30 + hash(k, 8) * 8, 1.0 + hash(k, 7) * 0.7]);
  const pineMesh = new THREE.InstancedMesh(pineGeometry(), pineMat, pines.length);
  pines.forEach(([x, z, s], k) => {
    dm.position.set(x, 0, z);
    dm.scale.set(s, s * (0.9 + hash(k, 6) * 0.4), s);
    dm.rotation.set(0, hash(k, 5) * 6, 0);
    dm.updateMatrix();
    pineMesh.setMatrixAt(k, dm.matrix);
  });
  st.add(pineMesh);
  loadParts('firstpart.glb').then((parts) => {
    const spruce = partOf(parts, 'Spruce_Pine'); // the Blender spruce (tools/blender/build_firstpart.py)
    if (spruce) Object.assign(pineMesh, { geometry: spruce.geometry, material: spruce.material });
  });
  const peakMat = std({ color: 0x3a4466, roughness: 0.95, flatShading: true, vertexColors: true });
  for (const [x, z, h, w, k] of [[-60, 150, 90, 150, 0], [40, 190, 130, 190, 1], [140, 140, 80, 140, 2], [-150, 210, 120, 170, 1], [90, 260, 150, 220, 0]]) {
    const m = new THREE.Mesh(mountainGeometry(k), peakMat);
    m.position.set(x, -4, z);
    m.scale.set(w, h, w * 0.8);
    m.rotation.y = k * 1.3;
    st.add(m);
  }

  // ------------------------------------------------------------------ puddles
  const puddleMat = std({ color: 0x07080e, roughness: 0.05, metalness: 0.85, envMapIntensity: 1.4 });
  for (const [x, z, sx, sz, r] of [[X + 4.4, 5.5, 1.6, 0.9, 0.3], [X + 0.6, -6.5, 1.2, 0.7, -0.5], [X + 8.8, 2.5, 1.9, 1.0, 1.1], [X + 3.8, -9.8, 2.2, 1.1, 0.2], [X - 2.2, 4.5, 1.3, 0.8, 0.8], [X + 10.5, 11.5, 2.4, 1.2, -0.3]]) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), puddleMat);
    p.position.set(x, 0.03, z);
    p.scale.set(sx, 1, sz);
    p.rotation.y = r;
    p.receiveShadow = true;
    st.add(p);
  }

  // ------------------------------------------------------------------ lights
  const canopyLights = [];
  for (const dz of [-4, 4]) {
    const L = new THREE.PointLight(0xe8f0ff, 14, 20, 2);
    L.position.set(cx, 4.9, dz);
    st.add(L);
    canopyLights.push(L);
  }
  const shopL = new THREE.PointLight(0xffd2a0, 6, 14, 2);
  shopL.position.set(shopX - 6, 2.5, 3);
  st.add(shopL);

  // ------------------------------------------------------------------ moths + drips
  const mothSrc = [[cx, 4.9, -3], [cx, 4.9, 3], [front - 0.4, 3.0, 4.7], [X - 4.8, 2.5, 10.5]];
  const MOTHS = 14;
  const mothPos = new Float32Array(mothSrc.length * MOTHS * 3);
  const mothGeo = new THREE.BufferGeometry();
  mothGeo.setAttribute('position', new THREE.BufferAttribute(mothPos, 3));
  const moths = new THREE.Points(
    mothGeo,
    bendMaterial(new THREE.PointsMaterial({ size: 0.09, color: new THREE.Color(1.6, 1.5, 1.3), map: radialTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })),
  );
  moths.frustumCulled = false;
  st.add(moths);

  // drips off the canopy edge: short falling streaks all round the deck
  const drips = [];
  const DROP_R = 0.25;
  for (let i = 0; i < 150; i++) {
    const f = hash(i, 31) * 4;
    const c = Math.floor(f);
    const u = f - c;
    const [ax, az] = corners[c];
    const [bx, bz] = corners[c + 1];
    const nx = c === 0 ? -1 : c === 2 ? 1 : 0;
    const nz = c === 1 ? -1 : c === 3 ? 1 : 0;
    drips.push({ x: ax + (bx - ax) * u + nx * DROP_R, z: az + (bz - az) * u + nz * DROP_R, ph: hash(i, 32), rate: 0.7 + hash(i, 33) * 0.6 });
  }
  const dripPos = new Float32Array(drips.length * 6);
  const dripGeo = new THREE.BufferGeometry();
  dripGeo.setAttribute('position', new THREE.BufferAttribute(dripPos, 3));
  const dripMat = bendMaterial(new THREE.LineBasicMaterial({ color: new THREE.Color(0.75, 0.85, 1.1), transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
  const dripLines = new THREE.LineSegments(dripGeo, dripMat);
  dripLines.frustumCulled = false;
  st.add(dripLines);

  st.traverse((o) => (o.frustumCulled = false));

  // swap the blocking for the Blender models
  loadStationModels((G) => {
    for (const o of blk) o.removeFromParent();
    const put = (group, x, z, y = 0, ry = 0, parent = st) => {
      if (!group) return;
      const g = group.clone();
      g.position.set(x, y, z);
      g.rotation.y = ry;
      parent.add(g);
    };
    put(G.Canopy, cx, 0);
    put(G.Shop, shopX, 2);
    for (const ix of ISLANDS) {
      put(G.Island, ix, 0);
      for (const dz of PUMP_Z) put(G.Pump, ix, dz);
    }
    // small props (Kit models: colours in the vertex colours); their lights and faces stay above
    put(G.Pylon, 0, 0, 0, 0, pylon);
    put(G.Booth, 0, 0, 0, 0, booth);
    for (const [name, dz] of VENDS) put(G[name], front - 0.45, dz);
    put(G.Ice, front - 0.5, 10.0);
    for (const [tx, ty, tz, r] of TYRES) put(G.Tyre, tx, tz, ty, r);
  });

  // ------------------------------------------------------------------ update
  const col = new THREE.Color();
  st.userData.update = (c) => {
    const beat = c.beat;
    const t = c.t;
    let lastNote = -1e9;
    for (const b of G) {
      if (b > beat) break;
      lastNote = b;
    }
    const note = Math.exp(-(beat - lastNote) * 3);

    // panels
    let sum = 0;
    for (const p of panels) {
      let v = tubeOn(beat, p.on);
      if (p.broken && v > 0) {
        // the broken tube never settles: bursts of flicker every couple of seconds
        const w = Math.floor(t * 14);
        const burst = hash(Math.floor(t * 0.6), 77) < 0.55;
        v = burst && hash(w, 78) < 0.45 ? 0.08 : 0.85;
      }
      setGlowK(p.m, 1.1 * v);
      sum += v;
    }
    const lit = sum / panels.length;
    for (const L of canopyLights) L.intensity = 14 * (0.22 + 0.78 * lit);

    // contour: a light running round once, then steady with a guitar pulse
    const run = (beat - sched.contour) / 1.5;
    for (let i = 0; i < per.length; i++) {
      const head = run * per.length - i;
      let v = run < 0 ? 0 : head < 0 ? 0 : head < 3 ? 2.6 : 1;
      if (run > 1.2) v = 1;
      v *= 0.8 + 1.4 * note * (run > 1 ? 1 : 0);
      col.setScalar(v);
      contour.setColorAt(i * 2, col);
      contour.setColorAt(i * 2 + 1, col);
    }
    contour.instanceColor.needsUpdate = true;

    // OPEN sign + pylon prices
    const op = tubeOn(beat, sched.open);
    openMat.color.setScalar(2.2 * op * (hash(Math.floor(t * 9), 91) < 0.03 ? 0.2 : 1));
    pylonMat.color.setScalar(0.5 + 1.1 * tubeOn(beat, sched.open + 0.5));
    // truck marker lights
    setGlowK(amber, 2.2 * tubeOn(beat, sched.truck));

    // moths: little loops round each light
    let n = 0;
    for (let s = 0; s < mothSrc.length; s++) {
      const [mx, my, mz] = mothSrc[s];
      for (let k = 0; k < MOTHS; k++) {
        const id = s * 31 + k;
        const sp = 1.5 + hash(id, 41) * 2.5;
        const a = t * sp + hash(id, 42) * 6.28;
        const r = 0.25 + hash(id, 43) * 0.9 + 0.15 * Math.sin(t * 7 + id);
        mothPos[n++] = mx + Math.cos(a) * r;
        mothPos[n++] = my - 0.3 + Math.sin(a * 1.7 + id) * 0.35 - hash(id, 44) * 0.5;
        mothPos[n++] = mz + Math.sin(a) * r * 0.8;
      }
    }
    mothGeo.attributes.position.needsUpdate = true;

    // drips: free fall from the canopy edge (5.2 m), streak length grows with speed
    let q = 0;
    for (const d of drips) {
      const T = (t * d.rate + d.ph) % 1;
      const y = 5.2 - 0.5 * 9.8 * (T * 1.03) ** 2;
      const len = 0.08 + 0.35 * T;
      dripPos[q++] = d.x;
      dripPos[q++] = Math.max(0, y + len);
      dripPos[q++] = d.z;
      dripPos[q++] = d.x;
      dripPos[q++] = Math.max(0, y);
      dripPos[q++] = d.z;
    }
    dripGeo.attributes.position.needsUpdate = true;
    dripMat.opacity = 0.2 + 0.4 * (c.wet ?? 0.5);
  };
  return st;
}

function setGlowK(m, k) {
  m.color.copy(m.userData.baseColor).multiplyScalar(k);
}
