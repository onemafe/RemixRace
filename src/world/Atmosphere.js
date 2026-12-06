// Time of day over the song: night -> blue hour -> dawn -> sunrise. Drives the sky gradient, the
// fog (always equal to the sky at the horizon), hemisphere + key light, stars, the moon setting, the
// sun rising over the sea (and its glow for the toon material's sky light), and the per-location neon colours.
import * as THREE from 'three';
import { fogUniforms } from '../render/fog.js';
import { skyFogUniforms } from '../render/bend.js';
import { neon, setGlow } from './Factories.js';
import { theme, ch } from '../theme.js';
import { look } from '../render/look.js';
import { toonUniforms } from '../render/toon.js';

const C = (hex) => new THREE.Color(hex);

// Sky keyframes by beat, one set per light theme (src/theme.js); the sky is the crossfade of both.
// The dawn is one long ramp from drop 2 in the city (256) to the moment we stop in the lot (431): the
// blue hour (352) is a waypoint on it (via), not a stop. Keys are eased per run, from one key that isn't a
// waypoint to the next, and passed through linearly in between, so the sky doesn't pause at the start of
// the peak and then rush across the city's edge (it did: two eased segments, the second at its steepest
// right as we left the city). After the stop it pales a little more to the end.
// pink: a deep-blue night with a mauve glow low on the horizon (the toon reference: blue sky, clouds lit
//       pink), then the pink dawn
const PINK_KEYS = [
  { b: 0, top: 0x03051a, mid: 0x101a44, hor: 0x5a3a72, hemiS: 0x5a64b0, hemiG: 0x140a12, hemiI: 0.6, key: 0xb8c0f0, keyI: 0.08, stars: 1 },
  { b: 128, top: 0x030822, mid: 0x0e2250, hor: 0x3a4a86, hemiS: 0x5a74b8, hemiG: 0x100a10, hemiI: 0.65, key: 0xb8ccf4, keyI: 0.08, stars: 1 },
  { b: 192, top: 0x070c30, mid: 0x222a66, hor: 0x7a4a86, hemiS: 0x6a6cb0, hemiG: 0x140a14, hemiI: 0.7, key: 0xc8bce8, keyI: 0.08, stars: 0.85 },
  { b: 256, top: 0x0c1544, mid: 0x34337a, hor: 0xd8608e, hemiS: 0x8070c0, hemiG: 0x1c0c18, hemiI: 0.75, key: 0xffb8d0, keyI: 0.12, stars: 0.6 },
  { b: 352, via: true, top: 0x253a86, mid: 0x8656a6, hor: 0xff9466, hemiS: 0xb08cff, hemiG: 0x2a1424, hemiI: 0.8, key: 0xffc49a, keyI: 0.7, stars: 0.25 },
  { b: 431, top: 0x4f95dc, mid: 0xe7a6bd, hor: 0xffcf86, hemiS: 0xa8ccff, hemiG: 0x3a2630, hemiI: 1.05, key: 0xffd6a6, keyI: 1.2, stars: 0 },
  { b: 520, top: 0x67b2ee, mid: 0xf6c9c2, hor: 0xffecbe, hemiS: 0xb8d8ff, hemiG: 0x40302c, hemiI: 1.15, key: 0xffe2b8, keyI: 1.35, stars: 0 },
];
// warm: a plain deep-blue night, a faint orange town glow low on the horizon, then a peach dawn
const WARM_KEYS = [
  { b: 0, top: 0x02040c, mid: 0x0b1530, hor: 0x3a3550, hemiS: 0x5a6a9a, hemiG: 0x140c06, hemiI: 0.6, key: 0xb8c4e0, keyI: 0.08, stars: 1 },
  { b: 128, top: 0x02060f, mid: 0x0c1c3a, hor: 0x2f4468, hemiS: 0x5a78a8, hemiG: 0x120c08, hemiI: 0.65, key: 0xc0d0ec, keyI: 0.08, stars: 1 },
  { b: 192, top: 0x050a1c, mid: 0x18244a, hor: 0x5a4458, hemiS: 0x6a74a0, hemiG: 0x160e08, hemiI: 0.7, key: 0xd0c8d8, keyI: 0.08, stars: 0.85 },
  { b: 256, top: 0x0a1230, mid: 0x26305a, hor: 0x9a5a48, hemiS: 0x7a80a8, hemiG: 0x1c1008, hemiI: 0.75, key: 0xffc8a0, keyI: 0.12, stars: 0.6 },
  { b: 352, via: true, top: 0x22386e, mid: 0x7a6a8a, hor: 0xffa060, hemiS: 0xa898b8, hemiG: 0x2a180c, hemiI: 0.8, key: 0xffc49a, keyI: 0.7, stars: 0.25 },
  { b: 431, top: 0x4f8fd0, mid: 0xe0b0a0, hor: 0xffcf86, hemiS: 0xa8c4e8, hemiG: 0x3a2818, hemiI: 1.05, key: 0xffd6a6, keyI: 1.2, stars: 0 },
  { b: 520, top: 0x67b2ee, mid: 0xf2d0b8, hor: 0xffecbe, hemiS: 0xb8d8ff, hemiG: 0x40302c, hemiI: 1.15, key: 0xffe2b8, keyI: 1.35, stars: 0 },
];
const prep = (keys) => keys.map((k) => ({ ...k, top: C(k.top), mid: C(k.mid), hor: C(k.hor), hemiS: C(k.hemiS), hemiG: C(k.hemiG), key: C(k.key) }));
const KEYS_P = prep(PINK_KEYS);
const KEYS_W = prep(WARM_KEYS);

