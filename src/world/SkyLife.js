// Things moving in the sky (none of them follow the music — they just live):
//   planes     : night. A queue of airliners on approach to an airport behind the skyline on the right,
//                seen only as blinking red beacons. Far away, they ride with the camera.
//   star       : one shooting star, the bar before the kick comes in.
//   helicopter : downtown. A police helicopter ahead over the street, its searchlight sweeping the road;
//                we slowly catch up with it, and it finds us with the beam as we pass underneath.
//   banner     : dawn. A small plane on our right, flying our way, towing a banner with a line from the
//                song; we slowly catch up with it (the sun's glare would swallow it over the sea).
// Everything is a function of song time / distance, so seeking just works.
import * as THREE from 'three';
import { bendMaterial, BEND_GLSL, bendUniforms } from '../render/bend.js';
import { radialTexture } from './Factories.js';

const smooth = THREE.MathUtils.smoothstep;
const BANNER_TEXT = 'Я СКОРО ПРИЕДУ';

// ---------------------------------------------------------------- planes on approach (sky rig)
const PLANE_PERIOD = 54; // s to fly the whole path
const PLANES = 3;
const P0 = new THREE.Vector3(-560, 175, -640); // enters high on the left
const P1 = new THREE.Vector3(520, 30, -600); // descends behind the skyline on the right

function sprite(color, size) {
  const m = new THREE.SpriteMaterial({ map: radialTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  s.renderOrder = -1.3; // in front of the cloud deck, behind the distant ridges
  return s;
}

// ---------------------------------------------------------------- materials
const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));

function beamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { ...bendUniforms, uColor: { value: new THREE.Color(0xdfe8ff) }, uI: { value: 1 } },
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
      uniform vec3 uColor; uniform float uI;
      varying float vH; varying vec3 vN; varying vec3 vV;
      void main() {
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.5);
        float fade = 0.35 + 0.65 * vH; // vH = 1 at the lamp, 0 on the ground
        gl_FragColor = vec4(uColor * uI * edge * fade * 0.5, 1.0);
      }`,
  });
}

function streakTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 16;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 256, 0);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.85, 'rgba(220,230,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = grd;
  const v = g.createLinearGradient(0, 0, 0, 16);
  g.fillRect(0, 0, 256, 16);
  // soften top/bottom edges
  g.globalCompositeOperation = 'destination-in';
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(0.5, 'rgba(0,0,0,1)');
  v.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = v;
  g.fillRect(0, 0, 256, 16);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function bannerTexture(text) {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#fbf6f0';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#ff3d8a';
  g.lineWidth = 10;
  g.strokeRect(14, 14, c.width - 28, c.height - 28);
  g.fillStyle = '#ff2f86';
  g.font = '900 170px "Arial Black", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class SkyLife {
  constructor(world, map) {
    this.map = map;
    this.world = world;
    const scene = world.scene;

    // ---- planes
    this.planes = [];
    // just a small red beacon blinking, like a real plane far away at night (no white landing lights)
    for (let k = 0; k < PLANES; k++) {
      const g = new THREE.Group();
      const red = sprite(0xff2a36, 4.5);
      g.add(red);
      g.userData = { red, k };
      world.skyRig.add(g);
      this.planes.push(g);
    }

    // ---- shooting star
    this.starBeat = 60;
    this.star = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).translate(-0.5, 0, 0), // head at the origin, tail along -x
      new THREE.MeshBasicMaterial({ map: streakTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: new THREE.Color(1.6, 1.7, 2) }),
    );
    this.star.renderOrder = -1.3;
    this.star.frustumCulled = false;
    this.star.visible = false;
    world.skyRig.add(this.star);

    // ---- helicopter (downtown)
    const dt = world.biomes.byId('downtown');
    this.heli = this._makeHeli();
    scene.add(this.heli.root, this.heli.spot);
    const tIn = map.timeAtBeat(dt.beat + 4);
    const tPass = map.timeAtBeat(map.unS(map.S(344))); // in the short edit: right after the cut
    // motion in edit time (map.st) so it doesn't jump where the short edit cuts bars out
    this.heliPath = { tIn: map.st(tIn), s0: map.distanceAt(tIn) + 380, v: (map.distanceAt(tPass) - (map.distanceAt(tIn) + 380)) / (map.st(tPass) - map.st(tIn)) };
    this.heliBeats = [dt.beat, 384];

    // ---- banner plane (beach, dawn)
    this.banner = this._makeBanner();
    scene.add(this.banner.root);
    this.bannerPath = { b0: 380, b1: 422, rel0: 400, rel1: -40 }; // metres ahead of us, by beat

    this._v = new THREE.Vector3();
    this._q = new THREE.Vector3();
  }

  _makeHeli() {
    const root = new THREE.Group();
    const body = std({ color: 0x1c1e2a, metalness: 0.4, roughness: 0.5 });
    const cabin = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 8).scale(1, 0.9, 1.5), body);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 6).translate(0, 0.3, 4.4), body);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.4, 0.8).translate(0, 1.0, 7.3), body);
    const skids = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 3).translate(0, -1.55, 0), body);
    const rotor = new THREE.Mesh(new THREE.BoxGeometry(10, 0.05, 0.3), body);
    rotor.position.y = 1.55;
    root.add(cabin, tail, fin, skids, rotor);
    const blink = (c, s) => {
      const m = bendMaterial(new THREE.MeshBasicMaterial({ color: c, map: radialTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      const p = new THREE.Mesh(new THREE.PlaneGeometry(s, s), m);
      return p;
    };
    const beacon = blink(new THREE.Color(3, 0.3, 0.4), 2.4);
    beacon.position.set(0, 1.9, 1);
    const strobe = blink(new THREE.Color(3, 3, 3), 3.4);
    strobe.position.set(0, -1.2, 0.2);
    const lamp = blink(new THREE.Color(2.5, 2.6, 3), 2.2);
    lamp.position.set(0, -1.3, -1.6);
    root.add(beacon, strobe, lamp);
    // searchlight cone: apex at the lamp (uv.y = 1), opening to the ground
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 3.2, 1, 16, 1, true).translate(0, -0.5, 0), beamMaterial());
    beam.frustumCulled = false;
    beam.position.copy(lamp.position);
    root.add(beam);
    const spot = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      bendMaterial(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.95, 1.1), map: radialTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })),
    );
    spot.renderOrder = 2;
    spot.frustumCulled = false;
    for (const o of [root, spot]) o.visible = false;
    return { root, rotor, beacon, strobe, lamp, beam, spot };
  }

  _makeBanner() {
    const root = new THREE.Group();
    const white = std({ color: 0xf2eee8, roughness: 0.5 });
    const red = std({ color: 0xff3d6a, roughness: 0.5 });
    // small prop plane, flying towards +z (towards us)
    const plane = new THREE.Group();
    plane.add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 7).translate(0, 0, 0), white));
    plane.add(new THREE.Mesh(new THREE.BoxGeometry(11, 0.15, 1.5).translate(0, 0.45, 0.8), white));
    plane.add(new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.12, 0.9).translate(0, 0.2, -3.1), white));
    plane.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 1.0).translate(0, 0.9, -3.1), red));
    plane.add(new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.3, 7.02), red)); // stripe
    const prop = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.15, 0.08), std({ color: 0x222228 }));
    prop.position.z = 3.6;
    plane.add(prop);
    root.add(plane);
    // tow rope + banner trailing behind (towards -z)
    const rope = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 14).translate(0, 0, -3.5 - 7), std({ color: 0x333333 }));
    root.add(rope);
    const W = 34;
    const H = 4.6;
    const geo = new THREE.PlaneGeometry(W, H, 24, 1);
    geo.rotateY(Math.PI / 2); // faces +x (towards the road); text runs towards -z
    geo.translate(0, -0.8, -17.5 - W / 2);
    const base = geo.attributes.position.array.slice();
    const flag = new THREE.Mesh(geo, std({ map: bannerTexture(BANNER_TEXT), side: THREE.DoubleSide, roughness: 0.8 }));
    flag.frustumCulled = false;
    root.add(flag);
    root.visible = false;
    return { root, prop, flag, base, W };
  }

  update(c, D, camera) {
    const t = c.t;
    const beat = c.beat;

    // ---- planes: as long as the stars are out
    const night = THREE.MathUtils.clamp((this.world.stars.material.opacity - 0.15) * 1.6, 0, 1);
    for (const g of this.planes) {
      const u = g.userData;
      const f = (((t / PLANE_PERIOD + u.k / PLANES) % 1) + 1) % 1;
      g.position.lerpVectors(P0, P1, f);
      g.position.y += Math.sin(f * Math.PI) * 25; // shallow arc: level off, then descend
      const edge = smooth(f, 0, 0.06) * (1 - smooth(f, 0.9, 1));
      const a = night * edge;
      g.visible = a > 0.01;
      if (!g.visible) continue;
      // anti-collision beacon: a short flash about once a second, a faint glow in between
      const ph = (t * 0.85 + u.k * 0.31) % 1;
      u.red.material.opacity = a * (ph < 0.12 ? 1 : 0.12);
    }

    // ---- shooting star: ~0.9 s, right to left across the upper sky ahead
    const ts = this.map.timeAtBeat(this.starBeat);
    const sa = (t - ts) / 0.9;
    this.star.visible = sa > 0 && sa < 1;
    if (this.star.visible) {
      const head = this._v.set(260, 210, -620).lerp(this._q.set(-60, 150, -650), sa);
      this.star.position.copy(head);
      this.star.lookAt(0, head.y, 0);
      // inside the facing plane, point the tail back along the path (up and to the right)
      this.star.rotateZ(Math.atan2(60, 320));
      const env = Math.sin(sa * Math.PI);
      this.star.scale.set(55 + 90 * sa, 2.2, 1);
      this.star.material.opacity = env;
    }

    this._updateHeli(c, D, t, beat);
    this._updateBanner(D, t, beat);
  }

  _updateHeli(c, D, t, beat) {
    const h = this.heli;
    const [b0, b1] = this.heliBeats;
    const on = beat > b0 && beat < b1;
    const p = this.heliPath;
    const s = p.s0 + p.v * (c.ts - p.tIn);
    const rel = s - D;
    h.root.visible = h.spot.visible = on && rel > -30 && rel < 460;
    if (!h.root.visible) return;
    const x = 12 * Math.sin(t * 0.13) + 4 * Math.sin(t * 0.37);
    const y = 52 + 3 * Math.sin(t * 0.4);
    h.root.position.set(x, y, -rel);
    h.root.rotation.set(-0.08, Math.sin(t * 0.13) * 0.25, Math.sin(t * 0.21) * 0.06); // modelled nose to -z (ahead), slight lean
    h.rotor.rotation.y = t * 38;
    h.beacon.material.opacity = Math.sin(t * 4.2) > 0.4 ? 1 : 0.1;
    const sp = (t * 1.1) % 1;
    h.strobe.material.opacity = sp < 0.04 || (sp > 0.1 && sp < 0.14) ? 1 : 0;
    for (const m of [h.beacon, h.strobe, h.lamp]) m.quaternion.copy(h.root.quaternion).invert(); // face the camera roughly
    // beam target: sweeps the road just behind the helicopter; when we get close it locks onto us
    const sweepX = Math.sin(t * 0.55) * 7;
    const sweepS = s - 22 + Math.sin(t * 0.31) * 8;
    const lock = smooth(-rel, -90, -25); // 0 far, 1 when we're right under it
    const tx = THREE.MathUtils.lerp(sweepX, c.playerX ?? 0, lock);
    const tsd = THREE.MathUtils.lerp(sweepS, D + 3, lock);
    const target = this._v.set(tx, 0.05, D - tsd);
    h.spot.position.copy(target);
    h.spot.scale.setScalar(9 + 2 * lock);
    h.spot.material.opacity = 0.55;
    // aim the cone (in heli-local space) from the lamp to the target
    h.root.updateMatrixWorld();
    const lampW = this._q.copy(h.lamp.position).applyMatrix4(h.root.matrixWorld);
    const dir = target.clone().sub(lampW);
    const len = dir.length();
    const local = dir.normalize().transformDirection(h.root.matrixWorld.clone().invert());
    h.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), local);
    h.beam.scale.set(1, len, 1);
  }

  _updateBanner(D, t, beat) {
    const b = this.banner;
    const p = this.bannerPath;
    const S = this.map.S.bind(this.map);
    const k = (S(beat) - S(p.b0)) / (S(p.b1) - S(p.b0));
    b.root.visible = k > 0 && k < 1;
    if (!b.root.visible) return;
    const rel = THREE.MathUtils.lerp(p.rel0, p.rel1, k);
    b.root.position.set(62, 32 + Math.sin(t * 0.5) * 1.2, -rel);
    // modelled nose to +z: turned round to fly away from us, so the banner trails towards us and
    // faces the road (-x) with the text reading left to right
    b.root.rotation.set(0, Math.PI, Math.sin(t * 0.4) * 0.04);
    b.prop.rotation.z = t * 45;
    // flutter: a travelling wave that grows towards the tail of the banner
    const pos = b.flag.geometry.attributes.position;
    const a = pos.array;
    for (let i = 0; i < pos.count; i++) {
      const z0 = b.base[i * 3 + 2];
      const u = THREE.MathUtils.clamp((-z0 - 17.5) / b.W, 0, 1);
      a[i * 3] = b.base[i * 3] + Math.sin(u * 9 - t * 7) * (0.15 + 0.7 * u);
      a[i * 3 + 1] = b.base[i * 3 + 1] - u * u * 0.8;
    }
    pos.needsUpdate = true;
    b.flag.geometry.computeVertexNormals();
  }
}
