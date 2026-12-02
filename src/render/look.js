// Every knob of the stylised look in one place, in plain numbers. The tuning panel (debug/LookPanel.js,
// key L) edits this object; applyLook() pushes it into the shaders once per frame:
//   lookUniforms   lit materials (render/stylize.js): tones, ambient, lamps, shadows, palette, gloss, rim
//   skyFogUniforms painted depth of the far haze (render/bend.js)
//   glowUniforms   lamp halos and rain cones (world/LampGlow.js)
//   skyLook        painted clouds (world/Clouds.js)
//   wetUniforms    reflection streaks on the wet road (world/RoadMaterial.js)
//   bloom / grade  post passes (main.js, render/GradePass.js)
// Change the defaults here; tuned values saved by the panel override them in that browser only.
import * as THREE from 'three';
import { lookUniforms } from './stylize.js';
import { skyFogUniforms } from './bend.js';
import { glowUniforms } from '../world/LampGlow.js';
import { skyLook } from '../world/Clouds.js';
import { wetUniforms } from '../world/RoadMaterial.js';
import { groundBandUniforms } from '../world/Factories.js';
import { ch, themed } from '../theme.js';

export const look = {
  // ---- light
  moon: 1.2, // the key light at night (moon; casts the shadows)
  moonColor: new THREE.Color(0.55, 0.6, 1.0), // lavender
  ambient: 0.5, // night ambient (sky + environment), 1 = physical
  ambientDay: 1.0, // the same at dawn
  ambientTint: new THREE.Color(0.92, 0.95, 1.15), // shadows lean blue / violet (night only)
  env: 0.6, // environment reflections on matte things (glossy ones keep theirs)
  toon: 0.75, // 0 smooth .. 1 hard tone bands (3 tones)
  toonWrap: 0.3, // how far the light wraps round (soft, a bit wider terminator)
  // hardness of the light transitions on objects: 0 soft gradients .. 1 clean cel edges (drives the
  // width of the in-between shades and of the band edges)
  hardness: 0.9,
  // near lights (lamps, headlights, tunnel, lots) light almost smoothly: their direction changes across
  // a flat panel, so tone steps would cut it diagonally. Only the moon / sun draws the 3-tone shapes.
  toonLocal: 0.15,
  // fake contact shadow: vertical faces darken towards the road level, the same for every object
  contact: 0.45,
  contactHeight: 0.7,
  rim: 0.35, // rim light on silhouettes, theme colour
  // light in pieces (cel look): all the light on a point snapped to flat levels
  bands: 1, // 0 smooth .. 1 flat levels
  bandStep: 0.8, // stops between levels (smaller = more levels)
  // ---- palette
  // base colours darker than the floor are lifted to it (hue kept), then a little more saturated, so
  // the night reads as colour, not as black. Metals are left alone; the road opts out (ST_NO_LIFT).
  albedoFloor: 0.05, // linear luminance (0.05 ~ sRGB #3e3e3e)
  albedoSat: 1.15,
  albedoLift: 1,
  // AO baked into the models' vertex colours (alpha): on big low-poly triangles it smears into dark
  // wedges; in this look form comes from the tones, shadows and outlines
  bakedAO: 0,
  // ---- street lamps (analytic light, render/stylize.js)
  lampGain: 3,
  lampRange: 18,
  lampCone: 0.4, // 0 = wide wash, 0.6 = narrow pools
  lampBand: 0.35, // pool band step (0 = smooth pool)
  lampSpec: 1.5, // their highlights on glossy things (cars sweep under them)
  lampShadow: 0.85, // how much the shadows block the lamp light
  shadow: 0.75, // shadow strength (1 = no light at all in the shadow)
  shadowCrisp: 0.8, // shadow edge: 0 = soft filter, 1 = clean toon edge
  haloSize: 3.2, // soft glow round each lamp head, m
  haloGain: 0.5,
  coneGain: 0.45, // light cones under the lamps in the rain
  // ---- wet road mirror: every light draws a long streak down the road towards the camera
  wetGain: 0.75,
  wetStretch: 0.14, // how long the streaks are (angle tolerance along, rad)
  wetWidth: 0.3, // how wide (m, plus the light's own width)
  wetRipple: 0.5, // wobble of the streak edges (ripples on the water)
  wetPatchy: 0.85, // patches: 0 = evenly wet, 1 = reflections only in the wet patches
  wetPatchSize: 1, // size of the wet patches (x)
  // light and shade painted on the ground (glow pools under cars and lamps, contact shadows): flat
  // levels with a crisp edge instead of a smooth blur (the wet reflections stay soft)
  groundBands: 3, // levels (0 = smooth)
  groundBandSoft: 0.05, // edge softness (fraction of a level)
  // ---- glossy surfaces (car paint, glass, chrome)
  paintSpec: 0.8, // crisp toon highlight instead of the physical one
  paintSpecGain: 3,
  paintSky: 0.7, // painted sky band reflection
  paintHorizon: 1.5, // bright horizon line in it
  // ---- distance and sky
  fogLayers: 0.75, // far props sit in flat haze layers (painted backdrop)
  fogLayerCount: 4,
  cloudPaint: 0.85, // 0 soft photographic deck .. 1 flat painted shapes in 2-3 tones
  cloudEdge: 1.0, // moonlit cloud edges
  // ---- glow
  neon: 0.7, // parapet lights (and their glow on the road)
  bloom: 0.75,
  bloomRadius: 0.4, // pink theme; warm adds 0.05
  bloomThreshold: 1.0, // only light sources bloom (light in the air stays under it)
  // ---- post (render/GradePass.js)
  ink: 0.75, // outline opacity
  inkWidth: 1.0, // CSS pixels
  inkEdge: 0.04, // relative depth step that starts a line (lower = more lines)
  inkFar: 110, // m: lines fade out by here
  // lines on inner edges (where faces of one object meet at an angle): the fill colour, darker
  crease: 0.8, // strength
  creaseDark: 0.62, // line colour = fill x this
  creaseEdge: 0.0012, // how sharp an edge gets a line (lower = more lines)
  contrast: 0.94,
  saturation: 0.94,
  vignette: 0.55,
};

