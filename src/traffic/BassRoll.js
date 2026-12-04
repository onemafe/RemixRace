// The bass line as collectible vinyl records. One record per bass note (a chain of records for long
// notes), lane by pitch, placed where we will be when the note sounds. Records spin like coins and
// bob on the beat. Catching one is pure reward, never a penalty:
//   - the record pops up and flies into the car, a pink ring bursts across the asphalt,
//   - the bass of that note hits a little harder (bass layer briefly above its original level),
//   - consecutive catches grow the long-exposure light trails behind the car (streak).
// Traffic is generated so that it never sits on the bass line (see busy()).
// Jumps carry records too (addAir, from Traffic.js jumpRecords): a line of them along the arc off each
// kicker and over the car carriers' decks, caught at the height we fly / ride at. Missing one of those
// doesn't cut the streak (you only get them if you take the jump).
import * as THREE from 'three';
import { bendMaterial } from '../render/bend.js';
import { glowMat } from '../world/Factories.js';
import { laneX, AHEAD, BEHIND } from '../world/road.js';
import { APPEAR, SHOT } from './PinkCompanion.js';
import { ch } from '../theme.js';
import { whiteAlphaTexture } from '../render/canvasTex.js';
import { sendInstances } from '../render/sendInstances.js';

// pitch class -> lane: the root (C#) runs down the middle, the riff swings around it
const PC_LANE = { 1: 2, 3: 1, 4: 1, 5: 1, 6: 3, 7: 3, 8: 0, 9: 0, 10: 4, 11: 4, 0: 4, 2: 2 };
export const laneOfBass = (m) => PC_LANE[((m % 12) + 12) % 12];

const SPACING = 7; // metres between records on a long note
const MAX = 140;
const FLY = 0.25; // seconds of the pick-up animation
const CATCH_X = 1.7; // lateral reach (m)
const CATCH_Y = 1.1; // vertical reach for the records in the air (m)
const REC_Y = 0.95; // a record's height over what we drive on
const CAR_HALF_L = 2.2;
const BOOST = 0.22; // bass layer boost on a catch
const RINGS = 10;

