// Final "painted" look, one full-screen pass in linear HDR between the bloom and OutputPass (ACES + sRGB).
// Somewhere between soft detailed stylisation and toon: the image stays sharp and clean; it only gets
// a few painterly decisions on top:
//
//   1. ink     : thin, soft outlines where something stands in front of something else (depth
//                silhouettes only, never texture detail), plum / brown rather than black, only close
//                to the camera (they fade out with distance) and never over lamps or glowing things
//   2. toon    : luminance gently pulled into terraces 1 stop apart, so light pools and shaded sides
//                read as 2-3 flat tones. Done in log2 luminance and applied as a ratio, so hue and
//                saturation don't change; off on emissive/HDR pixels so glows stay smooth
//   3. contrast: slightly softer contrast around mid grey (ACES after us is contrasty enough)
//   4. split   : cool violet/teal shadows, rose (pink theme) or amber (warm theme) highlights
//   5. film    : slightly softer saturation, lifted tinted blacks, a soft tinted vignette and fine
//                monochrome grain (24 fps, one cell per CSS pixel so it looks the same on every screen,
//                triangular distribution, quieter in the highlights)
//   6. penalty : uSat / uDim from the game (hit a car: the world drains of colour and dims)
//
// uFilm (0..1) scales the whole look; with uFilm = 0 the pass only does the penalty.
// The theme colours follow theme.k live (onTheme), so a theme switch crossfades the grade as well.
//
// Cost: 1 colour + 5 depth fetches per pixel (depth only while uInk > 0), no extra render targets.
// The ink needs the scene depth: createGradePass({ composer }) adds a DepthTexture to the composer's two
// render targets (WebGL2: free to sample). Without a composer the ink is simply off.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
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
    // driven by the game
    uSat: { value: 1 }, // 1 = full colour, 0 = grey (hit penalty)
    uDim: { value: 1 }, // brightness multiplier (hit penalty)
    uTime: { value: 0 }, // seconds (grain)
    uFilm: { value: 0 }, // master strength of the look
    // the look (tweak freely, all scaled by uFilm)
    uInk: { value: 0.75 }, // outline opacity; 0 switches the depth fetches off
    uInkWidth: { value: 1.0 }, // outline offset, CSS pixels
    uInkEdge: { value: new THREE.Vector2(0.04, 0.22) }, // relative depth step: no line -> full line
    uInkFade: { value: new THREE.Vector2(18, 110) }, // metres: full lines -> no lines
    uToon: { value: 0 }, // 0 = smooth shading, 1 = hard terraces (off: the tones come from the lighting)
    uToonStep: { value: 1.0 }, // terrace height, stops
    uToonSoft: { value: 0.28 }, // terrace edge softness (0.05 hard .. 0.5 none)
    uContrast: { value: 0.94 }, // log contrast around mid grey
    uLookSat: { value: 0.94 }, // overall saturation
    uVignette: { value: 0.55 },
    uGrain: { value: 0 }, // off: in a toon image grain only reads as dithering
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
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform float uSat, uDim, uTime, uFilm;
    uniform float uInk, uInkWidth, uToon, uToonStep, uToonSoft, uContrast, uLookSat, uVignette, uGrain;
    uniform vec2 uInkEdge, uInkFade;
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

    // sin-free hash (stable on mobile GPUs)
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 c = max(src.rgb, vec3(0.0));
      float film = uFilm;

      if (film > 0.0) {
        float l = max(dot(c, LUMA), 1e-5);
        float ev = log2(l / MID); // stops above / below mid grey

        // ---- 1. ink: silhouettes from the depth buffer -------------------------------------------
        float ink = 0.0;
        if (uInk * uHasDepth > 0.0) {
          vec2 o = uTexel * uPx * uInkWidth;
          float wc = invDist(vUv);
          float wl = invDist(vUv - vec2(o.x, 0.0));
          float wr = invDist(vUv + vec2(o.x, 0.0));
          float wd = invDist(vUv - vec2(0.0, o.y));
          float wu = invDist(vUv + vec2(0.0, o.y));
          // positive only on the NEAR side of a depth step: the line sits on the object's edge, one
          // line wide, and never on the background behind it (nor on the sky)
          float e = (max(0.0, 2.0 * wc - wl - wr) + max(0.0, 2.0 * wc - wd - wu)) / wc;
          ink = smoothstep(uInkEdge.x, uInkEdge.y, e);
          ink *= 1.0 - smoothstep(uInkFade.x, uInkFade.y, 1.0 / wc); // only close up
          ink *= 1.0 - smoothstep(0.5, 1.6, l); // never over lamps, windows, neon or their halo
          ink *= uInk * film;
        }

        // ---- 2-3. contrast + soft toon terraces, in log luminance --------------------------------
        float evC = ev * mix(1.0, uContrast, film);
        float x = evC / uToonStep;
        float q = floor(x) + smoothstep(0.5 - uToonSoft, 0.5 + uToonSoft, fract(x)); // soft round()
        float toon = uToon * film * (1.0 - smoothstep(1.5, 3.0, ev)); // HDR glows stay smooth
        float evOut = mix(evC, q * uToonStep, toon);
        c *= exp2(evOut - ev); // a ratio: hue and saturation are untouched

        // ---- 4. split toning ---------------------------------------------------------------------
        float hi = smoothstep(-5.0, 1.5, evOut);
        c *= mix(vec3(1.0), mix(uShadowTint, uHighTint, hi), film);

        // ink after the tone shaping, so its colour doesn't depend on the terrace it lands in
        c *= mix(vec3(1.0), uInkCol, ink);

        // ---- 5. film -----------------------------------------------------------------------------
        float l2 = dot(c, LUMA);
        c = mix(vec3(l2), c, mix(1.0, uLookSat, film));
        c += uLift * film;

        vec2 d = vUv - 0.5;
        float v = smoothstep(0.45, 1.15, length(d) * 1.4142) * uVignette * film; // 0 centre .. ~0.8 corners
        c *= mix(vec3(1.0), uVigTint, v);

        // grain: one cell per CSS pixel, 24 fps, triangular (-1..1), quieter in the highlights
        vec2 cell = floor(gl_FragCoord.xy / uPx);
        float frame = mod(floor(uTime * 24.0), 97.0);
        vec2 seed = cell + frame * vec2(37.17, 19.73);
        float g = hash12(seed) + hash12(seed + 71.3) - 1.0;
        float amp = uGrain * film * (1.0 - 0.6 * smoothstep(0.0, 3.0, evOut));
        c *= 1.0 + g * amp; // multiplicative in linear light: even in the darks, no grey veil
      }

      // ---- 6. penalty (always) ---------------------------------------------------------------------
      float lf = dot(c, LUMA);
      gl_FragColor = vec4(mix(vec3(lf), c, uSat) * uDim, src.a);
    }`,
};

class GradePass extends ShaderPass {
  constructor(camera) {
    super(shader);
    this.camera = camera;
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
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}

// createGradePass({ composer, camera }): pass the composer to get the ink outlines (it gets depth textures).
export function createGradePass({ composer = null, camera = null } = {}) {
  if (composer) {
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
      if (!rt.depthTexture) rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height);
    }
  }
  return new GradePass(camera);
}
