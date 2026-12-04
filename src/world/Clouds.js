// Cloud layer: a flat cloud deck at CLOUD_H metres, drawn on a dome around the camera. The same noise
// field is sampled by every lit material (render/bend.js) and the ground shader, so the clouds drop soft
// shadows that slide over the land, road and sea at dawn (and dim the moon path on the water at night).
//
// The deck lives in "logical" world coordinates (scene z - D), so as we drive the clouds pass overhead
// like real ones: fast above us, nearly still at the horizon. Wind drift is a function of song time.
//
// Looks per time of day:
//   night  : dark undersides lit from below by the city glow, silver edges round the moon
//   break  : heavy overcast; lightning lights the deck from inside
//   dawn   : pink undersides, golden edges round the rising sun
// Searchlight beams leave bright spots where they hit the deck.
import * as THREE from 'three';
import { rainLevel } from '../fx/Rain.js';
import { CLOUD_H, CLOUD_GLSL, cloudUniforms } from '../render/cloudField.js';
import { ch } from '../theme.js';
import { SOFT_STEPS_GLSL } from '../render/toon.js';

// cover by beat: scattered at night, overcast for the rain break, clearing for the fireworks and dawn
const COVER = [
  [0, 0.42],
  [120, 0.46],
  [176, 0.5],
  [256, 0.36],
  [384, 0.4],
  [470, 0.32],
];

// painted look (render/look.js cloudPaint / cloudEdge): 0 = soft photographic deck, 1 = flat painted
// shapes in 2-3 tones with a moonlit edge
export const skyLook = {
  uPaint: { value: 0.85 },
  uEdgeGlow: { value: 1.0 },
};