export class BassRoll {
  constructor(scene, map) {
    this.map = map;
    // no records while the pink car is with us: the orbit camera would catch them in the shot
    const [q0, q1] = [APPEAR - 2, SHOT[1] + 6];
    this.notes = map.data.bass.filter((e) => e.b + e.d <= q0 || e.b >= q1).map((e) => {
      const t0 = map.timeAtBeat(e.b);
      const t1 = map.timeAtBeat(e.b + e.d);
      return { b: e.b, d: e.d, lane: laneOfBass(e.m), t0, t1, s0: map.distanceAt(t0), s1: map.distanceAt(t1) };
    });
    // records
    this.items = [];
    for (const n of this.notes) {
      const L = n.s1 - n.s0;
      const k = Math.max(1, Math.round(L / SPACING));
      for (let j = 0; j < k; j++) this.items.push({ s: n.s0 + ((j + 0.5) * L) / k, lane: n.lane, x: laneX(n.lane) });
    }
    this.state = new Uint8Array(this.items.length); // 0 ahead, 1 caught, 2 missed
    this.tCaught = new Float32Array(this.items.length);
    this.firstT = this.notes.length ? this.notes[0].t0 : 0;
    this.lastT = this.notes.length ? this.notes[this.notes.length - 1].t1 : 0;
    this._lastT = -1;
    this._lastCatch = -1e9;
    this.streak = 0; // 0..1, grows with consecutive catches -> light trails

    // vinyl = glossy black disc + glowing label + neon rim (instanced, faces the camera, spins on Y)
    const disc = new THREE.CylinderGeometry(0.55, 0.55, 0.035, 32).rotateX(Math.PI / 2);
    const label = new THREE.CylinderGeometry(0.2, 0.2, 0.045, 24).rotateX(Math.PI / 2);
    const rim = new THREE.TorusGeometry(0.55, 0.028, 6, 40);
    const discMat = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x050508, roughness: 0.18, metalness: 0.85 }));
    const mk = (g, m) => {
      const mesh = new THREE.InstancedMesh(g, m, MAX);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      return mesh;
    };
    this.discs = mk(disc, discMat);
    this.labels = mk(label, glowMat(0xffffff, 1));
    this.rims = mk(rim, glowMat(0xffffff, 1));
    for (const m of [this.labels, this.rims]) m.setColorAt(0, new THREE.Color());

    // shock rings on the asphalt
    this.ringMat = glowMat('accent', 1, {
      map: ringTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.rings = [];
    for (let i = 0; i < RINGS; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.ringMat.clone());
      m.material.onBeforeCompile = this.ringMat.onBeforeCompile;
      m.frustumCulled = false;
      m.visible = false;
      m.userData = { s: 0, x: 0, t: -1e9 };
      scene.add(m);
      this.rings.push(m);
    }
    this._ring = 0;

    this._m = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    this._pink = ch.accent; // live theme channels (read only)
    this._soft = ch.accentSoft;
    this._white = new THREE.Color(0xfff2f8);
  }

  // is a bass note sitting in this lane around this beat? (traffic keeps out of it)
  busy(lane, beat, before = 0.6, after = 0.9) {
    for (const n of this.notes) {
      if (n.b > beat + after) break;
      if (n.lane === lane && n.b + n.d > beat - before) return true;
    }
    return false;
  }

  // bass layer level for the mixer: 1 = as in the original, a short boost after each catch
  bassLevel(t) {
    return 1 + BOOST * Math.exp(-Math.max(0, t - this._lastCatch) * 5);
  }

  // records over the jumps: [{ s, x, y (record height) }]
  addAir(list) {
    for (const a of list) this.items.push({ s: a.s, lane: -1, x: a.x, y: a.y });
    this.items.sort((a, b) => a.s - b.s);
    this.state = new Uint8Array(this.items.length);
    this.tCaught = new Float32Array(this.items.length);
    this._lastT = -1; // (resync on the next update)
  }

  _resync(D) {
    this.items.forEach((it, i) => {
      this.state[i] = it.s < D - CAR_HALF_L ? 2 : 0;
    });
    this.streak = 0;
    this._lastCatch = -1e9;
    for (const r of this.rings) r.visible = false;
  }

  update(t, D, playerX, dt, beat, playerY = 0) {
    const ts = this.map.st(t); // edit time: a short-edit cut is not a seek
    if (Math.abs(ts - this._lastT) > 0.4) this._resync(D);
    this._lastT = ts;
    this.streak = Math.max(0, this.streak - dt * 0.12);

    const bob = Math.sin(beat * Math.PI * 2) * 0.08;
    let n = 0;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const rel = it.s - D; // + ahead
      if (rel < -BEHIND) {
        if (this.state[i] === 0) this.state[i] = 2;
        continue;
      }
      if (rel > AHEAD) break;

      // catch / miss
      const air = it.y !== undefined;
      if (this.state[i] === 0) {
        const reachY = air ? Math.abs(playerY + REC_Y - it.y) < CATCH_Y : playerY < 2.2;
        if (Math.abs(rel) < CAR_HALF_L && Math.abs(playerX - it.x) < CATCH_X && reachY) {
          this.state[i] = 1;
          this.tCaught[i] = t;
          this._lastCatch = t;
          this.streak = Math.min(1, this.streak + 0.12);
          this._spawnRing(it.s, playerX, t);
        } else if (rel < -CAR_HALF_L) {
          this.state[i] = 2;
          if (!air) this.streak = Math.max(0, this.streak - 0.2);
        }
      }

      // draw
      const st = this.state[i];
      let x = it.x;
      let y = (air ? it.y : REC_Y) + bob;
      let z = -rel;
      let sc = 1;
      let glow = 1;
      if (st === 1) {
        const p = (t - this.tCaught[i]) / FLY;
        if (p >= 1) continue;
        x = it.x + (playerX - it.x) * p;
        y += p * 0.9;
        z = THREE.MathUtils.lerp(-rel, 0, p);
        sc = (1 - p) * (1 + 0.6 * Math.sin(Math.PI * p));
        glow = 0.8;
      } else if (st === 2) {
        glow = 0.25;
      }
      this._e.set(0, t * 5 + it.s * 0.37, 0);
      this._q.setFromEuler(this._e);
      this._m.compose(this._p.set(x, y, z), this._q, this._s.setScalar(sc));
      this.discs.setMatrixAt(n, this._m);
      this.labels.setMatrixAt(n, this._m);
      this.rims.setMatrixAt(n, this._m);
      this.labels.setColorAt(n, this._c.copy(this._pink).multiplyScalar(2.2 * glow));
      this.rims.setColorAt(n, this._c.copy(this._soft).multiplyScalar(1.3 * glow));
      if (++n >= MAX) break;
    }
    for (const m of [this.discs, this.labels, this.rims]) {
      m.count = n;
      sendInstances(m);
    }

    // rings expand and fade where the record was caught (they stay on the road and slide back)
    for (const r of this.rings) {
      const age = t - r.userData.t;
      if (age > 0.6 || age < 0) {
        r.visible = false;
        continue;
      }
      const k = age / 0.6;
      r.visible = true;
      r.position.set(r.userData.x, 0.05, D - r.userData.s);
      r.scale.setScalar(2 + k * 9);
      r.material.color.copy(this._pink).multiplyScalar(0.6 * (1 - k) ** 2);
    }
  }

  _spawnRing(s, x, t) {
    const r = this.rings[this._ring++ % RINGS];
    r.userData.s = s;
    r.userData.x = x;
    r.userData.t = t;
  }
}

// thin bright ring with a soft falloff
let _ringTex = null;
function ringTexture() {
  if (_ringTex) return _ringTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.72, 'rgba(255,255,255,0)');
  grd.addColorStop(0.86, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  _ringTex = whiteAlphaTexture(c);
  return _ringTex;
}
