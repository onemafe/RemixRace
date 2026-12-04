// Little scripted scenes around the road, built from parts we already have where possible:
//   cliff train : the night train from the bridge (BridgeLife makeTrain / makeViaduct) on a tall
//                 viaduct across the valley, overtaking us up the serpentine
//   paraglider  : over the valley on the serpentine, and again over the sea along the coast; LED
//                 leading edge, lazy S-turns, coming down as we close in: we pass close beside it,
//                 just off the road and not much higher than a lamp post. A soft pink glow round the
//                 canopy (it was hard to make out against the night) breathes with the kick, a white
//                 strobe at the pilot's harness flashes on the open hats
//   dolphins    : a pod keeping pace with us, jumping in turn on the beats (coast, then under the
//                 bridge), with splashes on take-off and landing. Where the bridge starts (deck still
//                 low over the water on both sides) they leap right across the road ahead of us, one
//                 per beat from alternate sides, as the break comes in
//   coast yacht : the bridge's party yacht (makeYacht) cruising along the coast, out beyond the pod;
//                 as we come up on it a few dolphins leap right over it from the open sea, one after
//                 another, and join the pod
//   stunt plane : the dawn banner plane (SkyLife makePropPlane) as a stunt plane on drop 2: right as
//                 the drop hits it bursts into the frame from behind and above us (a little from the
//                 left), slows to a little faster than us, does a barrel roll trailing pink smoke and
//                 climbs away over the city
// Everything is a function of song position (seek-safe), hidden outside its window, no shadows.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bendMaterial } from '../render/bend.js';
import { glowMat, loadParts, partOf, partsGroup, radialTexture, setGlow } from './Factories.js';
import { makeYacht, danceLights, makeTrain, makeViaduct, TRAIN } from './BridgeLife.js';
import { makePropPlane } from './SkyLife.js';
import { ch } from '../theme.js';

const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));

// ---------------------------------------------------------------- timing (song beats)
const CLIFF_TRAIN = [78, 106]; // overtakes us over these beats
const TRAIN_X = 30; // viaduct across the valley, right of the road (was 54 m: too far to read)
const TRAIN_Y = 0;
// x, y: where it is as we pass it, sway: how far (m) its S-turns swing it sideways (the valley on the right, the sea on the left; the sea stacks
// stand from 60 m out)
const GLIDERS = [
  { pass: 98, x: 0, y: 10, side: 1, sway: 1.2 }, // over the serpentine: straight over our heads
  { pass: 168, x: -17, y: 14, side: -1, sway: 5 }, // over the sea along the coast
];
const GLIDE_V = 10; // m/s its own speed along the road
const GLIDE_SINK = 0.6; // m/s it comes down: ~10 m higher where we first see it
// x: the nearest one's distance from the road, ahead: how far ahead of us the pod swims, spread:
// metres between them across / along, h: jump height
const PODS = [
  // coast, sea on the left: right off the beach (water from 32 m), close ahead, so they read past the
  // palms and the sea wall
  { b0: 134, b1: 191, x: 33, side: -1, ahead: 44, spread: [3.5, 7], h: 7 },
  // under the bridge, right side (before the pink car comes)
  { b0: 199, b1: 211, x: 34, side: 1, ahead: 72, spread: [5, 9], h: 5.5 },
];
const POD_SCALE = 1.8; // bigger than life, so they read at night from the road
// leaps across the road at the start of the bridge: launch beats (alternating sides), each crossing a
// spot CROSS metres ahead of where we are at the launch (fixed on the road: we close in as it flies)
const LEAPS = { beats: [191, 192, 193, 194, 195, 196, 197], dur: 2.2, cross: 110, X: 28, H: 10, scale: 1.8 };
const YACHT_PASS = 176; // beat we pass the coast yacht
const YACHT_X = -50; // its course: beyond the pod (33-45 m out), so they never swim through its hull
// dolphins leaping over the coast yacht, crosswise from the sea side to the shore side: launch beats,
// where along its hull they cross it (its local z; the mast stands at +1), the arc's ends either side
// of its course and its height (the upper deck is 5.5 m, the mast 12.5 m)
const OVER = { beats: [171.5, 172.25, 173, 173.75], at: [-11, 9, -5, 13], dur: 1.6, from: -14, to: 12, H: 10, scale: 1.8 };
// stunt plane on drop 2 (beat 256): it starts just behind the camera (out of sight, also of the
// build-up's dolly zoom, which ends on the drop) at 40 m/s more than us, comes over into the frame
// half a beat after the downbeat and slows to 12 m/s more, rolls over `roll`, then climbs away
const PLANE = { b0: 255.5, roll: [258, 261], smoke: 256.8, b1: 271 };

