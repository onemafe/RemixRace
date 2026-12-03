// World-bend: the road is logically a straight line (lanes stay trivial), curves and hills are faked in
// the vertex shader by offsetting view-space position by depth². Every scene material must be patched.
//
// The same patch also replaces three.js fog with "sky fog": far geometry fades into the colour the sky
// has in that very direction (same gradient as the sky dome), so a tower top dissolves into blue sky
// and its base into the pink horizon — no hard silhouettes popping out of the haze.
import * as THREE from 'three';
import { patchStylize } from './stylize.js';
import { TOON, toonShader } from './toon.js';

export const bendUniforms = {
  uBend: { value: new THREE.Vector2(0, 0) }, // x = left/right curve, y = up/down (hills)
  // view depth the bend starts from (m). 0, except in the dolly zoom (camera/CameraRig.js): the camera
  // backs off along its line of sight and the bend keeps starting where the camera was, so the bent
  // world stays the same and the car keeps its place in the frame (from the camera, offsets grow as
  // depth^2 and would slide it across the screen m^2 times as far)
  uBendFrom: { value: 0 },
  // real elevation (the bridge hump): road profile h(s) = H * ss(a0, a1, s) * (1 - ss(b0, b1, s))
  uElevA: { value: new THREE.Vector4(0, 1, 2, 3) }, // a0, a1, b0, b1 (road distance)
  uElevB: { value: new THREE.Vector4(0, 0, 0, 0) }, // H, D (car's road distance), h(D), -
};

// Elevation. Everything is drawn relative to the car (car at y = 0). Things on the deck (|x| < ~20 m)
// follow the road profile at their own road distance, the rest of the world (water, land, the train
// viaduct, the city) stays at ground level, i.e. sinks by h(D) while we're up on the bridge.
// The JS side mirrors the shader so lights and the camera can follow the deck too.
const _ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
export const elev = {
  a0: 0, a1: 1, b0: 2, b1: 3, H: 0, D: 0, hD: 0,
  setProfile(a0, a1, b0, b1, H) {
    Object.assign(this, { a0, a1, b0, b1, H });
    bendUniforms.uElevA.value.set(a0, a1, b0, b1);
    bendUniforms.uElevB.value.x = H;
  },
  h(s) {
    return this.H * _ss(this.a0, this.a1, s) * (1 - _ss(this.b0, this.b1, s));
  },
  // road slope (dh/ds) at s
  slope(s) {
    return (this.h(s + 1) - this.h(s - 1)) / 2;
  },
  setD(D) {
    this.D = D;
    this.hD = this.h(D);
    bendUniforms.uElevB.value.y = D;
    bendUniforms.uElevB.value.z = this.hD;
  },
  // y offset, relative to the car, of a point on the deck at world z (and world x)
  rel(z, x = 0) {
    const k = 1 - _ss(20, 30, Math.abs(x));
    return k * this.h(this.D - z) - this.hD;
  },
};

const ELEV_GLSL = /* glsl */ `
  uniform vec4 uElevA, uElevB;
  float elevAt(vec3 w) {
    if (uElevB.x == 0.0) return 0.0;
    float s = uElevB.y - w.z;
    float h = uElevB.x * smoothstep(uElevA.x, uElevA.y, s) * (1.0 - smoothstep(uElevA.z, uElevA.w, s));
    return (1.0 - smoothstep(20.0, 30.0, abs(w.x))) * h - uElevB.z;
  }
`;

// set every frame by the Atmosphere
export const skyFogUniforms = {
  uSkyTop: { value: new THREE.Color() },
  uSkyMid: { value: new THREE.Color() },
  uSkyHor: { value: new THREE.Color() },
  uSkyGlow: { value: 1 },
  uMistMix: { value: 0 }, // 0 = pure sky colour, 1 = flat fog colour (inside the cliff clouds)
  // painted depth: each object takes its haze from its own distance, rounded to a few layers, so far
  // things sit in flat planes like a painted backdrop (big surfaces like the ground keep the smooth haze)
  uFogLayers: { value: new THREE.Vector2(0.75, 4) }, // amount, number of layers (render/look.js)
};

