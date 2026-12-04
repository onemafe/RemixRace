// Camera, as a function of song position (so it is seek-safe), with three shots:
//   intro  : 3/4 front view of the parked car, orbits round to the chase position as the car pulls out
//   chase  : behind and above, lags softly behind lateral moves, no roll, lens widens with speed
//   dolly  : the build-up into drop 2: a dolly zoom on our car, a quick eased fly-back to the chase on the drop
//   ending : once parked, a slow crane up and back over our car onto the Ferris wheel ahead
import * as THREE from 'three';
import { MAX_SPEED, KICK_IN } from '../core/TrackMap.js';
import { SHOT, ORBIT } from '../traffic/PinkCompanion.js';
import { elev, bendUniforms } from '../render/bend.js';

const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

const HOLD = [0, 6]; // beats: slow arc + push-in on the parked car
// beats: orbit from front to chase as the car pulls out; it lands behind the car exactly on the first
// kick, as the letterbox snaps open and the player gets control
const INTRO = [6, KICK_IN]; // a long, slow swing round (58 beats)
const HOLD_OVERLAP = 10; // beats the hold drift keeps easing out into the orbit
const ORBIT_FROM = -2.35; // radians around the car (0 = straight behind)
const CRANE_AFTER_STOP = [2, 30]; // beats after the car stops: final crane
// beats after the stop: the end card fades in (fx/Cinema.js) soon after we park (its link to the
// track is the point of the ending: nobody should have to wait for it), early in the crane. In
// landscape the card takes the left of the frame, so the crane also trucks left (upright: tips its
// aim up), finishing a little after the card is in: the two cars and the wheel settle in the part the
// card leaves free. END_SHIFT: where the cars land, as a fraction of the half-width of the frame at
// their depth (0.42: the middle of the part right of the card).
export const END_CARD = [6, 12];
const END_SHIFT = 0.42;
const END_TRUCK = [2, 16];
// the build-up into drop 2 (last 2 bars of the break): a dolly zoom. Over DOLLY the camera backs
// away along its own line of sight (it keeps looking at the very same point, the orientation never
// changes) while the lens closes in step, to DOLLY_PULL times the distance to the car: the car keeps
// its size and place in the frame while the road and the town behind it swell and flatten, faster
// and faster. On the drop (DOLLY[1]) it flies back in to the chase camera over DOLLY_BACK beats: fast,
// but eased, carrying on for a moment at the speed it had (no cut, no kink), still a dolly zoom.
// The world bend follows (uBendFrom, render/bend.js), or the bent road would slide the car sideways.
const DOLLY = [248, 256];
const DOLLY_PULL = 4;
const DOLLY_BACK = 2;
// 0..1: how far into the dolly zoom
function dollyAt(beat) {
  if (beat <= DOLLY[0]) return 0;
  if (beat < DOLLY[1]) return ((beat - DOLLY[0]) / (DOLLY[1] - DOLLY[0])) ** 2; // accelerating into the drop
  const s = (beat - DOLLY[1]) / DOLLY_BACK;
  if (s >= 1) return 0;
  // Hermite from 1 (with the pull's end speed, in s units) to 0 at rest
  const v0 = (2 * DOLLY_BACK) / (DOLLY[1] - DOLLY[0]);
  return 2 * s ** 3 - 3 * s * s + 1 + (s ** 3 - 2 * s * s + s) * v0;
}
// The intro's letterbox (fx/Cinema.js draws it), in vh, before it snaps open on the kick: one height
// through the whole intro (it used to squeeze in over the last two bars: read as the bars rising, then
// dropping away); deeper on phones (a thin line there otherwise).
export function introBarsVh(beat, phone) {
  return 14 * (phone ? 1.6 : 1);
}
// Under deep bars (phones, upright) the chase pose has the car low enough for the bottom bar to cover
// it: the picture is lifted (a lens shift: the view itself doesn't change) so the car stays just
// above the bar, and after the kick, once the bars are gone, it glides back down over LIFT_OUT beats.
const LIFT_OUT = 6;
const LIFT_MARGIN = 0.05; // NDC: room between the car and the bar
const PHONE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const _ndc = new THREE.Vector3();

// the end lot: the pink car is parked one stall (3.6 m) to our right. While we pull into our stall the
// camera eases over to the right, so the shot ends centred on the two cars side by side.
const PAIR_SHIFT = 1.8; // m: halfway to her stall
const PAIR_EASE = [90, 8]; // metres before the stop: start / end of the move

