// Life in the air near the road (none of it follows the music — it just lives):
//   wire birds : little flocks sitting on the power lines; they ride the wire when it rings and take off,
//                one after another, as we drive up to them
//   pelicans   : dawn. A line of pelicans gliding low over the sea towards us, flapping in a wave
//                that runs down the line
//   gulls      : flocks of dark gull silhouettes (the same as over the end lot) circling over the
//                shore on the coast and the beach, over the water by the bridge and above the
//                downtown roofs; they read best against the dawn sky
//   fireflies  : night, in the mountains. Soft green-yellow sparks over the verges, each blinking
//                in its own slow rhythm
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bendMaterial } from '../render/bend.js';
import { loadParts, partOf, radialTexture } from './Factories.js';
import { hash, AHEAD } from './road.js';
import { SPAN, PHASE, SIDES, SLOTS } from './PowerLines.js';
import { makeGull } from './EndLot.js';

const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));
const MAX_BIRDS = 160;

// ------------------------------------------------------------------ geometry
function birdGeometry() {
  // small perching bird, nose -z, feet at y = 0
  const body = new THREE.BoxGeometry(0.13, 0.14, 0.26).translate(0, 0.11, 0);
  const head = new THREE.BoxGeometry(0.1, 0.1, 0.1).translate(0, 0.21, -0.12);
  const beak = new THREE.BoxGeometry(0.03, 0.03, 0.06).translate(0, 0.2, -0.2);
  const tail = new THREE.BoxGeometry(0.08, 0.03, 0.16).translate(0, 0.1, 0.19).rotateX(-0.25);
  return mergeGeometries([body, head, beak, tail]);
}
function wingGeometry(side) {
  // hinged at x = 0 (the body side)
  return new THREE.BoxGeometry(0.3, 0.02, 0.13).translate(side * 0.15, 0, 0);
}

function makePelican(mat) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.4, 1.25), mat));
  // neck tucked back, head forward, long beak with the pouch
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.34).translate(0, 0.24, -0.62), mat));
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.75).translate(0, 0.17, -1.12).rotateX(0.12), mat));
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.3).translate(0, 0.05, 0.72), mat));
  const wings = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    const inner = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.05, 0.5).translate(side * 0.38, 0, 0), mat);
    const outer = new THREE.Group();
    outer.position.x = side * 0.75;
    outer.add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.38).translate(side * 0.35, 0, 0.04), mat));
    pivot.add(inner, outer);
    pivot.userData = { side, outer };
    g.add(pivot);
    wings.push(pivot);
  }
  g.userData.wings = wings;
  g.scale.setScalar(1.7);
  return g;
}

