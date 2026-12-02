// Life around the bridge in the break:
//   yacht      : a party yacht cruising close by on our left; its string lights dance on the hats
//   lighthouse : a lighthouse on a rock island off the bridge on the left, which we drive past; its
//                beam sweeps one full turn per bar, over the bridge
//   train      : a night train on a viaduct parallel to the bridge that overtakes us; windows flash
//                on the off-beat hats
// All positions are functions of song position (seek-safe). The yacht, the train and its viaduct are
// also used elsewhere (world/Vignettes.js): makeYacht(), makeTrain(), makeViaduct().

import * as THREE from 'three';
import { bendMaterial } from '../render/bend.js';
import { glowMat, loadParts, makeSearchlightMaterial, partOf, partsGroup } from './Factories.js';
import { PropRow } from './road.js';

const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));
const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

const TRAIN_X = 46;
const TRAIN_CARS = 7;
const CAR_L = 22;
const VIA_Y = 8; // viaduct deck above the water: our bridge climbs past it (and the train) up the hump

// a party yacht, bow to -z; lights: [{ m, k }] to animate (see danceLights). The hull is blocking until
// the Blender yacht loads (tools/blender/build_sealife.py -> sealife.glb: Yacht_*, its windows lit in
// the theme's window colour); the string-light bulbs and the glow under it stay here.
export function makeYacht() {
  const yacht = new THREE.Group();
  const body = new THREE.Group();
  yacht.add(body);
  const hullMat = std({ color: 0xe8e6ee, roughness: 0.35, metalness: 0.2 });
  const darkMat = std({ color: 0x15161e, roughness: 0.2, metalness: 0.6 });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(7, 2.2, 28), hullMat);
  hull.position.y = 0.4;
  const bow = new THREE.Mesh(new THREE.ConeGeometry(3.5, 9, 4, 1).rotateX(-Math.PI / 2).rotateZ(Math.PI / 4).scale(1, 0.45, 1), hullMat);
  bow.position.set(0, 0.6, -18.5);
  const deck1 = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.2, 16), hullMat);
  deck1.position.set(0, 2.6, 2);
  const glass1 = new THREE.Mesh(new THREE.BoxGeometry(5.7, 1.0, 14), darkMat);
  glass1.position.set(0, 2.7, 2);
  const deck2 = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.8, 9), hullMat);
  deck2.position.set(0, 4.6, 3);
  const glass2 = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.8, 7.6), darkMat);
  glass2.position.set(0, 4.7, 3);
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.25, 7, 0.25), darkMat);
  mast.position.set(0, 9, 1);
  body.add(hull, bow, deck1, glass1, deck2, glass2, mast);
  loadParts('sealife.glb').then((parts) => {
    const model = partsGroup(parts, 'Yacht', (k) => (k === 'GlowWin' ? glowMat('window', 1.3) : null), { shadows: false });
    if (!model) return;
    body.clear();
    body.add(model);
  });
  // underwater glow + string lights from bow to mast to stern
  const under = new THREE.Mesh(new THREE.PlaneGeometry(14, 40).rotateX(-Math.PI / 2), glowMat('second', 0.5, { transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
  under.position.y = -0.6;
  yacht.add(under);
  const lights = [];
  const bulb = new THREE.SphereGeometry(0.22, 6, 4);
  const cols = ['accent', 0xffcf5a, 'second', 'third'];
  const pts = [];
  for (let k = 0; k <= 12; k++) pts.push(new THREE.Vector3(0, 1.6 + (k / 12) * 10.8, -20 + (k / 12) * 21));
  for (let k = 1; k <= 10; k++) pts.push(new THREE.Vector3(0, 12.4 - (k / 10) * 10.8, 1 + (k / 10) * 13));
  pts.forEach((p, k) => {
    const m = glowMat(cols[k % cols.length], 2);
    const o = new THREE.Mesh(bulb, m);
    o.position.copy(p);
    yacht.add(o);
    lights.push({ m, k });
  });
  yacht.traverse((o) => {
    o.frustumCulled = false;
    if (o.isMesh) o.castShadow = false;
  });
  return { group: yacht, lights };
}

// yacht string lights: a chase stepping on every beat + a flash on the off-beat hats
export function danceLights(lights, beat, hat) {
  for (const { m, k } of lights) {
    const on = (k + Math.floor(beat)) % 3 === 0 ? 1 : 0.35;
    m.color.copy(m.userData.baseColor).multiplyScalar(1.2 * on + hat * 3);
  }
}

// a night train (nose to -z, first car centred at z = 0); winMat flashes the windows
export function makeTrain(cars = TRAIN_CARS) {
  const train = new THREE.Group();
  const bodyMat = std({ color: 0xd9dbe6, roughness: 0.35, metalness: 0.5 });
  const stripe = glowMat('accent', 1.6);
  const winMat = glowMat(0xffe2b8, 1);
  for (let c = 0; c < cars; c++) {
    const z = c * (CAR_L + 1);
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.8, CAR_L), bodyMat);
    body.position.set(0, 2.75, z);
    const win = new THREE.Mesh(new THREE.BoxGeometry(3.16, 1.0, CAR_L - 2), winMat);
    win.position.set(0, 3.1, z);
    const band = new THREE.Mesh(new THREE.BoxGeometry(3.18, 0.15, CAR_L), stripe);
    band.position.set(0, 1.6, z);
    train.add(body, win, band);
  }
  // a sloped nose on the lead car with a headlight
  const nose = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.0, 4).translate(0, 0, -2), bodyMat);
  nose.position.set(0, 2.35, -CAR_L / 2);
  nose.rotation.x = -0.35;
  const headMat = glowMat(0xffffff, 4);
  const head = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.3, 0.2), headMat);
  head.position.set(0, 1.8, -CAR_L / 2 - 3.6);
  train.add(nose, head);
  train.traverse((o) => {
    o.frustumCulled = false;
    if (o.isMesh) o.castShadow = false;
  });
  // the Blender train (firstpart.glb: TrainLoco_*, TrainCar_*): loco first, then the cars; it sits
  // 0.3 m up, wheels on the rails of the viaduct deck (deck top = the group's origin)
  loadParts('firstpart.glb').then((parts) => {
    const glow = (k) => ({ GlowWin: winMat, GlowStripe: stripe, GlowHead: headMat })[k] ?? null;
    const loco = partsGroup(parts, 'TrainLoco', glow, { shadows: false });
    const car = partsGroup(parts, 'TrainCar', glow, { shadows: false });
    if (!loco || !car) return;
    train.clear();
    for (let c = 0; c < cars; c++) {
      const o = c === 0 ? loco : car.clone();
      o.position.set(0, 0.3, c * (CAR_L + 1));
      train.add(o);
    }
  });
  return { group: train, winMat };
}
export const TRAIN = { CAR_L, CARS: TRAIN_CARS };

