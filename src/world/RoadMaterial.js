// Procedural asphalt: aggregate grain, large tone patches, darker polished tyre tracks in every lane,
// rectangular repair patches, and puddles that turn into mirrors of the sky as the road gets wet.
// Coordinates are road coordinates (x across, s along the road), so the pattern sticks to the road.
//
// Wet mirror (the references' signature): every light source draws a long reflection streak down the
// wet road towards the camera, narrow across, stretched along, its edges wobbling with the ripples:
//   - street lamp heads (the same fixed grid as the lamp light in render/stylize.js)
//   - the lights in the parapet face (every 3 m along both edges)
//   - tail lights (ours + the nearest traffic, uTailP / uTailC, set every frame by main.js)
// The road is not evenly wet: a noise map of wet patches (stretched along the road, like the water
// sits in the tracks and dips) decides where the streaks are strong and where the asphalt is nearly dry.
// Analytic: for a road point X seen from the camera C, a light P reflects there when P lies (in plan)
// on the line from C through X, beyond X (across: narrow tolerance), and the reflected view ray rises
// at about the angle under which P is seen from X (along: wide tolerance = the long streak). No
// reflection pass, no extra render target. The knobs are in render/look.js (wet*).
import * as THREE from 'three';
import { patchBend } from '../render/bend.js';
import { LAMP_N } from '../render/stylize.js';
import { PALETTE } from './palette.js';
import { onTheme, themed } from '../theme.js';

export const TAIL_N = 8; // tail lights (pairs as one wide light) reflected on the road

