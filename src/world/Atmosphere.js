// Time of day over the song: night -> blue hour -> dawn -> sunrise. Drives the sky gradient, the
// fog (always equal to the sky at the horizon), hemisphere + key light, stars, the moon setting, the
// sun rising over the sea, the environment map, and the per-location neon colours.
import * as THREE from 'three';
import { fogUniforms } from '../render/fog.js';
import { skyFogUniforms } from '../render/bend.js';
import { neon, setGlow } from './Factories.js';
import { WARM } from '../look.js';

const C = (hex) => new THREE.Color(hex);

// keyframes by beat
const NEON_KEYS = [
  { b: 0, top: 0x03051a, mid: 0x101a48, hor: 0x5b2bbd, hemiS: 0x4a5cff, hemiG: 0x0a0614, hemiI: 0.6, key: 0xaab8ff, keyI: 0.08, stars: 1 },
  { b: 128, top: 0x030822, mid: 0x0c2452, hor: 0x2a73c4, hemiS: 0x3f8cff, hemiG: 0x06101a, hemiI: 0.65, key: 0xb0d0ff, keyI: 0.08, stars: 1 },
  { b: 192, top: 0x080d36, mid: 0x262c74, hor: 0x8d47c4, hemiS: 0x6a5cff, hemiG: 0x0c0818, hemiI: 0.7, key: 0xc0b8ff, keyI: 0.08, stars: 0.85 },
  { b: 256, top: 0x0e1748, mid: 0x3a3784, hor: 0xe8608e, hemiS: 0x8a6cff, hemiG: 0x140a1c, hemiI: 0.75, key: 0xffb8d0, keyI: 0.12, stars: 0.6 },
  { b: 352, top: 0x253a86, mid: 0x8656a6, hor: 0xff9466, hemiS: 0xb08cff, hemiG: 0x2a1424, hemiI: 0.8, key: 0xffc49a, keyI: 0.7, stars: 0.25 },
  { b: 420, top: 0x4f95dc, mid: 0xe7a6bd, hor: 0xffcf86, hemiS: 0xa8ccff, hemiG: 0x3a2630, hemiI: 1.05, key: 0xffd6a6, keyI: 1.2, stars: 0 },
  { b: 520, top: 0x67b2ee, mid: 0xf6c9c2, hor: 0xffecbe, hemiS: 0xb8d8ff, hemiG: 0x40302c, hemiI: 1.15, key: 0xffe2b8, keyI: 1.35, stars: 0 },
];
// warm look: a plain deep-blue night (no violet), a faint orange town glow low on the horizon, then the
// same dawn
const WARM_KEYS = [
  { b: 0, top: 0x02040c, mid: 0x0b1530, hor: 0x3a3550, hemiS: 0x5a6a9a, hemiG: 0x140c06, hemiI: 0.6, key: 0xb8c4e0, keyI: 0.08, stars: 1 },
  { b: 128, top: 0x02060f, mid: 0x0c1c3a, hor: 0x2f4468, hemiS: 0x5a78a8, hemiG: 0x120c08, hemiI: 0.65, key: 0xc0d0ec, keyI: 0.08, stars: 1 },
  { b: 192, top: 0x050a1c, mid: 0x18244a, hor: 0x5a4458, hemiS: 0x6a74a0, hemiG: 0x160e08, hemiI: 0.7, key: 0xd0c8d8, keyI: 0.08, stars: 0.85 },
  { b: 256, top: 0x0a1230, mid: 0x26305a, hor: 0x9a5a48, hemiS: 0x7a80a8, hemiG: 0x1c1008, hemiI: 0.75, key: 0xffc8a0, keyI: 0.12, stars: 0.6 },
  { b: 352, top: 0x22386e, mid: 0x7a6a8a, hor: 0xffa060, hemiS: 0xa898b8, hemiG: 0x2a180c, hemiI: 0.8, key: 0xffc49a, keyI: 0.7, stars: 0.25 },
  { b: 420, top: 0x4f8fd0, mid: 0xe0b0a0, hor: 0xffcf86, hemiS: 0xa8c4e8, hemiG: 0x3a2818, hemiI: 1.05, key: 0xffd6a6, keyI: 1.2, stars: 0 },
  { b: 520, top: 0x67b2ee, mid: 0xf2d0b8, hor: 0xffecbe, hemiS: 0xb8d8ff, hemiG: 0x40302c, hemiI: 1.15, key: 0xffe2b8, keyI: 1.35, stars: 0 },
];
const KEYS = (WARM ? WARM_KEYS : NEON_KEYS).map((k) => ({ ...k, top: C(k.top), mid: C(k.mid), hor: C(k.hor), hemiS: C(k.hemiS), hemiG: C(k.hemiG), key: C(k.key) }));

