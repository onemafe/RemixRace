// The ground on both sides of the road, one strip riding with the player. A hand-written shader looks
// up the biome at each point's road distance and draws land, sand, water (sinks a little, with a moon
// path of glints) or a cliff drop (sinks far down, with the lights of a city below).
import * as THREE from 'three';
import { BEND_GLSL, bendUniforms } from '../render/bend.js';
import { fogUniforms } from '../render/fog.js';
import { CLOUD_GLSL, cloudUniforms } from '../render/cloudField.js';
import { PALETTE } from './palette.js';
import { AHEAD, BEHIND, STRIP_LEN } from './road.js';
import { GROUND_N } from './Biomes.js';

export const REFL_N = 8; // lights reflected on the water (setReflections)

// x positions of the vertex columns: dense around the shorelines so the drop has a clean edge
// (out to 1100 m: the lighthouse's island stands ~520 m out)
const XS = [0, 9.5, 11, 12, 13, 14, 15, 16.5, 18, 20, 23, 26, 29, 32, 34, 36, 40, 48, 60, 90, 150, 260, 450, 700, 1100];

const vert = /* glsl */ `
  ${BEND_GLSL}
  uniform float uD;
  uniform float uS[${GROUND_N}];
  uniform vec3 uL[${GROUND_N}];
  uniform vec3 uR[${GROUND_N}];
  varying vec3 vP;     // world x, world y, road distance s
  varying vec2 vXZ;    // world x, z
  varying float vDepth;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float s = uD - wp.z;
    int bi = 0;
    for (int i = 1; i < ${GROUND_N}; i++) if (s >= uS[i]) bi = i;
    vec3 side = wp.x < 0.0 ? uL[bi] : uR[bi];
    float beyond = abs(wp.x) - side.y;
    if (side.x > 0.5) {
      float depth = side.x > 1.5 ? 75.0 : 1.6;
      wp.y -= depth * smoothstep(0.0, side.x > 1.5 ? 2.5 : 4.0, beyond);
    }
    wp.y -= uElevB.z; // ground level: sinks while we're up on the bridge
    vP = vec3(wp.x, wp.y, s);
    vXZ = wp.xz;
    vec4 mv = viewMatrix * wp;
    vDepth = bendMvFlat(mv);
    gl_Position = projectionMatrix * mv;
  }`;