// shared with render/look.js (knobs) and main.js (tail lights)
export const wetUniforms = {
  uWetRefl: { value: new THREE.Vector4(1, 0.35, 0.25, 0.5) }, // gain, stretch (rad), width (m), ripple
  uTailP: { value: Array.from({ length: TAIL_N }, () => new THREE.Vector4()) }, // x, y, z (world), half width (0 = off)
  uTailC: { value: Array.from({ length: TAIL_N }, () => new THREE.Color()) },
  uEdgeGap: { value: new THREE.Vector4(-10, 85, 1e9, 1e9) }, // road distances without parapet on the right (the lots)
  uWetPatch: { value: new THREE.Vector4(0.85, 1, 3, 0.06) }, // how much the dry parts lose (0 = evenly wet), patch size, flat levels of the streaks (0 = smooth), their edge softness
};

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
    ...wetUniforms,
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
        uniform float uD, uWet, uLamps;
        uniform vec3 uRefl;
        uniform vec3 uLampCol, uEdgeCol;
        uniform vec4 uWetRefl, uEdgeGap;
        uniform vec4 uWetPatch;
        // 0..1 in flat levels (uWetPatch.z of them), soft edge sw (fraction of a level)
        float flatSteps(float v, float sw) {
          if (uWetPatch.z < 0.5) return v;
          float y = v * uWetPatch.z;
          return (floor(y) + smoothstep(0.5 - sw, 0.5 + sw, fract(y))) / uWetPatch.z;
        }
        uniform vec4 uTailP[ ${TAIL_N} ];
        uniform vec3 uTailC[ ${TAIL_N} ];
        varying vec2 vRoad;
        float rh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float rn(vec2 p) {
          vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(rh(i), rh(i + vec2(1, 0)), u.x), mix(rh(i + vec2(0, 1)), rh(i + vec2(1, 1)), u.x), u.y);
        }
        // reflection streak of a light at P (half width hw, m) on the road point X seen from C.
        // dir / vl: plan direction and distance from C to X; rip: -0.5..0.5 ripple at X; reach (m): how
        // far down the road the streak runs from the light (low lights: short)
        float wetStreak(vec3 X, vec3 C, vec2 dir, float vl, vec3 P, float hw, float rip, float reach) {
          vec2 toP = P.xz - X.xz;
          float along = dot(toP, dir); // how far beyond X the light stands
          if (along < 0.2) return 0.0;
          float lat = abs(dir.x * toP.y - dir.y * toP.x + rip * uWetRefl.w * (0.15 + 0.01 * along));
          float w = uWetRefl.z + hw + 0.004 * along;
          float across = 1.0 - smoothstep(0.25 * w, w, lat);
          if (across <= 0.0) return 0.0;
          across *= across;
          float d = (atan(P.y - X.y, along) - atan(C.y - X.y, vl)) / uWetRefl.y;
          float far = 1.0 - smoothstep(70.0, 200.0, length(P.xz - C.xz)); // far lights: no wall of light at the horizon
          return flatSteps(across * exp(-d * d) * exp(-along / reach) * far, uWetPatch.w); // flat shapes, crisp edges
        }
        // where the line from C through X (in plan) meets the row of lights at x = lx: their road
        // distance there, or -1e9 if that row is not ahead beyond X
        float rowHit(vec3 X, vec3 C, float lx) {
          float den = X.x - C.x;
          if (abs(den) < 1e-3) return -1e9;
          float t = (lx - C.x) / den;
          return t < 0.9 ? -1e9 : uD - (C.z + (X.z - C.z) * t);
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
        // wet patches: big soft blobs stretched along the road, more of them in the tyre tracks
        vec2 wq = rp / uWetPatch.y;
        float wn = rn(wq * vec2(0.16, 0.035) + 11.0) * 0.6 + rn(wq * vec2(0.45, 0.12) + 23.0) * 0.3 + rn(wq * vec2(1.3, 0.4)) * 0.1;
        float pw = uWetPatch.z > 0.5 ? 0.03 : 0.1; // flat look: crisp patch edges
        float wetPatch = smoothstep(0.52 - pw, 0.52 + pw, wn + 0.08 * track + 0.6 * puddle);
        // calm asphalt for the toon look: one soft tone variation, faint tracks, no patches or speckle
        diffuseColor.rgb *= (0.92 + 0.12 * tone + 0.03 * (grain - 0.5)) * (1.0 - 0.06 * track);
        diffuseColor.rgb *= 1.0 - 0.35 * uWet;           // wet asphalt is darker
        diffuseColor.rgb *= 1.0 - 0.12 * wetPatch * uWet; // a bit more in the wet patches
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
        { float ey = edgeGlow * 3.0; float esw = min(max(0.04, 0.75 * fwidth(ey)), 0.5); edgeGlow = mix(edgeGlow, (floor(ey) + smoothstep(0.5 - esw, 0.5 + esw, fract(ey))) / 3.0, step(0.5, uWetPatch.z)); }
        vec3 wetLight = uEdgeCol * edgeGlow * 0.35 * (uRefl.z + uWet * 0.35 + puddle);

        // ---- wet mirror: reflection streaks of the lights (see the header)
        {
          vec3 X = vCloudW;
          vec3 C = cameraPosition;
          vec2 cx = X.xz - C.xz;
          float vl = max(length(cx), 1e-3);
          vec2 dir = cx / vl;
          float rip = (rn(vec2(rp.x * 0.8, rp.y * 0.35)) - 0.5) + 0.5 * (rn(vec2(rp.x * 2.6, rp.y * 1.2) + 3.1) - 0.5);
          float cosV = saturate((C.y - X.y) / length(C - X));
          float fres = 0.04 + 0.96 * pow(1.0 - cosV, 5.0);
          float wetK = uWetRefl.x * (uRefl.z + 0.8 * uWet) * mix(1.0 - uWetPatch.x, 1.0, wetPatch) * mix(0.8, 1.2, puddle) * (0.35 + fres) * (1.0 - 0.6 * dash);
          vec3 mir = vec3(0.0);
          if (wetK > 0.0) {
            // street lamp heads, both rows
            for (int r = 0; r < 2; r++) {
              float side = r == 0 ? 1.0 : -1.0;
              float off = float(r) * 16.0;
              float lx = side * uStLampShape.x;
              float sHit = rowHit(X, C, lx);
              if (sHit < -1e8) continue;
              float fi = floor((sHit - off) / 32.0);
              for (int j = 0; j < 2; j++) {
                float li = fi + float(j);
                int k = int(li - uStLampP.x);
                if (k < 0 || k >= ${LAMP_N}) continue;
                float on = r == 0 ? uStLampOn[ k ].x : uStLampOn[ k ].y;
                if (on <= 0.0) continue;
                mir += uLampCol * (1.6 * on) * wetStreak(X, C, dir, vl, vec3(lx, uStLampShape.y, uD - (li * 32.0 + off)), 0.6, rip, 14.0);
              }
            }
            // the lights in the parapet face: every 3 m on both edges (not where the lots open the edge)
            for (int r = 0; r < 2; r++) {
              float side = r == 0 ? 1.0 : -1.0;
              float lx = side * 9.06;
              float sHit = rowHit(X, C, lx);
              if (sHit < -1e8) continue;
              float fi = floor((sHit - 1.5) / 3.0);
              for (int j = 0; j < 2; j++) {
                float sq = (fi + float(j)) * 3.0 + 1.5;
                if (side > 0.0 && ((sq > uEdgeGap.x && sq < uEdgeGap.y) || (sq > uEdgeGap.z && sq < uEdgeGap.w))) continue;
                mir += uEdgeCol * 1.0 * wetStreak(X, C, dir, vl, vec3(lx, 0.35, uD - sq), 0.12, rip, 4.0);
              }
            }
            // tail lights
            for (int i = 0; i < ${TAIL_N}; i++) {
              if (uTailP[ i ].w <= 0.0) continue;
              mir += uTailC[ i ] * wetStreak(X, C, dir, vl, uTailP[ i ].xyz, uTailP[ i ].w, rip, 6.0);
            }
          }
          mir *= wetK;
          wetLight += mir / (1.0 + 0.5 * dot(mir, vec3(0.2126, 0.7152, 0.0722))); // soft ceiling where streaks pile up
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (grain - 0.5) * 0.12 - 0.15 * track - 0.1 * patchA, 0.05, 1.0);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.75, uWet);
        roughnessFactor = mix(roughnessFactor, 0.32, puddle); // wet sheen, but no glassy mirror next to a satin car
        roughnessFactor = mix(roughnessFactor, 0.6, dash);`,
      )
      // the reflections (and the faint retro-reflective markings) as emission
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += wetLight + vec3(0.025) * dash;');
  };
  mat.customProgramCacheKey = () => 'road';
  return mat;
}
