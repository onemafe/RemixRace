// Procedural asphalt: aggregate grain, large tone patches, darker polished tyre tracks in every lane,
// rectangular repair patches, and puddles that turn into mirrors of the sky as the road gets wet.
// Coordinates are road coordinates (x across, s along the road), so the pattern sticks to the road.
import * as THREE from 'three';
import { patchBend } from '../render/bend.js';
import { PALETTE } from './palette.js';
import { onTheme, themed } from '../theme.js';

// The lamps' reflections are the main light on the road (long streaks on wet asphalt), so they're long,
// bright and show up even when the road is only damp; a touch stronger in the warm theme.

export function makeRoadMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: PALETTE.asphalt, roughness: 0.78, metalness: 0.0 });
  mat.defines = { ST_NO_LIFT: '' }; // no palette lift (render/stylize.js): the wet asphalt darkens itself
  const uniforms = {
    uD: { value: 0 },
    uWet: { value: 0 },
    uLampCol: { value: new THREE.Color() },
    uEdgeCol: { value: new THREE.Color() },
    uLamps: { value: 1 },
    uRefl: { value: new THREE.Vector3() }, // gain, streak length (m), base dampness
  };
  onTheme(() => uniforms.uRefl.value.set(themed(1.6, 2.0), themed(13, 15), themed(0.2, 0.25)));
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    patchBend(sh);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uD;\nvarying vec2 vRoad;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        { vec4 wp = modelMatrix * vec4(transformed, 1.0); vRoad = vec2(wp.x, uD - wp.z); }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWet, uLamps;
        uniform vec3 uRefl;
        uniform vec3 uLampCol, uEdgeCol;
        varying vec2 vRoad;
        float rh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float rn(vec2 p) {
          vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(rh(i), rh(i + vec2(1, 0)), u.x), mix(rh(i + vec2(0, 1)), rh(i + vec2(1, 1)), u.x), u.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 rp = vRoad;
        float tone = rn(rp * vec2(0.25, 0.06)) * 0.6 + rn(rp * vec2(1.1, 0.4)) * 0.4;
        float grain = rh(floor(rp * 45.0));
        // tyre tracks: two polished, darker bands per lane
        float lanePos = mod(rp.x + 9.0, 3.6) - 1.8;
        float track = exp(-pow((abs(lanePos) - 0.85) / 0.32, 2.0));
        // repair patches: lane-wide rectangles here and there, a bit darker and smoother
        vec2 pc = floor(vec2((rp.x + 9.0) / 3.6, rp.y / 23.0));
        vec2 pf = fract(vec2((rp.x + 9.0) / 3.6, rp.y / 23.0));
        float patchA = step(0.82, rh(pc + 4.0)) * step(0.08, pf.x) * step(pf.x, 0.92) * step(0.2, pf.y) * step(pf.y, 0.2 + 0.5 * rh(pc + 9.0));
        // puddles: soft blobs, mostly in the tracks and near the kerbs
        float pn = rn(rp * vec2(0.22, 0.07) + 7.0) * 0.7 + rn(rp * vec2(0.9, 0.3)) * 0.3;
        float edge = smoothstep(7.5, 9.0, abs(rp.x));
        float puddle = smoothstep(0.6, 0.66, pn + 0.12 * track + 0.15 * edge) * smoothstep(0.02, 0.4, uWet);
        diffuseColor.rgb *= (0.82 + 0.3 * tone + 0.1 * (grain - 0.5)) * (1.0 - 0.14 * track) * (1.0 - 0.18 * patchA);
        diffuseColor.rgb *= 1.0 - 0.35 * uWet;           // wet asphalt is darker
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.4, puddle);
        // neon in the wet: long vertical reflections of the street lamps (they stretch towards us)
        // and a soft glow of the edge neon, strongest in the puddles
        float refl = 0.0;
        for (int sd = 0; sd < 2; sd++) {
          float side = sd == 0 ? 1.0 : -1.0;
          float off = sd == 0 ? 0.0 : 16.0;
          float sl = (floor((rp.y - off) / 32.0) + 1.0) * 32.0 + off;  // next lamp ahead of this point
          float along = sl - rp.y;                                      // 0..32 m before the lamp
          float across = rp.x - side * 8.6;
          refl += exp(-across * across / 0.35) * exp(-along / uRefl.y);
        }
        float edgeGlow = exp(-pow(abs(rp.x) - 9.2, 2.0) / 0.6);
        vec3 wetLight = (uLampCol * refl * uRefl.x * uLamps + uEdgeCol * edgeGlow * 0.35) * (uRefl.z + uWet * 0.35 + puddle);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (grain - 0.5) * 0.12 - 0.15 * track - 0.1 * patchA, 0.05, 1.0);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.75, uWet);
        roughnessFactor = mix(roughnessFactor, 0.17, puddle); // glossy, but no laser-sharp moon glints`,
      );
  };
  // add the reflections as emission
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    prev(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += wetLight;');
  };
  mat.customProgramCacheKey = () => 'road';
  return mat;
}
