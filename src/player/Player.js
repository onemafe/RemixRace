// Lateral control only (forward motion is owned by the song). Free steering with a soft magnet to
// lane centres when the player lets go. At the start the car pulls out of a parking stall and at the
// end it parks again; both manoeuvres are scripted by travelled distance, so they survive seeking.
// Height: the car rides whatever Traffic reports under it (ramps, a carrier's deck, roofs) and flies
// off top edges: ramps launch it with their kick, anything else it just drops from.
import * as THREE from 'three';
import { LANES, LANE_W, ROAD_HALF, laneX } from '../world/World.js';
import { PARK_X } from '../world/Factories.js';
import { KICK_IN } from '../core/TrackMap.js';
import { APPEAR, SHOT } from '../traffic/PinkCompanion.js';
import { JUMP_G } from '../traffic/SpecialCars.js';

const X_LIMIT = ROAD_HALF - 1.1;
const KEY_SPEED = 13; // m/s lateral with keys (and touch: holding a screen half)
const MAGNET = 5; // 1/s pull to nearest lane centre when idle

const PULL_OUT = [3, 75]; // distance range of the pull-out manoeuvre
const WHEEL_R = 0.35;
const PARK_IN = 120; // metres before the stop where the parking manoeuvre starts
const G = JUMP_G;
const DROP_KICK = 6; // max upward speed kept when rolling off something that isn't a kicker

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
    this._parkFrom = null;
    this.autopilot = true;
    this.steer = 0;
    this.y = 0; // ride height (0 = road)
    this.vy = 0;
    this.air = false;
    this.climb = 0; // vertical speed while riding a surface
    this.kick = 0; // launch speed of the surface we're on
    this.pitch = 0;
    this.landed = 0; // impact speed of the last landing (read and cleared by main)
    this._vD = 0;
  }

  // ground: height of the surface under us this frame; kick: its launch speed over its top edge
  updateVertical(dt, D, ground, kick) {
    const seek = Math.abs(D - this._vD) > 60;
    this._vD = D;
    if (seek || (dt === 0 && !this.air)) {
      // seek / pause: sit on whatever is under us
      this.y = ground;
      this.vy = 0;
      this.air = false;
      this.climb = 0;
    } else if (dt > 0) {
      // the surface fell away, or we just rolled off the top edge of a kicker: fly. Over a kicker
      // we're launched, otherwise we keep a little lift. Off a kicker: what's under us now is no higher
      // than the ramp would have taken us (at 30 fps a frame can step from below the tow truck's ramp
      // top straight onto its cab roof, a little higher than where we were: still a launch)
      const offKicker = this.kick > 0 && kick === 0 && ground <= this.y + Math.max(0.05, this.climb * dt);
      if (!this.air && (ground < this.y - 0.05 || offKicker)) {
        this.air = true;
        this.vy = this.kick > 0 ? this.kick : Math.min(Math.max(this.climb, 0), DROP_KICK);
      }
      if (this.air) {
        this.vy -= G * dt;
        this.y += this.vy * dt;
        if (this.y <= ground) {
          this.landed = Math.max(this.landed, -this.vy);
          this.y = ground;
          this.vy = 0;
          this.air = false;
          this.climb = 0;
        }
      } else {
        this.climb = (ground - this.y) / dt;
        this.y = ground;
      }
      if (!this.air) this.kick = kick;
    }
    // nose follows the vertical motion (up the ramp, up in the air, down to the landing)
    const vyNow = this.air ? this.vy : this.climb;
    const target = THREE.MathUtils.clamp(vyNow * 0.03, -0.3, 0.35);
    this.pitch += (target - this.pitch) * (dt > 0 ? 1 - Math.exp(-10 * dt) : 1);
    this.car.position.y = this.y;
    this.car.rotation.x = this.pitch;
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
      // the pink car's scene is a cutscene from the moment she appears (so nothing we do can spoil it):
      // the keys and the screen halves do nothing, the car glides into the middle lane and holds it
      const cutscene = beat >= APPEAR && beat < SHOT[1];
      const active = !cutscene && inp.steer !== 0;
      if (active) this.target += inp.steer * KEY_SPEED * dt;
      this.target = THREE.MathUtils.clamp(this.target, -X_LIMIT, X_LIMIT);
      if (cutscene) {
        const mid = laneX((LANES - 1) / 2);
        this.target += (mid - this.target) * (1 - Math.exp(-2.2 * dt));
      } else if (!active) {
        const nearest = laneX(THREE.MathUtils.clamp(Math.round(this.target / LANE_W + (LANES - 1) / 2), 0, LANES - 1));
        this.target += (nearest - this.target) * (1 - Math.exp(-MAGNET * dt));
      }
    }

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
