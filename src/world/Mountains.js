// Mountains for the mountain road and the serpentine:
//   - near peaks: instanced low-poly mountains placed by road distance (they come towards us)
//   - two distant ridges ringing the horizon (ride with the camera), tinted with the sky so they sit
//     in the haze in layers; they fade in/out with the biome
import * as THREE from 'three';
import { patchBend } from '../render/bend.js';
import { ROAD_HALF, PropRow, hash } from './road.js';

// Far peaks dissolve into the sky itself, not into its colour. The haze (render/bend.js) blends a far
// peak towards the sky's gradient, but behind it there are the stars, the moon, the cloud deck, the
// distant ridges: a peak hazed out to "sky colour" still painted over all of them, a flat sky-coloured
// cut-out of its shape (holes in the moon and the clouds). In its last stretch of haze the peak now
// fades out instead (alpha), and it is drawn in the transparent pass after everything in the sky
// (PEAK_ORDER: after the sky's negative orders, World.js, Clouds.js, and before every ordinary
// transparent thing, so a lamp's halo in front of a peak isn't painted over): so every peak covers the moon,
// whatever their distances (the moon is only 780 m out, peaks stand up to ~1 km away and used to drop
// behind it by depth), and a hazed-out one lets the sky show through. Also for the lone peaks of the
// gas station and the ropeway.
export const PEAK_ORDER = -0.5; // (on the mesh)
const FOG_MIX = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, mix( skyc, fogColor, uMistMix ), fogFactor );';
export function fadeIntoSky(material) {
  const base = material.customProgramCacheKey.call(material);
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    prev?.call(material, sh, r);
    if (!sh.fragmentShader.includes(FOG_MIX)) console.warn('fadeIntoSky: fog mix not found');
    sh.fragmentShader = sh.fragmentShader.replace(FOG_MIX, `${FOG_MIX}
    gl_FragColor.a *= 1.0 - smoothstep( 0.72, 0.98, fogFactor );`);
  };
  material.customProgramCacheKey = () => `${base}|skyFade`;
  material.transparent = true; // (depth is still written: a near peak hides what is behind it)
  return material;
}

