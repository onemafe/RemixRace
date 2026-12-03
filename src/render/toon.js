// Our own toon material: a lean fragment shader that replaces three's physical one (MeshStandard /
// MeshPhysical, incl. the GLB models) instead of patching it. It draws the same look as the PBR shader
// + render/stylize.js, but without the physical machinery under it:
//
//   - no multiscatter / DFG lookup table: highlights are GGX on matte things (as before), a crisp disc
//     on glossy ones
//   - no environment map: the sky's light on matte things and the sky in reflections are computed from
//     the sky colours themselves (the same gradient the env map was rendered from), so there is no
//     PMREM cube to sample, and no PMREM rebuild when the sky changes (~25 ms of GPU each time)
//   - no clearcoat / sheen / transmission layers (the car paint's thin clearcoat goes through the
//     glossy path like everything else)
//   - one pass over the lights written for this game: the key light (moon / sun) with its shadow,
//     cloud shadow and full tones; point / spot lights nearly smooth, skipped when off; hemisphere +
//     ambient; then the analytic street lamps, contact shadow, light bands and rim as in stylize.js
//
// The material classes and their parameters stay (colour, roughness, metalness, maps, vertex colours,
// emissive, flat shading, alpha test), and so do the shader's hook points (#include <common>,
// <map_fragment>, <color_fragment>, <roughnessmap_fragment>, <emissivemap_fragment>, <fog_fragment>,
// ...), so the materials that add their own code (the road, mountains, windows, ground bands) work
// unchanged. Applied by patchBend (render/bend.js) before its own edits; ?mat=pbr in the URL keeps the
// old PBR + stylize path for comparison (debug/Perf.js).
import * as THREE from 'three';
import { CLOUD_GLSL, cloudUniforms } from './cloudField.js';
import { LAMP_N, lookUniforms, SOFT_STEPS_GLSL } from './stylize.js';
import { perfOpts } from '../debug/Perf.js';

export const TOON = perfOpts.toon;

// the sun's glow in the sky (world/Atmosphere.js sets them): its direction (world) and colour x amount
export const toonUniforms = {
  uSkySunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSkySunCol: { value: new THREE.Color(0, 0, 0) },
};

// scene.environmentIntensity of the PBR path: the env's share of the ambient light and reflections
const ENV = '0.6';

