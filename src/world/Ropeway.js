// A gondola ropeway across the serpentine (we pass under it on bar 28, a while after the board of
// "В отражении фар твои ногти блестят" and before the tunnel): it comes up out of the valley
// on the right, crosses high over the road and climbs to a top station on a peak on the left.
//   two haul ropes (one up, one down), two lattice pylons with red aviation lamps, two lit stations
//   cabins : a dozen per rope, moving at a steady pace (a function of song time, so seeking just
//            works). Their windows are warm and cosy; each guitar note lights one of the cabins near the
//            road brighter (alternating ropes), the way the notes switch the gas station on; on the
//            kick they all give a little swing on their grips
//   rope lights : a string of small lamps along both ropes; on every kick a pink pulse sets off along
//            each, uphill on the up rope and downhill on the down rope, two beats from end to end (so
//            two are always under way); the stations' glass breathes with the open hats
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bendMaterial } from '../render/bend.js';
import { ch } from '../theme.js';
import { glowMat, setGlow } from './Factories.js';
import { mountainGeometry, fadeIntoSky, PEAK_ORDER } from './Mountains.js';
import { AHEAD } from './road.js';

const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));
// the song beat we pass under the ropes (bar 28, the serpentine): ~8 beats after we drive under the
// board of "В отражении фар твои ногти блестят" (Billboards: 70% into the line, beat ~104) and 8
// before the tunnel (120). The paraglider over the valley (Vignettes) is passed at beat 98, well
// before the ropes, so they never meet
const CROSS_BEAT = 112;
// rope profile across the road (x, y): top station, left pylon, right pylon (down in the valley), valley station
const PTS = [
  [-212, 84],
  [-70, 48],
  [80, 22],
  [300, -58],
];
const SAG = 0.025; // of the span
const TRACK_Z = [-4, 4]; // up rope (cabins go left, uphill), down rope
const PER_ROPE = 12;
const SPEED = 6; // m/s
const RING = 1.1; // flash decay per beat
const BODY_COLS = [0xf3e7d6, 0xf08aa6, 0xf2a07a, 0xf3e7d6, 0xe86f8e, 0x8fcfd3];
const BEAD_STEP = 6; // m between the rope lamps
const PULSE_BEATS = 2; // a pulse's run from one station to the other
const PULSE_W = 0.035; // its half-width, of the span

export function ropeY(x) {
  for (let i = 0; i < PTS.length - 1; i++) {
    const [xa, ya] = PTS[i];
    const [xb, yb] = PTS[i + 1];
    if (x <= xb || i === PTS.length - 2) {
      const p = Math.min(1, Math.max(0, (x - xa) / (xb - xa)));
      return ya + (yb - ya) * p - 4 * SAG * (xb - xa) * p * (1 - p);
    }
  }
  return 0;
}

// a box stretched between two points (a lattice member)
function member(a, b, t) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.BoxGeometry(t, d.length(), t);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  return g;
}

// lattice pylon, foot at y = 0, top at h: four tapered legs, ring braces, X bracing, a cross-arm over
// both ropes with the sheave boxes
function pylonGeometry(h) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const bot = 3.4;
  const top = 1.0;
  const at = (y) => bot + (top - bot) * (y / h);
  const gs = [];
  const corners = [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ];
  for (const [sx, sz] of corners) gs.push(member(V(sx * bot, 0, sz * bot), V(sx * top, h, sz * top), 0.45));
  const rings = Math.max(3, Math.round(h / 9));
  for (let r = 1; r <= rings; r++) {
    const y0 = (h * (r - 1)) / rings;
    const y1 = (h * r) / rings;
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k];
      const [bx, bz] = corners[(k + 1) % 4];
      gs.push(member(V(ax * at(y1), y1, az * at(y1)), V(bx * at(y1), y1, bz * at(y1)), 0.22));
      gs.push(member(V(ax * at(y0), y0, az * at(y0)), V(bx * at(y1), y1, bz * at(y1)), 0.14));
    }
  }
  gs.push(new THREE.BoxGeometry(1.2, 0.9, 11).translate(0, h + 0.2, 0)); // cross-arm
  for (const z of TRACK_Z) gs.push(new THREE.BoxGeometry(2.6, 0.9, 0.7).translate(0, h + 1.0, z)); // sheaves
  return mergeGeometries(gs.map((g) => g.toNonIndexed()));
}