// neon edge / lamp colour per location
const NEON_BIOME = {
  boulevard: [0xff4fa3, 0xff9ccf],
  cliff: [0x9a6bff, 0xd2c2ff],
  tunnel: [0xff8a3d, 0xffc08a],
  coast: [0x3de8ff, 0xb0f6ff],
  bridge: [0x5dffc8, 0xfff1c9],
  downtown: [0xff3d9a, 0xffd27a],
  beach: [0xffa26b, 0xffe0b0],
};
// warm look: road lights and lamps stay in the sodium / amber family, each place a shade apart
const WARM_BIOME = {
  boulevard: [0xffa043, 0xffc98a],
  cliff: [0xffb35a, 0xffd9a0],
  tunnel: [0xff8a3d, 0xffc08a],
  coast: [0xffa94d, 0xffd49a],
  bridge: [0xffc46b, 0xfff1c9],
  downtown: [0xff7a35, 0xffd27a],
  beach: [0xffa26b, 0xffe0b0],
};
const BIOME_NEON = WARM ? WARM_BIOME : NEON_BIOME;

const MOON = { az0: -0.16, el0: 0.2, az1: 0.5, el1: -0.07, b1: 400 }; // drifts right and sets
const SUN = { az: -0.3, el0: -0.12, el1: 0.13, b0: 320, b1: 511 }; // rises over the sea (left)
const R = 780;

const tmp = {};
for (const k of ['top', 'mid', 'hor', 'hemiS', 'hemiG', 'key']) tmp[k] = new THREE.Color();

export class Atmosphere {
  constructor(world, renderer) {
    this.w = world;
    this.renderer = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this._frame = 0;
    this._edge = new THREE.Color(BIOME_NEON.boulevard[0]);
    this._lamp = new THREE.Color(BIOME_NEON.boulevard[1]);
    this._lastD = 0;
    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    this.mist = 0;
  }

  // short edit: keys are compared in edit beats (S), so the sky is squeezed across a cut, never jumps
  _S(b) {
    return this.w.map ? this.w.map.S(b) : b;
  }

  _sample(beat) {
    let i = 0;
    while (i < KEYS.length - 2 && beat >= KEYS[i + 1].b) i++;
    const a = KEYS[i];
    const b = KEYS[i + 1];
    let f = THREE.MathUtils.clamp((this._S(beat) - this._S(a.b)) / (this._S(b.b) - this._S(a.b)), 0, 1);
    f = f * f * (3 - 2 * f);
    for (const k of Object.keys(tmp)) tmp[k].copy(a[k]).lerp(b[k], f);
    return {
      hemiI: THREE.MathUtils.lerp(a.hemiI, b.hemiI, f),
      keyI: THREE.MathUtils.lerp(a.keyI, b.keyI, f),
      stars: THREE.MathUtils.lerp(a.stars, b.stars, f),
    };
  }