// road-edge light / street-lamp colour per location and theme: pink accents with warm lamps (not
// everything pink), or the sodium / amber family; each place a shade apart
const PINK_BIOME = {
  boulevard: [0xff4fa3, 0xffc6a0],
  cliff: [0xff6fae, 0xffd6b4],
  tunnel: [0xff8a3d, 0xffc08a],
  coast: [0xff5f9e, 0xffd0a8],
  seacliffs: [0xff5f9e, 0xffd0a8],
  bridge: [0xff9ccf, 0xfff1c9],
  quay: [0xff6fae, 0xffd8b0],
  downtown: [0xff3d9a, 0xffd27a],
  beach: [0xffa26b, 0xffe0b0],
};
const WARM_BIOME = {
  boulevard: [0xffa043, 0xffc98a],
  cliff: [0xffb35a, 0xffd9a0],
  tunnel: [0xff8a3d, 0xffc08a],
  coast: [0xffa94d, 0xffd49a],
  seacliffs: [0xffa94d, 0xffd49a],
  bridge: [0xffc46b, 0xfff1c9],
  quay: [0xffa94d, 0xffd49a],
  downtown: [0xff7a35, 0xffd27a],
  beach: [0xffa26b, 0xffe0b0],
};
const _bc = [new THREE.Color(), new THREE.Color(), new THREE.Color()];
// [edge, lamp] of a location for the current theme mix
function biomeColors(id) {
  const p = PINK_BIOME[id] ?? PINK_BIOME.boulevard;
  const w = WARM_BIOME[id] ?? WARM_BIOME.boulevard;
  _bc[0].set(p[0]).lerp(_bc[2].set(w[0]), theme.k);
  _bc[1].set(p[1]).lerp(_bc[2].set(w[1]), theme.k);
  return _bc;
}

const MOON = { az0: -0.16, el0: 0.2, az1: 0.5, el1: -0.07, b1: 400 }; // drifts right and sets
// rises over the sea (left), in step with the sky's dawn ramp. Elevation (rad) by beat, linear between
// the points: from -0.1 to 0.06 it clears the horizon, which is sunUp (it lights the scene: an even
// eased ramp from late drop 2 in the city, 282, to our stop in the lot, 431), then it climbs on slowly
const SUN = { az: -0.3 };
const SUN_EL = [
  [256, -0.13],
  [282, -0.1],
  [431, 0.06],
  [511, 0.13],
];
const R = 780;
// the sky's key hands over from the moon (set by then) to the sun as the sun nears the horizon: a
// crossfade over these sun elevations (rad), not a switch (the clouds flared up with sunlight at once
// as we left the city, and the glints on the water jumped across)
const HANDOVER = [-0.11, 0.06]; // (from the city's edge to the lot)
const GLINT_SUN = new THREE.Color(0xffd9a0);

const tmp = {};
const tmpW = {};
for (const k of ['top', 'mid', 'hor', 'hemiS', 'hemiG', 'key']) {
  tmp[k] = new THREE.Color();
  tmpW[k] = new THREE.Color();
}

export class Atmosphere {
  constructor(world, renderer) {
    this.w = world;
    this.renderer = renderer;
    this._frame = 0;
    this._edge = biomeColors('boulevard')[0].clone();
    this._lamp = biomeColors('boulevard')[1].clone();
    this._lastD = 0;
    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    this.keyDir = new THREE.Vector3();
    this.sunKey = 0; // 0 the moon is the sky's key .. 1 the sun is (HANDOVER)
    this.mist = 0;
  }

  // short edit: keys are compared in edit beats (S), so the sky is squeezed across a cut, never jumps
  _S(b) {
    return this.w.map ? this.w.map.S(b) : b;
  }

  // the sun's elevation at this beat (SUN_EL)
  _sunEl(beat) {
    const s = this._S(beat);
    let i = 0;
    while (i < SUN_EL.length - 2 && beat >= SUN_EL[i + 1][0]) i++;
    const [b0, e0] = SUN_EL[i];
    const [b1, e1] = SUN_EL[i + 1];
    const f = THREE.MathUtils.clamp((s - this._S(b0)) / (this._S(b1) - this._S(b0)), 0, 1);
    return THREE.MathUtils.lerp(e0, e1, f);
  }

