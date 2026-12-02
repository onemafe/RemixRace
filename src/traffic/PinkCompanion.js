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
//   233      she winks: the pop-up facing the camera drops, stays shut a moment, springs back up
//   ..236.5  a pause, her headlights steady
//   236.5    two slow flashes of the headlights, a beat apart (on guitar notes)
//   ..240    another pause, then the shot hands back to the chase camera and she speeds off
export const SHOT = [222, 240];
export const ORBIT = [222, 236]; // the camera's swing; after it, a slow drift to the end of the shot
export const APPEAR = 212; // beat she enters from behind the camera (the break's calm traffic is gone by then)
// the wink, on the guitar note at 233.0, when the orbit has swung round to a front three-quarter view
// (earlier the camera sees her side-on)
const WINK = 232.95; // beat the lamp starts to drop
const WINK_DOWN = 0.5; // beats to close
const WINK_HOLD = 0.45; // beats shut
const WINK_UP = 0.6; // beats to pop back up
const FLASHES = [236.55, 237.56]; // the headlight flashes after the wink (guitar notes)

// how far a pop-up headlight is open (1 = up) during the wink: down, a short hold, back up, settling
// with a small overshoot
function winkOpen(beat) {
  const u0 = WINK + WINK_DOWN + WINK_HOLD;
  const down = ss(WINK, WINK + WINK_DOWN, beat);
  const up = ss(u0, u0 + WINK_UP, beat);
  const after = beat - (u0 + WINK_UP);
  const bounce = after > 0 ? 0.1 * Math.sin(after * 10) * Math.exp(-after * 4) : 0;
  return 1 - down + up + bounce;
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
    z -= 600 * ss(b, b + 10, beat) ** 2;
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
    const vis = beat >= APPEAR && beat < SHOT[1] + 10;
    this.car.visible = vis;
    this.shadow.visible = vis;
    if (!vis) {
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
        const open = k === near ? winkOpen(beat) : 1;
        p.obj.rotation.x = p.closed * (1 - open);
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
    }
  }
}
