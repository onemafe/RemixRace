// Small particle systems, all positioned in road coordinates (x, y, s) and drawn at z = D - s so they
// stay in the world as we drive. Soft round sprites; per-particle alpha through 4-component colours.
//   Spray     : water thrown up by the rear wheels on a wet road (+ a wide mist plume behind)
//   Exhaust   : warm-engine vapour from our exhaust in the cold night while we idle at the gas station
//   Steam     : steam rising from manholes in downtown (pure function of time)
//   Fireworks : bursts over the city at the peak, timed to the bars (pure function of song time)
import * as THREE from 'three';
import { bendMaterial } from '../render/bend.js';
import { radialTexture } from '../world/Factories.js';
import { hash, laneX } from '../world/road.js';
import { ch } from '../theme.js';
import { sendRange } from '../render/sendInstances.js';

function pointsMat(size, blending = THREE.NormalBlending, fog = true) {
  return bendMaterial(
    new THREE.PointsMaterial({
      size,
      map: radialTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending,
      fog,
    }),
  );
}

class Pool {
  constructor(scene, max, mat) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    // empty until the first end(): a pool whose owner hasn't updated yet (CoastLife's fireworks before
    // the coast) would otherwise draw all its points, every one at the origin, i.e. right at the car
    g.setDrawRange(0, 0);
    this.points.visible = false;
    scene.add(this.points);
    this.n = 0;
  }
  begin() {
    this.n = 0;
  }
  put(x, y, z, r, g, b, a) {
    if (this.n >= this.max) return;
    const i = this.n * 3;
    const k = this.n * 4;
    this.pos[i] = x;
    this.pos[i + 1] = y;
    this.pos[i + 2] = z;
    this.col[k] = r;
    this.col[k + 1] = g;
    this.col[k + 2] = b;
    this.col[k + 3] = a;
    this.n++;
  }
  end() {
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    this.points.visible = this.n > 0; // no draw call (and no upload) while empty
    if (!this.n) return;
    const p = g.attributes.position;
    const c = g.attributes.color;
    p.clearUpdateRanges();
    p.addUpdateRange(0, this.n * 3);
    p.needsUpdate = true;
    c.clearUpdateRanges();
    c.addUpdateRange(0, this.n * 4);
    c.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- wheel spray
// Water thrown up by the rear tyres: many thin, short streaks (line segments stretched along their
// motion relative to the car, so at speed they read as water whipping back) + a few soft mist puffs.
// rear axle, m behind the car centre (the Wheel_RL / RR nodes: player_car.glb 1.42, pink_car.glb 1.40)
export class Spray {
  constructor(scene, rearAxle = 1.42) {
    this.axle = rearAxle;
    const MAX = 700;
    this.max = MAX;
    this.pos = new Float32Array(MAX * 2 * 3);
    this.col = new Float32Array(MAX * 2 * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    this.lines = new THREE.LineSegments(
      g,
      bendMaterial(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })),
    );
    this.lines.frustumCulled = false;
    scene.add(this.lines);
    this.mist = new Pool(scene, 80, pointsMat(2.6));
    this.p = [];
    this.m = [];
    this._acc = 0;
    this._macc = 0;
  }

  // D / speed / carX: the emitting car's road distance, speed and x; z0: its world z (0 for ours);
  // yaw: the car's rotation.y (the rear wheels swing out sideways as it steers)
  update(dt, D, speed, carX, wet, color, z0 = 0, yaw = 0) {
    const amt = wet * Math.min(1, speed / 30);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    // ---- move the streaks already in the air
    const keep = [];
    for (const q of this.p) {
      q.age += dt;
      if (q.age > q.life) continue;
      q.vy -= 9.8 * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.s += q.vs * dt;
      if (q.y < 0) continue;
      keep.push(q);
    }
    // ---- emit streaks off the back of each rear tyre (narrow cone, up and back): the tread lifts the
    // water out of the contact patch, so the spray starts 1-2 cm behind the rear axle (tyres 0.84 m
    // out). The water barely keeps up with the car (the tyre throws it backwards), so it streams out
    // behind. A new streak left the tyre somewhere in the last frame (age a): the car was then a * speed
    // further back on the road, so it is placed where that throw has got to by now, and its tail starts
    // right at the tyre. (Placed at the tyre as of now and then moved a whole frame, its first frame
    // used to reach forward under the car, up to half a metre at speed.)
    this._acc += amt * 900 * dt;
    while (this._acc > 1 && keep.length < this.max) {
      this._acc -= 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      const wx = side * 0.84; // the tyre's centre line
      const wz = this.axle + 0.01 + Math.random() * 0.01; // 1-2 cm behind the axle (car frame, +z = back)
      const a = Math.random() * dt;
      const vx = side * (0.2 + Math.random() * 0.9);
      const vy = 1.2 + Math.random() * 2.8;
      const vs = speed * (0.2 + Math.random() * 0.3); // much slower than the car: streams back behind it
      keep.push({
        x: carX + wx * cy + wz * sy + vx * a,
        y: vy * a - 4.9 * a * a,
        s: D - (wz * cy - wx * sy) - (speed - vs) * a,
        vx,
        vy: vy - 9.8 * a,
        vs,
        age: a,
        life: 0.18 + Math.random() * 0.22,
      });
    }
    let n = 0;
    for (const q of keep) {
      // tail = where it was ~25 ms ago relative to the car (motion streak), but never from before it
      // left the tyre
      const rel = speed - q.vs;
      const k = (1 - q.age / q.life) * 0.5;
      const z = D - q.s + z0;
      const tl = Math.min(0.025, q.age);
      this.pos.set([q.x, q.y, z, q.x - q.vx * tl, q.y - q.vy * tl, z - rel * tl], n * 6);
      this.col.set([color.r, color.g, color.b, k, color.r, color.g, color.b, 0], n * 8);
      n++;
    }
    this.p = keep;
    const g = this.lines.geometry;
    g.setDrawRange(0, n * 2);
    sendRange(g.attributes.position, n * 2);
    sendRange(g.attributes.color, n * 2);
    this.lines.visible = n > 0;

    // ---- mist: a few soft puffs that rise and spread behind the car. Born behind the bumper: a puff is a
    // 2.6 m sprite, centred on the wheel its front half would sit under the middle of the car
    this._macc += amt * 30 * dt;
    while (this._macc > 1) {
      this._macc -= 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      const wz = this.axle + 1.2; // behind the rear bumper
      this.m.push({ x: carX + side * 0.84 * cy + wz * sy, y: 0, s: D - (wz * cy - side * 0.84 * sy), vx: side * 0.6, vy: 0.6, vs: speed * 0.8, age: 0, life: 0.8 + Math.random() * 0.5 });
    }
    this.mist.begin();
    const mk = [];
    for (const q of this.m) {
      q.age += dt;
      if (q.age > q.life) continue;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.s += q.vs * dt;
      const k = 1 - q.age / q.life;
      this.mist.put(q.x, q.y, D - q.s + z0, color.r, color.g, color.b, 0.07 * k * Math.min(1, q.age * 5));
      mk.push(q);
    }
    this.m = mk;
    this.mist.end();
  }
}

