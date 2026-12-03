// The cloud deck's noise field, shared by the cloud dome (world/Clouds.js), every lit material
// (render/bend.js: soft cloud shadows on the direct light) and the ground shader.
import * as THREE from 'three';

export const CLOUD_H = 300;
const SCALE = 1 / 520;

// The value noise is baked into a tiling texture: one bilinear read instead of 4 sin() hashes per noise
// (the dome reads 7 noises per pixel, every lit pixel and the ground 4 more at dawn; on phones sin() is
// a slow special-function op and loses precision with large arguments). CELLS x CELLS lattice cells,
// RES texels per cell with the smooth (cubic) interpolation baked in, so the bilinear step between
// texels (1/8 of a cell) can't be told from the analytic noise. It repeats every CELLS cells: 33 km at
// the deck's scale, 13 km for the cloud shadows.
const CELLS = 64;
const RES = 8;
function bakeNoise() {
  const N = CELLS * RES;
  const fract = (x) => x - Math.floor(x);
  const lat = new Float32Array(CELLS * CELLS);
  for (let j = 0; j < CELLS; j++) {
    for (let i = 0; i < CELLS; i++) lat[j * CELLS + i] = fract(Math.sin(i * 127.1 + j * 311.7) * 43758.5453);
  }
  const h = (i, j) => lat[(j % CELLS) * CELLS + (i % CELLS)];
  const data = new Uint16Array(N * N);
  for (let y = 0; y < N; y++) {
    const j = Math.floor(y / RES);
    let v = (y % RES) / RES;
    v = v * v * (3 - 2 * v);
    for (let x = 0; x < N; x++) {
      const i = Math.floor(x / RES);
      let u = (x % RES) / RES;
      u = u * u * (3 - 2 * u);
      const a = h(i, j) + (h(i + 1, j) - h(i, j)) * u;
      const b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * u;
      data[y * N + x] = THREE.DataUtils.toHalfFloat(a + (b - a) * v);
    }
  }
  // half float: linear filtering is core in WebGL2 (32-bit float filtering is not on iOS)
  const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.HalfFloatType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false; // (like the analytic noise: the far deck is faded out, not filtered)
  tex.needsUpdate = true;
  return tex;
}

export const cloudUniforms = {
  uCloudD: { value: 0 },
  uCloudWind: { value: new THREE.Vector2() },
  uCloudCover: { value: 0.4 },
  uCloudShadow: { value: 0 }, // strength of the sun shadows on lit materials
  uCloudSunOff: { value: new THREE.Vector2() }, // ground point -> cloud plane along the sun ray
  tCloudNoise: { value: bakeNoise() },
};

export const CLOUD_GLSL = /* glsl */ `
  uniform float uCloudD, uCloudCover, uCloudShadow;
  uniform vec2 uCloudWind, uCloudSunOff;
  uniform sampler2D tCloudNoise;
  // smooth value noise, 0..1, lattice cells of 1 unit (baked: bakeNoise above)
  float cl_noise(vec2 p) { return texture2D(tCloudNoise, p * ${(1 / CELLS).toFixed(8)} + ${(0.5 / (CELLS * RES)).toFixed(8)}).r; }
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