// Narrow screens (phones held upright). three.js fov is vertical, so at 9:19.5 the 16:9 framing keeps
// barely 30 degrees across: only our own lane near the car. Every shot is therefore blended towards a
// portrait framing by n (0 = 16:9 or wider, 1 = a tall phone): the lens is widened by a constant factor
// in tan space (so all shots keep their relative zoom), the chase camera sits higher and further back
// and looks along the road, aimed almost level (the car low in the frame with little asphalt under it,
// the road ahead and some sky above), and the orbit / crane shots pull back so both cars and the wheel still fit across.
const PORTRAIT_LENS = Math.tan(THREE.MathUtils.degToRad(41)) / Math.tan(THREE.MathUtils.degToRad(29)); // 58 -> 82 deg
const portraitness = (aspect) => 1 - ss(0.5, 1.25, aspect);
const CHASE = { y: [3.1, 6], z: [8.2, 12], lookY: [1.2, 4.7], lookZ: [-18, -26] }; // [16:9, portrait]
const mix = (r, n) => r[0] + (r[1] - r[0]) * n;

export class CameraRig {
  constructor(camera, player, map) {
    this.camera = camera;
    this.player = player;
    this.map = map;
    this.chaseX = player.x * 0.9;
    this.lookX = this.chaseX;
    this._pos = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._orbit = new THREE.Vector3();
    this._car = new THREE.Vector3();
    this._d = new THREE.Vector3();
    // upright end shot: where the cars stand, as a fraction of the half-height below the frame's centre
    // (main.js: the middle of the strip left free under the end card)
    this.endCarsY = 0.62;
  }

  // how much the chase camera follows the car sideways: more while manoeuvring in the lots
  _follow(D) {
    const end = this.map.endDistance;
    return 0.9 - 0.3 * ss(40, 150, D) + 0.4 * ss(end - 160, end - 60, D); // 1 = straight behind in the end lot
  }

  update(dt, beat, D, speed, pulse) {
    const cam = this.camera;
    const p = this.player;
    const n = portraitness(cam.aspect);

    // --- chase pose (stateful smoothing on x only) ---
    // (in the end lot _follow is 1: the camera stays straight behind our car, then slides right to
    // frame both cars: see PAIR_SHIFT)
    const follow = this._follow(D);
    const end = this.map.endDistance;
    const pair = PAIR_SHIFT * ss(end - PAIR_EASE[0], end - PAIR_EASE[1], D);
    const camX = p.x * follow + pair;
    const lookX = p.x * follow + pair;
    if (dt === 0 || Math.abs(D - (this._lastD ?? D)) > 50) {
      // paused / seek: snap, no drift
      this.chaseX = camX;
      this.lookX = lookX;
    }
    this._lastD = D;
    this.chaseX += (camX - this.chaseX) * (1 - Math.exp(-3 * dt));
    this.lookX += (lookX - this.lookX) * (1 - Math.exp(-4 * dt));
    this._pos.set(this.chaseX, mix(CHASE.y, n), mix(CHASE.z, n));
    this._look.set(this.lookX, mix(CHASE.lookY, n), mix(CHASE.lookZ, n));
    // (upright the lens is already wide: half the speed widening, or the edges stretch)
    let fov = 58 + (speed / MAX_SPEED) * 16 * (1 - 0.5 * n) + pulse * 0.8;

    // --- intro orbit: blends into the chase pose ---
    const ib = this.map.introBeat(beat); // short edit: the intro is compressed
    const k = ss(INTRO[0], INTRO[1], ib);
    if (k < 1) {
      // establishing shot: drift slowly round the parked car and push in, then orbit to the chase.
      // The drift eases out past HOLD[1] while the orbit eases in, so the camera never stops between.
      const hold = THREE.MathUtils.clamp((ib - HOLD[0]) / (HOLD[1] + HOLD_OVERLAP - HOLD[0]), 0, 1);
      const hk = 1 - (1 - hold) * (1 - hold);
      const th = (ORBIT_FROM - 0.45 * (1 - hk)) * (1 - k);
      const r = (12 - 2.5 * hk - 1.3 * k) * (1 + 0.35 * n * (1 - k));
      const h = 1.1 + 0.15 * hk + 1.85 * k;
      this._orbit.set(p.x + Math.sin(th) * r, h, Math.cos(th) * r);
      const w = ss(0.72, 1, k); // last part of the move lands exactly on the chase pose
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
        // the swing round to her front three-quarter (for the wink), then a slow drift on
        const th = THREE.MathUtils.lerp(0.55, 2.25, ss(ORBIT[0], ORBIT[1], beat)) + 0.3 * ss(ORBIT[1] - 2, SHOT[1] + 1, beat);
        const R = 9.5 * (1 + 0.4 * n);
        this._orbit.set(mx + side * Math.sin(th) * R, 1.7 + 1.2 * n, mz + Math.cos(th) * R);
        this._pos.lerp(this._orbit, w);
        this._look.lerp(new THREE.Vector3(mx, 0.8, mz), w);
        fov = THREE.MathUtils.lerp(fov, 48, w);
      }
    }