// ---------------------------------------------------------------- exhaust vapour
// Soft puffs from the tailpipe, tinted red by the tail lights near the car, fading as we drive away
// from the station (stops after the pull-out).
export class Exhaust {
  constructor(scene) {
    this.pool = new Pool(scene, 120, pointsMat(1.1));
    this.p = [];
    this._acc = 0;
    this._tint = new THREE.Color(1.0, 0.35, 0.5);
    this._grey = new THREE.Color(0.75, 0.78, 0.9);
    this._c = new THREE.Color();
  }

  update(dt, D, speed, carX, yaw) {
    const amt = 1 - THREE.MathUtils.smoothstep(D, 15, 70);
    this._acc += amt * 16 * dt;
    while (this._acc > 1) {
      this._acc -= 1;
      // pipe at the rear right corner, turned with the car's heading
      const lx = 0.55;
      const lz = 2.25;
      this.p.push({
        x: carX + lx * Math.cos(yaw) + lz * Math.sin(yaw),
        y: 0.3,
        s: D - (lz * Math.cos(yaw) - lx * Math.sin(yaw)),
        vx: (Math.random() - 0.5) * 0.3,
        vy: 0.25 + Math.random() * 0.25,
        vs: speed * 0.2 - 0.6 - Math.random() * 0.5, // pushed out backwards, then left behind
        age: 0,
        life: 1.8 + Math.random() * 1.2,
      });
    }
    this.pool.begin();
    const keep = [];
    for (const q of this.p) {
      q.age += dt;
      if (q.age > q.life) continue;
      q.vy += 0.12 * dt; // warm, rises slowly
      q.vs *= 1 - 1.5 * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.s += q.vs * dt;
      const k = 1 - q.age / q.life;
      this._c.copy(this._grey).lerp(this._tint, Math.exp(-q.age * 2.5) * 0.7);
      this.pool.put(q.x, q.y, D - q.s, this._c.r, this._c.g, this._c.b, 0.16 * k * Math.min(1, q.age * 4));
      keep.push(q);
    }
    this.p = keep;
    this.pool.end();
    this.pool.points.visible = keep.length > 0;
  }
}

