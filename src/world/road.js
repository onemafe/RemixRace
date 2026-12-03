// Shared road constants + the instanced "row of props along the road" helper.
import * as THREE from 'three';

export const LANES = 5;
export const LANE_W = 3.6;
export const ROAD_HALF = (LANES * LANE_W) / 2; // 9 m
export const laneX = (i) => (i - (LANES - 1) / 2) * LANE_W;

export const AHEAD = 440; // draw distance, m
export const BEHIND = 30;
export const STRIP_LEN = AHEAD + BEHIND + 40;

// deterministic per-index random
export function hash(i, seed = 0) {
  let x = Math.imul(i ^ Math.imul(seed + 1, 0x9e3779b1), 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

const _c = new THREE.Color();

export class PropRow {
  // Repeating instanced prop along the road. place(i, variant, dummy) positions one instance (return
  // false to skip). bright(s, i, variant) optionally returns a per-instance glow multiplier.
  // ahead / behind: the window of road distance kept on screen (big props need more than the default)
  //
  // The row moves as one piece: the instances are laid out relative to the start of the window and
  // the meshes slide along the road by D. Only when the window moves on by a whole spacing (a prop
  // enters ahead or leaves behind) are they laid out again and uploaded; in between a frame costs one
  // position per mesh, plus the glow colours that follow the music. (Before, every instance was placed
  // again and its matrix uploaded every frame.) place() must therefore depend on i and v alone (and on
  // what is fixed by the time the run starts, like the loaded models), not on time or D.
  constructor({ parts, materials, max, spacing, variants = 1, place, bright = null, brightMeshes = [], ahead = AHEAD, behind = BEHIND }) {
    Object.assign(this, { spacing, variants, place, bright, max, ahead, behind });
    this.meshes = parts.map((g, k) => {
      const m = new THREE.InstancedMesh(g, materials[k], max);
      m.frustumCulled = false; // instances spread over ~500 m of road, and the bend shader displaces them
      return m;
    });
    this.brightMeshes = brightMeshes.map((k) => this.meshes[k]);
    for (const m of this.brightMeshes) m.setColorAt(0, _c.setScalar(1));
    // per laid-out instance: its road distance, index and variant (for bright())
    this._s = new Float64Array(max);
    this._i = new Int32Array(max);
    this._v = new Int32Array(max);
    this._n = 0;
    this._i0 = this._i1 = NaN;
    this._base = 0;
  }

  // place every instance of the window [i0, i1], relative to the road distance base
  _lay(i0, i1, dummy) {
    const base = i0 * this.spacing;
    let n = 0;
    for (let i = i0; i <= i1 && n < this.max; i++) {
      for (let v = 0; v < this.variants && n < this.max; v++) {
        dummy.position.set(0, 0, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.userData.dz = 0;
        if (!this.place(i, v, dummy)) continue;
        const s = i * this.spacing + dummy.userData.dz;
        dummy.position.z = base - s;
        dummy.updateMatrix();
        for (const m of this.meshes) m.setMatrixAt(n, dummy.matrix);
        this._s[n] = s;
        this._i[n] = i;
        this._v[n] = v;
        n++;
      }
    }
    Object.assign(this, { _i0: i0, _i1: i1, _base: base, _n: n });
    // only the used instances are uploaded
    for (const m of this.meshes) {
      m.count = n;
      if (!n) continue;
      const im = m.instanceMatrix;
      im.clearUpdateRanges();
      im.addUpdateRange(0, n * 16);
      im.needsUpdate = true;
    }
  }

  update(D, dummy, ctx) {
    const i0 = Math.floor((D - this.behind) / this.spacing);
    const i1 = Math.ceil((D + this.ahead) / this.spacing);
    if (i0 !== this._i0 || i1 !== this._i1) this._lay(i0, i1, dummy);
    const n = this._n;
    const z = D - this._base;
    for (const m of this.meshes) {
      // An empty row (a location that isn't on screen) is hidden, so it costs no draw call in the main
      // pass or the shadow map (set every frame: others may have shown or hidden the meshes)
      m.visible = n > 0;
      m.position.z = z;
    }
    if (!n || !this.bright) return;
    // The glow colours follow the music. Only what really changed is flagged: an uploaded buffer
    // makes the shadow map redraw (render/Shadows.js), so standing still (parked, paused) nothing is.
    const prevCol = this.brightMeshes[0].instanceColor.array;
    let recoloured = false;
    for (let k = 0; k < n; k++) {
      const b = this.bright(this._s[k], this._i[k], this._v[k], ctx);
      if (this.colorOf) _c.copy(this.colorOf(this._i[k], this._v[k])).multiplyScalar(b);
      else _c.setScalar(b);
      if (prevCol[k * 3] !== Math.fround(_c.r) || prevCol[k * 3 + 1] !== Math.fround(_c.g) || prevCol[k * 3 + 2] !== Math.fround(_c.b)) {
        recoloured = true;
        for (const m of this.brightMeshes) m.setColorAt(k, _c);
      }
    }
    if (!recoloured) return;
    for (const m of this.brightMeshes) {
      m.instanceColor.clearUpdateRanges();
      m.instanceColor.addUpdateRange(0, n * 3);
      m.instanceColor.needsUpdate = true;
    }
  }
}
