// Rain for the break ("На лобовом стекле").
//   RainStreaks : falling streaks in the world around the camera (they also rush past with our speed)
//   wiperAngle  : angle of the modelled wipers on the car (slow in the drizzle, on every beat in the break)
// Both are pure functions of song position, so they are seek-safe.
import * as THREE from 'three';

const RAIN_IN = [192, 200]; // beats: rain builds over the first 2 bars of the break
const RAIN_OUT = [255.5, 256.3]; // cut on the first kick of drop 2

// short edit: song beat -> edit beat (set from main), so the dawn dry-up ramp doesn't jump at a cut
let S = (b) => b;
export function setRainEdit(fn) {
  S = fn;
}

const LIGHT = 0.22; // drizzle through the whole night, dries up as the sun rises
export function rainLevel(beat) {
  const k = THREE.MathUtils.smoothstep(beat, RAIN_IN[0], RAIN_IN[1]);
  const heavy = k * (1 - THREE.MathUtils.smoothstep(beat, RAIN_OUT[0], RAIN_OUT[1]));
  const light = LIGHT * (1 - THREE.MathUtils.smoothstep(S(beat), S(380), S(430)));
  return Math.max(heavy, light);
}

// Wiper angle (radians) on the car model. Drizzle: one sweep every 2 bars; the break: every beat
// (up on one beat, back on the next). Both cycles are 0 on bar lines, so switching never jumps.
export function wiperAngle(beat, rear) {
  if (rainLevel(beat) < 0.04) return 0;
  const heavy = beat >= RAIN_IN[0] + 2 && beat < RAIN_OUT[1] + 2;
  const P = heavy ? 2 : 8;
  const f = ((beat % P) + P) % P;
  let u = f < 1 ? f : f < 2 ? 2 - f : 0;
  u = u * u * (3 - 2 * u);
  return u * (rear ? 2.5 : 1.6);
}

export class RainStreaks {
  constructor(scene, count = 1800) {
    const pos = new Float32Array(count * 2 * 3);
    const seed = new Float32Array(count * 2 * 3);
    const end = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const s = [Math.random(), Math.random(), Math.random()];
      for (let e = 0; e < 2; e++) {
        seed.set(s, (i * 2 + e) * 3);
        end[i * 2 + e] = e;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uCam: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uD: { value: 0 },
        uSpeed: { value: 0 },
        uRain: { value: 0 },
        uColor: { value: new THREE.Color(0.55, 0.65, 0.9) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed; attribute float aEnd;
        uniform vec3 uCam; uniform float uTime, uD, uSpeed, uRain;
        varying float vA;
        void main() {
          vec3 p;
          p.x = uCam.x + (aSeed.x - 0.5) * 70.0;
          p.y = fract(aSeed.y - uTime * 0.85) * 26.0 - 1.0;
          p.z = uCam.z - 110.0 + fract(aSeed.z + uD / 120.0) * 120.0;
          // streak: from the drop up and forward along its relative motion (fall + our speed)
          p += aEnd * vec3(0.0, 0.9, -uSpeed * 0.022);
          vA = uRain * (0.2 + 0.8 * aSeed.x * aSeed.y) * (1.0 - aEnd * 0.6) * step(aSeed.z, uRain * 1.2);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vA;
        void main() { gl_FragColor = vec4(uColor * vA * 0.55, 1.0); }`,
    });
    this.lines = new THREE.LineSegments(g, this.mat);
    this.lines.frustumCulled = false;
    scene.add(this.lines);
  }

  update(t, D, speed, camera, level) {
    const u = this.mat.uniforms;
    u.uCam.value.copy(camera.position);
    u.uTime.value = t;
    u.uD.value = D;
    u.uSpeed.value = speed;
    u.uRain.value = level;
    this.lines.visible = level > 0.001;
  }
}