// sunUp: 0 night .. 1 day; bloom / grade: the post passes (optional)
export function applyLook(sunUp = 0, { bloom, grade } = {}) {
  const u = lookUniforms;
  const L = look;
  const soft = 1 - THREE.MathUtils.clamp(L.hardness, 0, 1);
  u.uStToon.value.set(L.toon, L.toonWrap, 0.01 + 0.3 * soft, L.toonLocal); // in-between shades
  u.uStBands.value.set(L.bands, L.bandStep, 0.25 * soft, 0); // band edges (never sharper than a pixel)
  u.uStShade.value.set(L.contact, L.contactHeight, L.shadowCrisp, 0);
  const a = THREE.MathUtils.lerp(L.ambient, L.ambientDay, sunUp);
  const t = L.ambientTint;
  const tl = 0.2126 * t.r + 0.7152 * t.g + 0.0722 * t.b;
  const tint = 1 - sunUp; // daylight ambient stays neutral
  u.uStAmb.value.set(a * (1 + (t.r / tl - 1) * tint), a * (1 + (t.g / tl - 1) * tint), a * (1 + (t.b / tl - 1) * tint), THREE.MathUtils.lerp(L.env, 1, sunUp));
  u.uStRim.value.copy(ch.accentLight).multiplyScalar(L.rim * (1 - 0.7 * sunUp));
  u.uStLampShape.value.z = L.lampRange;
  u.uStLampShape.value.w = L.lampGain;
  u.uStLampLook.value.set(L.lampBand, L.lampSpec, L.lampShadow, L.lampCone);
  u.uStAlbedo.value.set(L.albedoFloor, L.albedoSat, L.albedoLift, L.bakedAO);
  u.uStPaint.value.set(L.paintSpec, L.paintSpecGain, L.paintSky, L.paintHorizon);

  skyFogUniforms.uFogLayers.value.set(L.fogLayers, L.fogLayerCount);
  glowUniforms.uHalo.value.set(L.haloSize, L.haloGain);
  glowUniforms.uCone.value.y = L.coneGain;
  skyLook.uPaint.value = L.cloudPaint;
  skyLook.uEdgeGlow.value = L.cloudEdge;
  wetUniforms.uWetRefl.value.set(L.wetGain, L.wetStretch, L.wetWidth, L.wetRipple);
  wetUniforms.uWetPatch.value.set(L.wetPatchy, L.wetPatchSize);
  groundBandUniforms.uGroundBands.value.set(Math.round(L.groundBands), L.groundBandSoft);

  if (bloom) {
    bloom.strength = L.bloom;
    bloom.radius = L.bloomRadius + themed(0, 0.05);
    bloom.threshold = L.bloomThreshold;
  }
  if (grade) {
    const g = grade.uniforms;
    g.uInk.value = L.ink;
    g.uInkWidth.value = L.inkWidth;
    g.uInkEdge.value.x = L.inkEdge;
    g.uInkFade.value.y = L.inkFar;
    g.uCrease.value.set(L.crease, L.creaseEdge, L.creaseDark);
    g.uContrast.value = L.contrast;
    g.uLookSat.value = L.saturation;
    g.uVignette.value = L.vignette;
  }
}
