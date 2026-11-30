// Lightning in the break, on the strongest guitar notes: a jagged bolt far away in the sky, the sky
// and the whole scene flash (double flicker), all from song time.
import * as THREE from 'three';
import { hash } from '../world/road.js';

const DUR = 0.45; // seconds

function boltGeometry(seed) {
  // main channel + a couple of branches, as thin quads (ribbons) facing the camera along -z
  const pos = [];
  const seg = (x0, y0, x1, y1, w) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * w;
    const ny = (dx / l) * w;
    pos.push(x0 - nx, y0 - ny, 0, x0 + nx, y0 + ny, 0, x1 + nx, y1 + ny, 0, x0 - nx, y0 - ny, 0, x1 + nx, y1 + ny, 0, x1 - nx, y1 - ny, 0);
  };
  const walk = (x, y, steps, w, k) => {
    for (let i = 0; i < steps; i++) {
      const nx = x + (hash(seed * 97 + k * 13 + i, 600) - 0.5) * 34;
      const ny = y - 10 - hash(seed * 97 + k * 13 + i, 601) * 12;
      seg(x, y, nx, ny, w);
      if (k === 0 && i % 4 === 2) walk(nx, ny, 4, w * 0.55, k + i + 1);
      x = nx;
      y = ny;
    }
  };
  walk(0, 0, 14, 1.6, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

export class Lightning {
  constructor(skyRig, map, range = [192, 256], maxStrikes = 7) {
    const notes = map.data.guitar.filter((e) => e.b >= range[0] + 2 && e.b < range[1] - 1).sort((a, b) => b.v - a.v);
    const picked = [];
    for (const n of notes) {
      if (picked.length >= maxStrikes) break;
      if (picked.every((p) => Math.abs(p.b - n.b) > 4)) picked.push(n);
    }
    this.strikes = picked
      .sort((a, b) => a.b - b.b)
      .map((n, k) => ({ t: map.timeAtBeat(n.b), az: (hash(k, 610) - 0.5) * 1.6, k }));
    this.mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3.2, 4), transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
    this.bolts = this.strikes.map((s) => {
      const m = new THREE.Mesh(boltGeometry(s.k + 1), this.mat);
      const R = 640;
      m.position.set(Math.sin(s.az) * R, 260, -Math.cos(s.az) * R);
      m.lookAt(0, 260, 0);
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = -1;
      skyRig.add(m);
      return m;
    });
    this.flash = 0;
  }

  update(t) {
    let f = 0;
    this.strikes.forEach((s, k) => {
      const a = t - s.t;
      const on = a >= 0 && a < DUR;
      // double flicker: strike, dip, restrike
      const env = on ? (a < 0.07 ? 1 : a < 0.12 ? 0.25 : Math.exp(-(a - 0.12) * 9)) : 0;
      this.bolts[k].visible = env > 0.05;
      f = Math.max(f, env);
    });
    this.mat.opacity = Math.min(1, f * 1.2);
    this.flash = f;
    return f;
  }
}