export class Birds {
  constructor(world, map) {
    this.world = world;
    this.map = map;
    this.biomes = world.biomes;
    const scene = world.scene;

    // ---- wire birds (instanced: body + two wings)
    const mat = std({ color: 0x2a2430, roughness: 0.85 });
    this.bodies = new THREE.InstancedMesh(birdGeometry(), mat, MAX_BIRDS);
    this.wingL = new THREE.InstancedMesh(wingGeometry(-1), mat, MAX_BIRDS);
    this.wingR = new THREE.InstancedMesh(wingGeometry(1), mat, MAX_BIRDS);
    for (const m of [this.bodies, this.wingL, this.wingR]) {
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
    }
    // the Blender birds (tools/blender/build_skylife.py -> skylife.glb), built round the same pivots:
    // sparrow body (feet at y 0) + wings hinged at x = 0; pelican body, inner / outer wings
    loadParts('skylife.glb').then((parts) => {
      const use = (mesh, name) => {
        const p = partOf(parts, name);
        if (p) Object.assign(mesh, { geometry: p.geometry, material: p.material });
      };
      use(this.bodies, 'Sparrow_Paint');
      use(this.wingL, 'SparrowWingL_Paint');
      use(this.wingR, 'SparrowWingR_Paint');
      for (const g of this.pelicans) {
        for (const o of [...g.children]) if (o.isMesh) o.removeFromParent();
        const body = partOf(parts, 'Pelican_Paint');
        if (body) g.add(new THREE.Mesh(body.geometry, body.material));
        for (const w of g.userData.wings) {
          const s = w.userData.side > 0 ? 'R' : 'L';
          use(w.children[0], `PelicanWingIn${s}_Paint`);
          use(w.userData.outer.children[0], `PelicanWingOut${s}_Paint`);
        }
        g.traverse((o) => (o.frustumCulled = false));
      }
    });
    this.takeoff = new Map(); // flock key -> song time it took off (reset when we seek back)

    // ---- pelicans
    const pelMat = std({ color: 0x5e504e, roughness: 0.9 });
    this.pelicans = [];
    for (let k = 0; k < 7; k++) {
      const p = makePelican(pelMat);
      p.visible = false;
      p.traverse((o) => (o.frustumCulled = false));
      scene.add(p);
      this.pelicans.push(p);
    }
    const tP = map.timeAtBeat(396);
    this.pelPath = { t: tP, s: map.distanceAt(tP), v: 11 };

    // ---- gulls (pooled): dark silhouettes, unlit like the end lot's
    const gullMat = bendMaterial(new THREE.MeshBasicMaterial({ color: 0x3a2e3a }));
    this.gulls = [];
    for (let k = 0; k < 48; k++) {
      const g = makeGull(gullMat);
      g.visible = false;
      g.traverse((o) => (o.frustumCulled = false));
      scene.add(g);
      this.gulls.push(g);
    }
    // where flocks circle: x = distance from the road (sides: -1 left, 1 right), y = height
    const zone = (id, sides, x, y) => ({ b: world.biomes.byId(id), sides, x, y });
    this.gullZones = [
      zone('coast', [-1], null, [9, 18]), // over the shore line (x from the biome's shore)
      zone('seacliffs', [-1], null, [9, 18]),
      zone('bridge', [-1, 1], [18, 60], [14, 32]), // over the water beside the deck
      zone('downtown', [-1, 1], [26, 70], [34, 62]), // above the roofs
      zone('beach', [-1, 1], null, [9, 20]),
    ];

    // ---- fireflies
    const N = 260;
    this.ffPos = new Float32Array(N * 3);
    this.ffCol = new Float32Array(N * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.ffPos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.ffCol, 4));
    this.ff = new THREE.Points(
      g,
      bendMaterial(new THREE.PointsMaterial({ size: 1.0, map: radialTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })),
    );
    this.ff.frustumCulled = false;
    this.ffMax = N;
    scene.add(this.ff);
    this.ffEnd = world.biomes.byId('tunnel').s0;