const frag = /* glsl */ `
  ${CLOUD_GLSL}
  uniform float uS[${GROUND_N}];
  uniform vec3 uL[${GROUND_N}];
  uniform vec3 uR[${GROUND_N}];
  uniform vec3 uFog, uLand, uSand, uWater, uValley, uGlint, uSkyTop, uSkyMid, uSkyHor;
  uniform float uFogNear, uFogFar, uD;
  uniform vec3 uCam;
  uniform float uTime, uMoonAz, uLights, uDay;
  // lights out on the water that the sea reflects (CoastLife: the lighthouse lamp, the fleet's
  // string lights): scene x, y, z + strength, and colour
  uniform vec4 uRefl[${REFL_N}];
  uniform vec3 uReflCol[${REFL_N}];
  varying vec3 vP;
  varying vec2 vXZ;
  varying float vDepth;

  // sin-free hash: fract(sin(big) * 43758) falls apart on phone GPUs (low-precision sin) at the road
  // distances here (thousands of metres) and turns into per-pixel noise
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    // 3 octaves (was 5: the finest ones were ~1-2 m ripples and drifts, a lot of per-pixel noise);
    // scaled to the old range (0.97 / 0.875), so every threshold on it keeps its meaning
    for (int i = 0; i < 3; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return v * 1.107;
  }

  void main() {
    float s = vP.z;
    int bi = 0;
    for (int i = 1; i < ${GROUND_N}; i++) if (s >= uS[i]) bi = i;
    vec3 side = vP.x < 0.0 ? uL[bi] : uR[bi];
    float beyond = abs(vP.x) - side.y;
    // clouds overhead: sun shadows at dawn; at night they only dim the moon path on the water, so on
    // land they aren't computed at all until the sun shadows come in
    bool water = side.x > 0.5 && side.x < 1.5 && beyond >= 0.0;
    float cloud = uCloudShadow > 0.001 || water ? cloudShadowAt(vec3(vP.x, 0.0, uD - vP.z)) : 0.0;
    float sunShade = 1.0 - uCloudShadow * cloud;
    vec3 col = uLand * (1.0 + uDay * 2.5 * sunShade);
    vec3 glow = vec3(0.0); // light reflected on the water: added after the fog, so far lights still read
    float fogK = smoothstep(uFogNear, uFogFar, vDepth);

    if (side.x < 0.5 && side.z > 0.0) {
      // dunes on the landward side of a coast: moonlit sand with soft drifts and darker scrub
      // patches, thinning out into the dark land at a ragged edge 'sand' metres from the road
      float d = abs(vP.x) - 9.0;
      float n = fbm(vec2(vP.x * 0.045, s * 0.022));
      float drift = noise(vec2(vP.x * 0.35 + s * 0.05, s * 0.11));
      float edge = side.z * (0.75 + 0.5 * n);
      float sandK = 1.0 - smoothstep(edge * 0.55, edge, d);
      float scrub = smoothstep(0.55, 0.75, fbm(vec2(vP.x * 0.16 + 5.3, s * 0.09)));
      vec3 dune = uSand * (1.0 + uDay * 3.0 * sunShade) * (0.78 + 0.3 * n + 0.12 * drift);
      dune = mix(dune, mix(uLand, uSand, 0.35) * (1.0 + uDay * 2.5 * sunShade), scrub * 0.7);
      col = mix(col, dune, sandK);
    } else if (side.x > 0.5 && side.x < 1.5) {
      if (beyond < 0.0) {
        // the beach: pale (moonlit) sand, darker where the waves wet it, so the shore reads at night
        if (beyond > -side.z) {
          col = uSand * (1.0 + uDay * 3.0 * sunShade);
          col *= mix(0.62, 1.0, smoothstep(-2.5, -6.0, beyond)); // wet sand by the water
        }
        // surf: foam lines rolling up the beach
        if (side.z > 0.0) {
          float wave = fract(uTime * 0.18 + noise(vec2(s * 0.03, 1.0)) * 0.6);
          float reach = -wave * 4.0;
          float foam = smoothstep(0.6, 0.0, abs(beyond - reach)) * (1.0 - wave);
          col += vec3(0.85, 0.9, 1.0) * foam * 0.45;
        }
      } else {
        // water reflects the sky: darker underfoot, horizon colour towards the distance
        float far = smoothstep(20.0, 360.0, vDepth);
        vec3 refl = mix(mix(uSkyTop, uSkyMid, 0.6), uSkyHor, far * far);
        float ripple = fbm(vec2(vP.x * 0.12 + uTime * 0.25, s * 0.05 - uTime * 0.15));
        // painted ripples: two tones instead of a smooth gradient, with thin pale outlines drifting
        // over the surface (only near: further out they would shimmer)
        float rw = fwidth(ripple) * 1.5 + 0.002;
        float tone = smoothstep(0.5 - rw, 0.5 + rw, ripple);
        col = mix(uWater, refl, 0.5 + 0.4 * far) * mix(0.84, 1.14, mix(ripple, tone, 0.6)) * (1.0 - 0.35 * uCloudShadow * cloud);
        float rline = (1.0 - smoothstep(0.0, rw, abs(ripple - 0.62))) * (1.0 - smoothstep(40.0, 200.0, vDepth));
        col += mix(uSkyHor, uGlint, 0.3) * rline * 0.22;
        // shallows: a lighter teal band along the beach, fading out over the first 14 m
        col = mix(col, vec3(0.07, 0.24, 0.3) * (1.0 + 2.0 * uDay), smoothstep(14.0, 0.0, beyond) * 0.4);
        // painted wave crests: short pale dashes in rows parallel to the shore, rolling in towards it
        // (rows every 9 m, wobbling along the shore, broken into dashes; they fade into the distance)
        float u = beyond + 2.5 * noise(vec2(s * 0.035, vP.x * 0.02)) + uTime * 1.6;
        float band = fract(u / 9.0);
        float bw = fwidth(u / 9.0) * 1.5 + 0.004;
        float crest = smoothstep(bw, 0.0, abs(band - 0.5) - 0.045);
        float dash = step(0.56, noise(vec2(s * 0.09 + floor(u / 9.0) * 13.7, floor(u / 9.0) * 3.1)));
        vec3 crestCol = mix(uSkyHor, uGlint, 0.25) * 1.25 + 0.04;
        col = mix(col, crestCol, crest * dash * (1.0 - smoothstep(30.0, 320.0, vDepth)) * 0.65);
        // shoreline foam: a steady white line where the water meets the land, breathing a little
        float shore = smoothstep(1.2, 0.0, beyond);
        col = mix(col, vec3(0.86, 0.9, 1.0) * (0.55 + 0.25 * uDay), shore * (0.55 + 0.25 * sin(uTime * 1.7 + s * 0.15)));
        // moon / sun path: glints along the light's azimuth
        vec2 rel = vXZ - uCam.xz;
        float az = atan(rel.x, -rel.y);
        float width = 0.03 + 0.06 * (1.0 - far);
        float path = exp(-pow((az - uMoonAz) / width, 2.0));
        vec2 cell = floor(vec2(vP.x * 0.7, s * 0.35 + uTime * 0.8));
        float sparkle = step(0.8, hash(cell)) * (0.5 + 0.5 * sin(uTime * 9.0 + hash(cell + 3.1) * 40.0));
        col += uGlint * path * (0.35 + 2.4 * sparkle) * (0.6 + ripple) * (1.0 - 0.85 * cloud);
        // lights on the water: a shimmering column on the surface below each light, from its mirror
        // point towards us, broken into dashes by the ripples
        float dp = length(rel);
        for (int k = 0; k < ${REFL_N}; k++) {
          vec4 L = uRefl[k];
          if (L.w <= 0.0) continue;
          vec2 rl = L.xz - uCam.xz;
          float dl = length(rl);
          float da = az - atan(rl.x, -rl.y);
          float wk = 0.006 + 2.5 / max(dl, 1.0); // angular half width: about 2.5 m across
          float across = exp(-da * da / (wk * wk));
          float mirror = dl * uCam.y / (uCam.y + max(L.y, 0.5));
          float along = smoothstep(mirror * 0.35, mirror, dp) * (1.0 - smoothstep(dl * 0.97, dl * 1.01, dp));
          float dash = smoothstep(0.42, 0.7, noise(vec2(dp * 0.45 - uTime * 0.9, da * 90.0 + ripple * 3.0)));
          glow += uReflCol[k] * L.w * across * along * (0.25 + 1.1 * dash);
        }
        fogK *= 0.85;
      }
    } else if (side.x > 1.5 && beyond > 0.0) {
      // far below the cliff: city lights under a sea of clouds
      col = uValley;
      vec2 gp = vec2(vP.x, s) / 7.0;
      vec2 c = floor(gp);
      float h = hash(c);
      vec2 f = fract(gp) - (0.25 + 0.5 * vec2(hash(c + 1.7), hash(c + 4.2)));
      // the lights are ~1 m dots, far below a pixel from up here: drawn as they were they flicker on and
      // off between pixels as we drive (coloured sparkle, worst on a phone's smaller screen). So a light
      // is never smaller than about a pixel (and dimmer as it grows: same light), and once a pixel spans
      // several cells it shows their average glow
      float fw = max(fwidth(gp.x), fwidth(gp.y)); // cells per pixel
      float r = max(0.09, fw * 0.9);
      float dotL = smoothstep(r, 0.0, length(f)) * (0.0081 / (r * r)) * step(0.55, h);
      dotL = mix(dotL, 0.0034, smoothstep(0.2, 0.45, fw)); // 0.45 lit x the dot's area
      float tw = 0.7 + 0.3 * sin(uTime * 3.0 + h * 50.0);
      vec3 lc = mix(vec3(1.0, 0.72, 0.45), vec3(1.0, 0.35, 0.7), step(0.8, hash(c + 9.0)));
      col += lc * dotL * tw * uLights;
      float cl = fbm(vec2(vP.x * 0.018 + uTime * 0.01, s * 0.012 + uTime * 0.02));
      float cover = smoothstep(0.42, 0.72, cl);
      vec3 cloudCol = mix(uSkyMid, uSkyTop, 0.35) * (0.75 + 0.35 * cl) + vec3(0.01, 0.015, 0.03);
      col = mix(col, cloudCol, cover * 0.9);
      fogK *= 0.6;
    }

    gl_FragColor = vec4(mix(col, uFog, fogK) + glow * (1.0 - 0.5 * fogK), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Ground {
  constructor(scene, biomes) {
    const segZ = 220;
    const g = new THREE.BufferGeometry();
    const xs = [...XS.slice(1).reverse().map((x) => -x), ...XS];
    const pos = [];
    const zc = -(AHEAD - BEHIND) / 2;
    for (let j = 0; j <= segZ; j++) {
      const z = zc + STRIP_LEN / 2 - (j / segZ) * STRIP_LEN;
      for (const x of xs) pos.push(x, -0.03, z);
    }
    const idx = [];
    const W = xs.length;
    for (let j = 0; j < segZ; j++) {
      for (let i = 0; i < W - 1; i++) {
        const a = j * W + i;
        idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W);
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);

    const u = biomes.groundUniforms();
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        ...bendUniforms,
        uD: { value: 0 },
        uS: { value: u.S },
        uL: { value: u.L },
        uR: { value: u.R },
        ...fogUniforms,
        ...cloudUniforms,
        uSkyTop: { value: new THREE.Color() },
        uSkyMid: { value: new THREE.Color() },
        uSkyHor: { value: new THREE.Color() },
        uDay: { value: 0 },
        uLand: { value: new THREE.Color(PALETTE.ground) },
        uSand: { value: new THREE.Color(0x3a2a40) }, // moonlit sand: lighter than the land, so the beach reads
        uWater: { value: new THREE.Color(0x0a1830) }, // deep blue: the sky reflected on top of it
        uValley: { value: new THREE.Color(0x04040b) },
        uGlint: { value: new THREE.Color(0xffd2ea) },
        uCam: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uMoonAz: { value: Math.atan2(-170, 780) },
        uLights: { value: 2.2 },
        uRefl: { value: Array.from({ length: REFL_N }, () => new THREE.Vector4()) },
        uReflCol: { value: Array.from({ length: REFL_N }, () => new THREE.Color()) },
      },
      vertexShader: vert,
      fragmentShader: frag,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  // lights the sea reflects this frame: [{ x, y, z (scene), i (strength), col: THREE.Color }]
  setReflections(list) {
    const u = this.mat.uniforms;
    for (let k = 0; k < REFL_N; k++) {
      const l = list[k];
      if (!l) {
        u.uRefl.value[k].w = 0;
        continue;
      }
      u.uRefl.value[k].set(l.x, l.y, l.z, l.i);
      u.uReflCol.value[k].copy(l.col);
    }
  }

  update(D, t, camera) {
    this.mat.uniforms.uD.value = D;
    this.mat.uniforms.uTime.value = t;
    this.mat.uniforms.uCam.value.copy(camera.position);
  }
}
