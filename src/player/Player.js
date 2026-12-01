// Lateral control only (forward motion is owned by the song). Free steering with a soft magnet to
// lane centres when the player lets go. At the start the car pulls out of a parking stall and at the
// end it parks again; both manoeuvres are scripted by travelled distance, so they survive seeking.
import * as THREE from 'three';
import { LANES, LANE_W, ROAD_HALF, laneX } from '../world/World.js';
import { PARK_X } from '../world/Factories.js';
import { KICK_IN } from '../core/TrackMap.js';

const X_LIMIT = ROAD_HALF - 1.1;
const KEY_SPEED = 13; // m/s lateral with keys
const DRAG_RANGE = LANES * LANE_W * 1.25; // full screen-width swipe = 1.25 road widths
const MAGNET = 5; // 1/s pull to nearest lane centre when idle

const PULL_OUT = [3, 75]; // distance range of the pull-out manoeuvre
const WHEEL_R = 0.35;
const PARK_IN = 120; // metres before the stop where the parking manoeuvre starts

const smooth = (a, b, x) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export class Player {
  constructor(car, input, endDistance) {
    this.car = car;
    this.input = input;
    this.endDistance = endDistance;
    this.target = PARK_X;
    this.x = PARK_X;
    this.vx = 0;
    this._dragBase = 0;
    this._wasDragging = false;
    this._parkFrom = null;
    this.autopilot = true;
    this.steer = 0;
  }

  get lane() {
    return Math.round(this.x / LANE_W + (LANES - 1) / 2);
  }

  update(dt, D, speed, beat) {
    const inp = this.input;
    const parkStart = this.endDistance - PARK_IN;

    if (D < PULL_OUT[1] || beat < KICK_IN) {
      // leave the stall and merge into the centre lane; hold it there until the first kick
      // (the intro is a cutscene: control is handed over when the letterbox opens)
      this.autopilot = true;
      this.target = THREE.MathUtils.lerp(PARK_X, laneX((LANES - 1) / 2), smooth(PULL_OUT[0], PULL_OUT[1], D));
      if (dt === 0 || D < 0.01) this.x = this.target; // seek / parked: snap
    } else if (D > parkStart) {
      // from wherever we are, glide into the stall next to the pink car
      if (this._parkFrom === null) this._parkFrom = this.x;
      this.autopilot = true;
      this.target = THREE.MathUtils.lerp(this._parkFrom, PARK_X, smooth(parkStart, this.endDistance - 6, D));
    } else {
      this._parkFrom = null;
      // handing control back (also after a seek out of a parking manoeuvre): start from the road
      if (this.autopilot && Math.abs(this.target) > X_LIMIT) this.target = laneX((LANES - 1) / 2);
      this.autopilot = false;
      let active = false;
      if (inp.dragging) {
        if (!this._wasDragging) this._dragBase = this.target;
        this.target = this._dragBase + inp.dragDX * DRAG_RANGE;
        active = true;
      } else if (inp.steer !== 0) {
        this.target += inp.steer * KEY_SPEED * dt;
        active = true;
      }
      this.target = THREE.MathUtils.clamp(this.target, -X_LIMIT, X_LIMIT);
      if (!active) {
        const nearest = laneX(THREE.MathUtils.clamp(Math.round(this.target / LANE_W + (LANES - 1) / 2), 0, LANES - 1));
        this.target += (nearest - this.target) * (1 - Math.exp(-MAGNET * dt));
      }
    }
    this._wasDragging = inp.dragging;

    // critically damped spring toward target
    const k = 90;
    const c = 2 * Math.sqrt(k);
    if (dt > 0) {
      const a = k * (this.target - this.x) - c * this.vx;
      this.vx += a * dt;
      this.x += this.vx * dt;
    }

    this.car.position.x = this.x;
    // heading follows the actual path: sideways speed vs forward speed
    this.car.rotation.y = THREE.MathUtils.clamp(-Math.atan2(this.vx, Math.max(speed, 4)), -0.55, 0.55);
    this.car.rotation.z = THREE.MathUtils.clamp(this.vx * 0.004, -0.05, 0.05);

    // wheels: roll with the distance travelled, front pair steers with the heading
    const w = this.car.userData.wheels;
    if (w) {
      const spin = -D / WHEEL_R;
      const steerTarget = THREE.MathUtils.clamp(this.car.rotation.y * 2.4 + (this.target - this.x) * 0.04, -0.5, 0.5);
      this.steer += (steerTarget - this.steer) * (dt > 0 ? 1 - Math.exp(-12 * dt) : 1);
      for (const [name, wheel] of Object.entries(w)) {
        wheel.rotation.x = spin;
        wheel.rotation.y = name[6] === 'F' ? this.steer : 0;
      }
    }
  }
}
