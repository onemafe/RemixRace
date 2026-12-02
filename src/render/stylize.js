// Stylised lighting for every lit material (MeshStandard / MeshPhysical, incl. GLB models). Injected by
// patchBend (render/bend.js), so nothing else has to opt in. What it changes:
//
//   toon     : direct light (moon / sun, headlights, tunnel lights) falls off in 2-3 soft tones instead
//              of a smooth Lambert gradient ("wrapped", so the terminator is soft and a bit wider)
//   ambient  : sky + environment light are weaker and tinted, so the lit and the shadowed sides of a
//              thing really differ (the main reason the world looked flat)
//   lamps    : the street lamps light everything around them. They stand on a fixed grid (every 32 m,
//              left and right rows 16 m apart), so the shader finds the 2 nearest lamps of each row
//              from the fragment's road distance and lights it analytically: warm pools in soft bands,
//              a cone pointing down, a highlight on glossy things. No real lights: cheap on phones and
//              no shader recompiles when lamps come and go. On/off per lamp comes from a small uniform
//              array (lamps that don't exist, the lots, the dawn switch-off)
//   shadows  : the shadow map of the key light (render/Shadows.js) also blocks the lamp light, so
//              cars and props drop coloured shadows inside the pools (the ambient tint shows through)
//   rim      : a soft rim on silhouettes in the theme colour (not on floors or roofs)
//
// All the knobs are shared uniforms (`look`), set per frame by main.js / World.js and by the tuning
// panel (debug/LookPanel.js).
import * as THREE from 'three';

export const LAMP_N = 24; // lamps per row covered by the uniform array (24 x 32 m = 768 m)

export const lookUniforms = {
  uStToon: { value: new THREE.Vector4(0.85, 0.3, 0.12, 0.15) }, // amount, wrap, band softness, banding of near lights (x amount)
  uStContact: { value: new THREE.Vector4(0.45, 0.7, 0, 0) }, // fake contact shadow at the ground: strength, height (m)
  uStAmb: { value: new THREE.Vector4(0.5, 0.5, 0.6, 0.6) }, // ambient multiplier (rgb, tinted), env reflections
  uStRim: { value: new THREE.Color(0, 0, 0) }, // rim colour x strength
  uStLampCol: { value: new THREE.Color(1, 0.8, 0.6) },
  uStLampP: { value: new THREE.Vector4(0, 0, 1, 1) }, // first lamp index, car road distance D, row 0 / row 1 intensity
  uStLampShape: { value: new THREE.Vector4(9.6, 7.8, 18, 3) }, // x across, height, range (m), diffuse gain
  uStLampLook: { value: new THREE.Vector4(0.35, 0.6, 0.85, 0.4) }, // band step, spec gain, shadow strength, cone (0 wide .. 0.6 narrow)
  uStLampOn: { value: Array.from({ length: LAMP_N }, () => new THREE.Vector2()) }, // per lamp: row 0, row 1
  uStAlbedo: { value: new THREE.Vector4(0.03, 1.15, 1, 0) }, // floor (linear luminance), saturation, amount, baked-AO kept
  uStPaint: { value: new THREE.Vector4(0.8, 3, 0.7, 1.5) }, // glossy: toon highlight amount, its gain, sky-band reflection amount, horizon line brightness
  uStShadow: { value: new THREE.Vector4(0.8, 0, 0, 0) }, // shadow edge crispness (0 soft filter .. 1 toon edge)
};

