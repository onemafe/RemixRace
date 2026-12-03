// Power lines as guitar strings. Every pluck in the "other" stem (guitar/keys) makes one wire ring:
// it vibrates between its poles and lights up. Low notes -> lower wires, high notes -> upper wires,
// consecutive notes ping-pong between the left and right side of the road.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BEND_GLSL, bendUniforms } from '../render/bend.js';
import { fogUniforms } from '../render/fog.js';
import { PALETTE } from './palette.js';
import { ch } from '../theme.js';
import { ROAD_HALF, AHEAD, BEHIND, STRIP_LEN, PropRow } from './road.js';
import { loadParts, partOf } from './Factories.js';

export const SPAN = 45; // metres between poles
export const PHASE = 22; // poles at s = PHASE + k * SPAN (keeps them clear of the start parking stall)
export const SIDES = [
  { x: -(ROAD_HALF + 3.3), key: 'L' }, // left: stays on land / the bridge deck
  { x: ROAD_HALF + 12.5, key: 'R' }, // right, beyond the first palm row and clear of the lots' driving path
];
// wire slots on a pole: [dx, y]; index = pitch level 0 (low) .. 3 (high)
export const SLOTS = [
  [-0.9, 8.9],
  [0.9, 8.9],
  [-0.9, 10.1],
  [0.9, 10.1],
];
const RING = 2.2; // decay per beat

const wireVert = /* glsl */ `
  ${BEND_GLSL}
  uniform float uD, uAmp, uTime, uSpan, uPhase, uSeed;
  varying float vDepth;
  varying float vS;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float s = uD - wp.z;
    vS = s;
    float p = fract((s - uPhase) / uSpan);
    wp.y -= 4.0 * p * (1.0 - p) * 0.9;                        // catenary-ish sag
    float wob = sin(3.14159 * p) * sin(uTime * 37.0 + uSeed)   // fundamental, ~6 Hz
              + 0.35 * sin(6.28318 * p) * sin(uTime * 61.0 + uSeed * 2.0);
    wp.y += uAmp * wob;
    vec4 mv = viewMatrix * wp;
    vDepth = bendMv(mv);
    gl_Position = projectionMatrix * mv;
  }`;

const wireFrag = /* glsl */ `
  uniform vec3 uColor, uFog;
  uniform float uGlow, uFogNear, uFogFar;
  uniform vec2 uGaps[6]; // road-distance ranges without power lines on this side
  varying float vDepth;
  varying float vS;
  void main() {
    for (int i = 0; i < 6; i++) if (vS > uGaps[i].x && vS < uGaps[i].y) discard;
    // a wire right by the camera (the serpentine swings them overhead) would bloom into a wide band:
    // its glow fades in over the first metres
    vec3 c = vec3(0.015, 0.012, 0.03) + uColor * uGlow * smoothstep(4.0, 30.0, vDepth);
    float f = smoothstep(uFogNear, uFogFar, vDepth);
    gl_FragColor = vec4(mix(c, uFog, f), 1.0);
  }`;

