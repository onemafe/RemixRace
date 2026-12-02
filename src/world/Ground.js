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

// x positions of the vertex columns: dense around the shorelines so the drop has a clean edge
const XS = [0, 9.5, 11, 12, 13, 14, 15, 16.5, 18, 20, 23, 26, 29, 32, 34, 36, 40, 48, 60, 90, 150, 260, 450];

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
  varying vec3 vP;
  varying vec2 vXZ;
  varying float vDepth;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return v;
  }

  void main() {
    float s = vP.z;
    int bi = 0;
    for (int i = 1; i < ${GROUND_N}; i++) if (s >= uS[i]) bi = i;
    vec3 side = vP.x < 0.0 ? uL[bi] : uR[bi];
    float beyond = abs(vP.x) - side.y;
    // clouds overhead: sun shadows at dawn; at night they only dim the moon path on the water
    float cloud = cloudShadowAt(vec3(vP.x, 0.0, uD - vP.z));
    float sunShade = 1.0 - uCloudShadow * cloud;
    vec3 col = uLand * (1.0 + uDay * 2.5 * sunShade);
    float fogK = smoothstep(uFogNear, uFogFar, vDepth);

    if (side.x > 0.5 && side.x < 1.5) {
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
        col = mix(uWater, refl, 0.5 + 0.4 * far) * (0.8 + 0.45 * ripple) * (1.0 - 0.35 * uCloudShadow * cloud);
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
        fogK *= 0.85;
      }
    } else if (side.x > 1.5 && beyond > 0.0) {
      // far below the cliff: city lights under a sea of clouds
      col = uValley;
      vec2 c = floor(vec2(vP.x, s) / 7.0);
      float h = hash(c);
      vec2 f = fract(vec2(vP.x, s) / 7.0) - (0.25 + 0.5 * vec2(hash(c + 1.7), hash(c + 4.2)));
      float dotL = smoothstep(0.09, 0.0, length(f)) * step(0.55, h);
      float tw = 0.7 + 0.3 * sin(uTime * 3.0 + h * 50.0);
      vec3 lc = mix(vec3(1.0, 0.72, 0.45), vec3(1.0, 0.35, 0.7), step(0.8, hash(c + 9.0)));
      col += lc * dotL * tw * uLights;
      float cl = fbm(vec2(vP.x * 0.018 + uTime * 0.01, s * 0.012 + uTime * 0.02));
      float cover = smoothstep(0.42, 0.72, cl);
      vec3 cloudCol = mix(uSkyMid, uSkyTop, 0.35) * (0.75 + 0.35 * cl) + vec3(0.01, 0.015, 0.03);
      col = mix(col, cloudCol, cover * 0.9);
      fogK *= 0.6;
    }

    gl_FragColor = vec4(mix(col, uFog, fogK), 1.0);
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
      },
      vertexShader: vert,
      fragmentShader: frag,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  update(D, t, camera) {
    this.mat.uniforms.uD.value = D;
    this.mat.uniforms.uTime.value = t;
    this.mat.uniforms.uCam.value.copy(camera.position);
  }
}
