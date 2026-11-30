// Traffic generated from the music: rhythm patterns with behaviour, placed on bars and beats.
//   row     : a line of cars on the downbeat leaving a two-lane gap that walks across the road
//   changer : a car that swerves into the next lane exactly on a kick, two beats before you reach it
//   pair    : two cars side by side that split apart on a kick and open a corridor
//   convoy  : three vehicles in one lane, one per beat, hazards blinking on the off-beat hats
//   zigzag  : one car per beat in alternating lanes (slalom)
//   single  : a lone car (the calm break)
// Dance: in drop 2 and the peak, on every bar downbeat all non-row vehicles shift one lane together
// (right, back, left, back) so the whole traffic sways with the bars.
// The bass line is painted on the road (BassRoll); traffic never sits on it, so following the bass
// line is always a clean path. Every vehicle moves forward at half our speed and its position is a
// pure function of song time. Overtaken vehicles light up pink; hitting one muffles the music.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bendMaterial } from '../render/bend.js';
import { glowMat, makeShadowMaterial } from '../world/Factories.js';
import { LANES, laneX, AHEAD, BEHIND, hash } from '../world/road.js';

const CAR_HALF_W = 0.95;
const CAR_HALF_L = 2.2;
const SELF_SPEED = 0.5; // fraction of our speed at the meeting time
const MAX = 90; // max visible vehicles
// traffic paint: a palette of real car colours (sRGB), tinted per instance over the white model
const BODY_COLORS = [0xe8e4dc, 0x2f6f8f, 0xd9a441, 0x9b2335, 0x6f8f72, 0xc9c9cf, 0x3b3f58, 0xe07a5f, 0x81b0c8, 0x4a4a52, 0xf2d0a4, 0x5e548e].map(
  (h) => new THREE.Color(h),
);
const TYPES = {
  car: { L: 4.3, w: 2.0, h: 1.45 },
  van: { L: 6.2, w: 2.1, h: 2.1 },
  truck: { L: 12, w: 2.4, h: 2.7 },
};

const DANCE = [0, 1, 0, -1];
const DANCE_SECTIONS = new Set(['drop2', 'peak']);
const DANCERS = new Set(['zig', 'calm', 'hazard']); // rows and single-manoeuvre cars don't dance
const MIN_LEAD = 3; // beats: no lane change closer than this before we reach the vehicle
const reflect = (v) => (v < 0 ? -v : v > LANES - 1 ? 2 * (LANES - 1) - v : v);

