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
  constructor({ parts, materials, max, spacing, variants = 1, place, bright = null, brightMeshes = [], ahead = AHEAD, behind = BEHIND }) {
    Object.assign(this, { spacing, variants, place, bright, max, ahead, behind });
    this.meshes = parts.map((g, k) => {
      const m = new THREE.InstancedMesh(g, materials[k], max);
      m.frustumCulled = false; // instances move every frame and the bend shader displaces them
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      return m;
    });
    this.brightMeshes = brightMeshes.map((k) => this.meshes[k]);
    for (const m of this.brightMeshes) m.setColorAt(0, _c.setScalar(1));
  }

  update(D, dummy, ctx) {
    const i0 = Math.floor((D - this.behind) / this.spacing);
    const i1 = Math.ceil((D + this.ahead) / this.spacing);
    let n = 0;
    // Only what really changed is flagged: standing still (parked, paused) the matrices are the same
    // every frame, and a flagged buffer is uploaded again and makes the shadow map redraw
    // (render/Shadows.js). The glow colours follow the music, so they change on their own.
    let moved = false; // (a change in the count is caught after the loop)
    let recoloured = false;
    const prev = this.meshes[0].instanceMatrix.array;
    const prevCol = this.brightMeshes[0]?.instanceColor?.array;
    for (let i = i0; i <= i1 && n < this.max; i++) {
      for (let v = 0; v < this.variants && n < this.max; v++) {
        dummy.position.set(0, 0, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.userData.dz = 0;
        if (!this.place(i, v, dummy)) continue;
        const s = i * this.spacing + dummy.userData.dz;
        dummy.position.z = D - s;
        dummy.updateMatrix();
        if (!moved) {
          const e = dummy.matrix.elements;
          for (let k = 0; k < 16; k++) if (prev[n * 16 + k] !== Math.fround(e[k])) moved = true;
        }
        if (moved) for (const m of this.meshes) m.setMatrixAt(n, dummy.matrix);
        if (this.bright) {
          const k = this.bright(s, i, v, ctx);
          if (this.colorOf) _c.copy(this.colorOf(i, v)).multiplyScalar(k);
          else _c.setScalar(k);
          if (!prevCol || prevCol[n * 3] !== Math.fround(_c.r) || prevCol[n * 3 + 1] !== Math.fround(_c.g) || prevCol[n * 3 + 2] !== Math.fround(_c.b)) {
            recoloured = true;
            for (const m of this.brightMeshes) m.setColorAt(n, _c);
          }
        }
        n++;
      }
    }
    if (n !== this._n) moved = true;
    this._n = n;
    // An empty row (a location that isn't on screen) draws nothing: hidden, so it costs no draw call in
    // the main pass or the shadow map, and only the used instances are uploaded.
    for (const m of this.meshes) {
      m.count = n;
      m.visible = n > 0;
      if (!n) continue;
      const im = m.instanceMatrix;
      if (moved) {
        im.clearUpdateRanges();
        im.addUpdateRange(0, n * 16);
        im.needsUpdate = true;
      }
      if (m.instanceColor && recoloured) {
        m.instanceColor.clearUpdateRanges();
        m.instanceColor.addUpdateRange(0, n * 3);
        m.instanceColor.needsUpdate = true;
      }
    }
  }
}

