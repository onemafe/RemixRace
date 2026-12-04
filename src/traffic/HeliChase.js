// The NEON TV news helicopter downtown: we chase its spotlight, not the other way round.
//   approach : it shows up ahead over the city while we're still on the bridge, its spotlight sweeping
//              the street; we slowly catch up with it, and as we pass under the spot comes to the road
//              around us, still roaming freely across the lanes: drive into it and we're ON AIR (the
//              spot on us always means the TV shows us)
//   turn     : it swings round behind us, overtakes overhead and settles ahead of us, side-on, with
//              the open door (the cameraman, left-hand side) facing back at us
//   show     : the spotlight settles into a walk across the lanes: one lane per bar, a
//              slow glide through most of the bar (no jerks). Drive in its circle and we're ON AIR: the beam turns pink,
//              the live TV inset shows us (fx/NewsCam.js) and the on-air clock runs. Nothing bad
//              happens outside it; the beam is a reward to chase. Traffic keeps the beam's lanes
//              clear (beamBusy), so staying in it never means driving into a car.
//   leave    : at the end of the peak it climbs and peels off to the right
// Position along the road is a function of song position; only the on-air state is stateful.
import * as THREE from 'three';
import { bendMaterial, BEND_GLSL, bendUniforms } from '../render/bend.js';
import { glowMat, loadParts, partsGroup, radialTexture, groundBanded } from '../world/Factories.js';
import { laneX } from '../world/road.js';

const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));
const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

const APPEAR = 200; // beat it shows up far ahead over the city, early in the bridge
const PASS = 266; // beat we pass under it and the show begins (two bars into drop 2)
const SHOW_END = 380; // beat the beam stops wandering (end of the peak)
const LEAVE = [380, 390]; // beats it climbs away
const SPOT_R = 3.2; // m: half-width of the spot on the road that counts as "in the beam"
const ON_DELAY = 0.1; // s in the beam before we're on air
const OFF_DELAY = 0.3; // s out of the beam before the TV cuts away
// the beam's lane walk, one lane at a time (stateless: indexed by the move number)
const WALK = [2, 3, 4, 3, 2, 1, 0, 1, 2, 1, 2, 3, 4, 3, 2, 1];

function beamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { ...bendUniforms, uColor: { value: new THREE.Color(0xdfe8ff) }, uI: { value: 1 }, uFill: { value: 0 } },
    vertexShader: /* glsl */ `
      ${BEND_GLSL}
      varying float vH; varying vec3 vN; varying vec3 vV;
      void main() {
        vH = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        bendMv(mv);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uI, uFill;
      varying float vH; varying vec3 vN; varying vec3 vV;
      void main() {
        // uFill: an even haze inside the cone, so it still reads when we look along it (in the
        // show the beam comes back at the camera from ahead)
        float edge = mix(pow(abs(dot(normalize(vN), normalize(vV))), 2.5), 0.55, uFill);
        float fade = 0.35 + 0.65 * vH; // vH = 1 at the lamp, 0 on the ground
        gl_FragColor = vec4(uColor * uI * edge * fade * 0.5, 1.0);
      }`,
  });
}

