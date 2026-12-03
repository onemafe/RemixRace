// The pink car in the break. In normal play (chase camera) she comes up from behind in the next lane,
// overtakes a little and settles alongside; only then the camera cuts into the orbit shot (SHOT).
// She keeps one lane beside us (moving away when we steer towards her, so we "dance"), blinks her
// headlights on the guitar notes, and after the shot speeds off up the bridge. Purely visual (no
// collisions). Everything is a function of song position.
import * as THREE from 'three';
import { loadModel, makeShadowMaterial } from '../world/Factories.js';
import { LANE_W, ROAD_HALF } from '../world/road.js';
import { wiperAngle } from '../fx/Rain.js';

const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const R = 0.35;
// The scene, slow enough to read:
//   222      the orbit shot cuts in, the camera swings round the two cars (ORBIT)
//   233      she winks: the pop-up facing the camera tips down and sinks into its bay (lid flush), stays
//            shut a moment, then lifts out and tips up again (posePopup: a motor-driven linkage)
//   ..236.5  a pause, her headlights steady
//   236.5    two slow flashes of the headlights, a beat apart (on guitar notes)
//   ..240    another pause, then the shot hands back to the chase camera and she speeds off
export const SHOT = [222, 240];
export const ORBIT = [222, 236]; // the camera's swing; after it, a slow drift to the end of the shot
export const APPEAR = 212; // beat she enters from behind the camera (the break's calm traffic is gone by then)
// the wink, on the guitar note at 233.0, when the orbit has swung round to a front three-quarter view
// (earlier the camera sees her side-on)
const WINK = 232.95; // beat the lamp starts to sink
const WINK_DOWN = 1.0; // beats to close (~0.5 s, a real pop-up motor's pace)
const WINK_HOLD = 0.4; // beats shut
const WINK_UP = 1.1; // beats to rise again
const FLASHES = [236.55, 237.56]; // the headlight flashes after the wink (guitar notes)
// beats she takes to speed off after the shot (600 m ahead, out of sight, by the end of it)
const LEAVE = 13;

// A pop-up motor: it spins up quickly, runs at a steady pace and stops hard on its end stop, so the
// travel is a trapezoid in speed (ramps of RAMP at each end), not a soft ease.
const RAMP = 0.18;
function motor(x) {
  x = THREE.MathUtils.clamp(x, 0, 1);
  const v = 1 / (1 - RAMP); // cruise speed
  if (x < RAMP) return (0.5 * v * x * x) / RAMP;
  if (x > 1 - RAMP) return 1 - (0.5 * v * (1 - x) ** 2) / RAMP;
  return 0.5 * v * RAMP + v * (x - RAMP);
}
// the wink of one lamp: [travel 0 shut .. 1 up, beats since it last hit an end stop, which stop]
function winkTravel(beat) {
  const d1 = WINK + WINK_DOWN;
  const u0 = d1 + WINK_HOLD;
  const u1 = u0 + WINK_UP;
  if (beat < WINK) return [1, 99, 'up'];
  if (beat < d1) return [1 - motor((beat - WINK) / WINK_DOWN), 0, null];
  if (beat < u0) return [0, beat - d1, 'shut'];
  if (beat < u1) return [motor((beat - u0) / WINK_UP), 0, null];
  return [1, beat - u1, 'up'];
}