// ---------------------------------------------------------------- manhole steam
export class Steam {
  constructor(scene, range, spacing = 70) {
    this.range = range; // [s0, s1]
    this.spacing = spacing;
    this.pool = new Pool(scene, 14 * 24, pointsMat(3.6));
    const covers = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.55, 0.55, 0.03, 14),
      bendMaterial(new THREE.MeshStandardMaterial({ color: 0x1d1c22, roughness: 0.5, metalness: 0.6 })),
      16,
    );
    covers.frustumCulled = false;
    covers.receiveShadow = true;
    scene.add(covers);
    this.covers = covers;
    this._m = new THREE.Matrix4();
  }

  holes(D) {
    const [s0, s1] = this.range;
    const out = [];
    const i0 = Math.max(0, Math.floor((D - 30 - s0) / this.spacing));
    for (let i = i0; i < i0 + 14; i++) {
      const s = s0 + 35 + i * this.spacing;
      if (s > s1 - 20 || s > D + 440) break;
      out.push({ s, x: laneX(Math.floor(hash(i, 400) * 5)) + (hash(i, 401) - 0.5) * 1.6, i });
    }
    return out;
  }

  update(t, D, color) {
    this.pool.begin();
    let n = 0;
    for (const h of this.holes(D)) {
      this._m.makeTranslation(h.x, 0.02, D - h.s);
      this.covers.setMatrixAt(n++, this._m);
      for (let j = 0; j < 24; j++) {
        const ph = (t * 0.32 + j / 24 + hash(h.i * 31 + j, 402) * 0.08) % 1;
        const y = ph * 7;
        const dx = Math.sin(t * 0.9 + j * 1.7) * 0.4 * ph + ph * ph * 2.2; // drifts with the wind
        const a = 0.26 * Math.sin(Math.PI * ph) * (1 - ph * 0.5);
        this.pool.put(h.x + dx + (hash(j, 403) - 0.5) * 0.6, 0.3 + y, D - h.s + (hash(j, 404) - 0.5) * 0.8, color.r, color.g, color.b, a);
      }
    }
    this.covers.count = n;
    this.covers.instanceMatrix.needsUpdate = true;
    this.pool.end();
  }
}

// ---------------------------------------------------------------- fireworks
// fireworks: theme channels (live, read only) + a fixed gold and white
const FW_COLS = [ch.accent, ch.second, new THREE.Color(0xffcf5a), new THREE.Color(0xffffff), ch.third, ch.fourth];
const FW_N = 150;
const FW_LIFE = 2.2;
const FW_RISE = 0.9;

export class Fireworks {
  // beats: list of burst beats
  constructor(scene, map, beats) {
    this.map = map;
    this.pool = new Pool(scene, 6 * (FW_N + 12), pointsMat(5.5, THREE.AdditiveBlending, false));
    this.bursts = beats.map((b, k) => {
      const t = map.timeAtBeat(b);
      const side = hash(k, 505) < 0.5 ? -1 : 1;
      // launched from a rooftop beside the road: the town houses (fronts 16 m out, 17-29 m tall) or
      // the taller blocks behind them (from 50 m out, 30-52 m)
      const back = hash(k, 507) < 0.4;
      const x = side * (back ? 52 + hash(k, 501) * 16 : 18 + hash(k, 501) * 10);
      const roof = back ? 32 + hash(k, 506) * 18 : 19 + hash(k, 506) * 9;
      return {
        t,
        s: map.distanceAt(t) + 120 + hash(k, 500) * 220,
        x,
        roof,
        y: roof + 30 + hash(k, 502) * 35,
        speed: 20 + hash(k, 503) * 10,
        col: FW_COLS[k % FW_COLS.length],
        col2: FW_COLS[(k + 2) % FW_COLS.length],
        k,
      };
    });
  }

  update(t, D) {
    this.pool.begin();
    for (const b of this.bursts) {
      const age = t - b.t;
      if (age < -FW_RISE || age > FW_LIFE) continue;
      const z = D - b.s;
      if (age < 0) {
        // rocket rising with a short sparkling trail
        const u = 1 + age / FW_RISE;
        for (let j = 0; j < 10; j++) {
          const uu = Math.max(0, u - j * 0.025);
          const e = 1 - (1 - uu) ** 2;
          this.pool.put(b.x, b.roof + e * (b.y - b.roof), z, 1.6, 1.2, 0.8, 0.9 * (1 - j / 10));
        }
        continue;
      }
      const drag = 1.4;
      const reach = (1 - Math.exp(-drag * age)) / drag;
      const fade = (1 - age / FW_LIFE) ** 1.4;
      for (let j = 0; j < FW_N; j++) {
        // even directions on a sphere (fibonacci)
        const yy = 1 - (2 * (j + 0.5)) / FW_N;
        const r = Math.sqrt(1 - yy * yy);
        const th = j * 2.39996 + b.k;
        const sp = b.speed * (0.85 + 0.3 * hash(j + b.k * 999, 504));
        const px = b.x + Math.cos(th) * r * sp * reach;
        const py = b.y + yy * sp * reach - 4.5 * age * age;
        const pz = z + Math.sin(th) * r * sp * reach;
        const c = j % 3 === 0 ? b.col2 : b.col;
        const tw = age > FW_LIFE * 0.55 ? 0.5 + 0.5 * Math.sin(t * 40 + j) : 1; // crackle at the end
        const I = 2.6 * fade * tw;
        this.pool.put(px, py, pz, c.r * I, c.g * I, c.b * I, 1);
      }
      // flash at the centre in the first instant
      if (age < 0.2) this.pool.put(b.x, b.y, z, 6, 5, 4, 1 - age / 0.2);
    }
    this.pool.end();
  }
}
