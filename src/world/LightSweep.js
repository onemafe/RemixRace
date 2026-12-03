// Point lights that sit at the nearest roadside light sources (tunnel lights): virtual ones
// (world/LightPool.js), which World hands to the shared real lights.
// Two per row (the one just behind and the one just ahead), so as the car drives under them the
// highlights sweep over the body and the wet road — and the hand-over never pops.
import { elev } from '../render/bend.js';
import { virtualLight } from './LightPool.js';

export class LightSweep {
  // place(i, v) -> { s, x, y } | null  : light source with index i on row v (road distance s)
  constructor(scene, color, rows, spacing, range, place) {
    this.spacing = spacing;
    this.place = place;
    this.rows = rows;
    this.lights = [];
    for (let v = 0; v < rows; v++) {
      for (let k = 0; k < 2; k++) {
        const L = virtualLight(color, 0, range);
        scene.add(L);
        this.lights.push({ L, v, k });
      }
    }
  }

  // intensity(v, p) -> candela for row v this frame (p = the placed source)
  update(D, intensity) {
    for (const { L, v, k } of this.lights) {
      const off = v * (this.spacing / 2);
      const i = Math.floor((D - off) / this.spacing) + k;
      const p = this.place(i, v);
      if (!p) {
        L.intensity = 0;
        continue;
      }
      L.position.set(p.x, p.y + elev.rel(D - p.s, p.x), D - p.s);
      L.intensity = intensity(v, p);
    }
  }
}