// Pose a pop-up from its travel. The pod node is exported shut in the bonnet frame (local Y along the
// bonnet, local Z its normal) with the linkage in rr_pop (build_pink_car.py): it lifts out of its bay
// along local Z and tips back about local X, the lift leading the turn (opening: rises, then tips;
// closing: tips down, then sinks into the bay). On the end stops the linkage rings a little: the pod
// rocks on its arm when it arrives up, and bumps on its rubber stop when it lands shut.
const _popQ = new THREE.Quaternion();
const _popV = new THREE.Vector3();
const _xAxis = new THREE.Vector3(1, 0, 0);
function posePopup(p, travel, since, stop, spb) {
  const o = p.obj;
  const rr = o.userData.rr_pop;
  p.base ??= { pos: o.position.clone(), quat: o.quaternion.clone() };
  const lift = ss(0, 1 - rr.lead, travel);
  const turn = ss(rr.lead, 1, travel);
  const s = since * spb; // seconds since the stop
  const ring = Math.exp(-s * 9) * Math.sin(s * 38);
  const rock = stop === 'up' ? 0.035 * ring : 0; // rad on the arm
  const bump = stop === 'shut' ? 0.004 * Math.max(0, ring) : 0; // m off the stop
  _popV.set(0, rr.lift * lift + bump, 0).applyQuaternion(p.base.quat);
  o.position.copy(p.base.pos).add(_popV);
  o.quaternion.copy(p.base.quat).multiply(_popQ.setFromAxisAngle(_xAxis, rr.angle * turn + rock));
}

