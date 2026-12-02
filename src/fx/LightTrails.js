// Long-exposure tail-light trails behind the player car. They grow while you ride the bass line
// (BassRoll.streak) and fade when you leave it. The trail follows the car's real path: we keep a short
// history of (distance, x) and draw two ribbons through it.
import * as THREE from 'three';
import { bendMaterial } from '../render/bend.js';
import { ch } from '../theme.js';

const N = 48; // segments per ribbon
const MAX_LEN = 70; // metres at full streak
const HALF_W = 0.09;
const TAIL_X = [-0.62, 0.62];
const TAIL_Y = 0.72;
const TAIL_Z = 2.25;

export class LightTrails {
  constructor(scene) {
    this.hist = []; // { D, x } newest first
    this.ribbons = TAIL_X.map(() => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * 2 * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array((N + 1) * 2 * 3), 3));
      const idx = [];
      for (let i = 0; i < N; i++) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      g.setIndex(idx);
      const m = new THREE.Mesh(
        g,
        bendMaterial(
          new THREE.MeshBasicMaterial({
            vertexColors: true,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
          }),
        ),
      );
      m.frustumCulled = false;
      scene.add(m);
      return m;
    });
    this.color = ch.accent; // live theme channel (read only)
  }

  _xAt(d) {
    // car x when it was at road distance d (linear between history samples)
    const h = this.hist;
    for (let i = 0; i < h.length - 1; i++) {
      if (h[i + 1].D <= d) {
        const f = (d - h[i + 1].D) / Math.max(1e-6, h[i].D - h[i + 1].D);
        return h[i + 1].x + (h[i].x - h[i + 1].x) * f;
      }
    }
    return h.length ? h[h.length - 1].x : 0;
  }

  update(D, x, carYaw, strength) {
    const h = this.hist;
    if (!h.length || D - h[0].D > 0.25 || D < h[0].D) {
      if (h.length && D < h[0].D) h.length = 0; // seek backwards
      h.unshift({ D, x });
      while (h.length > 400) h.pop();
    } else {
      h[0].x = x;
    }

    const len = MAX_LEN * strength;
    for (let r = 0; r < this.ribbons.length; r++) {
      const g = this.ribbons[r].geometry;
      const pos = g.attributes.position.array;
      const col = g.attributes.color.array;
      for (let i = 0; i <= N; i++) {
        const f = i / N;
        const back = TAIL_Z + f * len; // metres behind the car's centre
        const px = this._xAt(D - back + TAIL_Z) + TAIL_X[r] * Math.cos(carYaw);
        const fade = (1 - f) ** 1.6 * strength * 3.2;
        const y = TAIL_Y - f * 0.25;
        pos.set([px, y + HALF_W, back, px, y - HALF_W, back], i * 6);
        const c = this.color;
        col.set([c.r * fade, c.g * fade, c.b * fade, c.r * fade, c.g * fade, c.b * fade], i * 6);
      }
      g.attributes.position.needsUpdate = true;
      g.attributes.color.needsUpdate = true;
      this.ribbons[r].visible = strength > 0.01;
    }
  }
}