function vcol(g, color) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}

function additive(color = 0xffffff) {
  return bendMaterial(new THREE.MeshBasicMaterial({ color, map: radialTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
}

function noShadow(root) {
  root.traverse((o) => {
    o.frustumCulled = false;
    if (o.isMesh) o.castShadow = o.receiveShadow = false;
  });
}

// ---------------------------------------------------------------- paraglider model (canopy over +y)
function makeGlider() {
  const g = new THREE.Group();
  const cells = [];
  const glow = [];
  const lines = [];
  const N = 9;
  const R = 5.2;
  const cols = [0xff4fa3, 0xf4f0f6, 0xffb347]; // canopy paint (fixed)
  for (let i = 0; i < N; i++) {
    const a = THREE.MathUtils.lerp(-1.05, 1.05, (i + 0.5) / N); // around the arc, 0 = top
    const cell = new THREE.BoxGeometry(1.22, 0.28, 2.6).rotateZ(-a).translate(Math.sin(a) * R, Math.cos(a) * R, 0);
    cells.push(vcol(cell, cols[i % 3]));
    // LED strip along the leading edge (front = -z)
    glow.push(vcol(new THREE.BoxGeometry(1.1, 0.1, 0.12).rotateZ(-a).translate(Math.sin(a) * (R - 0.05), Math.cos(a) * (R - 0.05), -1.32), 0xff7ac0));
    if (i % 2 === 0) {
      // lines from under the cell down to the pilot
      const top = new THREE.Vector3(Math.sin(a) * (R - 0.2), Math.cos(a) * (R - 0.2), 0);
      const bot = new THREE.Vector3(0, -1.2, 0);
      const len = top.distanceTo(bot);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(top, bot).normalize());
      const l2 = new THREE.BoxGeometry(0.03, len, 0.03).applyQuaternion(q).translate((top.x + bot.x) / 2, (top.y + bot.y) / 2, 0);
      lines.push(vcol(l2, 0x2a2a33));
    }
  }
  const pilot = vcol(new THREE.BoxGeometry(0.55, 1.0, 0.6).translate(0, -1.8, 0.1), 0x1c1d26);
  const canopyMat = std({ color: 0xffffff, roughness: 0.6, vertexColors: true, side: THREE.DoubleSide, emissive: 0x220a18 });
  const body = new THREE.Group(); // blocking until the Blender paraglider (skylife.glb) loads
  body.add(new THREE.Mesh(mergeGeometries(cells), canopyMat));
  body.add(new THREE.Mesh(mergeGeometries([...lines, pilot]), std({ color: 0xffffff, roughness: 0.8, vertexColors: true })));
  const gm = glowMat('accent', 1); // the LED strip: the theme's accent, pulsing
  body.add(new THREE.Mesh(mergeGeometries(glow), gm));
  g.add(body);
  loadParts('skylife.glb').then((parts) => {
    const model = partsGroup(parts, 'Glider', (k) => (k === 'GlowLed' ? gm : null), { shadows: false });
    if (!model) return;
    body.clear();
    body.add(model);
  });
  noShadow(g);
  return { group: g, glow: gm };
}

// ---------------------------------------------------------------- dolphin model (nose to -z)
function dolphinGeometry() {
  const body = vcol(new THREE.SphereGeometry(0.55, 12, 8).scale(1, 0.85, 3.4), 0x4c5f78);
  const snout = vcol(new THREE.ConeGeometry(0.22, 0.9, 8).rotateX(-Math.PI / 2).translate(0, -0.08, -2.15), 0x4c5f78);
  const fin = vcol(new THREE.BoxGeometry(0.08, 0.6, 0.7).rotateX(0.5).translate(0, 0.62, 0.1), 0x3a4a60);
  const fluke = vcol(new THREE.BoxGeometry(1.3, 0.06, 0.45).translate(0, 0, 2.0), 0x3a4a60);
  const belly = vcol(new THREE.SphereGeometry(0.42, 10, 6).scale(1, 0.6, 3.0).translate(0, -0.22, -0.1), 0xa9b8c8);
  return mergeGeometries([body, snout, fin, fluke, belly]);
}

export class Vignettes {
  constructor(scene, map, biomes) {
    this.map = map;
    this.biomes = biomes;
    this.sAt = (b) => map.distanceAt(map.timeAtBeat(b));
    this.root = new THREE.Group();
    scene.add(this.root);
    this._m = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._e = new THREE.Euler();
    this._c = new THREE.Color();

    // ---- cliff train on a tall viaduct across the valley (right)
    const cliff = biomes.byId('cliff');
    // close enough to read the cars (30 m out, deck level with the road so it clears the parapet)
    this.viaduct = makeViaduct(TRAIN_X, TRAIN_Y, cliff.s0 - 60, cliff.s1 + 60, 80);
    for (const m of this.viaduct.meshes) this.root.add(m);
    this.cliffRange = [cliff.s0 - 600, cliff.s1 + 300];
    const tr = makeTrain();
    this.train = tr.group;
    this.trainWin = tr.winMat;
    this.train.position.set(TRAIN_X, TRAIN_Y, 0);
    this.root.add(this.train);

    // ---- paragliders (one model, two appearances)
    const gl = makeGlider();
    this.glider = gl.group;
    this.gliderGlow = gl.glow;
    this.root.add(this.glider);
    this.gliders = GLIDERS.map((o) => ({ ...o, sPass: this.sAt(o.pass), tPass: map.timeAtBeat(o.pass) }));
    // its glow and strobe: camera-facing planes (bent like the glider, so they stay on it far off)
    this.gliderHalo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), additive());
    this.gliderHalo.scale.setScalar(17);
    this.gliderStrobe = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), additive());
    this.gliderStrobe.scale.setScalar(2.6);
    this.root.add(this.gliderHalo, this.gliderStrobe);

    // ---- dolphins
    const dMat = std({ color: 0xffffff, roughness: 0.3, metalness: 0.15, vertexColors: true, emissive: 0x1d4c66 });
    this.dolphins = new THREE.InstancedMesh(dolphinGeometry(), dMat, 8);
    // the Blender dolphin (sealife.glb: Dolphin_Paint, nose -z like the blocking)
    loadParts('sealife.glb').then((parts) => {
      const p = partOf(parts, 'Dolphin_Paint');
      if (p) Object.assign(this.dolphins, { geometry: p.geometry, material: p.material });
    });
    this.splash = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), additive(0x9feaff), 16);
    this.leapS = LEAPS.beats.map((b) => this.sAt(b) + LEAPS.cross); // road distance of each crossing
    this.splash.setColorAt(0, new THREE.Color());
    for (const m of [this.dolphins, this.splash]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      this.root.add(m);
    }

    // ---- coast yacht
    const y = makeYacht();
    this.yacht = y.group;
    this.yachtLights = y.lights;
    this.root.add(this.yacht);
    this.yachtS = this.sAt(YACHT_PASS) + 40;
    this.yachtT = map.timeAtBeat(YACHT_PASS);
    this.coast = biomes.byId('coast');
    this.coastEnd = biomes.byId('seacliffs').s1; // the coast runs on under the sea cliff

    // ---- stunt plane with nav lights and a smoke trail
    const pl = makePropPlane();
    this.plane = new THREE.Group();
    this.plane.add(pl.group);
    this.prop = pl.prop;
    const nav = (c, x) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), additive(c));
      m.position.set(x, 0.78, 1.15); // on the wing tips
      return m;
    };
    this.navL = nav(new THREE.Color(3, 0.3, 0.3), 5.5); // nose +z: +x is the plane's left
    this.navR = nav(new THREE.Color(0.3, 3, 0.6), -5.5);
    this.strobe = nav(new THREE.Color(3, 3, 3), 0);
    this.strobe.position.set(0, 1.62, -3.5); // top of the fin
    this.plane.add(this.navL, this.navR, this.strobe);
    this.root.add(this.plane);
    this.SMOKE = 46;
    this.smoke = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), additive(0xffffff), this.SMOKE);
    this.smoke.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.smoke.setColorAt(0, new THREE.Color());
    this.smoke.count = 0;
    this.root.add(this.smoke);
    this._pink = new THREE.Color(1.0, 0.42, 0.72);

    noShadow(this.root);
  }

  update(c, D, camera, dummy) {
    const { t, beat } = c;

    // ---------------------------------------------------------------- cliff train
    const inCliff = D > this.cliffRange[0] && D < this.cliffRange[1];
    for (const m of this.viaduct.meshes) m.visible = inCliff;
    if (inCliff) this.viaduct.update(D, dummy);
    this.train.visible = beat > CLIFF_TRAIN[0] - 2 && beat < CLIFF_TRAIN[1] + 2;
    if (this.train.visible) {
      const k = ss(CLIFF_TRAIN[0], CLIFF_TRAIN[1], beat);
      this.train.position.z = THREE.MathUtils.lerp(240, -460, k) + TRAIN.CAR_L / 2;
      this.trainWin.color.copy(this.trainWin.userData.baseColor).multiplyScalar(0.9 + c.hat * 2.5);
    }

    // ---------------------------------------------------------------- paraglider
    let gv = false;
    for (const o of this.gliders) {
      const s = o.sPass + 20 + GLIDE_V * (t - o.tPass); // its road distance (we pass it at o.pass)
      const rel = s - D;
      if (rel < -80 || rel > 520) continue;
      gv = true;
      const turn = Math.sin(t * 0.25 + o.pass);
      const sink = GLIDE_SINK * Math.max(0, o.tPass - t); // (level once we're past)
      this.glider.position.set(o.x + o.sway * turn, o.y + sink + 1.2 * Math.sin(t * 0.4), -rel);
      this.glider.rotation.set(0.05, 0.25 * Math.cos(t * 0.25 + o.pass), -0.35 * Math.cos(t * 0.25 + o.pass), 'YXZ');
      setGlow(this.gliderGlow, 1.2 + 2.5 * c.pulse);
      // the glow sits round the middle of the canopy, the strobe at the harness
      this.glider.updateMatrixWorld();
      this.gliderHalo.position.set(0, 3.6, 0).applyMatrix4(this.glider.matrixWorld);
      this.gliderStrobe.position.set(0, -1.6, 0.4).applyMatrix4(this.glider.matrixWorld);
      this.gliderHalo.quaternion.copy(camera.quaternion);
      this.gliderStrobe.quaternion.copy(camera.quaternion);
      this.gliderHalo.material.color.copy(ch.accent).multiplyScalar(0.22 + 0.4 * c.pulse);
      this.gliderStrobe.material.color.setScalar(0.15 + 2.6 * (c.hat ?? 0));
    }
    this.glider.visible = this.gliderHalo.visible = this.gliderStrobe.visible = gv;

    // (where the coast yacht is: the dolphins leap over it)
    const ys = this.yachtS + 30 * (t - this.yachtT); // cruising our way: it stays in view for a while
    const yrel = ys - D;

    // ---------------------------------------------------------------- dolphins
    let nd = 0;
    let ns = 0;
    for (const pod of PODS) {
      if (beat < pod.b0 || beat > pod.b1) continue;
      const fade = ss(pod.b0, pod.b0 + 2, beat) * (1 - ss(pod.b1 - 2, pod.b1, beat));
      if (fade <= 0) continue;
      const ahead = pod.ahead + 0.14 * pod.ahead * Math.sin(t * 0.13);
      for (let k = 0; k < 4; k++) {
        // each one jumps every 2 beats, in turn half a beat apart: in the air for one beat
        const ph = (((beat - pod.b0 + k * 0.5) % 2) + 2) % 2;
        const x = pod.side * (pod.x + pod.spread[0] * k + 1.5 * Math.sin(t * 0.3 + k));
        const z = -(ahead + pod.spread[1] * k);
        if (ph < 1 && nd < 8) {
          const f = ph;
          const y = -1.4 + pod.h * Math.sin(Math.PI * f) * fade;
          this._e.set((0.5 - f) * 1.7, 0, 0.15 * Math.sin(k + beat));
          this._q.setFromEuler(this._e);
          this._m.compose(this._p.set(x, y, z - 8 * f), this._q, this._s.setScalar(fade * POD_SCALE));
          this.dolphins.setMatrixAt(nd++, this._m);
        }
        // splashes where it left the water and where it dives back in
        for (const [a, dz] of [[ph, 0], [ph - 1, -8]]) {
          if (a < 0 || a > 0.45 || ns >= 16) continue;
          const k2 = a / 0.45;
          this._q.identity();
          this._m.compose(this._p.set(x, -1.0, z + dz), this._q, this._s.set(3 + 7 * k2, 1, 3 + 7 * k2));
          this.splash.setMatrixAt(ns, this._m);
          this.splash.setColorAt(ns, this._c.setScalar((1 - k2) * 1.6 * fade));
          ns++;
        }
      }
    }
    // leaps across the road: out of the water on one side, a high arc over the deck (the bend shader
    // lifts whatever is over the deck onto it), into the water on the other side
    LEAPS.beats.forEach((b, i) => {
      const f = (beat - b) / LEAPS.dur;
      const side = i % 2 ? 1 : -1; // where it comes from: left, right, left...
      const z = D - this.leapS[i];
      if (f >= 0 && f <= 1 && nd < 8) {
        const x = side * LEAPS.X * (1 - 2 * f);
        const y = -1.4 + LEAPS.H * Math.sin(Math.PI * f);
        // nose along its flight, pitched with the arc (model nose is -z: yaw it to face across)
        const pitch = Math.atan2(LEAPS.H * Math.PI * Math.cos(Math.PI * f), 2 * LEAPS.X) * 1.3;
        this._e.set(pitch, side * (Math.PI / 2), 0.25 * Math.sin(Math.PI * f) * side, 'YXZ');
        this._q.setFromEuler(this._e);
        this._m.compose(this._p.set(x, y, z), this._q, this._s.setScalar(LEAPS.scale));
        this.dolphins.setMatrixAt(nd++, this._m);
        this._e.order = 'XYZ';
      }
      // splash on take-off and on the dive
      for (const [a, x] of [[f, side * LEAPS.X], [f - 1, -side * LEAPS.X]]) {
        const k2 = (a * LEAPS.dur) / 0.6; // 0.6 beats of splash
        if (k2 < 0 || k2 > 1 || ns >= 16) continue;
        this._q.identity();
        this._m.compose(this._p.set(x, -1.0, z), this._q, this._s.set(4 + 9 * k2, 1, 4 + 9 * k2));
        this.splash.setMatrixAt(ns, this._m);
        this.splash.setColorAt(ns, this._c.setScalar((1 - k2) * 2.2));
        ns++;
      }
    });

    // leaps over the coast yacht: out of the sea beyond it, over its deck, into the water on our side
    OVER.beats.forEach((b, i) => {
      const f = (beat - b) / OVER.dur;
      const z = OVER.at[i] - yrel;
      const span = OVER.to - OVER.from;
      if (f >= 0 && f <= 1 && nd < 8) {
        const x = YACHT_X + OVER.from + span * f;
        const y = -1.4 + OVER.H * Math.sin(Math.PI * f);
        const pitch = Math.atan2(OVER.H * Math.PI * Math.cos(Math.PI * f), span) * 1.3;
        this._e.set(pitch, -Math.PI / 2, -0.25 * Math.sin(Math.PI * f), 'YXZ'); // nose towards +x (the shore)
        this._q.setFromEuler(this._e);
        this._m.compose(this._p.set(x, y, z), this._q, this._s.setScalar(OVER.scale));
        this.dolphins.setMatrixAt(nd++, this._m);
        this._e.order = 'XYZ';
      }
      for (const [a, x] of [[f, YACHT_X + OVER.from], [f - 1, YACHT_X + OVER.to]]) {
        const k2 = (a * OVER.dur) / 0.6;
        if (k2 < 0 || k2 > 1 || ns >= 16) continue;
        this._q.identity();
        this._m.compose(this._p.set(x, -1.0, z), this._q, this._s.set(3 + 8 * k2, 1, 3 + 8 * k2));
        this.splash.setMatrixAt(ns, this._m);
        this.splash.setColorAt(ns, this._c.setScalar((1 - k2) * 2));
        ns++;
      }
    });

    this.dolphins.count = nd;
    this.splash.count = ns;
    this.dolphins.instanceMatrix.needsUpdate = true;
    this.splash.instanceMatrix.needsUpdate = true;
    if (this.splash.instanceColor) this.splash.instanceColor.needsUpdate = true;

    // ---------------------------------------------------------------- coast yacht
    this.yacht.visible = D > this.coast.s0 - 500 && D < this.coastEnd && yrel > -120 && yrel < 600;
    if (this.yacht.visible) {
      this.yacht.position.set(YACHT_X, -1.4 + Math.sin(t * 1.3) * 0.15, -yrel); // out beyond the dolphins
      this.yacht.rotation.set(0, -0.05, Math.sin(t * 0.9) * 0.02);
      danceLights(this.yachtLights, beat, c.hat);
    }

    // ---------------------------------------------------------------- stunt plane
    const pv = beat > PLANE.b0 && beat < PLANE.b1;
    this.plane.visible = pv;
    let nsm = 0;
    if (pv) {
      const D0 = D;
      const pose = (b) => this._planePose(b);
      const P = pose(beat);
      this.plane.position.set(P.x, P.y, -P.rel);
      // modelled nose to +z: turned round to fly ahead of us; roll about its own axis, nose up to climb
      this.plane.rotation.set(-P.climb, Math.PI, P.roll, 'YXZ');
      this.prop.rotation.z = t * 50;
      const sp = (t * 1.3) % 1;
      this.strobe.material.opacity = sp < 0.05 ? 1 : 0;
      for (const m of [this.navL, this.navR, this.strobe]) m.quaternion.copy(camera.quaternion).premultiply(this._inv(this.plane));
      // smoke: the path it flew over the last ~3 beats, where it was in road space then
      for (let j = 1; j <= this.SMOKE; j++) {
        const bj = beat - j * 0.065;
        if (bj < PLANE.smoke) break;
        const Q = pose(bj);
        const sThen = this.sAt(bj) + Q.rel; // its road distance back then
        const age = j / this.SMOKE;
        this._m.compose(this._p.set(Q.x, Q.y - 0.3, D0 - sThen), camera.quaternion, this._s.setScalar(1.4 + 5 * age));
        this.smoke.setMatrixAt(nsm, this._m);
        this.smoke.setColorAt(nsm, this._c.copy(this._pink).multiplyScalar((1 - age) * 0.55));
        nsm++;
      }
    }
    this.smoke.count = nsm;
    this.smoke.instanceMatrix.needsUpdate = true;
    if (this.smoke.instanceColor) this.smoke.instanceColor.needsUpdate = true;
  }

  // stunt plane pose at beat b: metres ahead of us, x, y, roll, climb (radians)
  _planePose(b) {
    const spb = this.map.spb;
    const b0 = PLANE.b0;
    const up = PLANE.roll[1]; // climbs away once the roll is done
    const tau = Math.max(0, b - b0) * spb; // seconds since it set off
    const rel = -6 + 12 * tau + 38 * (1 - Math.exp(-tau)) + 40 * ss(up, PLANE.b1, b) * (b - up) * spb;
    const roll = Math.PI * 2 * ss(PLANE.roll[0], PLANE.roll[1], b);
    const climb = 0.35 * ss(up, up + 2, b);
    // barrel roll: a helix around the flight line (to the left and over the top)
    const R = 5;
    const x = -12 * (1 - ss(b0, b0 + 5, b)) + R * Math.sin(roll);
    const y = 20 - 6 * ss(b0, b0 + 3, b) + R * (1 - Math.cos(roll)) + 30 * ss(up, PLANE.b1, b);
    return { rel, x, y, roll, climb };
  }

  _inv(o) {
    return (this._qi ??= new THREE.Quaternion()).copy(o.quaternion).invert();
  }
}
