// World-bend: the road is logically a straight line (lanes stay trivial), curves and hills are faked in
// the vertex shader by offsetting view-space position by depth². Every scene material must be patched.
//
// The same patch also replaces three.js fog with "sky fog": far geometry fades into the colour the sky
// has in that very direction (same gradient as the sky dome), so a tower top dissolves into blue sky
// and its base into the pink horizon — no hard silhouettes popping out of the haze.
import * as THREE from 'three';
import { CLOUD_GLSL, cloudUniforms } from './cloudField.js';
import { patchStylize } from './stylize.js';

export const bendUniforms = {
  uBend: { value: new THREE.Vector2(0, 0) }, // x = left/right curve, y = up/down (hills)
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
  uFogLayers: { value: new THREE.Vector2(0.75, 4) }, // amount, number of layers
};

const PATCH = /* glsl */ `
#include <project_vertex>
{
  vCloudW = transpose( mat3( viewMatrix ) ) * ( mvPosition.xyz - viewMatrix[3].xyz ); // unbent world pos
  mvPosition.xyz += viewMatrix[1].xyz * elevAt( vCloudW );
  float bz = max(0.0, -mvPosition.z);
  mvPosition.xy += uBend * bz * bz;
  gl_Position = projectionMatrix * mvPosition;
}
`;

// soft cloud shadows: dim the direct light (sun) under the clouds, never the emissive / neon parts
const CLOUD_SHADOW_FRAG = /* glsl */ `
#include <lights_fragment_end>
if ( uCloudShadow > 0.001 ) {
  float cshade = 1.0 - uCloudShadow * cloudShadowAt( vCloudW );
  reflectedLight.directDiffuse *= cshade;
  reflectedLight.directSpecular *= cshade;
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

// depth of the object's own origin (per instance for instanced meshes)
const OBJ_DEPTH = /* glsl */ `
#ifdef USE_INSTANCING
  vObjDepth = - ( modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).z;
#else
  vObjDepth = - ( modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).z;
#endif
`;

// Patch a compiled-shader object (use inside any onBeforeCompile).
export function patchBend(shader) {
  Object.assign(shader.uniforms, bendUniforms);
  Object.assign(shader.uniforms, skyFogUniforms);
  const lit = shader.fragmentShader.includes('#include <lights_fragment_end>');
  if (lit) Object.assign(shader.uniforms, cloudUniforms);
  shader.vertexShader =
    'uniform vec2 uBend;\nvarying vec3 vFogDir;\nvarying vec3 vCloudW;\nvarying float vObjDepth;\n' +
    ELEV_GLSL +
    shader.vertexShader
      .replace('#include <project_vertex>', PATCH)
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvFogDir = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;\n' + OBJ_DEPTH);
  shader.fragmentShader =
    'uniform vec3 uSkyTop, uSkyMid, uSkyHor;\nuniform float uSkyGlow, uMistMix;\nuniform vec2 uFogLayers;\nvarying vec3 vFogDir;\nvarying vec3 vCloudW;\nvarying float vObjDepth;\n' +
    (lit ? CLOUD_GLSL : '') +
    shader.fragmentShader.replace('#include <fog_fragment>', FOG_FRAG).replace('#include <lights_fragment_end>', CLOUD_SHADOW_FRAG);
  if (lit) patchStylize(shader); // toon light, street lamps, rim (render/stylize.js)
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
  ${ELEV_GLSL}
  float bendMvFlat(inout vec4 mv) {
    float bz = max(0.0, -mv.z);
    mv.xy += uBend * bz * bz;
    return bz;
  }
  float bendMv(inout vec4 mv) {
    vec3 w = transpose(mat3(viewMatrix)) * (mv.xyz - viewMatrix[3].xyz);
    mv.xyz += viewMatrix[1].xyz * elevAt(w);
    return bendMvFlat(mv);
  }
`;
