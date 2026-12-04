// Final "painted" look, one full-screen pass from the linear HDR frame (after the bloom) straight to the
// display image: it also does the tone mapping (ACES) and the sRGB encoding, i.e. it is the OutputPass too
// (one full-screen pass less: on phones each one is a full read + write of a half-float target).
// The image stays sharp and clean; it only gets a few painterly decisions on top:
//
//   0. bloom   : the bloom mips (render/Bloom.js: the bloom pass leaves its last composite + blend to us)
//   1. ink     : thin, soft outlines where something stands in front of something else (depth
//                silhouettes only, never texture detail), plum / brown rather than black, only close
//                to the camera (they fade out with distance) and never over lamps or glowing things.
//                Inner edges (faces of one object meeting at an angle: a small kink in the depth, not
//                a jump) get a line in the fill colour itself, only darker
//   2. contrast: slightly softer contrast around mid grey (ACES after us is contrasty enough)
//   3. split   : cool violet/teal shadows, rose (pink theme) or amber (warm theme) highlights
//   4. film    : slightly softer saturation, lifted tinted blacks, a soft tinted vignette
//   5. penalty : uSat / uDim from the game (hit a car: the world drains of colour and dims)
//   6. output  : the renderer's tone mapping and output colour space (as OutputPass does it)
// (The tones themselves come from the lighting, render/toon.js: no tone terraces or grain here.)
//
// uFilm (0..1) scales the whole look; with uFilm = 0 the pass only does the penalty (key G compares).
// The knobs live in render/look.js; the theme colours follow theme.k live (onTheme), so a theme switch
// crossfades the grade as well.
//
// Cost: 1 colour + 5 depth fetches per pixel (depth only while uInk > 0), no extra render targets.
// The ink needs the scene depth: createGradePass({ composer }) adds a DepthTexture to the composer's two
// render targets (WebGL2: free to sample). Without a composer the ink is simply off.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FINITE_GLSL } from './Bloom.js';

// renderer tone mapping -> the define its chunk function expects (three/addons OutputPass does the same)
const TONE_DEFINES = {
  [THREE.LinearToneMapping]: 'LINEAR_TONE_MAPPING',
  [THREE.ReinhardToneMapping]: 'REINHARD_TONE_MAPPING',
  [THREE.CineonToneMapping]: 'CINEON_TONE_MAPPING',
  [THREE.ACESFilmicToneMapping]: 'ACES_FILMIC_TONE_MAPPING',
  [THREE.AgXToneMapping]: 'AGX_TONE_MAPPING',
  [THREE.NeutralToneMapping]: 'NEUTRAL_TONE_MAPPING',
  [THREE.CustomToneMapping]: 'CUSTOM_TONE_MAPPING',
};
import { onTheme, theme } from '../theme.js';

// pink theme -> warm theme. Tints are normalised to luminance 1 below, so they shift hue, not brightness.
const LOOK = {
  shadowTint: [new THREE.Vector3(0.95, 0.96, 1.09), new THREE.Vector3(0.95, 0.99, 1.06)], // violet-blue / teal-blue
  highTint: [new THREE.Vector3(1.07, 0.97, 1.0), new THREE.Vector3(1.08, 0.99, 0.87)], // rose / amber
  inkCol: [new THREE.Vector3(0.3, 0.2, 0.46), new THREE.Vector3(0.38, 0.25, 0.27)], // plum / warm brown (multiplier)
  lift: [new THREE.Vector3(0.0055, 0.004, 0.0095), new THREE.Vector3(0.005, 0.0045, 0.0072)], // added to the blacks
  vigTint: [new THREE.Vector3(0.52, 0.4, 0.72), new THREE.Vector3(0.62, 0.46, 0.5)], // multiplier at full vignette
};
const LUMA = new THREE.Vector3(0.2126, 0.7152, 0.0722);
const normLuma = (v) => v.multiplyScalar(1 / v.dot(LUMA));

