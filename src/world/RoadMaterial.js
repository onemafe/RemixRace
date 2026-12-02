// Procedural asphalt: aggregate grain, large tone patches, darker polished tyre tracks in every lane,
// rectangular repair patches, and puddles that turn into mirrors of the sky as the road gets wet.
// Coordinates are road coordinates (x across, s along the road), so the pattern sticks to the road.
import * as THREE from 'three';
import { patchBend } from '../render/bend.js';
import { PALETTE } from './palette.js';
import { onTheme, themed } from '../theme.js';

// Wet look: darker asphalt, glossy puddles (sky reflections) and the parapet neon glowing in the wet.
// No painted lamp streaks: the street lamps light the road through render/stylize.js like everything else.

export function makeRoadMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: PALETTE.asphalt, roughness: 0.78, metalness: 0.0 });
  // no palette lift (render/stylize.js): the wet asphalt darkens itself; no painted sky either (the
  // puddles have their own lamp reflections)
  mat.defines = { ST_NO_LIFT: '', ST_NO_PAINT: '' };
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
        // calm asphalt for the toon look: one soft tone variation, faint tracks, no patches or speckle
        diffuseColor.rgb *= (0.92 + 0.12 * tone + 0.03 * (grain - 0.5)) * (1.0 - 0.06 * track);
        diffuseColor.rgb *= 1.0 - 0.35 * uWet;           // wet asphalt is darker
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55, puddle);
        // lane markings, painted into the asphalt: 4 dashed dividers (3.2 m dash every 9 m), anti-aliased;
        // they take the same light, shadows and reflections as the road
        float dash;
        {
          float ax = abs(rp.x);
          float dx = min(abs(ax - 1.8), abs(ax - 5.4));
          float fx = max(fwidth(rp.x), 1e-3);
          float fy = max(fwidth(rp.y), 1e-3);
          float fs = mod(rp.y + 1.6, 9.0);
          dash = (1.0 - smoothstep(0.08 - fx, 0.08 + fx, dx)) * smoothstep(-fy, fy, fs) * (1.0 - smoothstep(3.2 - fy, 3.2 + fy, fs));
          dash *= 1.0 - 0.5 * smoothstep(0.5, 3.0, fx * 30.0); // far dashes melt into the asphalt (no shimmer)
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.57) * (1.0 - 0.3 * uWet), dash);
        // and a soft glow of the edge neon, strongest in the puddles
        float edgeGlow = exp(-pow(abs(rp.x) - 9.2, 2.0) / 0.6);
        vec3 wetLight = uEdgeCol * edgeGlow * 0.35 * (uRefl.z + uWet * 0.35 + puddle);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (grain - 0.5) * 0.12 - 0.15 * track - 0.1 * patchA, 0.05, 1.0);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.75, uWet);
        roughnessFactor = mix(roughnessFactor, 0.32, puddle); // wet sheen, but no glassy mirror next to a satin car
        roughnessFactor = mix(roughnessFactor, 0.6, dash);`,
      );
  };
  // add the reflections as emission
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    prev(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += wetLight + vec3(0.025) * dash;'); // + faint retro-reflective markings
  };
  mat.customProgramCacheKey = () => 'road';
  return mat;
}