export class PowerLines {
  constructor(scene, mats, map, biomes) {
    this.map = map;
    this.biomes = biomes;
    this.wires = [];
    // the right line ends on the last pole by our stall in the end lot: beyond it the Ferris wheel
    // stands straight ahead (EndLot / Pier.js), and the poles and wires would cross the final shot
    const rEnd = PHASE + Math.floor((map.endDistance + 5 - PHASE) / SPAN) * SPAN;
    // gaps per side: merged biome ranges where this side has no lines
    const gaps = SIDES.map((side) => {
      const out = [];
      for (const b of biomes.list) {
        if (b.lines[side.key]) continue;
        const last = out[out.length - 1];
        if (last && Math.abs(last.y - b.s0) < 1) last.y = b.s1;
        else out.push(new THREE.Vector2(b.s0, b.s1));
      }
      if (side.key === 'R') {
        out.push(new THREE.Vector2(-1e9, 110), new THREE.Vector2(rEnd, 1e12));
      }
      while (out.length < 6) out.push(new THREE.Vector2(1e12, 1e12));
      return out.slice(0, 6);
    });
    const zc = -(AHEAD - BEHIND) / 2;
    const geo = new THREE.BoxGeometry(0.07, 0.07, STRIP_LEN, 1, 1, 400);

    SIDES.forEach((side, si) => {
      SLOTS.forEach(([dx, y], li) => {
        const mat = new THREE.ShaderMaterial({
          uniforms: {
            ...bendUniforms,
            uD: { value: 0 },
            uAmp: { value: 0 },
            uTime: { value: 0 },
            uSpan: { value: SPAN },
            uPhase: { value: PHASE },
            uSeed: { value: si * 4 + li },
            uColor: { value: li < 2 ? ch.accentSoft : new THREE.Color(PALETTE.white) }, // the low pair: theme channel
            ...fogUniforms,
            uGlow: { value: 0 },
            uGaps: { value: gaps[si] },
          },
          vertexShader: wireVert,
          fragmentShader: wireFrag,
        });
        const m = new THREE.Mesh(geo, mat);
        m.position.set(side.x + dx, y, zc);
        m.frustumCulled = false;
        scene.add(m);
        this.wires.push({ mesh: m, mat, events: [] });
      });
    });

    // poles with two cross-arms
    const pole = new THREE.CylinderGeometry(0.14, 0.2, 10.6, 6).translate(0, 5.3, 0);
    const arms = new THREE.BoxGeometry(2.6, 0.14, 0.14);
    const arm2 = arms.clone().translate(0, 10.1, 0);
    arms.translate(0, 8.9, 0);
    const armGeo = mergeGeometries([arms, arm2]);
    this.poles = new PropRow({
      parts: [pole, armGeo, new THREE.BufferGeometry()],
      materials: [mats.pole, mats.pole, mats.pole],
      max: 2 * 14,
      spacing: SPAN,
      variants: 2,
      place: (i, v, o) => {
        const ps = i * SPAN + PHASE;
        if (!biomes.at(ps).lines[SIDES[v].key]) return false;
        if (v === 1 && (ps < 110 || ps > rEnd + 1)) return false;
        o.position.x = SIDES[v].x;
        o.userData.dz = PHASE;
        return true;
      },
    });
    for (const m of this.poles.meshes) scene.add(m);
    // the Blender pole (firstpart.glb): wood (pole + cross-arms), steel (braces, pegs, pins), ceramic
    // insulators
    loadParts('firstpart.glb').then((parts) => {
      ['Wood', 'Metal', 'Ceramic'].forEach((m, k) => {
        const p = partOf(parts, `Pole_${m}`);
        if (!p) return;
        this.poles.meshes[k].geometry = p.geometry;
        this.poles.meshes[k].material = p.material;
      });
    });

    // route every pluck to a wire: pitch -> level, alternate sides
    map.data.guitar.forEach((e, k) => {
      const level = Math.min(3, Math.max(0, Math.floor((e.m - 52) / 7)));
      // ping-pong between sides, but only onto a side that has lines where we are at that moment
      const lines = biomes.at(map.distanceAt(map.timeAtBeat(e.b))).lines;
      let side = k % 2;
      if (!lines[SIDES[side].key]) side = 1 - side;
      this.wires[side * 4 + level].events.push(e);
    });
  }

  _env(events, beat) {
    let lo = 0;
    let hi = events.length - 1;
    if (hi < 0 || beat < events[0].b) return 0;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (events[mid].b <= beat) lo = mid;
      else hi = mid - 1;
    }
    const e = events[lo];
    return Math.min(1, 0.35 + e.v * 1.6) * Math.exp(-(beat - e.b) * RING);
  }

  update(D, t, beat, dummy) {
    this.poles.update(D, dummy);
    for (const w of this.wires) {
      const env = this._env(w.events, beat);
      const u = w.mat.uniforms;
      u.uD.value = D;
      u.uTime.value = t;
      u.uAmp.value = env * 0.55;
      u.uGlow.value = env * 6;
    }
  }
}