export function mountainGeometry(seed) {
  const g = new THREE.ConeGeometry(0.5, 1, 9, 4, true).translate(0, 0.5, 0).toNonIndexed();
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y < 0.001) continue;
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const k = Math.round(a * 10 + y * 37) + seed * 101;
    const j = 0.22 * (1 - y);
    p.setX(i, p.getX(i) * (1 + (hash(k, 3) - 0.5) * 0.6) + (hash(k, 4) - 0.5) * j);
    p.setZ(i, p.getZ(i) * (1 + (hash(k, 5) - 0.5) * 0.6) + (hash(k, 6) - 0.5) * j);
    p.setY(i, y * (1 + (hash(k, 7) - 0.5) * 0.25 * (1 - y)));
  }
  g.computeVertexNormals();
  // darker towards the foot (vertex colours)
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const v = 0.45 + 0.55 * Math.min(1, p.getY(i) * 1.4);
    col.set([v, v, v * 1.05], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function ridgeGeometry(radius, hMin, hMax, seed) {
  const N = 160;
  const pos = [];
  const idx = [];
  for (let i = 0; i <= N; i++) {
    const az = -Math.PI * 0.62 + (i / N) * Math.PI * 1.24;
    let h = 0;
    let a = 1;
    let f = 1;
    for (let o = 0; o < 4; o++) {
      h += a * (0.5 + 0.5 * Math.sin(az * 6 * f + seed * 3.1 + o * 1.7) * Math.cos(az * 2.3 * f + seed));
      a *= 0.5;
      f *= 2.1;
    }
    const top = hMin + (hMax - hMin) * Math.min(1, h / 1.6);
    const x = Math.sin(az) * radius;
    const z = -Math.cos(az) * radius;
    pos.push(x, -80, z, x, top, z);
    if (i < N) {
      const b = i * 2;
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export class Mountains {
  constructor(world) {
    const { biomes, scene } = world;
    this.biomes = biomes;
    // Peaks are huge (up to ~500 m wide), so they get their own longer haze: they stay visible about
    // twice as far as the roadside (less in the cliff mist), and the world-bend stops growing past the
    // road's draw distance so far peaks don't swing wildly in the curves.
    const mat = new THREE.MeshStandardMaterial({ color: 0x3a4466, roughness: 0.95, flatShading: true, vertexColors: true });
    mat.onBeforeCompile = (sh) => {
      patchBend(sh);
      sh.vertexShader = sh.vertexShader.replace('float bz = max(0.0, -mvPosition.z);', 'float bz = min(max(0.0, -mvPosition.z), 440.0);');
      sh.fragmentShader = sh.fragmentShader.replace(
        'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );',
        'float fk = mix(2.0, 1.0, clamp(uMistMix * 1.25, 0.0, 1.0));\n    float fogFactor = smoothstep( fogNear * fk, fogFar * fk, vFogDepth );',
      );
    };
    mat.customProgramCacheKey = () => 'mountains';
    fadeIntoSky(mat);
    const geos = [0, 1, 2].map(mountainGeometry);
    // near peaks: two rows each side; the right side of the serpentine is the drop, peaks stand far
    // across the valley there
    this.rows = geos.map(
      (geo, gk) =>
        new PropRow({
          parts: [geo],
          materials: [mat],
          max: 64,
          spacing: 95,
          // a peak is placed by its centre: keep it until its flank has passed us, and bring it in
          // beyond its own haze distance, so peaks never pop in or vanish beside the road
          ahead: 920,
          behind: 380,
          variants: 4,
          place: (i, v, o) => {
            const s = i * 95 + gk * 31;
            const b = biomes.at(s);
            if (!b.mountains) return false;
            if (hash(i, 200 + gk * 7 + v) < 0.3) return false;
            const side = v % 2 === 0 ? -1 : 1;
            const far = v >= 2;
            const valley = side > 0 && b.right.kind === 'valley';
            // clear of the ropeway's ropes and its stations (world/Ropeway.js brings its own peak)
            if (Math.abs(s + 20 - (world.ropeway?.s ?? -1e9)) < 170) return false;
            const h = (far ? 110 : 55) + hash(i, 210 + gk + v) * (far ? 120 : 60);
            const w = h * (1.3 + hash(i, 220 + gk + v) * 0.8);
            // (the near peaks on the right keep clear of the gas station's exit and its pines)
            const inner = valley ? 160 : far ? 120 : ROAD_HALF + 28 + (side > 0 && s < 260 ? 50 : 0);
            o.position.set(side * (inner + w * 0.45 + hash(i, 230 + v) * 40), valley ? -70 : -6, 0);
            o.scale.set(w, h + (valley ? 70 : 6), w * (0.7 + hash(i, 240 + v) * 0.5));
            o.rotation.y = hash(i, 250 + v) * 6.28;
            o.userData.dz = gk * 31 + hash(i, 260 + v) * 40;
            return true;
          },
        }),
    );
    for (const r of this.rows) for (const m of r.meshes) {
      m.renderOrder = PEAK_ORDER;
      scene.add(m);
    }

    // distant ridges
    this.ridgeMats = [0, 1].map(
      () => new THREE.MeshBasicMaterial({ color: 0x223, fog: false, transparent: true, depthWrite: false }),
    );
    this.ridges = [
      new THREE.Mesh(ridgeGeometry(720, 40, 170, 1), this.ridgeMats[0]),
      new THREE.Mesh(ridgeGeometry(650, 10, 95, 2), this.ridgeMats[1]),
    ];
    this.ridges.forEach((r, k) => {
      r.renderOrder = -1 + k * 0.1;
      r.frustumCulled = false;
      world.skyRig.add(r);
    });
    this.amount = 1;
    this._lastD = 0;
  }

  update(D, dummy, sky) {
    for (const r of this.rows) r.update(D, dummy);
    const target = this.biomes.at(D + 250).mountains ? 1 : 0;
    const dD = Math.abs(D - this._lastD);
    this.amount += (target - this.amount) * (dD > 200 ? 1 : 1 - Math.exp(-dD / 250));
    this._lastD = D;
    // far ridge = haze colour, near ridge a little darker: aerial perspective in two layers
    const haze = sky.mid.clone().lerp(sky.hor, 0.35);
    this.ridgeMats[0].color.copy(haze).multiplyScalar(0.72);
    this.ridgeMats[1].color.copy(haze).multiplyScalar(0.45);
    for (const m of this.ridgeMats) m.opacity = this.amount;
    for (const r of this.ridges) r.visible = this.amount > 0.01;
  }
}