export class Clouds {
  constructor(scene) {
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        ...cloudUniforms,
        ...skyLook,
        uCam: { value: new THREE.Vector3() },
        uKeyDir: { value: new THREE.Vector3(0, 1, 0) },
        uKeyCol: { value: new THREE.Color() },
        uKeyAmt: { value: 0 },
        uDark: { value: new THREE.Color() },
        uUnder: { value: new THREE.Color() },
        uFlash: { value: 0 },
        uFade: { value: 1 },
        uBeam: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
        uBeamCol: { value: ch.beam }, // live theme channel
        uBeamI: { value: 0 },
        // a picture projected onto the deck (CoastLife: the lighthouse's signal, like a bat-signal):
        // centre (scene x, z) on the deck, far direction from us, radii across / along, strength,
        // colour, two pictures and the mix between them
        uProjC: { value: new THREE.Vector2() },
        uProjF: { value: new THREE.Vector2(0, -1) },
        uProjR: { value: new THREE.Vector2(100, 100) },
        uProjI: { value: 0 },
        uProjCol: { value: new THREE.Color() },
        uProjMix: { value: 0 },
        uProjTex0: { value: null },
        uProjTex1: { value: null },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        ${CLOUD_GLSL}
        uniform vec3 uCam, uKeyDir, uKeyCol, uDark, uUnder, uBeamCol;
        uniform float uKeyAmt, uFlash, uFade, uBeamI, uPaint, uEdgeGlow;
        ${SOFT_STEPS_GLSL}
        uniform vec4 uBeam[6];
        uniform vec2 uProjC, uProjF, uProjR;
        uniform float uProjI, uProjMix;
        uniform vec3 uProjCol;
        uniform sampler2D uProjTex0, uProjTex1;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          if (d.y < 0.008) discard;
          float t = (${CLOUD_H.toFixed(1)} - uCam.y) / max(d.y, 0.03);
          vec2 q = cl_plane(vec2(uCam.x + d.x * t, uCam.z + d.z * t - uCloudD));
          // 3 octaves (was 5): the finest two (~30-60 m wisps up at the deck) only frayed the outlines,
          // at the cost of a lot of per-pixel noise over half the screen
          float n = cl_field(q, 3);
          // towards the horizon the deck is too far to resolve: settle to an even, thinner band
          float far = smoothstep(0.22, 0.03, d.y);
          n = mix(n, 0.48 + uCloudCover * 0.18, far * 0.75);
          float dens = cl_density(n);
          // the projected picture: a disc on the deck, and a thicker patch of cloud round it to catch it
          vec2 hit = vec2(uCam.x + d.x * t, uCam.z + d.z * t) - uProjC;
          vec2 pl = vec2(dot(hit, vec2(-uProjF.y, uProjF.x)) / uProjR.x, dot(hit, uProjF) / uProjR.y);
          float pr = length(pl);
          float catchK = 0.0;
          vec3 proj = vec3(0.0);
          if (uProjI > 0.001 && pr < 1.6) {
            catchK = smoothstep(1.45, 0.85, pr + (n - 0.5) * 0.5) * min(uProjI, 1.0);
            dens = max(dens, catchK * 0.92);
            float disc = smoothstep(1.0, 0.94, pr);
            vec2 puv = vec2(0.5 + pl.x * 0.5, 0.5 - pl.y * 0.5); // seen from below: the near edge is the top
            vec3 img = mix(texture2D(uProjTex0, puv).rgb, texture2D(uProjTex1, puv).rgb, uProjMix);
            // bright parts of the picture go whiter (like the cover: white on pink), the rest takes the beam colour
            vec3 lc = mix(uProjCol, vec3(1.0, 0.9, 0.95) * max(uProjCol.r, 0.6), 0.45 * img.r);
            proj = lc * uProjI * disc * (0.3 + 0.9 * img) * (0.85 + 0.3 * n);
            // a soft glow spilling round the rim
            proj += uProjCol * uProjI * 0.25 * smoothstep(1.35, 0.95, pr) * (1.0 - disc);
          }
          // painted: flat shapes with a crisp (anti-aliased) outline instead of a soft fade; the far
          // band at the horizon stays soft (it would only shimmer)
          float th = 0.74 - uCloudCover * 0.42;
          float fw = max(fwidth(n) * 1.5, 0.006);
          float edgeN = th + 0.05;
          float densP = smoothstep(edgeN - fw, edgeN + fw, n);
          float paint = uPaint * (1.0 - far);
          dens = mix(dens, densP, paint);
          // light from the moon / sun: brighter where the field thins out towards it
          vec2 L = normalize(uKeyDir.xz + vec2(1e-4));
          float nL = cl_field(q + L * 0.05, 2); // (2: the light / shade zones only need the big shapes)
          float shade = clamp(0.5 + (n - nL) * 6.0, 0.0, 1.0);
          shade = mix(shade, softSteps(shade, 2.0, 0.12), paint); // 2-3 tones
          vec3 col = uDark + uKeyCol * uKeyAmt * shade * (0.35 + 0.65 * (1.0 - dens));
          // thick middles one tone deeper
          col *= mix(1.0, 0.8, smoothstep(th + 0.2 - fw, th + 0.2 + fw, n) * paint);
          // moonlit edge: a thin bright band just inside the outline, strongest towards the light
          float band = densP * (1.0 - smoothstep(edgeN + 0.04 - fw, edgeN + 0.04 + fw, n));
          col += (uKeyCol * uKeyAmt * 2.2 + uUnder * 0.6) * band * (0.25 + shade) * paint * uEdgeGlow;
          // city glow (night) / sunrise (dawn) from below, strongest low over the horizon
          col += uUnder * (1.0 - smoothstep(0.0, 0.5, d.y)) * (0.7 + 0.3 * (1.0 - dens));
          // silver lining round the light
          float rim = max(dot(d, uKeyDir), 0.0);
          col += uKeyCol * uKeyAmt * (pow(rim, 40.0) * 3.0 + pow(rim, 8.0) * 0.35) * (1.0 - 0.6 * dens);
          // searchlight spots on the cloud base
          float sp = 0.0;
          for (int i = 0; i < 6; i++) {
            float a = 1.0 - dot(d, uBeam[i].xyz);
            sp += uBeam[i].w * (exp(-a / 0.0004) + 0.3 * exp(-a / 0.004));
          }
          col += uBeamCol * sp * uBeamI * (0.4 + 0.6 * dens);
          col = mix(col, col * 0.5, catchK * 0.6) + proj; // the patch is darker, so the picture pops
          // lightning inside the deck
          col += vec3(0.6, 0.66, 0.95) * uFlash * (0.4 + n) * 1.6;
          float alpha = dens * smoothstep(0.008, 0.1, d.y) * uFade;
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(880, 48, 24), this.mat);
    // after the stars, halo and moon (so the moon slips behind clouds), before the distant ridges
    this.mesh.renderOrder = -1.4;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this._v = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._c = new THREE.Color();
    this._moonCol = new THREE.Color(0xb8c8ff);
    this._sunCol = new THREE.Color(0xffc890);
  }

  // the lighthouse signal (CoastLife): { cx, cz, fx, fz, rx, rz, i, col, mix, tex0, tex1 }; i = 0 hides it
  setProjector(p) {
    const u = this.mat.uniforms;
    u.uProjI.value = p.i;
    if (p.i <= 0) return;
    u.uProjC.value.set(p.cx, p.cz);
    u.uProjF.value.set(p.fx, p.fz);
    u.uProjR.value.set(p.rx, p.rz);
    u.uProjCol.value.copy(p.col);
    u.uProjMix.value = p.mix;
    u.uProjTex0.value = p.tex0;
    u.uProjTex1.value = p.tex1;
  }

  // atmo: Atmosphere (sun/moon dirs, sunUp, mist); sky: sky uniforms; beams: searchlight meshes
  update(c, D, camera, atmo, sky, keyLight, beams, flash) {
    const u = this.mat.uniforms;
    const beat = c.beat;
    this.mesh.position.copy(camera.position);
    u.uCam.value.copy(camera.position);
    cloudUniforms.uCloudD.value = D;
    // slow wind from the sea (left, ahead) — song time, so seeking keeps the clouds in place
    cloudUniforms.uCloudWind.value.set(c.ts * 5.5, c.ts * 2.2); // edit time: no jump at a short-edit cut
    let cover = COVER[COVER.length - 1][1];
    for (let i = 0; i < COVER.length - 1; i++) {
      if (beat < COVER[i + 1][0]) {
        const f = THREE.MathUtils.smoothstep(c.S(beat), c.S(COVER[i][0]), c.S(COVER[i + 1][0]));
        cover = COVER[i][1] + (COVER[i + 1][1] - COVER[i][1]) * f;
        break;
      }
    }
    // the downpour in the break closes the sky
    cloudUniforms.uCloudCover.value = cover + 0.42 * THREE.MathUtils.smoothstep(rainLevel(beat), 0.35, 0.9);

    const day = atmo.sunUp ?? 0;
    // the key: the moon, then the sun, crossfaded (Atmosphere: sunKey) so the deck doesn't flare up at
    // once. Moon: cool and faint, gone as it sets; sun: warm, from nothing at the horizon, growing as it rises
    const sk = atmo.sunKey ?? 0;
    u.uKeyDir.value.copy(atmo.keyDir);
    u.uKeyCol.value.copy(this._moonCol).lerp(this._sunCol, sk);
    const moonAmt = 0.22 * THREE.MathUtils.clamp((atmo.moonDir.y + 0.04) / 0.1, 0, 1);
    const sunAmt = (0.25 + 1.6 * day) * THREE.MathUtils.smoothstep(atmo.sunDir.y, -0.04, 0.08);
    u.uKeyAmt.value = THREE.MathUtils.lerp(moonAmt, sunAmt, sk);
    const top = sky.top.value;
    const mid = sky.mid.value;
    const hor = sky.horizon.value;
    // undersides: a touch darker than the sky behind at night, pink-violet at dawn
    u.uDark.value.copy(mid).lerp(top, 0.45).multiplyScalar(0.85).lerp(this._c.copy(hor).multiplyScalar(0.55), 0.15 + 0.35 * day);
    u.uUnder.value.copy(hor).multiplyScalar((0.16 + 0.1 * sky.glow.value) * (1 + 1.2 * day));
    u.uFlash.value = flash;
    // inside the cliff mist the deck fades into the fog
    u.uFade.value = 1 - 0.75 * (atmo.mist ?? 0);

    // searchlights: direction from the camera to where each beam meets the deck
    beams.forEach((beam, k) => {
      const dir = this._v.set(0, 1, 0).applyEuler(beam.rotation);
      const out = u.uBeam.value[k];
      const tt = (CLOUD_H - beam.position.y) / Math.max(dir.y, 1e-3);
      if (dir.y < 0.2 || tt > 700) {
        out.w = 0;
        return;
      }
      // beam.position is in skyRig space (rig sits at the camera's x/z, y = 0)
      this._p.copy(beam.position).addScaledVector(dir, tt);
      this._p.y -= camera.position.y;
      this._p.normalize();
      out.set(this._p.x, this._p.y, this._p.z, 1);
    });
    u.uBeamI.value = c.beamLevel * (0.25 + c.pulse * 0.9) * 0.45; // soft: light in the air never blooms

    // sun shadows: only once the sun is up and actually lighting the ground
    cloudUniforms.uCloudShadow.value = 0.6 * THREE.MathUtils.smoothstep(day, 0.25, 0.8) * (keyLight.intensity > 0.3 ? 1 : keyLight.intensity / 0.3);
    const sd = atmo.sunDir;
    const k = (CLOUD_H / Math.max(sd.y, 0.08)) * 0.25; // shortened: a very low sun would push them km away
    cloudUniforms.uCloudSunOff.value.set(sd.x * k, sd.z * k);
  }
}
