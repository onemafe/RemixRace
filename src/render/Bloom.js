// Bloom without its last two passes. three's UnrealBloomPass extracts the bright parts (half res), blurs
// them down a chain of 5 mips, then composites the mips into one half-res image and blends that over the
// full-res frame (a full read + write of the half-float target: the costliest step on a phone). Here the
// pass stops after the mips, and the grade pass (render/GradePass.js) adds them itself while it reads the
// frame anyway: same formula (3 x strength x per-mip factors spread by the radius, a plain linear add, as
// the original blend is premultiplied ONE / ONE), each mip sampled bilinearly at full res instead of the
// composite: the same picture, two passes less.
//
// strength / radius / threshold work as on UnrealBloomPass (render/look.js sets them every frame).
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const FACTORS = [1.0, 0.8, 0.6, 0.4, 0.2]; // UnrealBloomPass's bloomFactors

// A pixel that overflowed the half-float frame (Inf) or came out of a shader as NaN was blurred down the
// mips into a block as big as the screen, and the grade pass turned that into black: the whole frame or
// its top two thirds went black for a moment (on iPhones, more often towards dawn). Such pixels are left
// out of the bright parts, and the rest is capped well below the half-float limit. (A bit test, not
// isnan / isinf: fast-math GPU compilers may fold those away.)
export const FINITE_GLSL = /* glsl */ `
  bool nonFinite(float x) { return (floatBitsToUint(x) & 0x7f800000u) == 0x7f800000u; }
  vec3 finiteColor(vec3 c, float cap) {
    return vec3(nonFinite(c.r) ? 0.0 : min(c.r, cap), nonFinite(c.g) ? 0.0 : min(c.g, cap), nonFinite(c.b) ? 0.0 : min(c.b, cap));
  }
`;

export class MipBloomPass extends UnrealBloomPass {
  constructor(resolution, strength, radius, threshold) {
    super(resolution, strength, radius, threshold);
    this.needsSwap = false; // nothing is written to the frame
    this.weights = FACTORS.map(() => 0);
    const hp = this.materialHighPassFilter;
    const read = 'vec4 texel = texture2D( tDiffuse, vUv );';
    if (hp?.fragmentShader.includes(read)) {
      hp.fragmentShader = hp.fragmentShader
        .replace('void main() {', `${FINITE_GLSL}\nvoid main() {`)
        .replace(read, `${read}\ntexel.rgb = finiteColor(max(texel.rgb, vec3(0.0)), 4096.0);`);
      hp.needsUpdate = true;
    } else {
      console.warn('MipBloomPass: high-pass shader changed (three.js update); no Inf/NaN guard');
    }
    if (!this.renderTargetsVertical || this.renderTargetsVertical.length !== FACTORS.length || !this.materialHighPassFilter) {
      console.warn('MipBloomPass: UnrealBloomPass internals changed (three.js update); no bloom');
    }
  }

  // the mips for the grade pass (fixed objects: render targets keep their texture across resizes)
  get mips() {
    return this.renderTargetsVertical.map((rt) => rt.texture);
  }

  // per-mip weights for the grade pass (0 when the pass is off)
  updateWeights() {
    for (let i = 0; i < FACTORS.length; i++) {
      const f = FACTORS[i];
      this.weights[i] = this.enabled ? 3 * this.strength * THREE.MathUtils.lerp(f, 1.2 - f, this.radius) : 0;
    }
    return this.weights;
  }

  // UnrealBloomPass.render, steps 1 (bright parts) and 2 (blurred mips) only
  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    renderer.getClearColor(this._oldClearColor);
    this._oldClearAlpha = renderer.getClearAlpha();
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(this.clearColor, 0);
    if (maskActive) renderer.state.buffers.stencil.setTest(false);

    this.highPassUniforms.tDiffuse.value = readBuffer.texture;
    this.highPassUniforms.luminosityThreshold.value = this.threshold;
    this._fsQuad.material = this.materialHighPassFilter;
    renderer.setRenderTarget(this.renderTargetBright);
    renderer.clear();
    this._fsQuad.render(renderer);

    let input = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const m = this.separableBlurMaterials[i];
      this._fsQuad.material = m;
      m.uniforms.colorTexture.value = input.texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionX;
      renderer.setRenderTarget(this.renderTargetsHorizontal[i]);
      renderer.clear();
      this._fsQuad.render(renderer);
      m.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionY;
      renderer.setRenderTarget(this.renderTargetsVertical[i]);
      renderer.clear();
      this._fsQuad.render(renderer);
      input = this.renderTargetsVertical[i];
    }

    if (maskActive) renderer.state.buffers.stencil.setTest(true);
    renderer.setClearColor(this._oldClearColor, this._oldClearAlpha);
    renderer.autoClear = oldAutoClear;
  }
}