// Each vehicle gets a precomputed list of lane changes. Rules:
//   - nothing changes lane in the last MIN_LEAD beats before we reach it (no cutting in front of us)
//   - the lane it ends up in when we reach it must be off the bass line; moves that would end there
//     are dropped (the car simply stays where it was)
function buildVehicles(map, roll) {
  const V = [];
  const free = (lane, beat) => lane >= 0 && lane < LANES && !roll.busy(lane, beat);
  const danceOn = (bar) => DANCE_SECTIONS.has(map.sectionAtBeat(bar * 4).id);
  const add = (o) => {
    // o: { b (meeting beat), lane, lane2?, change? (beat), kind, type, flash (beats) }
    let lane = o.lane;
    const moves = [];
    const push = (beat, to) => {
      if (to === lane || to < 0 || to >= LANES) return;
      moves.push({ beat, from: lane, to });
      lane = to;
    };
    if (o.change !== undefined && o.b - o.change >= MIN_LEAD - 1e-6) push(o.change, o.lane2);
    if (DANCERS.has(o.kind)) {
      for (let bar = Math.ceil((o.b - 14) / 4); bar * 4 <= o.b - MIN_LEAD; bar++) {
        if (danceOn(bar)) push(bar * 4, reflect(o.lane + DANCE[((bar % 4) + 4) % 4]));
      }
    }
    while (moves.length && !free(lane, o.b)) {
      moves.pop();
      lane = moves.length ? moves[moves.length - 1].to : o.lane;
    }
    if (!free(lane, o.b)) return;
    if (map.inCut(o.b)) return; // short edit: we never reach it

    const tb = map.timeAtBeat(o.b);
    const vSelf = map.speedAt(tb) * SELF_SPEED;
    const T = TYPES[o.type || 'car'];
    const flash = o.kind === 'move' ? moves.map((m) => m.beat) : [o.b];
    V.push({
      ...o,
      ...T,
      tb,
      tbs: map.st(tb),
      vSelf,
      lane0: o.lane,
      moves: moves.map((m) => ({ t: map.timeAtBeat(m.beat), from: m.from, to: m.to })),
      notes: (flash.length ? flash : [o.b]).map((x) => map.timeAtBeat(x)),
      sMeet: map.distanceAt(tb) + CAR_HALF_L, // our front reaches its rear on the meeting beat
    });
  };
  const rnd = (bar, k) => hash(bar, 300 + k);
  const pickLane = (bar, k, lo = 0, hi = LANES - 1) => lo + Math.floor(rnd(bar, k) * (hi - lo + 1));

  const GAP_WALK = [1, 2, 3, 2, 1, 0, 1, 3];
  const P = {
    row(B, bar) {
      const g = GAP_WALK[bar % GAP_WALK.length];
      for (let lane = 0; lane < LANES; lane++) if (lane !== g && lane !== g + 1) add({ b: B, lane, kind: 'row' });
    },
    changer(B, bar) {
      const l = pickLane(bar, 1);
      const dir = l === 0 ? 1 : l === LANES - 1 ? -1 : rnd(bar, 2) < 0.5 ? -1 : 1;
      add({ b: B + 3, lane: l, lane2: l + dir, change: B, kind: 'move', type: rnd(bar, 3) < 0.35 ? 'van' : 'car' });
    },
    pair(B, bar) {
      const l = pickLane(bar, 4, 1, 2);
      add({ b: B + 2, lane: l, lane2: l - 1, change: B - 1, kind: 'move' });
      add({ b: B + 2, lane: l + 1, lane2: l + 2, change: B - 1, kind: 'move' });
    },
    convoy(B, bar) {
      const l = pickLane(bar, 5);
      add({ b: B, lane: l, kind: 'hazard' });
      add({ b: B + 1.5, lane: l, kind: 'hazard', type: 'truck' });
      add({ b: B + 3.5, lane: l, kind: 'hazard' });
    },
    zigzag(B, bar) {
      const base = rnd(bar, 6) < 0.5 ? [1, 3] : [0, 2, 4, 2];
      for (let k = 0; k < 4; k++) add({ b: B + k, lane: base[k % base.length], kind: 'zig' });
    },
    single(B, bar) {
      add({ b: B + 2, lane: pickLane(bar, 7), kind: 'calm', type: rnd(bar, 8) < 0.3 ? 'truck' : 'car' });
    },
  };

  const plan = (fromBar, toBar, every, cycle) => {
    for (let bar = fromBar, k = 0; bar < toBar; bar += every, k++) P[cycle[k % cycle.length]](bar * 4, bar);
  };
  plan(20, 32, 2, ['zigzag', 'single', 'pair']); // groove: light warm-up, no bass yet
  plan(32, 48, 2, ['changer', 'convoy', 'pair', 'zigzag']); // drop 1: room to breathe and follow the bass
  // break (the bridge): calm cars up the hump, none while the pink car is with us (bars 53-60),
  // then a few more on the way down
  plan(48, 53, 1, ['single', 'pair', 'single', 'convoy', 'single']);
  plan(61, 64, 1, ['single']);
  plan(64, 88, 1, ['row', 'changer', 'pair', 'zigzag', 'convoy', 'changer']); // drop 2: busier
  plan(97, 105, 2, ['single', 'changer', 'pair', 'single']); // outro: slower, until we head for the lot
  for (let bar = 88; bar < 96; bar++) {
    P.row(bar * 4, bar); // peak: rows on 1 and 3 + a swerver in between
    P.row(bar * 4 + 2, bar + 3);
    P.changer(bar * 4 - 2, bar + 11); // swerves on beat 3 of the previous bar, met on beat 2
  }

  V.sort((a, b) => a.tb - b.tb);
  return V;
}