// knobs in plain numbers (LookPanel edits these; applyLook() pushes them into the uniforms)
export const look = {
  toon: 0.75, // 0 smooth .. 1 hard bands
  toonWrap: 0.3,
  toonSoft: 0.2, // wide enough for in-between shades
  // near lights (lamps, station lights, headlights, tunnel) light smoothly: their direction changes
  // across a flat panel, so tone steps would cut it diagonally (the dark wedge on the car door).
  // Only the moon / sun draws the 3-tone shapes.
  toonLocal: 0.15,
  // fake contact shadow: vertical faces darken towards the road level, the same for every object, so a
  // row of parapet blocks reads as one wall standing on the ground (replaces the per-block baked AO)
  contact: 0.45,
  contactHeight: 0.7,
  ambient: 0.5, // night ambient (sky + environment), 1 = as before
  ambientDay: 1.0, // the same at dawn
  ambientTint: new THREE.Color(0.92, 0.95, 1.15), // shadows lean blue / violet
  env: 0.6, // environment reflections
  moon: 1.2, // moonlight (the shadow-casting key light) at night
  moonColor: new THREE.Color(0.55, 0.6, 1.0), // lavender
  rim: 0.35,
  lampGain: 3,
  lampRange: 18,
  lampCone: 0.4, // 0 = wide wash, 0.6 = narrow pools
  lampBand: 0.35, // pool band step (0 = smooth pool)
  lampSpec: 1.5, // highlights of the lamps on glossy things (cars sweep under them)
  lampShadow: 0.85, // how much the shadows block the lamp light
  shadow: 0.75, // shadow strength (1 = no light at all in the shadow)
  shadowCrisp: 0.8, // shadow edge: 0 = soft filter, 1 = clean toon edge
  // palette: base colours darker than the floor are lifted to it (hue kept), then a little more
  // saturated, so the night reads as colour, not as black. Metals are left alone; the road opts out
  // (material.defines.ST_NO_LIFT: its wet asphalt does its own darkening).
  albedoFloor: 0.05, // linear luminance (0.05 ~ sRGB #3e3e3e)
  albedoSat: 1.15,
  albedoLift: 1,
  // Blender bakes AO into the vertex colours; on big low-poly triangles it smears into dark wedges
  // (car doors, every parapet block shaded on its own). Keep only this much of it (hue is kept).
  bakedAO: 0, // off: in this toon look form comes from the 3 tones, shadows and outlines
  // glossy surfaces (car paint, glass, chrome): crisp toon highlight + painted sky reflection
  paintSpec: 0.8,
  paintSpecGain: 3,
  paintSky: 0.7,
  paintHorizon: 1.5,
  // glow balance
  neon: 0.7, // parapet neon (and its reflection on the road)
  bloom: 0.75, // bloom strength
  bloomRadius: 0.4, // bloom radius (pink theme; warm adds 0.05)
  bloomThreshold: 1.0,
};

export function applyLook(sunUp = 0) {
  const u = lookUniforms;
  u.uStToon.value.set(look.toon, look.toonWrap, look.toonSoft, look.toonLocal);
  u.uStContact.value.set(look.contact, look.contactHeight, 0, 0);
  const a = THREE.MathUtils.lerp(look.ambient, look.ambientDay, sunUp);
  const t = look.ambientTint;
  const tl = 0.2126 * t.r + 0.7152 * t.g + 0.0722 * t.b;
  const tint = THREE.MathUtils.lerp(1, 0, sunUp); // daylight ambient stays neutral
  u.uStAmb.value.set(a * (1 + (t.r / tl - 1) * tint), a * (1 + (t.g / tl - 1) * tint), a * (1 + (t.b / tl - 1) * tint), THREE.MathUtils.lerp(look.env, 1, sunUp));
  u.uStLampShape.value.z = look.lampRange;
  u.uStLampShape.value.w = look.lampGain;
  u.uStLampLook.value.set(look.lampBand, look.lampSpec, look.lampShadow, look.lampCone);
  u.uStAlbedo.value.set(look.albedoFloor, look.albedoSat, look.albedoLift, look.bakedAO);
  u.uStPaint.value.set(look.paintSpec, look.paintSpecGain, look.paintSky, look.paintHorizon);
  u.uStShadow.value.x = look.shadowCrisp;
}