  update(beat, D) {
    const w = this.w;
    const s = this._sample(Math.max(0, beat));
    const u = w.skyMat.uniforms;
    u.top.value.copy(tmp.top);
    u.mid.value.copy(tmp.mid);
    u.horizon.value.copy(tmp.hor);

    // sun and moon on their arcs
    const mk = THREE.MathUtils.clamp(this._S(beat) / this._S(MOON.b1), 0, 1);
    const maz = THREE.MathUtils.lerp(MOON.az0, MOON.az1, mk);
    const mel = THREE.MathUtils.lerp(MOON.el0, MOON.el1, mk);
    dirFrom(maz, mel, this.moonDir);
    const sk = THREE.MathUtils.clamp((this._S(beat) - this._S(SUN.b0)) / (this._S(SUN.b1) - this._S(SUN.b0)), 0, 1);
    const sel = THREE.MathUtils.lerp(SUN.el0, SUN.el1, Math.sin((sk * Math.PI) / 2));
    dirFrom(SUN.az, sel, this.sunDir);
    w.moon.position.copy(this.moonDir).multiplyScalar(R);
    w.halo.position.copy(this.moonDir).multiplyScalar(R * 1.01);
    w.moon.lookAt(0, 0, 0);
    w.halo.lookAt(0, 0, 0);
    w.moon.visible = w.halo.visible = mel > -0.06;
    w.sun.position.copy(this.sunDir).multiplyScalar(R * 0.98);
    w.sunHalo.position.copy(this.sunDir).multiplyScalar(R);
    w.sun.lookAt(0, 0, 0);
    w.sunHalo.lookAt(0, 0, 0);
    const sunUp = THREE.MathUtils.smoothstep(sel, -0.1, 0.06);
    w.sun.visible = w.sunHalo.visible = sel > -0.09;
    w.sunHaloMat.opacity = 0.42 * sunUp;
    u.sunDir.value.copy(this.sunDir);
    u.sunAmt.value = THREE.MathUtils.smoothstep(sel, -0.14, 0.05) * 0.7;

    // fog = the sky at the horizon (same formula as the sky shader at h = 0)
    const glow = u.glow.value;
    fogUniforms.uFog.value.copy(tmp.mid).multiplyScalar(0.45).add(tmp.hor.clone().multiplyScalar(0.55 * glow));
    // mist on the cliff: the fog closes in (we are up in the clouds)
    const biome = w.biomes.at(D + 60);
    const mistTarget = biome.mist ?? 0;
    const dD = Math.abs(D - this._lastD);
    const k = dD > 200 ? 1 : 1 - Math.exp(-dD / 120);
    this.mist += (mistTarget - this.mist) * k;
    fogUniforms.uFogNear.value = THREE.MathUtils.lerp(110, 25, this.mist);
    fogUniforms.uFogFar.value = THREE.MathUtils.lerp(430, 260, this.mist);
    // inside the cliff clouds the haze turns a soft sky blue (not bright lavender)
    if (this.mist > 0.01) fogUniforms.uFog.value.lerp(tmp.mid.clone().lerp(tmp.top, 0.3).lerp(new THREE.Color(0x8fa8d8), 0.25), this.mist * 0.6);
    skyFogUniforms.uSkyTop.value.copy(tmp.top);
    skyFogUniforms.uSkyMid.value.copy(tmp.mid);
    skyFogUniforms.uSkyHor.value.copy(tmp.hor);
    skyFogUniforms.uSkyGlow.value = glow;
    skyFogUniforms.uMistMix.value = this.mist * 0.8;
    const fog = w.scene.fog;
    fog.color.copy(fogUniforms.uFog.value);
    fog.near = fogUniforms.uFogNear.value;
    fog.far = fogUniforms.uFogFar.value;

    // lights + stars
    w.hemi.color.copy(tmp.hemiS);
    w.hemi.groundColor.copy(tmp.hemiG);
    w.hemi.intensity = s.hemiI * 0.6; // the rest comes from the shadow-casting light (render/Shadows.js)
    this.sunUp = sunUp;
    w.keyLight.color.copy(tmp.key);
    w.keyLight.intensity = s.keyI;
    const keyDir = sel > -0.02 ? this.sunDir : this.moonDir;
    w.keyLight.position.copy(keyDir).multiplyScalar(100);
    w.stars.material.opacity = s.stars;
    // far skyline sits in the haze: dark at night, soft silhouettes at dawn
    w.mats.skyline.color.set(0x0a0818).lerp(fogUniforms.uFog.value, 0.25 + 0.45 * sunUp);

    // glints on the water follow whichever light is up
    const gu = w.ground.mat.uniforms;
    gu.uMoonAz.value = sel > 0 ? SUN.az : maz;
    gu.uGlint.value.set(sel > 0 ? 0xffd9a0 : WARM ? 0xfff0dc : 0xffe6f4);
    gu.uSkyMid.value.copy(tmp.mid);
    gu.uSkyHor.value.copy(tmp.hor);
    gu.uSkyTop.value.copy(tmp.top);
    gu.uDay.value = sunUp;

    // neon colour per location, eased by distance
    const nb = BIOME_NEON[w.biomes.at(D + 40).id] ?? BIOME_NEON.boulevard;
    const nk = dD > 200 ? 1 : 1 - Math.exp(-dD / 90);
    this._edge.lerp(tmpCol.set(nb[0]), nk);
    this._lamp.lerp(tmpCol.set(nb[1]), nk);
    neon.edge.userData.baseColor.copy(this._edge);
    setGlow(neon.edge, 1);
    neon.lampHead.userData.baseColor.copy(this._lamp);
    setGlow(neon.lampHead, 1);
    neon.lampPool.userData.baseColor.copy(this._lamp);
    setGlow(neon.lampPool, neon.lampPool.userData.base);
    w.haloMat.userData.tint = this._edge;
    this._lastD = D;

    // environment map follows the sky (cheap: a tiny sphere scene), ~once per second
    if (this._frame++ % 60 === 0) {
      const rt = this.pmrem.fromScene(w.envScene, 0.02);
      if (this._envRT) this._envRT.dispose();
      this._envRT = rt;
      w.scene.environment = rt.texture;
    }
  }
}

const tmpCol = new THREE.Color();
function dirFrom(az, el, out) {
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}