  // sky keys at this beat for one theme's set, into out (colours) + returned scalars. The run of keys
  // around the beat (between two keys that aren't waypoints) is eased as a whole; the eased position
  // then falls between two of its keys, which are blended linearly.
  _sampleSet(KEYS, beat, out) {
    const S = (b) => this._S(b);
    let i = 0;
    while (i < KEYS.length - 2 && beat >= KEYS[i + 1].b) i++;
    let r0 = i;
    while (r0 > 0 && KEYS[r0].via) r0--;
    let r1 = i + 1;
    while (r1 < KEYS.length - 1 && KEYS[r1].via) r1++;
    const s0 = S(KEYS[r0].b);
    const s1 = S(KEYS[r1].b);
    let e = THREE.MathUtils.clamp((S(beat) - s0) / (s1 - s0), 0, 1);
    e = s0 + e * e * (3 - 2 * e) * (s1 - s0); // eased position in the run (edit beats)
    let j = r0;
    while (j < r1 - 1 && e >= S(KEYS[j + 1].b)) j++;
    const a = KEYS[j];
    const b = KEYS[j + 1];
    const f = THREE.MathUtils.clamp((e - S(a.b)) / (S(b.b) - S(a.b)), 0, 1);
    for (const k of Object.keys(out)) out[k].copy(a[k]).lerp(b[k], f);
    return {
      hemiI: THREE.MathUtils.lerp(a.hemiI, b.hemiI, f),
      keyI: THREE.MathUtils.lerp(a.keyI, b.keyI, f),
      stars: THREE.MathUtils.lerp(a.stars, b.stars, f),
    };
  }

  // both themes' skies, crossfaded by the theme mix
  _sample(beat) {
    const p = this._sampleSet(KEYS_P, beat, tmp);
    const m = theme.k;
    if (m <= 0) return p;
    const w = this._sampleSet(KEYS_W, beat, tmpW);
    for (const k of Object.keys(tmp)) tmp[k].lerp(tmpW[k], m);
    return {
      hemiI: THREE.MathUtils.lerp(p.hemiI, w.hemiI, m),
      keyI: THREE.MathUtils.lerp(p.keyI, w.keyI, m),
      stars: THREE.MathUtils.lerp(p.stars, w.stars, m),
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
    const sel = this._sunEl(beat);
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
    toonUniforms.uSkySunDir.value.copy(this.sunDir); // (the toon material's sky light: render/toon.js)
    toonUniforms.uSkySunCol.value.copy(u.sunCol.value).multiplyScalar(u.sunAmt.value);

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
    w.hemi.intensity = s.hemiI * 0.6; // the rest comes from the key light (render/Shadows.js)
    this.sunUp = sunUp;
    // the sky's key (colour, strength, direction): not a light of its own, main.js feeds it into the key
    // light (render/Shadows.js) and the clouds read it
    w.keyLight.color.copy(tmp.key);
    w.keyLight.intensity = s.keyI;
    const sunKey = (this.sunKey = THREE.MathUtils.smoothstep(sel, HANDOVER[0], HANDOVER[1]));
    const keyDir = this.keyDir.copy(this.moonDir).lerp(this.sunDir, sunKey).normalize();
    w.keyLight.position.copy(keyDir).multiplyScalar(100);
    w.stars.material.opacity = s.stars;
    // far skyline sits in the haze: dark at night, soft silhouettes at dawn
    w.mats.skyline.color.set(0x0a0818).lerp(fogUniforms.uFog.value, 0.25 + 0.45 * sunUp);

    // glints on the water follow whichever light is up
    const gu = w.ground.mat.uniforms;
    gu.uMoonAz.value = THREE.MathUtils.lerp(maz, SUN.az, sunKey);
    gu.uGlint.value.copy(ch.glint).lerp(GLINT_SUN, sunKey);
    gu.uSkyMid.value.copy(tmp.mid);
    gu.uSkyHor.value.copy(tmp.hor);
    gu.uSkyTop.value.copy(tmp.top);
    gu.uDay.value = sunUp;

    // neon colour per location, eased by distance
    const nb = biomeColors(w.biomes.at(D + 40).id);
    // eased by distance; a theme switch while paused (dD = 0) snaps, so it shows at once
    const nk = dD > 200 || this._themeK !== theme.k ? 1 : 1 - Math.exp(-dD / 90);
    this._themeK = theme.k;
    this._edge.lerp(nb[0], nk);
    this._lamp.lerp(nb[1], nk);
    neon.edge.userData.baseColor.copy(this._edge);
    setGlow(neon.edge, 2 * look.neon); // the parapet lamps are small: brighter than the old strips
    neon.lampHead.userData.baseColor.copy(this._lamp);
    setGlow(neon.lampHead, 1);
    w.haloMat.userData.tint = this._edge;
    this._lastD = D;
  }
}

function dirFrom(az, el, out) {
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}
