// Stylised lighting for every lit material (MeshStandard / MeshPhysical, incl. GLB models). Injected by
// patchBend (render/bend.js), so nothing else has to opt in. What it changes:
//
//   toon     : direct light falls off in 2-3 soft tones instead of a smooth Lambert gradient ("wrapped",
//              so the terminator is soft and a bit wider). Only the key light (moon / sun, the one
//              directional light, render/Shadows.js) draws the tone shapes; near lights (headlights,
//              tunnel and lot lights, street lamps) shade almost smoothly
//   clouds   : the key light is dimmed under the cloud deck (soft moving shadows at dawn)
//   ambient  : sky + environment light are weaker and tinted, so the lit and the shadowed sides of a
//              thing really differ
//   lamps    : the street lamps light everything around them. They stand on a fixed grid (every 32 m,
//              left and right rows 16 m apart), so the shader finds the 2 nearest lamps of each row
//              from the fragment's road distance and lights it analytically: warm pools in soft bands,
//              a cone pointing down, a highlight on glossy things. No real lights: cheap on phones and
//              no shader recompiles when lamps come and go. On/off per lamp comes from a small uniform
//              array (lamps that don't exist, the lots, the dawn switch-off)
//   shadows  : the key light's shadow map also blocks the lamp light, so cars and props drop coloured
//              shadows inside the pools (the ambient tint shows through); its edge is a clean toon edge
//   gloss    : paint, glass, chrome get a crisp highlight and a painted sky band instead of the blurry
//              environment map
//   palette  : too-dark base colours are lifted to a floor (night reads as colour, not as black);
//              vertex colours = piece colour (rgb) + baked AO (alpha), AO kept only as much as wanted
//   contact  : vertical faces darken towards the road level (one fake contact shadow for everything)
//   bands    : light in pieces: the total diffuse light of a point (moon, lamps, ambient together) is
//              snapped to flat levels a fixed number of stops apart, like cel painting. Only the light
//              is banded, never the colours or the glow; band edges stay one pixel soft (no stairs)
//   rim      : a soft rim on silhouettes in the theme colour (not on floors or roofs)
//
// The uniforms are shared by every material; render/look.js fills them from the knobs every frame.
import * as THREE from 'three';
import { CLOUD_GLSL, cloudUniforms } from './cloudField.js';

export const LAMP_N = 24; // lamps per row covered by the uniform array (24 x 32 m = 768 m)

// (defaults are placeholders: render/look.js applyLook() sets them all before the first frame)
export const lookUniforms = {
  uStToon: { value: new THREE.Vector4(0.85, 0.3, 0.12, 0.15) }, // amount, wrap, band softness, banding of near lights (x amount)
  uStShade: { value: new THREE.Vector4(0.45, 0.7, 0.8, 0) }, // contact shadow strength, its height (m), shadow edge crispness (0 soft filter .. 1 toon edge)
  uStAmb: { value: new THREE.Vector4(0.5, 0.5, 0.6, 0.6) }, // ambient multiplier (rgb, tinted), env reflections
  uStRim: { value: new THREE.Color(0, 0, 0) }, // rim colour x strength
  uStLampCol: { value: new THREE.Color(1, 0.8, 0.6) },
  uStLampP: { value: new THREE.Vector4(0, 0, 1, 1) }, // first lamp index, car road distance D, row 0 / row 1 intensity
  uStLampShape: { value: new THREE.Vector4(9.6, 7.8, 18, 3) }, // x across, height, range (m), diffuse gain
  uStLampLook: { value: new THREE.Vector4(0.35, 0.6, 0.85, 0.4) }, // band step, spec gain, shadow strength, cone (0 wide .. 0.6 narrow)
  uStLampOn: { value: Array.from({ length: LAMP_N }, () => new THREE.Vector2()) }, // per lamp: row 0, row 1
  uStAlbedo: { value: new THREE.Vector4(0.03, 1.15, 1, 0) }, // floor (linear luminance), saturation, amount, baked AO kept
  uStPaint: { value: new THREE.Vector4(0.8, 3, 0.7, 1.5) }, // glossy: toon highlight amount, its gain, sky-band reflection amount, horizon line brightness
  uStBands: { value: new THREE.Vector4(1, 0.6, 0.04, 0) }, // light bands: amount, step (stops), edge softness (in bands)
};