// ---------- GLSL ----------
const PARS = /* glsl */ `
uniform vec4 uStContact;
uniform vec4 uStToon, uStAmb, uStLampP, uStLampShape, uStLampLook, uStAlbedo, uStPaint, uStShadow;
uniform vec3 uStRim, uStLampCol;
uniform vec2 uStLampOn[ ${LAMP_N} ];
float gShadow = 1.0;          // key light shadow (captured in the light loop)
float gToon = 1.0;            // tone banding for the light being shaded (near lights: little)
vec3 gShadowDir = vec3( 0.0 ); // key light direction (view space)

// soft round(x * n) / n: plateaus with soft steps between them
float softSteps( float x, float n, float soft ) {
  float y = x * n;
  return ( floor( y ) + smoothstep( 0.5 - soft, 0.5 + soft, fract( y ) ) ) / n;
}
float toonRamp( float ndl ) {
  float w = saturate( ( ndl + uStToon.y ) / ( 1.0 + uStToon.y ) );
  return mix( w, softSteps( w, 2.0, uStToon.z ), gToon );
}

// glossy materials (paint, glass, chrome) get a crisp highlight instead of a soft physical one
float glossOf( float roughness ) { return 1.0 - smoothstep( 0.3, 0.6, roughness ); }
float shinOf( float roughness ) { return exp2( 12.0 * ( 1.0 - roughness ) + 1.0 ); }
// 0..1 highlight lobe (Blinn), physical or crisp
float specLobe( float nh, float shin, float crisp ) {
  float sp = pow( nh, shin );
  return mix( sp * ( shin + 8.0 ) * 0.04, smoothstep( 0.42, 0.58, sp ) * uStPaint.y, crisp );
}

void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  float ndl = dot( geometryNormal, directLight.direction );
  reflectedLight.directDiffuse += toonRamp( ndl ) * directLight.color * BRDF_Lambert( material.diffuseContribution );
  vec3 phys = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material ) * material.multiScatteringCompensation;
  float crisp = glossOf( material.roughness ) * uStPaint.x;
  if ( crisp > 0.0 ) {
    float nh = saturate( dot( geometryNormal, normalize( directLight.direction + geometryViewDir ) ) );
    vec3 toon = smoothstep( 0.42, 0.58, pow( nh, shinOf( material.roughness ) ) ) * uStPaint.y * material.specularColorBlended;
    phys = mix( phys, toon, crisp );
  }
  reflectedLight.directSpecular += saturate( ndl ) * directLight.color * phys;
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
    float cs = uStContact.x * ( 1.0 - smoothstep( 0.0, uStContact.y, yw ) ) * smoothstep( - 0.6, - 0.05, yw ) * ( 1.0 - smoothstep( 0.5, 0.85, abs( nW.y ) ) );
    vec3 cTint = mix( vec3( 1.0 ), uStAmb.rgb / max( max( uStAmb.r, uStAmb.g ), uStAmb.b ), 0.6 ); // leans to the shadow tint
    vec3 occ = mix( vec3( 1.0 ), cTint * ( 1.0 - cs ), step( 0.0001, cs ) );
    reflectedLight.directDiffuse *= occ;
    reflectedLight.indirectDiffuse *= occ;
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

// vertex colours = colour x baked AO: split the brightness (AO) from the hue and keep only part of the AO.
// (The road appends its own code after the stock include, so the include stays in the #else branch.)
const VERTEX_COLOUR = /* glsl */ `
#if defined( USE_COLOR ) && ! defined( USE_COLOR_ALPHA )
{
  vec3 vc = vec3( vColor.rgb );
  float vm = max( max( vc.r, vc.g ), vc.b );
  vec3 hue = vm > 1e-3 ? vc / vm : vec3( 1.0 );
  diffuseColor.rgb *= hue * mix( 1.0, vm, uStAlbedo.w );
}
#else
#include <color_fragment>
#endif
`;

const SHADOW_LINE =
  'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
const SHADOW_CAPTURE =
  '{ float shd = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;' +
  ' float shI = max( directionalLightShadow.shadowIntensity, 1e-3 ); float pcf = 1.0 - ( 1.0 - shd ) / shI;' +
  ' shd = mix( 1.0, mix( pcf, smoothstep( 0.3, 0.7, pcf ), uStShadow.x ), shI );' + // toon edge: hides the filter's dither
  ' directLight.color *= shd; gShadow = min( gShadow, shd ); gShadowDir = directLight.direction; }';
const LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin
  .replace(SHADOW_LINE, SHADOW_CAPTURE)
  // near lights (point, spot) shade smoothly, the moon / sun (directional) in tones
  .replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', 'gToon = uStToon.x * uStToon.w;\n#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )')
  .replace('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', 'gToon = uStToon.x;\n#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
if (!LIGHTS_BEGIN.includes('gToon = uStToon.x;')) console.warn('stylize: light loop anchors not found (three.js changed)');
if (LIGHTS_BEGIN === THREE.ShaderChunk.lights_fragment_begin) console.warn('stylize: shadow capture not patched (three.js changed); lamps cast no shadows');

// Patch a lit physical shader (called from patchBend). Needs vCloudW (unbent world position).
export function patchStylize(shader) {
  if (!shader.fragmentShader.includes('#include <lights_physical_pars_fragment>')) return;
  Object.assign(shader.uniforms, lookUniforms);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + PARS)
    .replace('#include <color_fragment>', VERTEX_COLOUR)
    .replace('#include <lights_physical_fragment>', ALBEDO_LIFT)
    .replace('#include <lights_fragment_begin>', LIGHTS_BEGIN)
    .replace('#include <lights_fragment_end>', AFTER_LIGHTS);
}