const PARS = /* glsl */ `
uniform vec3 uSkySunDir, uSkySunCol;
uniform vec4 uStToon, uStShade, uStAmb, uStLampP, uStLampShape, uStLampLook, uStAlbedo, uStPaint, uStBands;
uniform vec3 uStRim, uStLampCol;
uniform vec2 uStLampOn[ ${LAMP_N} ];
${CLOUD_GLSL}
${SOFT_STEPS_GLSL}

// wrapped Lambert in soft tones (amt: 0 smooth .. 1 full tones)
float toonRamp( float ndl, float amt ) {
  float w = saturate( ( ndl + uStToon.y ) / ( 1.0 + uStToon.y ) );
  return mix( w, softSteps( w, 2.0, uStToon.z ), amt );
}
// glossy materials (paint, glass, chrome) get a crisp highlight instead of a soft physical one
float glossOf( float roughness ) { return 1.0 - smoothstep( 0.3, 0.6, roughness ); }
float shinOf( float roughness ) { return exp2( 12.0 * ( 1.0 - roughness ) + 1.0 ); }
// highlight lobe (normalised Blinn), or a crisp disc on glossy things
float specLobe( float nh, float shin, float crisp ) {
  float sp = pow( nh, shin );
  return mix( sp * ( shin + 8.0 ) * 0.04, smoothstep( 0.42, 0.58, sp ) * uStPaint.y, crisp );
}
// one direct light: diffuse irradiance (before albedo) and the highlight. Matte things keep the
// physical highlight (GGX, Smith visibility, Schlick Fresnel): it is what gives the asphalt its broad
// sheen towards the moon at grazing angles; glossy ones get the crisp disc
void toonLight( const in IncidentLight L, const in vec3 N, const in vec3 V, const in float nv, const in float amt, const in float a2, const in float shin, const in float crisp, const in vec3 specC, inout vec3 dDiff, inout vec3 dSpec ) {
  float ndl = dot( N, L.direction );
  dDiff += toonRamp( ndl, amt ) * L.color;
  if ( ndl <= 0.0 ) return;
  vec3 H = normalize( L.direction + V );
  float nh = saturate( dot( N, H ) );
  float d = nh * nh * ( a2 - 1.0 ) + 1.0;
  float vis = 0.5 / ( ndl * sqrt( nv * nv * ( 1.0 - a2 ) + a2 ) + nv * sqrt( ndl * ndl * ( 1.0 - a2 ) + a2 ) + 1e-5 );
  float fc = 1.0 - saturate( dot( V, H ) );
  float fc2 = fc * fc;
  vec3 phys = ( specC + ( 1.0 - specC ) * ( fc2 * fc2 * fc ) ) * ( a2 / ( PI * d * d ) * vis );
  if ( crisp > 0.0 ) phys = mix( phys, smoothstep( 0.42, 0.58, pow( nh, shin ) ) * uStPaint.y * specC, crisp );
  dSpec += ndl * phys * L.color;
}
// the sky as the environment map saw it (world/World.js sky dome: mid below, top above, the horizon
// glow between, the sun's glow at dawn), as a matte surface facing n sees it: the cosine-weighted
// average over its half of the sky (what the env map's roughest level held), fitted numerically
vec3 skySoft( vec3 n ) {
  float t = saturate( 0.311 + n.y * ( 0.45 + 0.136 * n.y ) ); // share of the top colour
  float hw = 0.045 * ( 1.0 - n.y * n.y );                    // share of the horizon glow
  float sw = saturate( dot( n, uSkySunDir ) * 0.5 + 0.5 );
  return mix( uSkyMid, uSkyTop, t ) * ( 1.0 - hw ) + uSkyHor * ( uSkyGlow * hw ) + uSkySunCol * ( 0.2 * sw * sw * sqrt( sw ) );
}
// the painted sky in glossy surfaces: gradient sky above a dark ground with a bright horizon line
vec3 skyPainted( vec3 R ) {
  vec3 s = mix( uSkyMid, uSkyTop, smoothstep( 0.08, 0.5, R.y ) );
  s = mix( uSkyMid * 0.12, s, smoothstep( - 0.03, 0.0, R.y ) );
  return s + uSkyHor * uSkyGlow * uStPaint.w * ( smoothstep( - 0.025, 0.0, R.y ) - smoothstep( 0.0, 0.08, R.y ) );
}
// split-sum environment BRDF, analytic (Karis, mobile): F0 scale and bias
vec2 envBRDF( float rough, float nv ) {
  vec4 r = rough * vec4( - 1.0, - 0.0275, - 0.572, 0.022 ) + vec4( 1.0, 0.0425, 1.04, - 0.04 );
  float a = min( r.x * r.x, exp2( - 9.28 * nv ) ) * r.x + r.y;
  return vec2( - 1.04, 1.04 ) * a + r.zw;
}
`;

