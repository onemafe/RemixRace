// Static batching: every plain, opaque, non-moving mesh under `root` is baked into one mesh per material
// (in root's space), so a set piece built from hundreds of boxes costs a handful of draw calls instead
// of one each (main pass and shadow map). Materials stay shared, so colour changes on them (glow on /
// off, neon fades) keep working. Call it once the subtree is built, before anything is animated.
//   skip: objects (with their subtrees) to leave alone: things that move, get hidden, or get their
//         geometry swapped later (GLB parts loaded after the fact)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _inv = new THREE.Matrix4();
const _m = new THREE.Matrix4();

export function mergeStatic(root, skip = []) {
  const skipSet = new Set(skip);
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  const groups = new Map(); // key -> { material, meshes: [] }
  const walk = (o) => {
    if (skipSet.has(o)) return;
    for (const c of o.children) walk(c);
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.children.length || !o.visible) return;
    const mat = o.material;
    if (Array.isArray(mat) || mat.transparent || o.geometry.morphAttributes.position) return;
    // every ancestor up to the root must be visible (hidden ones get toggled by code)
    for (let p = o.parent; p && p !== root; p = p.parent) if (!p.visible) return;
    const g = o.geometry;
    const attrs = Object.keys(g.attributes).sort().join(',');
    const key = `${mat.uuid}|${attrs}|${o.renderOrder}|${o.castShadow}|${o.receiveShadow}|${o.userData.noShadow ? 1 : 0}`;
    if (!groups.has(key)) groups.set(key, { material: mat, meshes: [] });
    groups.get(key).meshes.push(o);
  };
  walk(root);

  let removed = 0;
  for (const { material, meshes } of groups.values()) {
    if (meshes.length < 2) continue;
    // all indexed or none (mergeGeometries needs one kind): mixed sets go non-indexed
    const mixed = new Set(meshes.map((o) => !!o.geometry.index)).size > 1;
    const geos = meshes.map((o) => {
      _m.multiplyMatrices(_inv, o.matrixWorld);
      const g = (mixed && o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(_m);
      g.clearGroups();
      return g;
    });
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue; // incompatible attributes: leave them as they are
    const first = meshes[0];
    const m = new THREE.Mesh(merged, material);
    m.name = 'merged';
    m.renderOrder = first.renderOrder;
    m.castShadow = first.castShadow;
    m.receiveShadow = first.receiveShadow;
    m.frustumCulled = false;
    Object.assign(m.userData, first.userData);
    root.add(m);
    for (const o of meshes) o.removeFromParent(); // (geometries may be shared with other meshes: not disposed)
    removed += meshes.length - 1;
  }
  return removed;
}