const PATCH = /* glsl */ `
#include <project_vertex>
{
  vCloudW = transpose( mat3( viewMatrix ) ) * ( mvPosition.xyz - viewMatrix[3].xyz ); // unbent world pos
  mvPosition.xyz += viewMatrix[1].xyz * elevAt( vCloudW );
  float bz = max(0.0, -mvPosition.z - uBendFrom);
  mvPosition.xy += uBend * bz * bz;
  gl_Position = projectionMatrix * mvPosition;
}
`;

const FOG_FRAG = /* glsl */ `
#ifdef USE_FOG
  {
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
    {
      float fo = smoothstep( fogNear, fogFar, vObjDepth ) * uFogLayers.y;
      float layered = ( floor( fo ) + smoothstep( 0.3, 0.7, fract( fo ) ) ) / uFogLayers.y;
      float small = 1.0 - smoothstep( 10.0, 40.0, abs( vFogDepth - vObjDepth ) ); // a compact object
      small *= smoothstep( 150.0, 220.0, vObjDepth ); // only the far backdrop: nearby rows of props never step per block
      fogFactor = mix( fogFactor, layered, uFogLayers.x * small );
    }
    vec3 fd = normalize( vFogDir );
    float fh = fd.y;
    vec3 skyc = mix( uSkyMid, uSkyTop, smoothstep( 0.05, 0.55, fh ) );
    skyc = mix( skyc, uSkyHor * uSkyGlow, pow( 1.0 - clamp( abs( fh ) * 4.0, 0.0, 1.0 ), 3.0 ) * 0.55 );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, mix( skyc, fogColor, uMistMix ), fogFactor );
  }
#endif
`;

// vCloudW = unbent world position (sky fog, the lighting in render/stylize.js, cloud shadows)
const VERT_PARS = /* glsl */ `
uniform vec2 uBend;
uniform float uBendFrom;
varying vec3 vFogDir;
varying vec3 vCloudW;
varying float vObjDepth;
${ELEV_GLSL}
`;
const FRAG_PARS = /* glsl */ `
uniform vec3 uSkyTop, uSkyMid, uSkyHor;
uniform float uSkyGlow, uMistMix;
uniform vec2 uFogLayers;
varying vec3 vFogDir;
varying vec3 vCloudW;
varying float vObjDepth;
`;

// sky-fog direction + depth of the object's own origin (per instance for instanced meshes)
const FOG_VERTEX = /* glsl */ `
#include <fog_vertex>
vFogDir = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#ifdef USE_INSTANCING
  vObjDepth = - ( modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).z;
#else
  vObjDepth = - ( modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).z;
#endif
`;

// Patch a compiled-shader object (use inside any onBeforeCompile).
export function patchBend(shader) {
  if (TOON) toonShader(shader); // lit materials: our own toon fragment shader instead of the physical one (render/toon.js)
  Object.assign(shader.uniforms, bendUniforms, skyFogUniforms);
  shader.vertexShader =
    VERT_PARS +
    shader.vertexShader
      .replace('#include <project_vertex>', PATCH)
      .replace('#include <fog_vertex>', FOG_VERTEX);
  shader.fragmentShader = FRAG_PARS + shader.fragmentShader.replace('#include <fog_fragment>', FOG_FRAG);
  patchStylize(shader); // (?mat=pbr) lit materials: toon light, cloud shadows, street lamps, rim (render/stylize.js)
}

export function bendMaterial(material) {
  material.onBeforeCompile = patchBend;
  return material;
}

// GLSL snippet for hand-written shaders (their uniforms must include ...bendUniforms): bendMv() lifts
// an mv-space position onto the bridge deck (see elev), bends it and returns its depth; bendMvFlat()
// only bends (for geometry that handles the elevation itself, like the ground).
export const BEND_GLSL = /* glsl */ `
  uniform vec2 uBend;
  uniform float uBendFrom;
  ${ELEV_GLSL}
  float bendMvFlat(inout vec4 mv) {
    float bz = max(0.0, -mv.z);
    float bb = max(0.0, bz - uBendFrom);
    mv.xy += uBend * bb * bb;
    return bz;
  }
  float bendMv(inout vec4 mv) {
    vec3 w = transpose(mat3(viewMatrix)) * (mv.xyz - viewMatrix[3].xyz);
    mv.xyz += viewMatrix[1].xyz * elevAt(w);
    return bendMvFlat(mv);
  }
`;