// soft round(x * n) / n: plateaus with soft steps between them (also used by the painted clouds)
export const SOFT_STEPS_GLSL = /* glsl */ `
float softSteps( float x, float n, float soft ) {
  float y = x * n;
  return ( floor( y ) + smoothstep( 0.5 - soft, 0.5 + soft, fract( y ) ) ) / n;
}
`;

// ---------- GLSL ----------
const PARS = /* glsl */ `
uniform vec4 uStToon, uStShade, uStAmb, uStLampP, uStLampShape, uStLampLook, uStAlbedo, uStPaint, uStBands;
uniform vec3 uStRim, uStLampCol;
uniform vec2 uStLampOn[ ${LAMP_N} ];
${CLOUD_GLSL}
${SOFT_STEPS_GLSL}
float gShadow = 1.0;          // key light shadow (captured in the light loop)
float gToon = 1.0;            // tone banding for the light being shaded (near lights: little)
float gCloud = 1.0;           // cloud shadow on the light being shaded (key light only)
vec3 gShadowDir = vec3( 0.0 ); // key light direction (view space)

float toonRamp( float ndl ) {
  float w = saturate( ( ndl + uStToon.y ) / ( 1.0 + uStToon.y ) );
  return mix( w, softSteps( w, 2.0, uStToon.z ), gToon );
}

// glossy materials (paint, glass, chrome) get a crisp highlight instead of a soft physical one
float glossOf( float roughness ) { return 1.0 - smoothstep( 0.3, 0.6, roughness ); }
float shinOf( float roughness ) { return exp2( 12.0 * ( 1.0 - roughness ) + 1.0 ); }
// 0..1 highlight lobe (Blinn) for the lamps: physical or crisp
float specLobe( float nh, float shin, float crisp ) {
  float sp = pow( nh, shin );
  return mix( sp * ( shin + 8.0 ) * 0.04, smoothstep( 0.42, 0.58, sp ) * uStPaint.y, crisp );
}

void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  vec3 lc = directLight.color * gCloud;
  float ndl = dot( geometryNormal, directLight.direction );
  reflectedLight.directDiffuse += toonRamp( ndl ) * lc * BRDF_Lambert( material.diffuseContribution );
  vec3 phys = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material ) * material.multiScatteringCompensation;
  float crisp = glossOf( material.roughness ) * uStPaint.x;
  if ( crisp > 0.0 ) {
    float nh = saturate( dot( geometryNormal, normalize( directLight.direction + geometryViewDir ) ) );
    vec3 toon = smoothstep( 0.42, 0.58, pow( nh, shinOf( material.roughness ) ) ) * uStPaint.y * material.specularColorBlended;
    phys = mix( phys, toon, crisp );
  }
  reflectedLight.directSpecular += saturate( ndl ) * lc * phys;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Toon
`;