    this._o = new THREE.Object3D();
    this._m = new THREE.Matrix4();
    this._w = new THREE.Matrix4();
  }

  update(c, D) {
    this._wireBirds(c, D);
    this._pelicans(c.t, D);
    this._gulls(c.t, D);
    this._fireflies(c.t, D, c.beat);
  }

  // ---------------------------------------------------------------- wire birds
  _wireBirds(c, D) {
    const { t, beat } = c;
    const pl = this.world.powerLines;
    const o = this._o;
    let n = 0;
    const k0 = Math.floor((D - 40 - PHASE) / SPAN);
    const k1 = Math.ceil((D + AHEAD - PHASE) / SPAN);
    for (let k = k0; k <= k1; k++) {
      for (let v = 0; v < 2; v++) {
        if (hash(k, 700 + v) > 0.33) continue; // a flock on about a third of the spans
        const side = SIDES[v];
        const ps = k * SPAN + PHASE;
        const okAt = (s) => this.biomes.at(s).lines[side.key] && !(v === 1 && s < 110);
        if (!okAt(ps) || !okAt(ps + SPAN)) continue;
        const li = Math.floor(hash(k, 710 + v) * 4);
        const [dx, wy] = SLOTS[li];
        const count = 3 + Math.floor(hash(k, 720 + v) * 7);
        const p0 = 0.2 + hash(k, 730 + v) * 0.45;
        // take off when we get this close (metres ahead of us)
        const key = k * 2 + v;
        const trigger = 28 + hash(k, 740 + v) * 30;
        const rel0 = ps + p0 * SPAN - D;
        let t0 = this.takeoff.get(key);
        if (rel0 > trigger + 8) {
          if (t0 !== undefined) this.takeoff.delete(key);
          t0 = undefined;
        } else if (t0 === undefined) {
          t0 = rel0 < trigger - 60 ? t - 30 : t; // jumped straight past them (seek): already gone
          this.takeoff.set(key, t0);
        }
        // wire displacement where it rings (same formula as the wire shader)
        const wire = pl.wires[v * 4 + li];
        const amp = pl._env(wire.events, beat) * 0.55;
        for (let j = 0; j < count && n < MAX_BIRDS; j++) {
          const h = (q) => hash(key * 16 + j, q);
          const p = p0 + (j * (0.32 + h(750) * 0.3)) / SPAN;
          const s = ps + p * SPAN;
          const sag = 4 * p * (1 - p) * 0.9;
          const wob = Math.sin(Math.PI * p) * Math.sin(t * 37 + v * 4 + li) + 0.35 * Math.sin(2 * Math.PI * p) * Math.sin(t * 61 + (v * 4 + li) * 2);
          const x = side.x + dx;
          const y = wy - sag + amp * wob + 0.035;
          const tau = t0 === undefined ? -1 : t - t0 - h(751) * 0.9;
          if (tau > 7) continue;
          o.scale.setScalar(1.5);
          let flap = 0;
          if (tau < 0) {
            // perched, facing across the wire; now and then a little hop of the head (body turn)
            const face = h(752) < 0.5 ? 1 : -1;
            o.position.set(x, y, D - s);
            o.rotation.set(0, face * Math.PI * 0.5 + Math.sin(t * 0.7 + j * 2.1) * 0.25, 0);
          } else {
            // fly off: away from the road and ahead, climbing, speeding up
            const out = Math.sign(side.x) * (0.55 + h(753) * 0.6);
            const fwd = 0.25 + h(754) * 0.9;
            const len = Math.hypot(out, fwd);
            const dist = 3.5 * tau + 1.4 * tau * tau;
            o.position.set(x + (out / len) * dist, y + 2.4 * tau + Math.sin(tau * 3 + j) * 0.3 - 0.4 * Math.exp(-tau * 6), D - s - (fwd / len) * dist);
            o.rotation.set(-0.25, Math.atan2(-out, fwd), Math.sin(tau * 2 + j) * 0.2);
            flap = Math.sin(t * 24 + j * 1.3) * 0.95;
          }
          o.updateMatrix();
          this.bodies.setMatrixAt(n, o.matrix);
          if (tau < 0) {
            this._m.makeScale(0, 0, 0);
            this.wingL.setMatrixAt(n, this._m);
            this.wingR.setMatrixAt(n, this._m);
          } else {
            this._w.makeTranslation(-0.065, 0.14, 0).multiply(this._m.makeRotationZ(-flap));
            this.wingL.setMatrixAt(n, this._m.multiplyMatrices(o.matrix, this._w));
            this._w.makeTranslation(0.065, 0.14, 0).multiply(this._m.makeRotationZ(flap));
            this.wingR.setMatrixAt(n, this._m.multiplyMatrices(o.matrix, this._w));
          }
          n++;
        }
      }
    }
    for (const m of [this.bodies, this.wingL, this.wingR]) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- pelicans
  _pelicans(t, D) {
    const p = this.pelPath;
    const lead = p.s - p.v * (t - p.t); // flying towards us
    this.pelicans.forEach((g, k) => {
      const s = lead + k * 8; // the line trails behind the leader
      const rel = s - D;
      g.visible = rel > -40 && rel < 420;
      if (!g.visible) return;
      const x = -33 - k * 3.4; // echelon out to sea (seen head-on a straight line would bunch up)
      const y = 5 + k * 0.25 + Math.sin(t * 0.6 + k * 0.4) * 0.35;
      g.position.set(x, y, -rel);
      g.rotation.set(0, Math.PI, 0); // modelled nose -z, flying +z
      // flap-flap-flap-glide, the wave running down the line
      const cyc = (((t - k * 0.32) % 5.5) + 5.5) % 5.5;
      const flapping = cyc < 2.3;
      const a = flapping ? Math.sin(cyc * 2 * Math.PI * 1.3) * 0.55 : 0.04;
      for (const w of g.userData.wings) {
        w.rotation.z = w.userData.side * a;
        w.userData.outer.rotation.z = w.userData.side * (flapping ? a * 0.6 : -0.06);
      }
    });
  }

  // ---------------------------------------------------------------- gulls
  _gulls(t, D) {
    let n = 0;
    const SP = 230;
    const i0 = Math.floor((D - 30) / SP);
    const i1 = Math.ceil((D + 380) / SP);
    for (let i = i0; i <= i1; i++) {
      const sc = i * SP + 60 + hash(i, 760) * 80;
      const zn = this.gullZones.find((z) => sc > z.b.s0 + 40 && sc < z.b.s1 - 40);
      if (!zn) continue;
      const side = zn.sides[Math.floor(hash(i, 769) * zn.sides.length)];
      // shore zones: over the water's edge on the sea side, inland over the town on the other
      const [x0, x1] = zn.x ?? (side < 0 ? [(zn.b.left.shore ?? 30) + 6, (zn.b.left.shore ?? 30) + 32] : [22, 48]);
      const cx = side * (x0 + hash(i, 761) * (x1 - x0));
      const cy = zn.y[0] + hash(i, 762) * (zn.y[1] - zn.y[0]);
      const count = 3 + Math.floor(hash(i, 763) * 4);
      for (let j = 0; j < count && n < this.gulls.length; j++) {
        const h = (q) => hash(i * 8 + j, q);
        const g = this.gulls[n++];
        const r = 6 + h(764) * 14;
        const w = (0.2 + h(765) * 0.18) * (h(766) < 0.5 ? -1 : 1);
        const ph = h(767) * 6.28;
        const a = t * w + ph;
        g.position.set(cx + Math.cos(a) * r, cy + Math.sin(t * 0.4 + ph) * 1.5 + h(768) * 4, D - sc + Math.sin(a) * r * 0.7);
        const dx = -Math.sin(a) * w;
        const dz = Math.cos(a) * w * 0.7;
        g.rotation.set(0, Math.atan2(-dx, -dz), 0);
        g.rotateZ((w > 0 ? -1 : 1) * 0.3);
        const flapping = Math.sin(t * 0.7 + ph * 3) > 0.1;
        const f = flapping ? Math.sin(t * 9 + ph) * 0.55 : 0.12;
        for (const wg of g.userData.wings) wg.rotation.z = wg.userData.side * f;
        g.visible = true;
      }
    }
    for (; n < this.gulls.length; n++) this.gulls[n].visible = false;
  }

  // ---------------------------------------------------------------- fireflies
  _fireflies(t, D, beat) {
    let n = 0;
    const night = 1 - THREE.MathUtils.smoothstep(beat, 300, 340); // (they only live before the tunnel anyway)
    const CELL = 4;
    const i0 = Math.floor((D - 15) / CELL);
    const i1 = Math.ceil((D + 170) / CELL);
    const pos = this.ffPos;
    const col = this.ffCol;
    for (let i = i0; i <= i1 && night > 0; i++) {
      const s = i * CELL;
      if (s > this.ffEnd - 20) break;
      const b = this.biomes.at(s);
      for (let v = 0; v < 2; v++) {
        const side = v === 0 ? 1 : -1;
        if (side > 0 && b.right.kind !== 'land') continue; // over the cliff drop: nothing to hover over
        if (this.world.inLot(s, side)) continue;
        const h = (q) => hash(i * 2 + v, q);
        if (h(770) > 0.8 || n >= this.ffMax) continue;
        const per = 2.4 + h(771) * 3.2;
        const ph = h(772);
        const blink = Math.pow(Math.max(0, Math.sin(2 * Math.PI * (t / per + ph))), 4);
        const x = side * (11.5 + h(773) * 18) + Math.sin(t * 0.5 + h(774) * 20) * 0.8;
        const y = 0.5 + h(775) * 2.4 + Math.sin(t * 0.7 + h(776) * 20) * 0.35;
        const z = D - s - h(777) * CELL + Math.cos(t * 0.4 + h(778) * 20) * 0.8;
        pos.set([x, y, z], n * 3);
        const a = Math.min(1, blink * night * 1.6);
        col.set([1.3, 1.8, 0.5, a], n * 4);
        n++;
      }
    }
    const g = this.ff.geometry;
    g.setDrawRange(0, n);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }
}