export class Traffic {
  constructor(scene, map, mats, roll) {
    this.map = map;
    this.vehicles = buildVehicles(map, roll);
    this.state = new Uint8Array(this.vehicles.length); // 0 ahead, 1 passed, 2 hit
    this.tEvent = new Float32Array(this.vehicles.length);
    this._lastT = -1;

    const body = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const cabin = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const tail = new THREE.BoxGeometry(1, 1, 1);
    const strip = new THREE.BoxGeometry(1, 1, 1);

    const bodyMat = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x2e2a4a, roughness: 0.45, metalness: 0.3 }));
    const mk = (g, m) => {
      const mesh = new THREE.InstancedMesh(g, m, MAX);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      return mesh;
    };
    this.bodies = mk(body, bodyMat);
    this.cabins = mk(cabin, mats.glass);
    this.tails = mk(tail, glowMat(0xffffff, 1));
    this.strips = mk(strip, glowMat(0xffffff, 1));
    this.shadows = mk(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), makeShadowMaterial(0.85));
    this.shadows.renderOrder = -1;
    for (const m of [this.tails, this.strips]) m.setColorAt(0, new THREE.Color());
    this.scene = scene;
    this.models = null; // per-type instanced Blender models, once loaded (boxes until then)
    this._loadModels();

    this._m = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    this._pink = new THREE.Color(0xff4fa3);
    this._red = new THREE.Color(0xff2030);
    this._tail = new THREE.Color(0xff3355);
  }

  // public/models/traffic.glb: <Prefix>_Body/_Dark/_Tail/_Strip per vehicle type (see build_traffic.py)
  _loadModels() {
    const PREFIX = { car: 'Sedan', van: 'Van', truck: 'Truck' };
    new GLTFLoader().load(
      `${import.meta.env.BASE_URL}models/traffic.glb`,
      (gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const geo = (name) => {
          const o = gltf.scene.getObjectByName(name);
          const mesh = o?.isMesh ? o : o?.children.find((c) => c.isMesh);
          return mesh ? mesh.geometry.clone().applyMatrix4(mesh.matrixWorld) : null;
        };
        const paint = bendMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.25, vertexColors: true }));
        const dark = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x1a1b22, roughness: 0.3, metalness: 0.4, vertexColors: true }));
        const tail = glowMat(0xffffff, 1);
        const strip = glowMat(0xffffff, 1);
        const models = {};
        for (const [type, pre] of Object.entries(PREFIX)) {
          const parts = {};
          for (const [part, m] of [['body', paint], ['dark', dark], ['tail', tail], ['strip', strip]]) {
            const g = geo(`${pre}_${part === 'body' ? 'Body' : part[0].toUpperCase() + part.slice(1)}`);
            if (!g) return console.warn('traffic model incomplete, keeping boxes', pre, part);
            if (m === tail || m === strip) g.deleteAttribute('color');
            const mesh = new THREE.InstancedMesh(g, m, MAX);
            mesh.frustumCulled = false;
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.count = 0;
            mesh.castShadow = part === 'body' || part === 'dark';
            mesh.receiveShadow = part === 'body';
            if (part !== 'dark') mesh.setColorAt(0, new THREE.Color());
            this.scene.add(mesh);
            parts[part] = mesh;
          }
          models[type] = parts;
        }
        for (const m of [this.bodies, this.cabins, this.tails, this.strips]) m.visible = false;
        this.models = models;
      },
      undefined,
      (e) => console.warn('traffic models failed, keeping boxes', e),
    );
  }

  _laneAt(v, t) {
    let lane = v.lane0;
    const half = this.map.spb * 0.5;
    for (const m of v.moves) {
      if (t <= m.t) break;
      lane = m.from + (m.to - m.from) * THREE.MathUtils.smoothstep(t, m.t, m.t + half);
    }
    return lane;
  }

  _first(t) {
    // first vehicle whose meeting time is >= t - window
    const V = this.vehicles;
    let lo = 0;
    let hi = V.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (V[mid].tbs < t) lo = mid + 1; // edit time (same order as song time)
      else hi = mid;
    }
    return lo;
  }

  _resync(t, D) {
    // after a seek: everything already behind us counts as passed, the rest is fresh
    this.vehicles.forEach((v, i) => {
      const sr = v.sMeet + v.vSelf * (this.map.st(t) - v.tbs);
      this.state[i] = sr + v.L < D - CAR_HALF_L ? 1 : 0;
      this.tEvent[i] = -1e9;
    });
  }

  // returns number of new hits this frame
  update(t, D, playerX, fx) {
    const ts = this.map.st(t);
    if (Math.abs(ts - this._lastT) > 0.4) this._resync(t, D);
    this._lastT = ts;

    const V = this.vehicles;
    let n = 0;
    let hits = 0;
    const M = this.models;
    const cnt = { car: 0, van: 0, truck: 0 };
    const i0 = this._first(ts - 6);
    for (let i = i0; i < V.length && n < MAX; i++) {
      const v = V[i];
      if (v.tbs > ts + 25) break;
      const sr = v.sMeet + v.vSelf * (ts - v.tbs); // rear of the vehicle, road distance (edit time: no jump at a cut)
      const ahead = sr - D;
      if (ahead > AHEAD || ahead + v.L < -BEHIND) continue;

      // lateral position: lane changes ease over half a beat starting on their beat
      const x = laneX(this._laneAt(v, t));

      // --- interaction ---
      const zRear = D - sr; // world z of its rear
      const zFront = zRear - v.L;
      if (this.state[i] === 0) {
        const overlapZ = zRear > -CAR_HALF_L && zFront < CAR_HALF_L;
        const overlapX = Math.abs(playerX - x) < CAR_HALF_W + v.w / 2 - 0.3;
        if (overlapZ && overlapX) {
          this.state[i] = 2;
          this.tEvent[i] = t;
          hits++;
        } else if (zFront > CAR_HALF_L) {
          this.state[i] = 1;
          this.tEvent[i] = t;
        }
      }

      // --- draw ---
      const zc = (zRear + zFront) / 2;
      this._q.identity();
      const T = M && M[v.type || 'car'];
      let k = 0;
      if (T) {
        k = cnt[v.type || 'car']++;
        this._m.compose(this._p.set(x, 0, zc), this._q, this._s.set(1, 1, 1));
        for (const part of Object.values(T)) part.setMatrixAt(k, this._m);
        T.body.setColorAt(k, BODY_COLORS[i % BODY_COLORS.length]);
      }
      this._m.compose(this._p.set(x, 0.32, zc), this._q, this._s.set(v.w, v.h - 0.32, v.L));
      this.bodies.setMatrixAt(n, this._m);
      const cabL = v.L > 9 ? 2.4 : v.L * 0.5;
      const cabZ = v.L > 9 ? zFront + 1.2 : zc + 0.2;
      this._m.compose(this._p.set(x, v.h - 0.05, cabZ), this._q, this._s.set(v.w * 0.82, v.L > 9 ? 0.01 : 0.5, cabL));
      this.cabins.setMatrixAt(n, this._m);
      this._m.compose(this._p.set(x, 0.85, zRear + 0.03), this._q, this._s.set(v.w * 0.9, 0.16, 0.06));
      this.tails.setMatrixAt(n, this._m);
      this._m.compose(this._p.set(x, 0.16, zc), this._q, this._s.set(v.w + 0.06, 0.1, v.L));
      this.strips.setMatrixAt(n, this._m);
      this._m.compose(this._p.set(x, 0.02, zc), this._q, this._s.set(v.w * 1.4, 1, v.L * 1.15));
      this.shadows.setMatrixAt(n, this._m);

      // tail-lights: fire on this vehicle's own note(s); rows blink hazards on the off-beat hats
      let lastNote = -1e9;
      for (const tn of v.notes) if (tn <= t) lastNote = tn;
      let tl = 0.9 + 5 * Math.exp(-(t - lastNote) * 7);
      if (v.kind === 'hazard') tl += fx.hat * 6;
      this.tails.setColorAt(n, this._c.copy(this._tail).multiplyScalar(tl));
      if (T) T.tail.setColorAt(k, this._c);

      // side strip: dim before, pink after overtaking (bright flash fading to a glow), red if hit
      const st = this.state[i];
      if (st === 1) this._c.copy(this._pink).multiplyScalar(1.4 + 4 * Math.exp(-(t - this.tEvent[i]) * 2.5));
      else if (st === 2) this._c.copy(this._red).multiplyScalar(2.5);
      else this._c.copy(this._pink).multiplyScalar(0.18);
      this.strips.setColorAt(n, this._c);
      if (T) T.strip.setColorAt(k, this._c);
      n++;
    }
    for (const m of [this.bodies, this.cabins, this.tails, this.strips, this.shadows]) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    if (M) {
      for (const [type, T] of Object.entries(M)) {
        for (const m of Object.values(T)) {
          m.count = cnt[type];
          m.instanceMatrix.needsUpdate = true;
          if (m.instanceColor) m.instanceColor.needsUpdate = true;
        }
      }
    }
    return hits;
  }
}