const AFTER_LIGHTS = /* glsl */ `
#include <lights_fragment_end>
{
  // ambient: weaker and tinted
  reflectedLight.indirectDiffuse *= uStAmb.rgb;
  reflectedLight.indirectSpecular *= mix( uStAmb.w, 1.0, glossOf( material.roughness ) ); // gloss keeps its reflections

  vec3 nW = normalize( transpose( mat3( viewMatrix ) ) * geometryNormal ); // world normal

  // street lamps
  float lampI = 0.0;
  float lampS = 0.0;
  float shin = shinOf( material.roughness );
  float crisp = glossOf( material.roughness ) * uStPaint.x;
  gToon = uStToon.x * uStToon.w; // street lamps are near lights: smooth on the bodies (the pools still get rings)
  float s = uStLampP.y - vCloudW.z; // this point's road distance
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
      float ndl = dot( geometryNormal, Lv );
      lampI += e * toonRamp( ndl );
      vec3 h = normalize( Lv + geometryViewDir );
      lampS += e * saturate( ndl ) * specLobe( saturate( dot( geometryNormal, h ) ), shin, crisp );
    }
  }
  if ( lampI + lampS > 0.0 ) {
    // pools in soft bands (2-3 rings under each lamp)
    if ( uStLampLook.x > 0.0 ) lampI = mix( lampI, softSteps( lampI / uStLampLook.x, 1.0, uStToon.z ) * uStLampLook.x, uStToon.x );
    float sh = mix( 1.0, gShadow, uStLampLook.z * smoothstep( 0.0, 0.25, dot( geometryNormal, gShadowDir ) ) );
    reflectedLight.directDiffuse += uStLampCol * ( lampI * uStLampShape.w * sh ) * material.diffuseContribution;
    reflectedLight.directSpecular += uStLampCol * ( lampS * uStLampLook.y * sh ) * material.specularColorBlended;
  }

  // painted sky in glossy surfaces: gradient sky above a dark ground, with a bright horizon line (the
  // cartoon chrome look), instead of the blurry environment map
  #ifndef ST_NO_PAINT
  {
    float gl = glossOf( material.roughness ) * uStPaint.z;
    if ( gl > 0.0 ) {
      vec3 vW = normalize( transpose( mat3( viewMatrix ) ) * geometryViewDir );
      vec3 R = reflect( - vW, nW );
      vec3 skyR = mix( uSkyMid, uSkyTop, smoothstep( 0.08, 0.5, R.y ) );
      skyR = mix( uSkyMid * 0.12, skyR, smoothstep( - 0.03, 0.0, R.y ) );
      skyR += uSkyHor * uSkyGlow * uStPaint.w * ( smoothstep( - 0.025, 0.0, R.y ) - smoothstep( 0.0, 0.08, R.y ) );
      float fr = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 5.0 );
      vec3 F = material.specularColorBlended + ( 1.0 - material.specularColorBlended ) * fr;
      reflectedLight.indirectSpecular = mix( reflectedLight.indirectSpecular, skyR * F * uStAmb.w, gl );
    }
  }
  #endif

  // fake contact shadow: vertical faces darken towards the road level (world height, so it runs on
  // unbroken along a row of blocks); floors and roofs are left alone, and nothing below the road
  {
    float yw = vCloudW.y;
    float cs = uStShade.x * ( 1.0 - smoothstep( 0.0, uStShade.y, yw ) ) * smoothstep( - 0.6, - 0.05, yw ) * ( 1.0 - smoothstep( 0.5, 0.85, abs( nW.y ) ) );
    vec3 cTint = mix( vec3( 1.0 ), uStAmb.rgb / max( max( uStAmb.r, uStAmb.g ), uStAmb.b ), 0.6 ); // leans to the shadow tint
    vec3 occ = mix( vec3( 1.0 ), cTint * ( 1.0 - cs ), step( 0.0001, cs ) );
    reflectedLight.directDiffuse *= occ;
    reflectedLight.indirectDiffuse *= occ;
  }

  // light in pieces: the light level (diffuse light / albedo, so the colour doesn't matter), in log2,
  // snapped to bands uStBands.y stops apart; applied as a ratio, so hue and colour stay
  {
    const vec3 LUMA = vec3( 0.2126, 0.7152, 0.0722 );
    float al = max( dot( material.diffuseContribution, LUMA ), 1e-4 );
    float E = max( dot( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, LUMA ) / al, 1e-6 );
    float y = log2( E ) / uStBands.y;
    float sw = min( max( uStBands.z, 0.75 * fwidth( y ) ), 0.5 ); // never sharper than a pixel
    float q = floor( y ) + smoothstep( 0.5 - sw, 0.5 + sw, fract( y ) );
    float k = exp2( ( q - y ) * uStBands.y * uStBands.x );
    reflectedLight.directDiffuse *= k;
    reflectedLight.indirectDiffuse *= k;
  }

  // rim on silhouettes (walls, cars, trunks; not floors or roofs)
  float fres = 1.0 - saturate( dot( geometryNormal, geometryViewDir ) );
  reflectedLight.directDiffuse += uStRim * ( fres * fres * fres ) * ( 1.0 - smoothstep( 0.35, 0.8, abs( nW.y ) ) ) * ( material.diffuseColor + 0.05 );
}
`;

// palette lift, right before the material is set up (diffuse colour, vertex colours, maps and
// metalness are all known here)
const ALBEDO_LIFT = /* glsl */ `
#ifndef ST_NO_LIFT
{
  vec3 c0 = diffuseColor.rgb;
  float l = dot( c0, vec3( 0.2126, 0.7152, 0.0722 ) );
  float target = max( l, uStAlbedo.x );
  vec3 c = c0 * ( target / max( l, 1e-4 ) );                     // same hue, lighter
  c = mix( vec3( target ), c, smoothstep( 0.0005, 0.004, l ) );  // (near-)black: plain grey, no noisy hue
  c = max( mix( vec3( target ), c, uStAlbedo.y ), 0.0 );         // a touch more saturated
  diffuseColor.rgb = mix( c0, c, uStAlbedo.z * ( 1.0 - metalnessFactor ) );
}
#endif
#include <lights_physical_fragment>
`;

