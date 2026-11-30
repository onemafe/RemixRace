// Final colour grade in linear HDR, before tone mapping: saturation + brightness.
// Used for the "you hit a car" penalty (world drains of colour while the music is muffled).
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export function createGradePass() {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uSat: { value: 1 },
      uDim: { value: 1 },
      uGlitch: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform float uSat, uDim, uGlitch, uTime;
      varying vec2 vUv;
      float gh(float x) { return fract(sin(x * 91.7) * 43758.5453); }
      void main() {
        vec2 uv = vUv;
        vec4 c;
        if (uGlitch > 0.001) {
          // hit glitch: torn horizontal bands + RGB split, decaying over ~0.4 s
          float band = floor(uv.y * 34.0 + floor(uTime * 24.0) * 7.0);
          float tear = step(0.7, gh(band)) * (gh(band + 3.0) - 0.5) * 0.09 * uGlitch;
          uv.x += tear;
          float split = 0.012 * uGlitch;
          c = texture2D(tDiffuse, uv);
          c.r = texture2D(tDiffuse, uv + vec2(split, 0.0)).r;
          c.b = texture2D(tDiffuse, uv - vec2(split, 0.0)).b;
          c.rgb *= 1.0 - 0.25 * uGlitch * step(0.5, fract(uv.y * 180.0)); // scanlines
        } else {
          c = texture2D(tDiffuse, uv);
        }
        float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        gl_FragColor = vec4(mix(vec3(l), c.rgb, uSat) * uDim, c.a);
      }`,
  });
}