const shader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    // bloom mips and their weights (render/Bloom.js MipBloomPass; weights 0 = no bloom)
    tBloom0: { value: null },
    tBloom1: { value: null },
    tBloom2: { value: null },
    tBloom3: { value: null },
    tBloom4: { value: null },
    uBloomW: { value: [0, 0, 0, 0, 0] },
    uBloomOn: { value: 0 },
    // driven by the game
    uSat: { value: 1 }, // 1 = full colour, 0 = grey (hit penalty)
    uDim: { value: 1 }, // brightness multiplier (hit penalty)
    uFilm: { value: 0 }, // master strength of the look
    // the look, all scaled by uFilm (render/look.js sets them every frame)
    uInk: { value: 0.75 }, // outline opacity; 0 switches the depth fetches off
    uInkWidth: { value: 1.0 }, // outline offset, CSS pixels
    uInkEdge: { value: new THREE.Vector2(0.04, 0.22) }, // relative depth step: no line -> full line
    uInkFade: { value: new THREE.Vector2(18, 110) }, // metres: full lines -> no lines
    uCrease: { value: new THREE.Vector3(0.8, 0.0012, 0.62) }, // inner edge lines: strength, depth-kink threshold, darkness (fill x)
    uContrast: { value: 0.94 }, // log contrast around mid grey
    uLookSat: { value: 0.94 }, // overall saturation
    uVignette: { value: 0.55 },
    // theme colours (set by onTheme)
    uShadowTint: { value: new THREE.Vector3(1, 1, 1) },
    uHighTint: { value: new THREE.Vector3(1, 1, 1) },
    uInkCol: { value: new THREE.Vector3(0.3, 0.2, 0.45) },
    uLift: { value: new THREE.Vector3() },
    uVigTint: { value: new THREE.Vector3(0.5, 0.4, 0.7) },
    // set by the pass every frame
    uHasDepth: { value: 0 },
    uTexel: { value: new THREE.Vector2(1, 1) }, // 1 / render target size (device pixels)
    uPx: { value: 1 }, // device pixels per CSS pixel
    uNearFar: { value: new THREE.Vector2(0.1, 1000) },
    toneMappingExposure: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    #include <tonemapping_pars_fragment>
    ${FINITE_GLSL}
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform sampler2D tBloom0, tBloom1, tBloom2, tBloom3, tBloom4;
    uniform float uBloomW[5];
    uniform float uBloomOn;
    uniform float uSat, uDim, uFilm;
    uniform float uInk, uInkWidth, uContrast, uLookSat, uVignette;
    uniform vec2 uInkEdge, uInkFade;
    uniform vec3 uCrease;
    uniform vec3 uShadowTint, uHighTint, uInkCol, uLift, uVigTint;
    uniform float uHasDepth, uPx;
    uniform vec2 uTexel, uNearFar;
    varying vec2 vUv;

    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    const float MID = 0.18; // mid grey, the pivot of the log-space shaping

    // 1 / view distance. For a perspective camera this is affine in the depth buffer value, so it is
    // also affine across the screen on any flat surface: its second difference is 0 on planes (roads,
    // walls, even at grazing angles) and large only where the depth jumps (silhouettes).
    float invDist(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
      return (uNearFar.y - (uNearFar.y - uNearFar.x) * d) / (uNearFar.x * uNearFar.y);
    }

    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      // (an overflowed or NaN pixel: black on its own, not NaN through the log and exp below; render/Bloom.js)
      vec3 c = finiteColor(max(src.rgb, vec3(0.0)), 60000.0);
      // ---- 0. bloom (what UnrealBloomPass's composite + additive blend did) ----------------------------
      if (uBloomOn > 0.0) {
        c += uBloomW[0] * texture2D(tBloom0, vUv).rgb + uBloomW[1] * texture2D(tBloom1, vUv).rgb +
             uBloomW[2] * texture2D(tBloom2, vUv).rgb + uBloomW[3] * texture2D(tBloom3, vUv).rgb +
             uBloomW[4] * texture2D(tBloom4, vUv).rgb;
      }
      float film = uFilm;

      if (film > 0.0) {
        float l = max(dot(c, LUMA), 1e-5);
        float ev = log2(l / MID); // stops above / below mid grey

        // ---- 1. ink: silhouettes from the depth buffer -------------------------------------------
        float ink = 0.0;
        float crease = 0.0;
        if ((uInk + uCrease.x) * uHasDepth > 0.0) {
          // whole texels: the depth texture is read unfiltered, and a fractional offset (phones run at
          // pixel ratio 1.5) lands on texel borders, so left / right (up / down) round unevenly and the
          // second difference picks up the depth gradient: crease lines every few rows on the road
          vec2 o = uTexel * max(1.0, floor(uPx * uInkWidth + 0.5));
          float wc = invDist(vUv);
          float wl = invDist(vUv - vec2(o.x, 0.0));
          float wr = invDist(vUv + vec2(o.x, 0.0));
          float wd = invDist(vUv - vec2(0.0, o.y));
          float wu = invDist(vUv + vec2(0.0, o.y));
          // positive only on the NEAR side of a depth step: the line sits on the object's edge, one
          // line wide, and never on the background behind it (nor on the sky)
          float e = (max(0.0, 2.0 * wc - wl - wr) + max(0.0, 2.0 * wc - wd - wu)) / wc;
          ink = smoothstep(uInkEdge.x, uInkEdge.y, e);
          float near = (1.0 - smoothstep(uInkFade.x, uInkFade.y, 1.0 / wc)) * (1.0 - smoothstep(0.5, 1.6, l)); // only close up, never over lights
          // inner edges: a kink in the depth (both signs: ridges and valleys) that is not a jump.
          // 1/distance is affine on any flat face, so only real edges between faces show
          float k = (abs(2.0 * wc - wl - wr) + abs(2.0 * wc - wd - wu)) / wc;
          crease = smoothstep(uCrease.y, uCrease.y * 2.5, k) * (1.0 - smoothstep(uInkEdge.x * 0.5, uInkEdge.x, k));
          crease *= near * uCrease.x * film;
          ink *= near * uInk * film;
        }

        // ---- 2. contrast, in log luminance ---------------------------------------------------------
        float evOut = ev * mix(1.0, uContrast, film);
        c *= exp2(evOut - ev); // a ratio: hue and saturation are untouched

        // ---- 3. split toning ---------------------------------------------------------------------
        float hi = smoothstep(-5.0, 1.5, evOut);
        c *= mix(vec3(1.0), mix(uShadowTint, uHighTint, hi), film);

        // lines after the tone shaping: inner edges in the fill colour, darker; silhouettes in ink
        c *= mix(1.0, uCrease.z, crease);
        c *= mix(vec3(1.0), uInkCol, ink);

        // ---- 4. film -----------------------------------------------------------------------------
        float l2 = dot(c, LUMA);
        c = mix(vec3(l2), c, mix(1.0, uLookSat, film));
        c += uLift * film;

        vec2 d = vUv - 0.5;
        float v = smoothstep(0.45, 1.15, length(d) * 1.4142) * uVignette * film; // 0 centre .. ~0.8 corners
        c *= mix(vec3(1.0), uVigTint, v);
      }

      // ---- 5. penalty (always) ---------------------------------------------------------------------
      float lf = dot(c, LUMA);
      gl_FragColor = vec4(mix(vec3(lf), c, uSat) * uDim, src.a);

      // ---- 6. output: tone mapping + colour space (defines set from the renderer) ---------------------
      #if defined( LINEAR_TONE_MAPPING )
        gl_FragColor.rgb = LinearToneMapping( gl_FragColor.rgb );
      #elif defined( REINHARD_TONE_MAPPING )
        gl_FragColor.rgb = ReinhardToneMapping( gl_FragColor.rgb );
      #elif defined( CINEON_TONE_MAPPING )
        gl_FragColor.rgb = CineonToneMapping( gl_FragColor.rgb );
      #elif defined( ACES_FILMIC_TONE_MAPPING )
        gl_FragColor.rgb = ACESFilmicToneMapping( gl_FragColor.rgb );
      #elif defined( AGX_TONE_MAPPING )
        gl_FragColor.rgb = AgXToneMapping( gl_FragColor.rgb );
      #elif defined( NEUTRAL_TONE_MAPPING )
        gl_FragColor.rgb = NeutralToneMapping( gl_FragColor.rgb );
      #elif defined( CUSTOM_TONE_MAPPING )
        gl_FragColor.rgb = CustomToneMapping( gl_FragColor.rgb );
      #endif
      #ifdef SRGB_TRANSFER
        gl_FragColor = sRGBTransferOETF( gl_FragColor );
      #endif
    }`,
};

class GradePass extends ShaderPass {
  constructor(camera, bloom) {
    super(shader);
    this.camera = camera;
    this.bloom = bloom; // MipBloomPass or null
    // the pass does the tone mapping itself (step 6): three must not add its own (it would, as the last
    // pass drawing to the screen with ?fxaa=0, and define the tone mapping functions a second time)
    this.material.toneMapped = false;
    this._out = null;
    this._lerpTheme = this._lerpTheme.bind(this);
    onTheme(this._lerpTheme);
  }

  _lerpTheme() {
    const k = theme.k;
    const u = this.uniforms;
    normLuma(u.uShadowTint.value.lerpVectors(LOOK.shadowTint[0], LOOK.shadowTint[1], k));
    normLuma(u.uHighTint.value.lerpVectors(LOOK.highTint[0], LOOK.highTint[1], k));
    u.uInkCol.value.lerpVectors(LOOK.inkCol[0], LOOK.inkCol[1], k);
    u.uLift.value.lerpVectors(LOOK.lift[0], LOOK.lift[1], k);
    u.uVigTint.value.lerpVectors(LOOK.vigTint[0], LOOK.vigTint[1], k);
  }

  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    const u = this.uniforms;
    const depth = readBuffer.depthTexture;
    u.tDepth.value = depth;
    u.uHasDepth.value = depth && this.camera?.isPerspectiveCamera ? 1 : 0;
    u.uTexel.value.set(1 / readBuffer.width, 1 / readBuffer.height);
    u.uPx.value = renderer.getPixelRatio();
    if (this.camera) u.uNearFar.value.set(this.camera.near, this.camera.far);
    u.toneMappingExposure.value = renderer.toneMappingExposure;
    const b = this.bloom;
    if (b) {
      const w = b.updateWeights();
      for (let i = 0; i < 5; i++) u.uBloomW.value[i] = w[i];
      const mips = b.mips;
      u.tBloom0.value = mips[0];
      u.tBloom1.value = mips[1];
      u.tBloom2.value = mips[2];
      u.tBloom3.value = mips[3];
      u.tBloom4.value = mips[4];
    }
    u.uBloomOn.value = b?.enabled && b.strength > 0 ? 1 : 0;
    const out = `${renderer.toneMapping}|${renderer.outputColorSpace}`;
    if (out !== this._out) {
      this._out = out;
      const d = (this.material.defines = {});
      const tm = TONE_DEFINES[renderer.toneMapping];
      if (tm) d[tm] = '';
      if (THREE.ColorManagement.getTransfer(renderer.outputColorSpace) === THREE.SRGBTransfer) d.SRGB_TRANSFER = '';
      this.material.needsUpdate = true;
    }
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}

// createGradePass({ composer, camera, bloom }): pass the composer to get the ink outlines (it gets depth
// textures), and the MipBloomPass (render/Bloom.js) whose mips this pass adds.
export function createGradePass({ composer = null, camera = null, bloom = null } = {}) {
  if (composer) {
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
      if (!rt.depthTexture) rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height);
    }
  }
  return new GradePass(camera, bloom);
}