// all the light, from the surface (normal, albedo, roughness, metalness) to outgoingLight
const LIGHT = /* glsl */ `
vec3 outgoingLight;
{
  const vec3 LUMA = vec3( 0.2126, 0.7152, 0.0722 );
  vec3 N = normal;
  vec3 V = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( vViewPosition );
  vec3 P = - vViewPosition;
  mat3 toWorld = transpose( mat3( viewMatrix ) );
  vec3 nW = normalize( toWorld * N );

  // surface: curved normals add roughness (no shimmering crisp highlights on small curved parts)
  vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );
  float rough = min( max( roughnessFactor, 0.045 ) + max( max( dxy.x, dxy.y ), dxy.z ), 1.0 );
  vec3 albedo = diffuseColor.rgb;
  vec3 diffC = albedo * ( 1.0 - metalnessFactor );
  vec3 specC = mix( vec3( 0.04 ), albedo, metalnessFactor );
  float gloss = glossOf( rough );
  float crisp = gloss * uStPaint.x;
  float shin = shinOf( rough );
  float a2 = rough * rough;
  a2 *= a2;
  float nv = saturate( dot( N, V ) );

  vec3 dDiff = vec3( 0.0 ); // direct irradiance (x albedo / pi below)
  vec3 dSpec = vec3( 0.0 ); // direct highlights
  float shadow = 1.0;       // the key light's shadow, for the lamps
  vec3 shadowDir = vec3( 0.0 );
  IncidentLight directLight;
  float nearToon = uStToon.x * uStToon.w; // near lights: almost smooth

  // point and spot lights that are off (colour 0: the shared pool's spare lights, the pink car's beam
  // most of the time) are skipped: the same test for the whole draw, so the GPU really skips them
  #if NUM_POINT_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
    if ( pointLights[ i ].color.r + pointLights[ i ].color.g + pointLights[ i ].color.b > 0.0 ) {
      getPointLightInfo( pointLights[ i ], P, directLight );
      toonLight( directLight, N, V, nv, nearToon, a2, shin, crisp, specC, dDiff, dSpec );
    }
  }
  #pragma unroll_loop_end
  #endif

  #if NUM_SPOT_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
    if ( spotLights[ i ].color.r + spotLights[ i ].color.g + spotLights[ i ].color.b > 0.0 ) {
      getSpotLightInfo( spotLights[ i ], P, directLight );
      if ( directLight.visible ) toonLight( directLight, N, V, nv, nearToon, a2, shin, crisp, specC, dDiff, dSpec );
    }
  }
  #pragma unroll_loop_end
  #endif

  // the key light (moon / sun): full tones, cloud shadow, and its shadow map with a clean toon edge
  #if NUM_DIR_LIGHTS > 0
  float cloud = uCloudShadow > 0.001 ? 1.0 - uCloudShadow * cloudShadowAt( vCloudW ) : 1.0;
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
    getDirectionalLightInfo( directionalLights[ i ], directLight );
    #if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
    if ( receiveShadow ) {
      float shI = max( directionalLightShadows[ i ].shadowIntensity, 1e-3 );
      float shd = getShadow( directionalShadowMap[ i ], directionalLightShadows[ i ].shadowMapSize, directionalLightShadows[ i ].shadowIntensity, directionalLightShadows[ i ].shadowBias, directionalLightShadows[ i ].shadowRadius, vDirectionalShadowCoord[ i ] );
      float pcf = 1.0 - ( 1.0 - shd ) / shI;
      shd = mix( 1.0, mix( pcf, smoothstep( 0.3, 0.7, pcf ), uStShade.z ), shI ); // toon edge: hides the filter's dither
      directLight.color *= shd;
      shadow = min( shadow, shd );
      shadowDir = directLight.direction;
    }
    #endif
    directLight.color *= cloud;
    toonLight( directLight, N, V, nv, uStToon.x, a2, shin, crisp, specC, dDiff, dSpec );
  }
  #pragma unroll_loop_end
  #endif

  vec3 directDiffuse = dDiff * diffC * RECIPROCAL_PI;
  vec3 directSpecular = dSpec;

  // ambient: ambient + hemisphere lights + the sky's own light (what the environment map gave), weaker
  // and tinted (uStAmb)
  vec3 irr = ambientLightColor;
  #if NUM_HEMI_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
    irr += getHemisphereLightIrradiance( hemisphereLights[ i ], N );
  }
  #pragma unroll_loop_end
  #endif
  #if defined( USE_LIGHT_PROBES )
  irr += getLightProbeIrradiance( lightProbe, N );
  #endif
  vec3 indirectDiffuse = diffC * ( irr * RECIPROCAL_PI + skySoft( nW ) * ${ENV} ) * uStAmb.rgb;

  // reflections: the blurred sky on everything (weak on matte things), the painted sky on glossy ones
  vec3 R = reflect( - normalize( toWorld * V ), nW );
  vec2 ab = envBRDF( rough, nv );
  vec3 indirectSpecular = skySoft( normalize( mix( R, nW, a2 ) ) ) * ${ENV} * ( specC * ab.x + ab.y ) * mix( uStAmb.w, 1.0, gloss );
  #ifndef ST_NO_PAINT
  {
    float gl = gloss * uStPaint.z;
    if ( gl > 0.0 ) {
      float fr = pow( 1.0 - nv, 5.0 );
      vec3 F = specC + ( 1.0 - specC ) * fr;
      indirectSpecular = mix( indirectSpecular, skyPainted( R ) * F * uStAmb.w, gl );
    }
  }
  #endif

  // street lamps: on a fixed grid (every 32 m, rows 16 m apart), the 2 nearest of each row lit
  // analytically from this point's road distance (see render/stylize.js)
  {
    float lampI = 0.0;
    float lampS = 0.0;
    float s = uStLampP.y - vCloudW.z;
    for ( int v = 0; v < 2; v ++ ) {
      float side = v == 0 ? 1.0 : - 1.0;
      float off = float( v ) * 16.0;
      float fi = floor( ( s - off ) / 32.0 );
      for ( int j = 0; j < 2; j ++ ) {
        float li = fi + float( j );
        int k = int( li - uStLampP.x );
        if ( k < 0 || k >= ${LAMP_N} ) continue;
        float on = v == 0 ? uStLampOn[ k ].x : uStLampOn[ k ].y;
        if ( on <= 0.0 ) continue;
        vec3 L = vec3( side * uStLampShape.x, uStLampShape.y, uStLampP.y - ( li * 32.0 + off ) ) - vCloudW;
        float d2 = dot( L, L );
        float att = saturate( 1.0 - d2 / ( uStLampShape.z * uStLampShape.z ) );
        att *= att;
        if ( att <= 0.0 ) continue;
        L *= inversesqrt( d2 );
        float e = att * smoothstep( uStLampLook.w, uStLampLook.w + 0.45, L.y ) * on * ( v == 0 ? uStLampP.z : uStLampP.w ); // shines down
        vec3 Lv = mat3( viewMatrix ) * L;
        float ndl = dot( N, Lv );
        lampI += e * toonRamp( ndl, nearToon );
        lampS += e * saturate( ndl ) * specLobe( saturate( dot( N, normalize( Lv + V ) ) ), shin, crisp );
      }
    }
    if ( lampI + lampS > 0.0 ) {
      // pools in soft bands (2-3 rings under each lamp); the key light's shadow blocks them too
      if ( uStLampLook.x > 0.0 ) lampI = mix( lampI, softSteps( lampI / uStLampLook.x, 1.0, uStToon.z ) * uStLampLook.x, uStToon.x );
      float sh = mix( 1.0, shadow, uStLampLook.z * smoothstep( 0.0, 0.25, dot( N, shadowDir ) ) );
      directDiffuse += uStLampCol * ( lampI * uStLampShape.w * sh ) * diffC;
      directSpecular += uStLampCol * ( lampS * uStLampLook.y * sh ) * specC;
    }
  }

  // fake contact shadow: vertical faces darken towards the road level (not floors or roofs, nothing
  // below the road)
  {
    float yw = vCloudW.y;
    float cs = uStShade.x * ( 1.0 - smoothstep( 0.0, uStShade.y, yw ) ) * smoothstep( - 0.6, - 0.05, yw ) * ( 1.0 - smoothstep( 0.5, 0.85, abs( nW.y ) ) );
    if ( cs > 0.0001 ) {
      vec3 cTint = mix( vec3( 1.0 ), uStAmb.rgb / max( max( uStAmb.r, uStAmb.g ), uStAmb.b ), 0.6 ); // leans to the shadow tint
      vec3 occ = cTint * ( 1.0 - cs );
      directDiffuse *= occ;
      indirectDiffuse *= occ;
    }
  }

  // light in pieces: the light level (diffuse light / albedo), in log2, snapped to bands uStBands.y
  // stops apart, applied as a ratio (hue and colour stay); edges never sharper than a pixel
  {
    float al = max( dot( diffC, LUMA ), 1e-4 );
    float E = max( dot( directDiffuse + indirectDiffuse, LUMA ) / al, 1e-6 );
    float y = log2( E ) / uStBands.y;
    float sw = min( max( uStBands.z, 0.75 * fwidth( y ) ), 0.5 );
    float q = floor( y ) + smoothstep( 0.5 - sw, 0.5 + sw, fract( y ) );
    float kb = exp2( ( q - y ) * uStBands.y * uStBands.x );
    directDiffuse *= kb;
    indirectDiffuse *= kb;
  }

  // rim on silhouettes (walls, cars, trunks; not floors or roofs)
  float fres = 1.0 - nv;
  directDiffuse += uStRim * ( fres * fres * fres ) * ( 1.0 - smoothstep( 0.35, 0.8, abs( nW.y ) ) ) * ( albedo + 0.05 );

  outgoingLight = directDiffuse + indirectDiffuse + directSpecular + indirectSpecular + totalEmissiveRadiance;
}
`;