// viaduct piers + deck along the road at x, deck top at y, over road distances [s0, s1]
// The Blender section (firstpart.glb: Viaduct_*, ViaductPier_Concrete, deck top at y = 0, road side
// -x; both viaducts are right of the road) replaces the blocking once loaded: parts = pier shaft
// (scaled to pierH, under the pier cap), deck concrete / dark / metal / wood, the edge light strip.
const PIER_TOP = -2.8;
export function makeViaduct(x, y, s0, s1, pierH = 20) {
  const viaMat = std({ color: 0x5c5e6c, roughness: 0.8 });
  const empty = () => new THREE.BufferGeometry();
  const row = new PropRow({
    parts: [
      new THREE.BoxGeometry(2.4, pierH, 2.4).translate(0, PIER_TOP - pierH / 2, 0),
      new THREE.BoxGeometry(6.5, 0.9, 24.2).translate(0, -0.45, 0),
      empty(),
      empty(),
      empty(),
      new THREE.BoxGeometry(0.15, 0.6, 24.2).translate(-3.1 * Math.sign(x), 0.3, 0),
    ],
    materials: [viaMat, viaMat, viaMat, viaMat, viaMat, glowMat('cable', 0.8)],
    max: 30,
    spacing: 24,
    place: (i, v, o) => {
      const s = i * 24;
      if (s < s0 || s > s1) return false;
      o.position.set(x, y, 0);
      return true;
    },
  });
  loadParts('firstpart.glb').then((parts) => {
    const pier = partOf(parts, 'ViaductPier_Concrete');
    if (!pier) return;
    const set = (k, p, geo = p.geometry) => {
      row.meshes[k].geometry = geo;
      row.meshes[k].material = p.material;
    };
    set(0, pier, pier.geometry.clone().scale(1, pierH, 1).translate(0, PIER_TOP, 0));
    ['Concrete', 'Dark', 'Metal', 'Wood'].forEach((m, k) => {
      const p = partOf(parts, `Viaduct_${m}`);
      if (p) set(1 + k, p);
    });
    const edge = partOf(parts, 'Viaduct_GlowEdge');
    if (edge) {
      const g = edge.geometry.clone();
      g.deleteAttribute('color');
      row.meshes[5].geometry = g;
    }
  });
  return row;
}