// Vertex colours from the Blender models (tools/blender/rr_common.py: bake_ao, tint_vertex_colour):
// rgb = the piece colour, alpha = baked AO. Keep the colour, and only as much AO as wanted (on big
// low-poly triangles AO smears into dark wedges). Alpha is never opacity here.
// (The road appends its own code after the stock include, so the include stays in the #else branch.)
const VERTEX_COLOUR = /* glsl */ `
#if defined( USE_COLOR_ALPHA )
  diffuseColor.rgb *= vColor.rgb * mix( 1.0, vColor.a, uStAlbedo.w );
#else
#include <color_fragment>
#endif
`;

// Key light (the only directional light): its shadow gets a clean toon edge and is remembered for the
// lamps; cloud shadows dim it; it draws the full tones while point / spot lights shade almost smoothly.
const SHADOW_LINE =
  'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
const SHADOW_CAPTURE =
  '{ float shd = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;' +
  ' float shI = max( directionalLightShadow.shadowIntensity, 1e-3 ); float pcf = 1.0 - ( 1.0 - shd ) / shI;' +
  ' shd = mix( 1.0, mix( pcf, smoothstep( 0.3, 0.7, pcf ), uStShade.z ), shI );' + // toon edge: hides the filter's dither
  ' directLight.color *= shd; gShadow = min( gShadow, shd ); gShadowDir = directLight.direction; }';
const KEY_LIGHT_BEGIN =
  'gToon = uStToon.x;\n' +
  'gCloud = uCloudShadow > 0.001 ? 1.0 - uCloudShadow * cloudShadowAt( vCloudW ) : 1.0;\n' +
  '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
// Point and spot lights that are off (colour x intensity = 0: the shared pool's lights between the
// lots and the tunnel, the pink car's beam most of the time) are skipped. The test is the same for
// every pixel of a draw, so the GPU really skips the work, and an unlit light added nothing anyway.
function skipDarkLights(chunk, light) {
  const head = `${light} = ${light}s[ i ];`;
  const start = chunk.indexOf(head);
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const end = start < 0 ? -1 : chunk.indexOf(call, start);
  if (end < 0) {
    console.warn(`stylize: ${light} loop not found (three.js changed); dark lights are not skipped`);
    return chunk;
  }
  return (
    chunk.slice(0, start) +
    `${head}\n\t\tif ( ${light}.color.r + ${light}.color.g + ${light}.color.b > 0.0 ) {` +
    chunk.slice(start + head.length, end + call.length) +
    '\n\t\t}' +
    chunk.slice(end + call.length)
  );
}

const LIGHTS_BEGIN = skipDarkLights(skipDarkLights(THREE.ShaderChunk.lights_fragment_begin, 'pointLight'), 'spotLight')
  .replace(SHADOW_LINE, SHADOW_CAPTURE)
  .replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', 'gToon = uStToon.x * uStToon.w;\n#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )')
  .replace('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', KEY_LIGHT_BEGIN);
if (!LIGHTS_BEGIN.includes('gCloud = ')) console.warn('stylize: light loop anchors not found (three.js changed)');
if (!LIGHTS_BEGIN.includes('gShadowDir = ')) console.warn('stylize: shadow capture not patched (three.js changed); lamps cast no shadows');

// Patch a lit physical shader (called from patchBend, which provides vCloudW = unbent world position
// and the sky uniforms).
export function patchStylize(shader) {
  if (!shader.fragmentShader.includes('#include <lights_physical_pars_fragment>')) return;
  Object.assign(shader.uniforms, lookUniforms, cloudUniforms);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + PARS)
    .replace('#include <color_fragment>', VERTEX_COLOUR)
    .replace('#include <lights_physical_fragment>', ALBEDO_LIFT)
    .replace('#include <lights_fragment_begin>', LIGHTS_BEGIN)
    .replace('#include <lights_fragment_end>', AFTER_LIGHTS);
}
