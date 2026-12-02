// The break's bridge as a light harp. Cable-stayed pylons stand along the bridge; their stay cables
// light up one fan level per bar (shortest first) until the whole bridge glows, and every guitar note
// runs up the cables as a pulse of light (pitch picks the fan level).
import * as THREE from 'three';
import { BEND_GLSL, bendUniforms, bendMaterial } from '../render/bend.js';
import { fogUniforms } from '../render/fog.js';
import { ROAD_HALF } from './road.js';
import { col } from '../look.js';

const PX = ROAD_HALF + 5.5; // pylon x
const TOP = 52;
const FAN = 10; // cables per fan
const SPAN = 9.5; // deck spacing of the anchors
const PYLON_EVERY = 230;

export class BridgeHarp {
  constructor(scene, map, biomes) {
    this.map = map;
    const b = biomes.byId('bridge');
    this.range = [b.s0, b.s1];
    this.breakBeats = [b.beat, b.beat + 64];
    this.pylons = [];
    for (let s = b.s0 + 90; s < b.s1 - 60; s += PYLON_EVERY) this.pylons.push(s);

    // ---- cables: thin ribbons with (u along cable, fan level) attributes
    const pos = [];
    const aU = [];
    const aFan = [];
    const idx = [];
    const W = 0.09;
    const SEG = 10;
    let v0 = 0;
    for (const s of this.pylons) {
      for (const side of [-1, 1]) {
        for (const dir of [-1, 1]) {
          for (let k = 0; k < FAN; k++) {
            const top = [side * PX, TOP - 1 - k * 0.55, -s];
            const deck = [side * (ROAD_HALF + 3.2), 1.0, -(s + dir * (k + 1) * SPAN)];
            for (let j = 0; j <= SEG; j++) {
              const u = j / SEG;
              const x = deck[0] + (top[0] - deck[0]) * u;
              const y = deck[1] + (top[1] - deck[1]) * u;
              const z = deck[2] + (top[2] - deck[2]) * u;
              pos.push(x - W, y, z, x + W, y, z);
              aU.push(u, u);
              aFan.push(k / (FAN - 1), k / (FAN - 1));
              if (j < SEG) {
                const a = v0 + j * 2;
                idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
              }
            }
            v0 += (SEG + 1) * 2;
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aU', new THREE.Float32BufferAttribute(aU, 1));
    g.setAttribute('aFan', new THREE.Float32BufferAttribute(aFan, 1));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        ...bendUniforms,
        ...fogUniforms,
        uLit: { value: 0 },
        uLitFlash: { value: 0 },
        uNoteAge: { value: 99 },
        uNoteFan: { value: 0 },
        uColor: { value: new THREE.Color(col(0x7dffd8)) },
        uPulseColor: { value: new THREE.Color(0xffffff) },
      },
      vertexShader: /* glsl */ `
        ${BEND_GLSL}
        attribute float aU, aFan;
        varying float vU, vFan, vDepth;
        void main() {
          vU = aU; vFan = aFan;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vDepth = bendMv(mv);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor, uPulseColor, uFog;
        uniform float uLit, uLitFlash, uNoteAge, uNoteFan, uFogNear, uFogFar;
        varying float vU, vFan, vDepth;
        void main() {
          float lit = step(vFan, uLit - 0.001);
          float newest = lit * step(uLit - 1.0 / 9.0 - 0.001, vFan);           // the level lit this bar
          float b = 0.05 + lit * (0.8 + 0.6 * vU) + newest * uLitFlash * 4.0;
          // guitar note: a pulse racing up the cables of the note's fan level
          float p = uNoteAge * 1.7;
          float pulse = exp(-pow((vU - p) / 0.07, 2.0)) * step(abs(vFan - uNoteFan), 0.12) * exp(-uNoteAge * 1.5);
          vec3 c = uColor * b + uPulseColor * pulse * 5.0;
          float f = smoothstep(uFogNear, uFogFar, vDepth);
          gl_FragColor = vec4(mix(c, uFog, f), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.cables = new THREE.Mesh(g, this.mat);
    this.cables.frustumCulled = false;

    // ---- pylons: two legs + top cross beam, red aviation lights
    const concrete = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x8a8c9c, roughness: 0.7 }));
    const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.4, 0.5) });
    this.group = new THREE.Group();
    // legs reach far below the deck: the bridge climbs up to elev.H above the water
    const LEG_LOW = 40;
    for (const s of this.pylons) {
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(1.8, TOP + 6 + LEG_LOW, 2.6), concrete);
        leg.position.set(side * PX, (TOP + 6 + LEG_LOW) / 2 - 4 - LEG_LOW, -s);
        leg.castShadow = true;
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), bendMaterial(red));
        lamp.position.set(side * PX, TOP + 2.6, -s);
        this.group.add(leg, lamp);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(PX * 2, 2.2, 2.4), concrete);
      beam.position.set(0, TOP - 9, -s);
      this.group.add(beam);
    }
    // ---- deck: a concrete girder under the road (the road itself is the shared road strip), on pairs
    // of piers that go down into the water. Many segments along z so it follows the hump.
    const deckMat = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x4a4c5c, roughness: 0.85 }));
    const d0 = b.s0 - 5;
    const d1 = b.s1 + 5;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(26, 2.2, d1 - d0, 1, 1, Math.ceil((d1 - d0) / 6)), deckMat);
    deck.position.set(0, -1.12, -(d0 + d1) / 2);
    deck.receiveShadow = true;
    this.group.add(deck);
    const PIER_H = 48;
    const colGeo = new THREE.BoxGeometry(2.6, PIER_H, 2.6, 1, 8, 1).translate(0, -2.2 - PIER_H / 2, 0);
    const capGeo = new THREE.BoxGeometry(22, 1.6, 3.2).translate(0, -3.0, 0);
    for (let s = b.s0 + 45; s < b.s1 - 30; s += 64) {
      for (const x of [-8, 8]) {
        const col = new THREE.Mesh(colGeo, deckMat);
        col.position.set(x, 0, -s);
        this.group.add(col);
      }
      const cap = new THREE.Mesh(capGeo, deckMat);
      cap.position.z = -s;
      this.group.add(cap);
    }
    this.group.add(this.cables);
    this.group.traverse((o) => (o.frustumCulled = false));
    scene.add(this.group);

    this.notes = map.data.guitar.filter((e) => e.b >= this.breakBeats[0] && e.b < this.breakBeats[1]);
  }

  update(t, D, beat) {
    const vis = D > this.range[0] - 500 && D < this.range[1] + 60;
    this.group.visible = vis;
    if (!vis) return;
    this.group.position.z = D;
    const u = this.mat.uniforms;
    // one more fan level per bar through the break (16 bars -> 10 levels, full a little early)
    const bar = Math.floor((beat - this.breakBeats[0]) / 4);
    u.uLit.value = Math.min(1, Math.max(0, (bar + 1) / 13));
    u.uLitFlash.value = beat >= this.breakBeats[0] ? Math.exp(-((beat - this.breakBeats[0]) % 4) * 1.8) : 0;
    let last = null;
    for (const n of this.notes) {
      if (n.b > beat) break;
      last = n;
    }
    if (last) {
      u.uNoteAge.value = t - this.map.timeAtBeat(last.b);
      u.uNoteFan.value = Math.min(1, Math.max(0, (last.m - 55) / 24));
    } else u.uNoteAge.value = 99;
  }
}