export class BridgeLife {
  constructor(scene, map, biomes) {
    this.map = map;
    const b = biomes.byId('bridge');
    this.s0 = b.s0;
    this.s1 = b.s1;
    this.B = b.beat; // break start beat
    this.root = new THREE.Group();
    scene.add(this.root);

    // ---------------------------------------------------------------- yacht
    const { group: yacht, lights: yachtLights } = makeYacht();
    this.yachtLights = yachtLights;
    yacht.rotation.y = 0.12;
    this.yacht = yacht;
    this.root.add(yacht);

    // ---------------------------------------------------------------- lighthouse
    const lh = new THREE.Group();
    const lhBody = new THREE.Group(); // blocking until the Blender lighthouse (sealife.glb) loads
    // a tall crag (31 m): the tower stands clear of the bridge's 30 m hump
    const rock = new THREE.Mesh(new THREE.ConeGeometry(24, 31, 7).translate(0, 12.5, 0), std({ color: 0x2c2f40, roughness: 0.95, flatShading: true }));
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.8, 30, 12).translate(0, 43, 0), std({ color: 0xece8e4, roughness: 0.6 }));
    const band1 = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.5, 4, 12).translate(0, 37, 0), std({ color: 0xc8283c, roughness: 0.5 }));
    const band2 = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 3.05, 4, 12).translate(0, 49, 0), std({ color: 0xc8283c, roughness: 0.5 }));
    this.lamp = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 3, 10).translate(0, 59.5, 0), glowMat(0xfff1c9, 3));
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.8, 3, 10).translate(0, 62.5, 0), std({ color: 0x1a1b22 }));
    lhBody.add(rock, tower, band1, band2, cap);
    lh.add(lhBody, this.lamp);
    loadParts('sealife.glb').then((parts) => {
      const model = partsGroup(parts, 'Lighthouse', (k) => (k === 'GlowWin' ? glowMat('window', 1.3) : null), { shadows: false });
      if (!model) return;
      lhBody.clear();
      lhBody.add(model);
    });
    // the beam: a long cone from the lamp, rotating about the tower axis (+ a short back beam)
    this.beamPivot = new THREE.Group();
    this.beamPivot.position.y = 59.5;
    this.beamMat = makeSearchlightMaterial();
    this.beamMat.uniforms.uColor.value.set(0xfff1c9);
    const beamGeo = new THREE.CylinderGeometry(26, 1.6, 520, 20, 1, true).translate(0, 260, 0).rotateZ(-Math.PI / 2 + 0.03);
    const beam = new THREE.Mesh(beamGeo, this.beamMat);
    const beam2 = beam.clone();
    beam2.rotation.y = Math.PI;
    this.beamPivot.add(beam, beam2);
    lh.add(this.beamPivot);
    this.lighthouse = lh;
    // road distance we pass it at: halfway, up on the hump, where we look out over the sea
    this.lhS = this.s0 + (this.s1 - this.s0) * 0.5;
    this.root.add(lh);

    // ---------------------------------------------------------------- train viaduct + train
    this.piers = makeViaduct(TRAIN_X, VIA_Y, this.s0 - 40, this.s1 + 40);
    for (const m of this.piers.meshes) this.root.add(m);

    const { group: train, winMat } = makeTrain();
    this.winMat = winMat;
    train.position.set(TRAIN_X, VIA_Y, 0);
    this.train = train;
    this.root.add(train);

    this.root.traverse((o) => {
      o.frustumCulled = false;
      if (o.isMesh) o.castShadow = false;
    });
  }

  update(t, D, beat, fx, dummy) {
    const vis = D > this.s0 - 600 && D < this.s1 + 300;
    this.root.visible = vis;
    if (!vis) return;
    this.piers.update(D, dummy);

    // yacht: close by on the left (the pylons stand at ~16 m) at the start of the bridge, before the
    // hump lifts us 30 m over the water; cruising almost our speed, so it stays in view a while
    const ys = this.s0 + 80 + (t - this.map.timeAtBeat(this.B)) * 26;
    this.yacht.position.set(-30, -1.4 + Math.sin(t * 1.3) * 0.15, D - ys);
    this.yacht.rotation.z = Math.sin(t * 0.9) * 0.02;
    danceLights(this.yachtLights, beat, fx.hat);

    // lighthouse: on its crag 65 m left of the bridge (the island ends ~35 m out, clear of the pylons;
    // the viaduct and the city are on the right), one turn per bar: the beam sweeps right over us
    this.lighthouse.position.set(-65, -6, D - this.lhS);
    this.beamPivot.rotation.y = -(beat / 4) * Math.PI * 2;
    this.beamMat.uniforms.uI.value = 0.55 + fx.pulse * 0.25;

    // train: comes up from behind and overtakes us (beats B+16 .. B+40), front relative to us
    const k = ss(this.B + 16, this.B + 40, beat);
    const front = THREE.MathUtils.lerp(220, -420, k); // world z of the nose (+ behind us)
    this.train.visible = beat > this.B + 14 && beat < this.B + 42;
    this.train.position.z = front + CAR_L / 2;
    this.winMat.color.copy(this.winMat.userData.baseColor).multiplyScalar(0.9 + fx.hat * 2.5);
  }
}