    // --- build-up into drop 2: dolly zoom ---
    const u = dollyAt(beat);
    bendUniforms.uBendFrom.value = 0;
    if (u > 0) {
      const m = 1 + (DOLLY_PULL - 1) * u;
      // the car's depth along the line of sight; back off along that line so it becomes m times as deep
      const f = this._d.subVectors(this._look, this._pos).normalize();
      const depth = this._car.set(p.x, 0.9, 0).sub(this._pos).dot(f);
      this._pos.addScaledVector(f, -(m - 1) * depth); // (the look point stays where it is)
      bendUniforms.uBendFrom.value = (m - 1) * depth; // the world bends from where the camera was
      fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) / m));
    }

    // --- ending crane ---
    const stop = this.map.stopBeat;
    const c = ss(stop + CRANE_AFTER_STOP[0], stop + CRANE_AFTER_STOP[1], beat);
    if (c > 0) {
      // a slow crane straight up and back over our car that reveals the Ferris wheel on the beach
      // straight ahead (rising over the diner's roof, its pier running out to sea on the right) and
      // the sunrise. It lifts its aim from the cars to the foot of the wheel, so the two cars sit in
      // the lower third and the wheel fills the top half, a touch right of centre (Pier.js: x 22).
      // (upright: the end card covers the top two thirds, so the crane stays much closer and, as the
      // card comes in, tips its aim up until the cars stand in the free strip under it: see below)
      this._pos.x += (p.x + pair - this._pos.x) * c;
      this._look.x += (p.x + pair + 2 * (1 - n) - this._look.x) * c;
      this._pos.y += c * (9 - 2 * n);
      this._pos.z += c * (30 - 14 * n);
      this._look.y = THREE.MathUtils.lerp(this._look.y, 9, c);
      this._look.z = THREE.MathUtils.lerp(this._look.z, -85, c);
      fov = THREE.MathUtils.lerp(fov, 50, c);
      const card = ss(stop + END_TRUCK[0], stop + END_TRUCK[1], beat);
      // landscape: truck left with the end card (the camera keeps its direction; the cars, near,
      // move across the frame much more than the wheel far behind them)
      const side = card * (1 - n);
      if (side > 0) {
        const depth = this._car.set(p.x + pair, 0.9, 0).distanceTo(this._pos);
        const half = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * Math.min(cam.aspect, 2.2) * depth;
        const off = END_SHIFT * half * side;
        this._pos.x -= off;
        this._look.x -= off;
      }
      // upright: pitch the aim so the two cars land at endCarsY below the frame's centre (NDC, set by
      // main.js from where the end card's pink mass ends), straight at them sideways
      const up = card * n;
      if (up > 0) {
        const tanV = Math.tan(THREE.MathUtils.degToRad(this._finalFov(fov, n) / 2));
        const d = this._d.subVectors(this._car.set(p.x + pair, 0.7, 0), this._pos);
        const hz = Math.hypot(d.x, d.z);
        const pitch = Math.atan2(d.y, hz) + Math.atan(this.endCarsY * tanV);
        const L = 60;
        const k = (Math.cos(pitch) * L) / hz;
        this._car.set(this._pos.x + d.x * k, this._pos.y + Math.sin(pitch) * L, this._pos.z + d.z * k);
        this._look.lerp(this._car, up);
      }
    }

    // jumps and rides on top of trucks: the camera rises with the car (a little less, so the car
    // visibly lifts in the frame)
    this._pos.y += (p.y ?? 0) * 0.7;
    this._look.y += (p.y ?? 0) * 0.8;

    // on the bridge hump the camera and its target ride the deck, so the view pitches with the road
    this._pos.y += elev.rel(this._pos.z, this._pos.x);
    this._look.y += elev.rel(this._look.z, this._look.x);
    cam.position.copy(this._pos);
    cam.lookAt(this._look);
    cam.fov = this._finalFov(fov, n);
    cam.clearViewOffset(); // (also updates the projection)
    this._liftOverBars(beat);
  }

  // intro: lift the picture so the car clears the bottom letterbox bar (see introBarsVh)
  _liftOverBars(beat) {
    const out = 1 - ss(KICK_IN, KICK_IN + LIFT_OUT, beat);
    if (out <= 0) return;
    const cam = this.camera;
    const p = this.player;
    cam.updateMatrixWorld();
    // the car's lowest visible point: the rear wheels from behind, the front ones in the 3/4 opening
    let low = 1;
    for (const z of [2.2, -2.2]) low = Math.min(low, _ndc.set(p.x, 0, z).project(cam).y);
    const edge = -1 + (2 * introBarsVh(beat, PHONE)) / 100;
    const lift = Math.max(0, edge + LIFT_MARGIN - low) * out;
    if (lift < 1e-4) return;
    // the view window moves down by lift/2 of its height: the picture moves up by lift (NDC)
    cam.setViewOffset(cam.aspect, 1, 0, lift / 2, cam.aspect, 1);
  }

  // the lens of a shot, widened for an upright screen
  _finalFov(fov, n) {
    return n > 0 ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * mix([1, PORTRAIT_LENS], n))) : fov;
  }
}