export class PinkCompanion {
  constructor(scene, map, start = 192) {
    this.map = map;
    this.B = start; // break start (beat)
    this.car = new THREE.Group();
    this.car.visible = false;
    loadModel(`${import.meta.env.BASE_URL}models/pink_car.glb`, this.car);
    scene.add(this.car);
    // fake contact shadow (separate mesh: loadModel replaces the car group's children)
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 5.5).rotateX(-Math.PI / 2), makeShadowMaterial(0.85));
    this.shadow.position.y = 0.025;
    this.shadow.renderOrder = -1;
    this.shadow.frustumCulled = false;
    this.shadow.visible = false;
    scene.add(this.shadow);
    // her headlights on the road (like ours in main.js): a spot light of her own, outside the car group
    // (loadModel replaces its children). Always in the scene, dark while she's away: switching it on
    // and off would change the light count and recompile every lit shader.
    this.beam = new THREE.SpotLight(0xfff0f6, 0, 70, 0.42, 0.6, 1.5);
    this.beam.target = new THREE.Object3D();
    scene.add(this.beam, this.beam.target);
    this.x = 0;
    this.vx = 0;
    // headlights blink on the guitar until just before the wink, then hold still for it; after it only
    // the two scripted flashes
    this.notes = map.data.guitar.filter((e) => e.b >= start && e.b < WINK - 0.5).map((e) => map.timeAtBeat(e.b));
    this.flashes = FLASHES.map((b) => map.timeAtBeat(b));
    this._q = new THREE.Quaternion();
    this._y = new THREE.Vector3(0, 1, 0);
  }

  // z offset (world z; negative = ahead of us) as a function of beat:
  //   APPEAR..: comes up from 40 m behind (out of shot), overtakes to ~5 m ahead
  //   ..SHOT  : drops back alongside, so the cut finds her right beside us
  //   SHOT    : slow drift forward during the orbit, then she accelerates away and is gone
  zAt(beat) {
    const [a, b] = SHOT;
    let z = 40 - 45 * ss(APPEAR, a - 2.5, beat) + 3.5 * ss(a - 3, a, beat);
    z -= 2.5 * ss(a, b, beat);
    z -= 600 * ss(b, b + LEAVE, beat) ** 2;
    return z;
  }

  // her speed along the road (m/s), from ours and how fast her offset from us changes
  speedAt(beat, ourSpeed) {
    const dzdb = (this.zAt(beat + 0.05) - this.zAt(beat - 0.05)) / 0.1;
    return Math.max(0, ourSpeed - dzdb / this.map.spb);
  }

  get active() {
    return this.car.visible;
  }

  update(dt, t, beat, D, playerX) {
    const vis = beat >= APPEAR && beat < SHOT[1] + LEAVE;
    this.car.visible = vis;
    this.shadow.visible = vis;
    if (!vis) {
      this.beam.intensity = 0;
      this._wasVis = false;
      return;
    }
    // one lane beside us, on the side with room (chosen when she appears, then kept)
    if (!this._wasVis) {
      this.side = playerX > 0 ? -1 : 1;
      this.x = THREE.MathUtils.clamp(playerX + this.side * LANE_W, -(ROAD_HALF - 1.2), ROAD_HALF - 1.2);
      this.vx = 0;
    }
    this._wasVis = true;
    const z = this.zAt(beat);
    const lim = ROAD_HALF - 1.2;
    let target = THREE.MathUtils.clamp(playerX + this.side * LANE_W, -lim, lim);
    // while she's still behind us and we've moved to the road edge on her side, she takes the other side
    if (z > 6 && Math.abs(target - playerX) < LANE_W * 0.7) {
      this.side = -this.side;
      target = THREE.MathUtils.clamp(playerX + this.side * LANE_W, -lim, lim);
    }
    if (dt > 0) {
      const k = 40;
      const a = k * (target - this.x) - 2 * Math.sqrt(k) * this.vx;
      this.vx += a * dt;
      this.x += this.vx * dt;
    }
    this.car.position.set(this.x, 0, z);
    this.car.rotation.y = THREE.MathUtils.clamp(-Math.atan2(this.vx, 30), -0.3, 0.3);
    this.shadow.position.set(this.x, 0.025, z);
    this.shadow.rotation.y = this.car.rotation.y;

    const w = this.car.userData.wheels;
    if (w) for (const wh of Object.values(w)) wh.rotation.x = -(D - z) / R;
    for (const wp of this.car.userData.wipers ?? []) {
      wp.obj.quaternion.copy(wp.base).multiply(this._q.setFromAxisAngle(this._y, wiperAngle(beat + 0.5, wp.rear)));
    }
    // pop-up headlights: up while she drives; the one facing the orbit camera winks (the camera
    // circles on her outer side, so that lamp is the one in full view: she winks at the player)
    const pods = this.car.userData.popups;
    if (pods) {
      const near = this.side > 0 ? 'R' : 'L'; // she's on our right -> camera on her right
      for (const [k, p] of Object.entries(pods)) {
        const [travel, since, stop] = k === near ? winkTravel(beat) : [1, 99, 'up'];
        if (p.obj.userData.rr_pop) posePopup(p, travel, since, stop, this.map.spb);
        else p.obj.rotation.x = p.closed * (1 - travel); // an old export: a plain hinge
      }
    }
    // headlights blink on the guitar (one glow material per lamp mesh)
    if (!this._heads?.length) {
      this._heads = [];
      this.car.traverse((o) => o.isMesh && [].concat(o.material).forEach((m) => m.name === 'Glow_Head' && !this._heads.includes(m) && this._heads.push(m)));
    }
    if (this._heads.length) {
      let last = -1e9;
      for (const n of this.notes) if (n <= t) last = n;
      let fl = -1e9;
      for (const n of this.flashes) if (n <= t) fl = n;
      // the flashes: brighter, and a slower fade so each one reads on its own
      const k = 0.35 + 3.5 * Math.exp(-(t - last) * 6) + 5 * Math.exp(-(t - fl) * 3.2);
      for (const m of this._heads) m.color.copy(m.userData.baseColor).multiplyScalar(k);
      this._blink = k / 0.35;
    }
    // the light on the road: from her nose ahead along her heading, as bright as ours, flaring with
    // the blinks
    const yaw = this.car.rotation.y;
    const fwd = (d) => [this.x - Math.sin(yaw) * d, z - Math.cos(yaw) * d];
    const [bx, bz] = fwd(2.0);
    const [tx, tz] = fwd(30);
    this.beam.position.set(bx, 0.7, bz);
    this.beam.target.position.set(tx, 0, tz);
    this.beam.target.updateMatrixWorld();
    this.beam.intensity = 30 * Math.min(2.5, 0.6 + 0.4 * (this._blink ?? 1));
  }
}
