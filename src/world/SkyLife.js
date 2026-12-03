// Things moving in the sky (none of them follow the music — they just live):
//   planes     : night. A queue of airliners on approach to an airport behind the skyline on the right,
//                seen only as blinking red beacons. Far away, they ride with the camera.
//   star       : one shooting star, the bar before the kick comes in.
//   (the news helicopter downtown is gameplay now: traffic/HeliChase.js)
//   banner     : dawn. A small plane crossing the road ahead of us from right to left, towing a banner
//                with a line from the song broadside to us; it holds its distance ahead while it
//                crosses, so the banner reads left to right across the whole view.
// Everything is a function of song time / distance, so seeking just works.
import * as THREE from 'three';
import { bendMaterial } from '../render/bend.js';
import { glowMat, loadParts, partsGroup, radialTexture } from './Factories.js';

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

// small prop plane (the banner plane at dawn, the stunt plane over the bridge), nose to +z.
// Blocking until the Blender model loads (tools/blender/build_skylife.py -> skylife.glb: a cream
// high-wing taildragger with cherry-pink trim, nav lights on the wing tips); `prop` is the pivot the
// callers spin about z.
export function makePropPlane(white = std({ color: 0xf2eee8, roughness: 0.5 }), red = std({ color: 0xff3d6a, roughness: 0.5 })) {
  const plane = new THREE.Group();
  const hull = new THREE.Group();
  hull.add(
    new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 7).translate(0, 0, 0), white),
    new THREE.Mesh(new THREE.BoxGeometry(11, 0.15, 1.5).translate(0, 0.45, 0.8), white),
    new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.12, 0.9).translate(0, 0.2, -3.1), white),
    new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 1.0).translate(0, 0.9, -3.1), red),
    new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.3, 7.02), red), // stripe
  );
  const prop = new THREE.Group();
  prop.position.z = 3.6;
  prop.add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.15, 0.08), std({ color: 0x222228 })));
  plane.add(hull, prop);
  loadParts('skylife.glb').then((parts) => {
    const glow = (k) => ({ GlowRed: glowMat(0xff2030, 2.2), GlowGreen: glowMat(0x30ff70, 1.6) })[k] ?? null;
    const body = partsGroup(parts, 'Plane', glow, { shadows: false });
    const blades = partsGroup(parts, 'PlaneProp', glow, { shadows: false });
    if (!body || !blades) return;
    hull.clear();
    hull.add(body);
    prop.clear();
    prop.add(blades);
  });
  return { group: plane, prop };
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

    // ---- banner plane (beach, dawn)
    this.banner = this._makeBanner();
    scene.add(this.banner.root);
    // metres ahead of us (rel) and across the road (x), by beat: it holds ~55 m ahead (further out the
    // dawn haze and the sun's glare wash it out) and high enough to clear the glow round the low sun,
    // crossing from right to left, the plane entering off the right edge, the banner leaving off the left
    this.bannerPath = { b0: 380, b1: 422, rel0: 58, rel1: 52, x0: 80, x1: -100, y: 19 };

    this._v = new THREE.Vector3();
    this._q = new THREE.Vector3();
  }

  _makeBanner() {
    const root = new THREE.Group();
    const white = std({ color: 0xf2eee8, roughness: 0.5 });
    const red = std({ color: 0xff3d6a, roughness: 0.5 });
    // small prop plane, flying towards +z (towards us)
    const { group: plane, prop } = makePropPlane(white, red);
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

    this._updateBanner(D, t, beat);
  }

  _updateBanner(D, t, beat) {
    const b = this.banner;
    const p = this.bannerPath;
    const S = this.map.S.bind(this.map);
    const k = (S(beat) - S(p.b0)) / (S(p.b1) - S(p.b0));
    b.root.visible = k > 0 && k < 1;
    if (!b.root.visible) return;
    const rel = THREE.MathUtils.lerp(p.rel0, p.rel1, k);
    b.root.position.set(THREE.MathUtils.lerp(p.x0, p.x1, k), p.y + Math.sin(t * 0.5) * 1.2, -rel);
    // modelled nose to +z, the banner trailing behind (-z) and facing +x: yawed nose-left, so it
    // flies across the road, the banner trails to its right, faces us and reads left to right
    b.root.rotation.set(0, -Math.PI / 2, Math.sin(t * 0.4) * 0.04);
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
