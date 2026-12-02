// Street-lamp glow: two extra instanced parts of the lamp-head row (World.lampHeads), so they follow the
// lamps, flash with the heads on the hats and go out with them at dawn (the row's per-instance
// brightness drives them through instanceColor).
//   halo : a soft camera-facing glow round each head, independent of the bloom (so it stays soft and
//          round on phones, where the bloom is half-res). Fades out right next to the camera: no giant
//          blob in the face, and little overdraw.
//   cone : the visible light cone under each lamp, only in the rain (the reference's sodium lamps in
//          drizzle). Brighter through the middle and near the lamp, gone at the ground; fades near the
//          camera so it never fills the screen.
// Both are additive, unlit, no depth write, and use the warm lamp-light colour (render/stylize.js).
import * as THREE from 'three';
import { BEND_GLSL, bendUniforms } from '../render/bend.js';
import { lookUniforms } from '../render/stylize.js';

export const glowUniforms = {
  uAnchor: { value: new THREE.Vector3(-2.0, 7.8, 0) }, // lamp head centre in the lamp's local space
  uHalo: { value: new THREE.Vector2(3.2, 0.5) }, // size (m), gain (render/look.js)
  uCone: { value: new THREE.Vector2(0.0, 0.45) }, // rain (0..1, set per frame), gain (render/look.js)
};

const VIEW_FADE = /* glsl */ `
  float viewFade( float z ) { return smoothstep( 5.0, 16.0, z ) * ( 1.0 - smoothstep( 220.0, 420.0, z ) ); }
`;

export function makeHalo() {
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...bendUniforms, ...glowUniforms, uStLampCol: lookUniforms.uStLampCol },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    vertexShader: /* glsl */ `
      ${BEND_GLSL}
      ${VIEW_FADE}
      uniform vec3 uAnchor;
      uniform vec2 uHalo;
      varying vec2 vQ;
      varying float vI;
      void main() {
        vec4 c = modelViewMatrix * instanceMatrix * vec4( uAnchor, 1.0 );
        float z = bendMv( c );
        #ifdef USE_INSTANCING_COLOR
          vI = instanceColor.r;
        #else
          vI = 1.0;
        #endif
        vI *= viewFade( z );
        vQ = position.xy * 2.0;
        c.xy += position.xy * uHalo.x;
        gl_Position = projectionMatrix * c;
        if ( vI <= 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); // culled: no fragments
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uStLampCol;
      uniform vec2 uHalo;
      varying vec2 vQ;
      varying float vI;
      void main() {
        float r2 = dot( vQ, vQ );
        float a = ( exp( - r2 * 9.0 ) * 0.6 + exp( - r2 * 3.0 ) * 0.4 ) * ( 1.0 - smoothstep( 0.6, 1.0, r2 ) );
        gl_FragColor = vec4( uStLampCol * ( a * vI * uHalo.y ), 1.0 );
      }`,
  });
  return { geo, mat };
}

export function makeCone() {
  // open cone from the head (narrow) to the ground (wide); uv.y: 1 at the top, 0 at the ground
  const h = 7.6;
  const geo = new THREE.CylinderGeometry(0.35, 4.2, h, 16, 1, true).translate(-2.0, h / 2, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...bendUniforms, ...glowUniforms, uStLampCol: lookUniforms.uStLampCol },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    vertexShader: /* glsl */ `
      ${BEND_GLSL}
      ${VIEW_FADE}
      uniform vec2 uCone;
      varying float vI;
      varying float vH;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
        float z = bendMv( mv );
        #ifdef USE_INSTANCING_COLOR
          vI = instanceColor.r;
        #else
          vI = 1.0;
        #endif
        vI *= viewFade( z ) * uCone.x;
        vH = uv.y;
        vN = normalize( mat3( modelViewMatrix ) * mat3( instanceMatrix ) * normal );
        vV = - mv.xyz;
        gl_Position = projectionMatrix * mv;
        if ( vI <= 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uStLampCol;
      uniform vec2 uCone;
      varying float vI;
      varying float vH;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float facing = abs( dot( normalize( vN ), normalize( vV ) ) ); // thick through the middle, soft edges
        float a = facing * facing * vH * vH * smoothstep( 0.0, 0.25, vH );
        gl_FragColor = vec4( uStLampCol * ( a * vI * uCone.y ), 1.0 );
      }`,
  });
  return { geo, mat };
}
