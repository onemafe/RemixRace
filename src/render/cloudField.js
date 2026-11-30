// The cloud deck's noise field, shared by the cloud dome (world/Clouds.js), every lit material
// (render/bend.js: soft cloud shadows on the direct light) and the ground shader.
import * as THREE from 'three';

export const CLOUD_H = 300;
const SCALE = 1 / 520;

export const cloudUniforms = {
  uCloudD: { value: 0 },
  uCloudWind: { value: new THREE.Vector2() },
  uCloudCover: { value: 0.4 },
  uCloudShadow: { value: 0 }, // strength of the sun shadows on lit materials
  uCloudSunOff: { value: new THREE.Vector2() }, // ground point -> cloud plane along the sun ray
};

export const CLOUD_GLSL = /* glsl */ `
  uniform float uCloudD, uCloudCover, uCloudShadow;
  uniform vec2 uCloudWind, uCloudSunOff;
  float cl_hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float cl_noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(cl_hash(i), cl_hash(i + vec2(1, 0)), u.x), mix(cl_hash(i + vec2(0, 1)), cl_hash(i + vec2(1, 1)), u.x), u.y);
  }
  float cl_fbm(vec2 p, int oct) {
    float v = 0.0, a = 0.5, n = 0.0;
    for (int i = 0; i < 6; i++) {
      if (i >= oct) break;
      v += a * cl_noise(p); n += a;
      p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.1;
      a *= 0.5;
    }
    return v / n;
  }
  // logical world xz (z = scene z - D) -> cloud plane
  vec2 cl_plane(vec2 wxz) { return (wxz + uCloudWind) * ${SCALE.toFixed(6)}; }
  float cl_field(vec2 q, int oct) { return cl_fbm(q, oct) * 0.8 + cl_noise(q * 0.23 + 3.7) * 0.2; }
  float cl_density(float n) { float th = 0.74 - uCloudCover * 0.42; return smoothstep(th, th + 0.16, n); }
  // 0..1 cloud cover over a scene-space point, along the sun ray
  // (sampled ~2.5x finer than the deck: real cloud shadows are too big to read from the road)
  float cloudShadowAt(vec3 wp) {
    float n = cl_field(cl_plane(vec2(wp.x, wp.z - uCloudD) + uCloudSunOff) * 2.5, 3);
    float th = 0.74 - (uCloudCover + 0.15) * 0.42; // a bit more cover than the sky: shadows pass often
    return smoothstep(th, th + 0.16, n);
  }
`;