export class Ropeway {
  constructor(world, map) {
    const { scene } = world;
    this.map = map;
    this.s = map.distanceAt(map.timeAtBeat(CROSS_BEAT));
    this.root = new THREE.Group();
    this.root.name = 'Ropeway';
    scene.add(this.root);

    const steel = std({ color: 0x5b5a6b, roughness: 0.6, metalness: 0.3 });
    const rope = std({ color: 0x1b1a24, roughness: 0.5, metalness: 0.4 });
    const wall = std({ color: 0x4a4256, roughness: 0.85 });
    const roof = std({ color: 0xb4465a, roughness: 0.6 });

    // ropes: a thin tube along the profile, per track
    const xs = [];
    for (let x = PTS[0][0]; x <= PTS[3][0]; x += 3) xs.push(x);
    for (const z of TRACK_Z) {
      const curve = new THREE.CatmullRomCurve3(xs.map((x) => new THREE.Vector3(x, ropeY(x) + 0.35, z)));
      this.root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, xs.length * 2, 0.09, 5), rope));
    }

    // rope lamps: small beads on both ropes (instanced, a colour each: the pulses, update())
    const beadX = [];
    for (let x = PTS[0][0] + 16; x <= PTS[3][0] - 16; x += BEAD_STEP) beadX.push(x);
    this.beadX = beadX;
    this.beads = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.34, 0.34, 0.34),
      bendMaterial(new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false })),
      beadX.length * TRACK_Z.length,
    );
    {
      const d = new THREE.Object3D();
      let i = 0;
      for (const z of TRACK_Z) {
        for (const x of beadX) {
          d.position.set(x, ropeY(x) + 0.35, z);
          d.updateMatrix();
          this.beads.setMatrixAt(i, d.matrix);
          this.beads.setColorAt(i++, new THREE.Color());
        }
      }
    }
    this.root.add(this.beads);

    // pylons (+ a red aviation lamp each, a slow blink)
    this.lamps = [];
    const pylon = (x, foot) => {
      const h = PTS.find((p) => p[0] === x)[1] - foot - 0.8;
      const m = new THREE.Mesh(pylonGeometry(h), steel);
      m.position.set(x, foot, 0);
      this.root.add(m);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), glowMat(0xff2a3a, 1, { fog: false }));
      lamp.position.set(x, foot + h + 1.9, 0);
      this.root.add(lamp);
      this.lamps.push(lamp);
    };
    pylon(-70, -1);
    pylon(80, -75); // the valley floor (Ground: the cliff drop sinks 75 m)

    // stations: a house with a lit glass front on a plinth, the rope runs into it
    this.winMats = [];
    const station = (x, floor, plinth, face) => {
      const g = new THREE.Group();
      g.position.set(x, floor, 0);
      const box = (m, w, h, d, px, py, pz) => {
        const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
        o.position.set(px, py, pz);
        g.add(o);
        return o;
      };
      if (plinth > 0) box(wall, 20, plinth, 18, 0, -plinth / 2, 0);
      box(wall, 24, 9, 16, 0, 4.5, 0);
      box(roof, 26, 1.1, 18, 0, 9.4, 0);
      const win = glowMat('window', 1.3, { fog: false });
      this.winMats.push(win);
      box(win, 0.3, 4.2, 13, face * 12.05, 5.6, 0); // the glass front towards the road
      box(win, 18, 1.6, 0.3, 0, 5.8, 8.05); // a band of windows along each side
      box(win, 18, 1.6, 0.3, 0, 5.8, -8.05);
      this.root.add(g);
    };
    station(PTS[0][0] + 2, PTS[0][1] - 6, 40, 1);
    station(PTS[3][0] - 2, PTS[3][1] - 6, 11, -1); // on a plinth up from the valley floor (-75)

    // the peak the top station stands on (the near peaks keep clear of the ropeway: Mountains.js)
    const peakMat = fadeIntoSky(std({ color: 0x3a4466, roughness: 0.95, flatShading: true, vertexColors: true }));
    const peak = new THREE.Mesh(mountainGeometry(1), peakMat);
    peak.scale.set(320, 230, 260);
    peak.position.set(-330, -6, -40);
    peak.rotation.y = 0.7;
    peak.renderOrder = PEAK_ORDER;
    this.root.add(peak);

    // cabins (instanced): body, roof + floor skirt, hanger + grip, window band (per-instance colour)
    const n = PER_ROPE * TRACK_Z.length;
    const bodyGeo = new THREE.BoxGeometry(3.0, 2.3, 2.4).translate(0, -5.2, 0);
    const trimGeo = mergeGeometries([
      new THREE.BoxGeometry(3.3, 0.35, 2.7).translate(0, -3.9, 0),
      new THREE.BoxGeometry(2.8, 0.3, 2.2).translate(0, -6.5, 0),
      new THREE.BoxGeometry(0.14, 3.6, 0.14).translate(0, -1.9, 0),
      new THREE.BoxGeometry(0.9, 0.45, 0.45),
    ]);
    const winGeo = new THREE.BoxGeometry(3.06, 0.95, 2.46).translate(0, -4.95, 0);
    this.winMat = bendMaterial(new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }));
    const mk = (g, m) => {
      const im = new THREE.InstancedMesh(g, m, n);
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(im);
      return im;
    };
    this.bodies = mk(bodyGeo, std({ color: 0xffffff, roughness: 0.5 }));
    this.trims = mk(trimGeo, std({ color: 0x2a2833, roughness: 0.5, metalness: 0.4 }));
    this.wins = mk(winGeo, this.winMat);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      this.bodies.setColorAt(i, c.set(BODY_COLS[(i * 5) % BODY_COLS.length]));
      this.wins.setColorAt(i, c.set(1, 1, 1));
    }

    // guitar notes: the time of each (cabin positions at that moment pick which cabin it lights)
    this.notes = map.data.guitar.map((e, k) => {
      const t = map.timeAtBeat(e.b);
      const track = k % 2;
      const near = this._nearest(track, t);
      return { b: e.b, v: e.v, idx: track * PER_ROPE + ((near + ((k >> 1) % 3) - 1 + PER_ROPE) % PER_ROPE) };
    });
    this.flash = new Float32Array(n);

    this.root.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = false;
      o.frustumCulled = false;
    });
    this._d = new THREE.Object3D();
    this._c = new THREE.Color();
  }

  // x of cabin j on a track at song time t
  _x(track, j, t) {
    const x0 = PTS[0][0] + 2;
    const L = PTS[3][0] - 2 - x0;
    const u = (((t * SPEED + (j * L) / PER_ROPE) % L) + L) % L;
    return track === 0 ? x0 + L - u : x0 + u; // up rope: from the valley to the top
  }

  _nearest(track, t) {
    let best = 0;
    for (let j = 1; j < PER_ROPE; j++) if (Math.abs(this._x(track, j, t)) < Math.abs(this._x(track, best, t))) best = j;
    return best;
  }

  update(c, D) {
    const rel = this.s - D;
    this.root.visible = rel > -200 && rel < AHEAD + 260;
    if (!this.root.visible) return;
    this.root.position.z = -rel;

    // flashes from the guitar notes of the last few beats
    this.flash.fill(0);
    for (const e of this.notes) {
      const age = c.beat - e.b;
      if (age < 0) break;
      if (age > 4) continue;
      this.flash[e.idx] = Math.max(this.flash[e.idx], (0.6 + e.v) * Math.exp(-age * RING));
    }

    const d = this._d;
    const col = this._c;
    const ends = [PTS[0][0] + 2, PTS[3][0] - 2];
    for (let track = 0; track < TRACK_Z.length; track++) {
      for (let j = 0; j < PER_ROPE; j++) {
        const i = track * PER_ROPE + j;
        const x = this._x(track, j, c.t);
        // tucked away inside the stations at either end
        const inside = Math.min(x - ends[0], ends[1] - x);
        const k = THREE.MathUtils.smoothstep(inside, 3, 9);
        d.position.set(x, ropeY(x) + 0.35, TRACK_Z[track]);
        // a gentle swing under the grip, and a kick of it on the beat (the two ropes swing apart)
        d.rotation.set(0, 0, Math.sin(c.t * 1.3 + i * 1.7) * 0.03 + (track ? 1 : -1) * 0.07 * (c.pulse ?? 0));
        d.scale.setScalar(Math.max(k, 1e-3));
        d.updateMatrix();
        this.bodies.setMatrixAt(i, d.matrix);
        this.trims.setMatrixAt(i, d.matrix);
        this.wins.setMatrixAt(i, d.matrix);
        const f = this.flash[i];
        col.copy(ch.window).multiplyScalar(1.15).lerp(ch.accentSoft, Math.min(1, f * 0.6)).multiplyScalar(1 + f * 2.6);
        this.wins.setColorAt(i, col);
      }
    }
    for (const m of [this.bodies, this.trims, this.wins]) m.instanceMatrix.needsUpdate = true;
    this.wins.instanceColor.needsUpdate = true;

    // rope lamps: a dim string, with a pulse setting off on every kick (none without a kick)
    const SPAN = PTS[3][0] - PTS[0][0];
    const ph = c.beat - Math.floor(c.beat);
    let bi = 0;
    for (let track = 0; track < TRACK_Z.length; track++) {
      for (const x of this.beadX) {
        // u: along the run, 0 where the pulses set off (the valley on the up rope, the top on the down)
        const u = track === 0 ? (PTS[3][0] - x) / SPAN : (x - PTS[0][0]) / SPAN;
        let p = 0;
        if (c.kick) {
          for (let a = ph; a < PULSE_BEATS; a += 1) {
            const du = (u - a / PULSE_BEATS) / PULSE_W;
            p += Math.exp(-du * du) * (1 - 0.35 * (a / PULSE_BEATS));
          }
        }
        col.copy(ch.accentSoft).multiplyScalar(0.35).lerp(ch.accent, Math.min(1, p)).multiplyScalar(1 + 3 * p);
        this.beads.setColorAt(bi++, col);
      }
    }
    this.beads.instanceColor.needsUpdate = true;
    // the stations' glass breathes with the open hats
    for (const m of this.winMats) setGlow(m, 1.3 + 0.9 * (c.hat ?? 0));

    // aviation lamps: a slow blink, out of step
    this.lamps.forEach((l, k) => setGlow(l.material, Math.sin(c.t * 2.0 + k * 2.4) > 0.55 ? 2.2 : 0.25));
  }
}
