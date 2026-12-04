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
import { glowMat, groundBanded, loadParts, makeLampParts, makeTrafficVehicle, neon, partOf, radialTexture } from './Factories.js';
import { mountainGeometry, fadeIntoSky, PEAK_ORDER } from './Mountains.js';
import { ROAD_HALF, hash } from './road.js';
import { cssOf, isChannel, themedCanvas } from '../theme.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeStatic } from '../render/mergeStatic.js';
import { virtualLight } from './LightPool.js';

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

export function makeGasStation(mats, PARK_X, map, roadMat = null) {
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

  // forecourt: the road's own asphalt (as the exit apron below), a flat sheet from the road's outer edge
  // out to the shop. It was a concrete slab of its own colour, and we drove off a rectangle onto the
  // road; the asphalt is drawn in world coordinates, so grain, puddles and wet streaks run straight on
  // (its lane markings only exist near the road's centre)
  {
    const x0 = ROAD_HALF + 0.55; // just inside the road strip's outer edge (World._ground: ROAD_HALF + 0.6)
    const x1 = X + 25;
    const court = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, 46).rotateX(-Math.PI / 2), roadMat ?? concrete);
    court.position.set((x0 + x1) / 2, 0.003, 2);
    court.receiveShadow = true;
    st.add(court);
  }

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

  // ------------------------------------------------------------------ exit lane
  // The car leaves the forecourt along an S-curve (Player.js PULL_OUT): it needs an apron of asphalt to
  // drive on until it is on the road. A merge lane opens wide at the end of the forecourt and narrows
  // into the road edge; a kerb, paint, reflector posts, lamps and a sign dress it, bushes, pines and
  // boulders fill the land round it. Road distance s = -local z (the group rides at z = D).
  const EDGE = ROAD_HALF + 0.6; // outer edge of the road strip (World._ground)
  const EXIT = { s0: 19, s1: 72, mouth: 11, kerbEnd: 87 }; // taper start / end, mouth width; the parapet starts at the kerb end
  const outer = (s) => EDGE + EXIT.mouth * (1 - ss(EXIT.s0, EXIT.s1, s));
  const exit = new THREE.Group();
  exit.name = 'StationExit';
  st.add(exit);
  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  // triangles with flat normals, wound so that each faces `want`
  const surf = () => {
    const pos = [];
    const tri = (a, b, c, want) => {
      _a.subVectors(b, a);
      _b.subVectors(c, a);
      const flip = _a.cross(_b).dot(want) < 0;
      pos.push(...a.toArray(), ...(flip ? c : b).toArray(), ...(flip ? b : c).toArray());
    };
    const quad = (a, b, c, d, want) => (tri(a, b, c, want), tri(b, d, c, want));
    const geo = () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      return g;
    };
    return { quad, geo };
  };
  const UP = new THREE.Vector3(0, 1, 0);
  const V = (x, y, s) => new THREE.Vector3(x, y, -s);
  // a strip of width w (h > 0: a raised kerb with sides) along a polyline of [x, s] points
  const strip = (pts, w, y, h = 0) => {
    const S = surf();
    const n = (k) => {
      const [x0, s0] = pts[Math.max(k - 1, 0)];
      const [x1, s1] = pts[Math.min(k + 1, pts.length - 1)];
      const l = Math.hypot(x1 - x0, s1 - s0) || 1;
      return [(s1 - s0) / l, -(x1 - x0) / l]; // left/right normal in (x, s)
    };
    for (let k = 0; k < pts.length - 1; k++) {
      const [na, ma] = n(k);
      const [nb, mb] = n(k + 1);
      const [xa, sa] = pts[k];
      const [xb, sb] = pts[k + 1];
      const L0 = V(xa - na * w / 2, y + h, sa - ma * w / 2);
      const R0 = V(xa + na * w / 2, y + h, sa + ma * w / 2);
      const L1 = V(xb - nb * w / 2, y + h, sb - mb * w / 2);
      const R1 = V(xb + nb * w / 2, y + h, sb + mb * w / 2);
      S.quad(L0, R0, L1, R1, UP);
      if (h > 0) {
        const side = new THREE.Vector3(na, 0, -ma);
        const low = (p) => p.clone().setY(y);
        S.quad(R0, R1, low(R0), low(R1), side);
        S.quad(L0, L1, low(L0), low(L1), side.clone().negate());
      }
    }
    return S.geo();
  };

  // asphalt: the road's own material, so the wet streaks and the grain run on without a seam
  {
    const S = surf();
    for (let s = EXIT.s0 - 2; s < EXIT.s1; s += 1) {
      const t = Math.min(s + 1, EXIT.s1);
      S.quad(V(EDGE - 0.05, 0.004, s), V(outer(s), 0.004, s), V(EDGE - 0.05, 0.004, t), V(outer(t), 0.004, t), UP);
    }
    const apron = new THREE.Mesh(S.geo(), roadMat ?? std({ color: 0x27272f, roughness: 0.78 }));
    apron.receiveShadow = true;
    exit.add(apron);
  }
  // kerb: along the end of the forecourt, round the apron's outer edge and on along the road edge to
  // where the parapet begins
  const kerbMat = std({ color: 0xb8b0a4, roughness: 0.85 });
  const kerbPts = [[41, 21.15]];
  for (let s = 21.15; s <= EXIT.s1; s += 1) kerbPts.push([outer(s) + 0.15, s]);
  kerbPts.push([EDGE + 0.15, EXIT.kerbEnd]);
  exit.add(new THREE.Mesh(strip(kerbPts, 0.3, 0, 0.16), kerbMat));
  // paint: solid line inside the outer edge, merge dashes along the road edge, two turn arrows
  const paint = std({ color: 0xd2cdc2, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const linePts = [];
  for (let s = 22; s <= EXIT.s1 - 6; s += 1) linePts.push([outer(s) - 0.45, s]);
  exit.add(new THREE.Mesh(strip(linePts, 0.15, 0.012), paint));
  {
    const S = surf();
    for (let s = 22; s < EXIT.s1 - 4; s += 4) S.quad(V(EDGE - 0.15, 0.012, s), V(EDGE + 0.05, 0.012, s), V(EDGE - 0.15, 0.012, s + 2), V(EDGE + 0.05, 0.012, s + 2), UP);
    exit.add(new THREE.Mesh(S.geo(), paint));
  }
  const arrow = new THREE.Shape();
  // a straight arrow 4 m long pointing forward, the head bent towards the road
  arrow.moveTo(-0.15, 0);
  for (const [x, y] of [[0.15, 0], [0.15, 2.6], [0.55, 2.5], [0, 4], [-0.55, 2.5], [-0.15, 2.6]]) arrow.lineTo(x, y);
  const arrowGeo = new THREE.ShapeGeometry(arrow).rotateX(-Math.PI / 2);
  for (const [s, yaw] of [[25, 0.12], [39, 0.32]]) {
    const a = new THREE.Mesh(arrowGeo, paint);
    a.position.set(outer(s) - 4.2, 0.012, -s);
    a.rotation.y = yaw;
    exit.add(a);
  }

  // reflector posts on the kerb: a light runs out along them towards the road on every guitar note
  const posts = [];
  for (let s = 24; s <= EXIT.kerbEnd - 2; s += 5.5) if (Math.abs(s - 64) > 2.5) posts.push(s);
  const postMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.95, 0.12).translate(0, 0.475, 0), std({ color: 0xe8e4dc, roughness: 0.6 }), posts.length);
  const reflMat = glowMat('reflector', 1);
  const reflMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.16, 0.14).translate(0, 0.8, 0), reflMat, posts.length);
  posts.forEach((s, k) => {
    dm.position.set(outer(s) + 0.6, 0, -s);
    dm.scale.set(1, 1, 1);
    dm.rotation.set(0, 0, 0);
    dm.updateMatrix();
    postMesh.setMatrixAt(k, dm.matrix);
    reflMesh.setMatrixAt(k, dm.matrix);
    reflMesh.setColorAt(k, new THREE.Color(0));
  });
  exit.add(postMesh, reflMesh);

  // lamps on the outer side, the arm reaching over the apron, a pool of light under each; one real
  // light under the first so the car is lit as it passes. (The street lamp at the merge nose is the
  // road's own, World.lampPlace.)
  const lp = makeLampParts();
  const lampHead = glowMat(0xffe0b0, 1.6);
  const poolMat = groundBanded(glowMat(0xffd2a0, 0.12, { map: radialTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const poolGeo = new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2);
  const exitLamps = [];
  for (const s of [32, 49]) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(lp.pole, mats.pole), new THREE.Mesh(lp.arm, mats.pole), new THREE.Mesh(lp.head, lampHead));
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.position.set(-2.2, 0.03, 0);
    g.add(pool);
    g.position.set(outer(s) + 1.9, 0, -s);
    exit.add(g);
    exitLamps.push(g);
  }
  const exitLight = virtualLight(0xffd2a0, 9, 22); // (world/LightPool.js)
  exitLight.position.set(outer(32) - 0.3, 7.2, -32);
  exit.add(exitLight);
  loadParts('roadside.glb').then((parts) => {
    const pole = partOf(parts, 'Lamp_Pole');
    const lens = partOf(parts, 'Lamp_Head');
    if (!pole || !lens) return;
    const poleMat = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x5a5c6a, vertexColors: !!pole.geometry.attributes.color, metalness: 0.5, roughness: 0.45 }));
    const lensGeo = lens.geometry.clone();
    lensGeo.deleteAttribute('color');
    for (const g of exitLamps) {
      const [p, arm, head] = g.children;
      Object.assign(p, { geometry: pole.geometry, material: poleMat });
      arm.visible = false;
      head.geometry = lensGeo;
    }
  });

  // sign by the apron, turned half towards the road: wakes up just after OPEN
  const exitSignTex = signTexture([['THANK YOU', 120, 118, 'accent'], ['DRIVE SAFE', 300, 92, 'second', 700]], 1024, 420);
  const exitSignMat = bendMaterial(new THREE.MeshBasicMaterial({ map: exitSignTex, color: new THREE.Color(0, 0, 0) }));
  const exitSign = new THREE.Group();
  for (const dx of [-1.5, 1.5]) box(dark, 0.14, 2.6, 0.14, dx, 1.3, 0, exitSign);
  box(dark, 3.6, 1.6, 0.2, 0, 2.9, 0, exitSign);
  const exitFace = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.4), exitSignMat);
  exitFace.position.set(0, 2.9, 0.11);
  exitSign.add(exitFace);
  exitSign.position.set(outer(37) + 4.2, 0, -37);
  exitSign.rotation.y = -0.75;
  exit.add(exitSign);

  // bushes along the kerb, boulders at the nose and among the trees, pines filling the land behind
  const bushSpots = [];
  for (let s = 22.5; s < EXIT.kerbEnd + 4; s += 2.1) {
    const k = bushSpots.length;
    if (hash(k, 81) < 0.3) continue;
    if ([32, 49, 64].some((ls) => Math.abs(s - ls) < 2.5) || Math.abs(s - 37) < 3.5) continue; // lamps, sign
    bushSpots.push([outer(s) + 1.4 + hash(k, 82) * 2.6, s, 0.6 + hash(k, 83) * 0.7]);
  }
  const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1).scale(1, 0.7, 1).translate(0, 0.45, 0), std({ color: 0x1f3a34, roughness: 0.9 }), bushSpots.length);
  bushSpots.forEach(([x, s, sc], k) => {
    dm.position.set(x, 0, -s);
    dm.scale.set(sc * (0.9 + hash(k, 84) * 0.5), sc, sc * (0.9 + hash(k, 85) * 0.5));
    dm.rotation.set(0, hash(k, 86) * 6, 0);
    dm.updateMatrix();
    bushes.setMatrixAt(k, dm.matrix);
  });
  exit.add(bushes);
  const rockSpots = [[12.6, 79, 1.1], [14.2, 83, 0.7], [13.0, 86.5, 0.55], [26, 46, 1.4], [33, 30, 1.0], [31, 70, 1.8], [44, 58, 1.3], [24, 96, 1.2], [38, 112, 1.6]];
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.6).translate(0, 0.3, 0), std({ color: 0x5a5560, roughness: 0.95 }), rockSpots.length);
  rockSpots.forEach(([x, s, sc], k) => {
    dm.position.set(x, -0.1 * sc, -s);
    dm.scale.set(sc * 1.3, sc * 0.8, sc);
    dm.rotation.set(0, hash(k, 87) * 6, 0);
    dm.updateMatrix();
    rocks.setMatrixAt(k, dm.matrix);
  });
  exit.add(rocks);
  loadParts('firstpart.glb').then((parts) => {
    const rock = partOf(parts, 'Rock_Stone'); // a unit boulder (LocationProps rocks)
    if (rock) Object.assign(rocks, { geometry: rock.geometry, material: std({ color: 0x5a5560, roughness: 0.95, vertexColors: !!rock.geometry.attributes.color }) });
  });
  const exitPines = [];
  for (let i = 0; i < 260 && exitPines.length < 60; i++) {
    const s = 24 + hash(i, 91) * 150;
    const near = outer(Math.min(s, EXIT.s1)) + 6;
    const x = near + hash(i, 92) ** 1.4 * 60;
    if (Math.hypot(x - (outer(37) + 4.2), s - 37) < 6) continue; // the sign
    if (s < 30 && x < 44) continue; // keep the forecourt corner open
    exitPines.push([x, -s, 0.75 + hash(i, 93) * 0.9]);
  }
  // flat and small pieces only take shadows (World skips meshes marked noShadow)
  for (const o of [...exit.children.filter((c) => c.isMesh), bushes, rocks]) Object.assign(o.userData, { noShadow: true }), (o.receiveShadow = true);

  // ------------------------------------------------------------------ backdrop: pines + peaks
  const pineMat = std({ color: 0x14202a, roughness: 0.95, flatShading: true });
  const pines = [...exitPines];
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
  const peakMat = fadeIntoSky(std({ color: 0x3a4466, roughness: 0.95, flatShading: true, vertexColors: true }));
  for (const [x, z, h, w, k] of [[-60, 150, 90, 150, 0], [40, 190, 130, 190, 1], [140, 140, 80, 140, 2], [-150, 210, 120, 170, 1], [90, 260, 150, 220, 0]]) {
    const m = new THREE.Mesh(mountainGeometry(k), peakMat);
    m.position.set(x, -4, z);
    m.scale.set(w, h, w * 0.8);
    m.rotation.y = k * 1.3;
    m.renderOrder = PEAK_ORDER;
    st.add(m);
  }

  // ------------------------------------------------------------------ puddles
  const puddleMat = std({ color: 0x07080e, roughness: 0.05, metalness: 0.85 });
  for (const [x, z, sx, sz, r] of [[X + 4.4, 5.5, 1.6, 0.9, 0.3], [X + 0.6, -6.5, 1.2, 0.7, -0.5], [X + 8.8, 2.5, 1.9, 1.0, 1.1], [X + 3.8, -9.8, 2.2, 1.1, 0.2], [X - 2.2, 4.5, 1.3, 0.8, 0.8], [X + 10.5, 11.5, 2.4, 1.2, -0.3]]) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), puddleMat);
    p.position.set(x, 0.03, z);
    p.scale.set(sx, 1, sz);
    p.rotation.y = r;
    p.receiveShadow = true;
    st.add(p);
  }

  // ------------------------------------------------------------------ lights
  // Virtual lights (world/LightPool.js: the game has 2 real point lights in all): one under the middle
  // of the canopy (it was two, 8 m apart: same light on the forecourt, a bit brighter and wider) and
  // the exit lamp. The shop's own light is gone: its windows glow on their own.
  const canopyLight = virtualLight(0xe8f0ff, 22, 24);
  canopyLight.position.set(cx, 4.9, 0);
  st.add(canopyLight);
  st.userData.lights = [canopyLight, exitLight];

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
    // nothing here moves: one mesh per material (~140 meshes -> a few dozen draw calls). Left alone:
    // the cars (their GLB arrives on its own) and the exit lamps (roadside.glb swaps their parts)
    mergeStatic(st, [sedan, van, truck, ...exitLamps]);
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
    canopyLight.intensity = 22 * (0.22 + 0.78 * lit);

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

    // exit: the sign, and a light running out along the reflector posts on every guitar note
    exitSignMat.color.setScalar(1.6 * tubeOn(beat, sched.open + 1));
    const reflOn = tubeOn(beat, sched.contour);
    for (let k = 0; k < posts.length; k++) {
      const at = beat - k * 0.07;
      let last = -1e9;
      for (const b of G) {
        if (b > at) break;
        last = b;
      }
      col.setScalar(reflOn * (0.7 + 2.6 * Math.exp(-(at - last) * 5)));
      reflMesh.setColorAt(k, col);
    }
    reflMesh.instanceColor.needsUpdate = true;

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