function additive(color) {
  return bendMaterial(new THREE.MeshBasicMaterial({ color, map: radialTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
}

export class HeliChase {
  constructor(scene, map) {
    this.map = map;
    const tIn = map.timeAtBeat(APPEAR);
    const tPass = map.timeAtBeat(map.unS(map.S(PASS))); // in the short edit: right after the cut
    // approach motion in edit time (map.st) so it doesn't jump where the short edit cuts bars out
    this.path = { tIn: map.st(tIn), s0: map.distanceAt(tIn) + 380, v: (map.distanceAt(tPass) - (map.distanceAt(tIn) + 380)) / (map.st(tPass) - map.st(tIn)) };
    this.passBeat = map.beatAt(tPass);
    this.beats = [APPEAR, LEAVE[1]];

    this._build(scene);
    this.pos = new THREE.Vector3(); // world position (for the news camera)
    this.active = false;
    this.chasing = 0; // 0..1: how much the show is on
    this.onAir = 0; // 1 while we're in the beam (with on/off delays): the TV inset shows us
    this.inBeam = false;
    this.airTime = 0; // seconds on air so far
    this._reset(0);
    this._v = new THREE.Vector3();
    this._w = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._up = new THREE.Vector3(0, -1, 0);
    this._white = new THREE.Color(0xdfe8ff);
    this._pink = new THREE.Color(1.0, 0.45, 0.75);
  }

  _reset(playerX) {
    this.aimX = playerX;
    this.hx = playerX * 0.6;
    this.inBeam = false;
    this.onAir = 0;
    this._inT = 0;
    this._outT = 0;
    this.airTime = 0;
  }

  _build(scene) {
    const root = new THREE.Group();
    const body = std({ color: 0xe9e8f0, metalness: 0.3, roughness: 0.4 });
    const dark = std({ color: 0x15161e, metalness: 0.5, roughness: 0.4 });
    const band = std({ color: 0xff4fa3, metalness: 0.2, roughness: 0.4, emissive: 0x5a0f35 });
    // blocking, until the Blender model (heli.glb) loads
    const hull = new THREE.Group();
    hull.add(
      new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 8).scale(1, 0.9, 1.5), body), // cabin
      new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.35, 2.2).translate(0, -0.25, 0), band), // channel colours
      new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 6).translate(0, 0.3, 4.4), body), // tail
      new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 4).translate(0, 0.52, 4.6), band),
      new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.4, 0.8).translate(0, 1.0, 7.3), band), // fin
      new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 3).translate(0, -1.55, 0), dark), // skids
      new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8).translate(0, -1.15, -2.0), dark), // camera ball
      // open door on the left side (-x, towards us in the show): the cameraman's dark doorway
      new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.1, 1.3).translate(-1.62, 0.05, 0.1), std({ color: 0x07070a, roughness: 0.9 })),
    );
    // rotors: pivot nodes the update spins (main about y, tail about x); the blades hang inside
    const rotor = new THREE.Group();
    rotor.position.y = 1.55;
    rotor.add(new THREE.Mesh(new THREE.BoxGeometry(10, 0.05, 0.3), dark));
    const tailRotor = new THREE.Group();
    tailRotor.position.set(0.2, 1.0, 7.3);
    tailRotor.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.8, 0.16), dark));
    root.add(hull, rotor, tailRotor);
    const blink = (c, s) => new THREE.Mesh(new THREE.PlaneGeometry(s, s), additive(c));
    const beacon = blink(new THREE.Color(3, 0.3, 0.4), 2.4); // over the red dome on the cowling
    beacon.position.set(0, 1.45, 1.55);
    const strobe = blink(new THREE.Color(3, 3, 3), 3.4);
    strobe.position.set(0, -1.2, 0.2);
    const lamp = blink(new THREE.Color(2.5, 2.6, 3), 2.2); // the searchlight lens (the beam starts here)
    lamp.position.set(0, -1.5, -1.6);
    const tally = blink(new THREE.Color(4, 0.4, 0.6), 1.4); // red "recording" light over the door
    tally.position.set(-1.3, 1.05, 0.1);
    // the Blender helicopter (tools/blender/build_heli.py): cream with the channel's pink stripe,
    // the cameraman in the open left-hand door; rotors modelled round the same pivots
    loadParts('heli.glb').then((parts) => {
      const glow = (k) => ({ GlowLamp: glowMat(0xfff2dc, 2.2), GlowRed: glowMat(0xff2030, 2.4), GlowGreen: glowMat(0x30ff70, 1.6) })[k] ?? null;
      const model = partsGroup(parts, 'Heli', glow, { shadows: false });
      const blades = partsGroup(parts, 'HeliRotor', glow, { shadows: false });
      const tailBlades = partsGroup(parts, 'HeliTail', glow, { shadows: false });
      if (!model || !blades || !tailBlades) return;
      hull.clear();
      hull.add(model);
      rotor.clear();
      rotor.add(blades);
      tailRotor.clear();
      tailRotor.add(tailBlades);
    });
    root.add(beacon, strobe, lamp, tally);
    // searchlight cone: apex at the lamp (uv.y = 1), opening to the ground
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 3.2, 1, 16, 1, true).translate(0, -0.5, 0), beamMaterial());
    beam.position.copy(lamp.position);
    root.add(beam);
    const spot = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), groundBanded(additive(new THREE.Color(0.9, 0.95, 1.1))));
    spot.renderOrder = 2;

    for (const o of [root, spot]) o.visible = false;
    scene.add(root, spot);
    for (const o of [root, spot]) o.traverse((q) => (q.frustumCulled = false));
    root.traverse((o) => o.isMesh && (o.castShadow = false));
    this.h = { root, rotor, tailRotor, beacon, strobe, lamp, tally, beam, spot };
  }

  // lanes the show's beam holds or glides through in the bar around this beat (null outside the show)
  beamLanes(beat) {
    const u = beat - (this.passBeat + 6);
    if (u < 0 || beat > SHOW_END) return null;
    const i = Math.floor(u / 4);
    const w = (k) => WALK[((k % WALK.length) + WALK.length) % WALK.length];
    return [w(i), w(i + 1)];
  }

  // traffic: keep this lane clear at a meeting beat (half a beat either side)
  beamBusy(lane, beat) {
    for (const b of [beat - 0.5, beat + 0.5]) if (this.beamLanes(b)?.includes(lane)) return true;
    return false;
  }

  // the beam's own path in the show: x on the road at this beat
  _walkX(beat, t) {
    const u = beat - (this.passBeat + 6); // the show starts once it has settled ahead of us
    const steps = Math.max(0, u) / 4; // move number (fractional): one per bar
    const i = Math.floor(steps);
    const f = steps - i;
    const from = laneX(WALK[((i % WALK.length) + WALK.length) % WALK.length]);
    const to = laneX(WALK[(((i + 1) % WALK.length) + WALK.length) % WALK.length]);
    // hold most of the bar, glide in the last part so the move lands on the next downbeat
    const x = from + (to - from) * ss(0.12, 1, f);
    return x + Math.sin(t * 0.9) * 0.25;
  }

  update(c, D, playerX, dt, camera) {
    const h = this.h;
    const { t, beat } = c;
    const on = beat > this.beats[0] && beat < this.beats[1];
    // seek: start the show state afresh. In edit beats: the short edit's cut inside the show is a
    // jump of 64 song beats that isn't a seek (it set the on-air clock back to 0:00)
    const eb = this.map.S(beat);
    if (Math.abs(eb - (this._lastBeat ?? eb)) > 2) this._reset(playerX);
    this._lastBeat = eb;

    // ---------------------------------------------------------------- flight path
    const p = this.path;
    const u = beat - this.passBeat; // beats since we passed under it
    let rel; // metres ahead of us
    if (u < 0) rel = p.s0 + p.v * (c.ts - p.tIn) - D;
    else rel = -24 * Math.sin(Math.PI * Math.min(1, u / 4)) + 46 * ss(1.5, 7, u) + 4 * Math.sin(t * 0.5) * ss(5, 8, u);
    const leave = ss(LEAVE[0], LEAVE[1], beat);
    rel += 160 * leave * leave;
    const chaseK = u < 0 ? 0 : ss(1.5, 7, u); // 0 approach .. 1 settled ahead of us, side-on
    this.chasing = chaseK * (1 - leave);
    // sideways it hangs over the beam (lagging), not over us
    if (dt > 0) this.hx += (this.aimX * 0.6 - this.hx) * (1 - Math.exp(-1.2 * dt));
    const xApp = 12 * Math.sin(t * 0.13) + 4 * Math.sin(t * 0.37);
    const xChase = this.hx + 3 * Math.sin(t * 0.45);
    const x = THREE.MathUtils.lerp(xApp, xChase, chaseK) + 70 * leave * leave;
    const y = THREE.MathUtils.lerp(52 + 3 * Math.sin(t * 0.4), 24 + 2 * Math.sin(t * 0.7), ss(1, 7, u)) + 45 * leave;
    h.root.visible = h.spot.visible = this.active = on && rel > -40 && rel < 480;
    if (!h.root.visible) {
      this.inBeam = false;
      this.onAir = 0;
      return;
    }
    h.root.position.set(x, y, -rel);
    this.pos.copy(h.root.position);
    // modelled nose to -z. Show: yawed nose-left so the left-hand door (the cameraman) faces us
    const yaw = THREE.MathUtils.lerp(Math.sin(t * 0.13) * 0.25, 1.15 + Math.sin(t * 0.6) * 0.08, ss(2, 7, u)) - 1.9 * leave;
    h.root.rotation.set(-0.08 + 0.05 * chaseK, yaw, Math.sin(t * 0.21) * 0.06 + 0.35 * leave, 'YXZ');
    h.rotor.rotation.y = t * 38;
    h.tailRotor.rotation.x = t * 60;
    h.beacon.material.opacity = Math.sin(t * 4.2) > 0.4 ? 1 : 0.1;
    const sp = (t * 1.1) % 1;
    h.strobe.material.opacity = sp < 0.04 || (sp > 0.1 && sp < 0.14) ? 1 : 0;
    const inv = this._invRot(h.root);
    for (const m of [h.beacon, h.strobe, h.lamp, h.tally]) m.quaternion.copy(camera.quaternion).premultiply(inv);

    // ---------------------------------------------------------------- beam aim
    let tx;
    let tsd; // road distance of the beam spot
    const show = chaseK > 0.95 && beat < SHOW_END;
    // Across the road the beam always roams on its own (it never homes in on us): a free sweep over
    // the lanes, which settles into the show's lane walk. Along the road it sweeps the street below
    // the helicopter far ahead, and as we catch up the spot comes to the road just ahead of us, so
    // we can drive into it.
    const sweepX = Math.sin(t * 0.55) * 7;
    tx = THREE.MathUtils.lerp(sweepX, this._walkX(beat, t), ss(6, 9, u));
    let lock = 1;
    if (u < 6) {
      const sweepS = D + rel - 22 + Math.sin(t * 0.31) * 8;
      lock = Math.max(smoothLock(rel), chaseK);
      tsd = THREE.MathUtils.lerp(sweepS, D + 3, lock);
    } else {
      tsd = D + 3 + 30 * leave; // at the end it drifts off ahead
    }
    this.aimX = tx;

    // on air: in the spot, with a short delay both ways so the TV doesn't flicker on a brush past.
    // Any time the spot is on the road near us, not only in the show.
    const live0 = (show || lock > 0.8) && beat < SHOW_END;
    const inside = live0 && Math.abs(playerX - tx) < SPOT_R;
    if (dt > 0) {
      this._inT = inside ? this._inT + dt : 0;
      this._outT = inside ? 0 : this._outT + dt;
      if (!this.inBeam && this._inT > ON_DELAY) this.inBeam = true;
      else if (this.inBeam && (this._outT > OFF_DELAY || !live0)) this.inBeam = false;
      if (this.inBeam) this.airTime += dt;
      this.onAir += ((this.inBeam ? 1 : 0) - this.onAir) * (1 - Math.exp(-8 * dt));
    }
    const live = this.onAir;

    const beamOn = 1 - leave;
    h.beam.material.uniforms.uColor.value.copy(this._white).lerp(this._pink, live);
    h.beam.material.uniforms.uI.value = beamOn * (1 + 0.5 * live + (show ? c.pulse * 0.3 : 0));
    h.beam.material.uniforms.uFill.value = chaseK;
    h.spot.material.color.setRGB(0.9 + 1.2 * live, 0.95 - 0.35 * live, 1.1 - 0.2 * live);
    h.spot.material.opacity = (0.55 + 0.25 * (show ? 1 : 0)) * beamOn;
    h.tally.material.opacity = live * (Math.sin(t * 6) > 0 ? 1 : 0.35);
    const target = this._v.set(tx, 0.05, D - tsd);
    h.spot.position.copy(target);
    // in the show the spot is exactly the on-air circle, and breathes on the beat
    // (it narrows to that circle as it reaches us, so what we see is what counts)
    const narrow = show ? 1 : lock;
    h.spot.scale.setScalar(THREE.MathUtils.lerp(9, SPOT_R * 2.2 * (1 + 0.06 * c.pulse), narrow));
    // aim the cone (in heli-local space) from the lamp to the target
    h.root.updateMatrixWorld();
    const lampW = this._w.copy(h.lamp.position).applyMatrix4(h.root.matrixWorld);
    const dir = target.clone().sub(lampW);
    const len = dir.length();
    const local = dir.normalize().transformDirection(this._m.copy(h.root.matrixWorld).invert());
    h.beam.quaternion.setFromUnitVectors(this._up, local);
    const bw = THREE.MathUtils.lerp(1, SPOT_R / 3.05, narrow);
    h.beam.scale.set(bw, len, bw);
  }

  // inverse of the root's world rotation, so billboards inside it can face the camera
  _invRot(root) {
    return (this._q ??= new THREE.Quaternion()).copy(root.quaternion).invert();
  }
}

// approach: 0 far, 1 when we're right under it
function smoothLock(rel) {
  return ss(-90, -25, -rel);
}
