// Camera, as a function of song position (so it is seek-safe), with three shots:
//   intro  : 3/4 front view of the parked car, orbits round to the chase position as the car pulls out
//   chase  : behind and above, lags softly behind lateral moves, no roll, lens widens with speed
//   ending : once parked, a slow crane up and back over the two cars
import * as THREE from 'three';
import { MAX_SPEED, KICK_IN } from '../core/TrackMap.js';
import { SHOT } from '../traffic/PinkCompanion.js';
import { elev } from '../render/bend.js';

const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

const HOLD = [0, 16]; // beats: slow arc + push-in on the parked car
// beats: orbit from front to chase as the car pulls out; it lands behind the car exactly on the first
// kick, as the letterbox snaps open and the player gets control
const INTRO = [16, KICK_IN];
const HOLD_OVERLAP = 10; // beats the hold drift keeps easing out into the orbit
const ORBIT_FROM = -2.35; // radians around the car (0 = straight behind)
const CRANE_AFTER_STOP = [4, 60]; // beats after the car stops: final crane
const ARRIVE = [100, 10]; // metres before the stop: the chase camera slides right to frame the pink car
const ARRIVE_CAM_X = 2.6; // camera x relative to our car once arrived (pink car is one stall, 3.6 m, right)
const PAIR_MID = 1.8; // look-at point: between us and the pink car

export class CameraRig {
  constructor(camera, player, map) {
    this.camera = camera;
    this.player = player;
    this.map = map;
    this.chase = new THREE.Vector3(player.x * 0.9, 3.1, 8.2);
    this.lookX = this.chase.x;
    this._pos = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._orbit = new THREE.Vector3();
  }

  // how much the chase camera follows the car sideways: more while manoeuvring in the lots
  _follow(D) {
    const end = this.map.endDistance;
    return 0.9 - 0.3 * ss(40, 150, D) + 0.3 * ss(end - 160, end - 60, D);
  }

  update(dt, beat, D, speed, pulse) {
    const cam = this.camera;
    const p = this.player;

    // --- chase pose (stateful smoothing on x only) ---
    // while we pull into the end lot, the camera eases out to the right of our car and aims between
    // the two stalls, so the parked pink car comes into frame before we stop (distance-driven)
    const follow = this._follow(D);
    const end = this.map.endDistance;
    const arrive = ss(end - ARRIVE[0], end - ARRIVE[1], D);
    const camX = THREE.MathUtils.lerp(p.x * follow, p.x + ARRIVE_CAM_X, arrive);
    const lookX = THREE.MathUtils.lerp(p.x * follow, p.x + PAIR_MID, arrive);
    if (dt === 0 || Math.abs(D - (this._lastD ?? D)) > 50) {
      // paused / seek: snap, no drift
      this.chase.x = camX;
      this.lookX = lookX;
    }
    this._lastD = D;
    this.chase.x += (camX - this.chase.x) * (1 - Math.exp(-3 * dt));
    this.lookX += (lookX - this.lookX) * (1 - Math.exp(-4 * dt));
    this._pos.copy(this.chase);
    this._look.set(this.lookX, 1.2, -18);
    let fov = 58 + (speed / MAX_SPEED) * 16 + pulse * 0.8;

    // --- intro orbit: blends into the chase pose ---
    const ib = this.map.introBeat(beat); // short edit: the intro is compressed
    const k = ss(INTRO[0], INTRO[1], ib);
    if (k < 1) {
      // establishing shot: drift slowly round the parked car and push in, then orbit to the chase.
      // The drift eases out past HOLD[1] while the orbit eases in, so the camera never stops between.
      const hold = THREE.MathUtils.clamp((ib - HOLD[0]) / (HOLD[1] + HOLD_OVERLAP - HOLD[0]), 0, 1);
      const hk = 1 - (1 - hold) * (1 - hold);
      const th = (ORBIT_FROM - 0.45 * (1 - hk)) * (1 - k);
      const r = 12 - 2.5 * hk - 1.3 * k;
      const h = 1.1 + 0.15 * hk + 1.85 * k;
      this._orbit.set(p.x + Math.sin(th) * r, h, Math.cos(th) * r);
      const w = ss(0.55, 1, k); // last part of the move lands exactly on the chase pose
      this._pos.lerpVectors(this._orbit, this._pos, w);
      const lookW = ss(0.25, 1, k);
      this._look.set(
        THREE.MathUtils.lerp(p.x, this._look.x, lookW),
        THREE.MathUtils.lerp(0.9, this._look.y, lookW),
        THREE.MathUtils.lerp(0, this._look.z, lookW),
      );
      fov = THREE.MathUtils.lerp(44, fov, k);
    }

    // --- break: a 2-bar orbit around us and the pink car, driving side by side ---
    const pc = this.companion;
    if (pc && pc.active) {
      // hard cut in (she appears with the shot), smooth hand-back to the chase camera
      const w = (beat >= SHOT[0] ? 1 : 0) * (1 - ss(SHOT[1] - 1, SHOT[1] + 1, beat));
      if (w > 0) {
        const mx = (p.x + pc.x) / 2;
        const mz = pc.car.position.z / 2;
        const side = Math.sign(pc.x - p.x) || 1;
        const th = THREE.MathUtils.lerp(0.55, 2.25, ss(SHOT[0], SHOT[1], beat));
        const R = 9.5;
        this._orbit.set(mx + side * Math.sin(th) * R, 1.7, mz + Math.cos(th) * R);
        this._pos.lerp(this._orbit, w);
        this._look.lerp(new THREE.Vector3(mx, 0.8, mz), w);
        fov = THREE.MathUtils.lerp(fov, 48, w);
      }
    }

    // --- ending crane ---
    const stop = this.map.stopBeat;
    const c = ss(stop + CRANE_AFTER_STOP[0], stop + CRANE_AFTER_STOP[1], beat);
    if (c > 0) {
      // the chase camera already framed the pair on the way in; now a slow, high crane up and back,
      // centring on the pair as it rises, that reveals the beach road, the power lines and the sunrise
      const mid = p.x + PAIR_MID;
      this._pos.x += (mid - this._pos.x) * c;
      this._look.x += (mid - this._look.x) * c;
      this._pos.y += c * 13;
      this._pos.z += c * 16;
      // aim between the cars and the horizon: the two cars stay in the lower third
      this._look.y += c * 0.5;
      this._look.z = THREE.MathUtils.lerp(this._look.z, -17, c);
      fov = THREE.MathUtils.lerp(fov, 50, c);
    }

    // on the bridge hump the camera and its target ride the deck, so the view pitches with the road
    this._pos.y += elev.rel(this._pos.z, this._pos.x);
    this._look.y += elev.rel(this._look.z, this._look.x);
    cam.position.copy(this._pos);
    cam.lookAt(this._look);
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }
}