const FRAGMENT = /* glsl */ `
#define STANDARD
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float roughness;
uniform float metalness;
uniform float opacity;
varying vec3 vViewPosition;

#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <emissivemap_pars_fragment>
#include <fog_pars_fragment>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
${PARS}

void main() {
  vec4 diffuseColor = vec4( diffuse, opacity );
  #include <clipping_planes_fragment>
  vec3 totalEmissiveRadiance = emissive;

  #include <logdepthbuf_fragment>
  #include <map_fragment>
  // vertex colours from the Blender models: rgb = piece colour, alpha = baked AO (kept only as much as
  // wanted; never opacity). (The road appends its own code after the stock include.)
  #if defined( USE_COLOR_ALPHA )
    diffuseColor.rgb *= vColor.rgb * mix( 1.0, vColor.a, uStAlbedo.w );
  #else
  #include <color_fragment>
  #endif
  #include <alphamap_fragment>
  #include <alphatest_fragment>
  #include <alphahash_fragment>
  #include <roughnessmap_fragment>
  #include <metalnessmap_fragment>
  #include <normal_fragment_begin>
  #include <normal_fragment_maps>
  #include <emissivemap_fragment>

  // palette: too-dark base colours are lifted to a floor (night reads as colour, not black)
  #ifndef ST_NO_LIFT
  {
    vec3 c0 = diffuseColor.rgb;
    float l = dot( c0, vec3( 0.2126, 0.7152, 0.0722 ) );
    float target = max( l, uStAlbedo.x );
    vec3 c = c0 * ( target / max( l, 1e-4 ) );
    c = mix( vec3( target ), c, smoothstep( 0.0005, 0.004, l ) );
    c = max( mix( vec3( target ), c, uStAlbedo.y ), 0.0 );
    diffuseColor.rgb = mix( c0, c, uStAlbedo.z * ( 1.0 - metalnessFactor ) );
  }
  #endif

  ${LIGHT}

  #include <opaque_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  #include <premultiplied_alpha_fragment>
  #include <dithering_fragment>
}
`;

// Swap a MeshStandard / MeshPhysical shader's fragment stage for the toon one (no-op for others).
export function toonShader(shader) {
  if (!shader.fragmentShader.includes('#include <lights_physical_pars_fragment>')) return;
  Object.assign(shader.uniforms, lookUniforms, cloudUniforms, toonUniforms);
  shader.fragmentShader = FRAGMENT;
}
