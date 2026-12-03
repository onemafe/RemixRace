// Keeps three.js from rebuilding material programs every frame.
//
// three.js keeps one current program per material. Whenever a material is drawn in a way its current
// program doesn't fit, it runs getProgram again: the program parameters (an object of ~100 fields), the
// cache key (a long joined string) and the uniform list, all new objects (the program itself comes from
// the cache, so nothing is compiled and ?prof shows no "+prog"). Doing that every frame made several MB
// of garbage a second, and on the iPhone the collections stalled the main thread for 40-110 ms a few
// times a second: the steady hitching from the start. Two cases did it here (the shadow map's depth
// material was a third: render/Shadows.js):
//
//  1. a material shared by instanced and plain meshes (or by instanced meshes with and without
//     instance colours): every switch between them is a program change. Each further kind of user gets
//     a twin: an object that inherits everything from the material (Object.create), colour, maps,
//     uniforms, userData, its version and its shader patch, so whatever the code changes on the
//     material at run time shows on the twin too; only three.js' per-material state (keyed by the
//     object) is its own, and with it its program. It gets its own id and uuid.
//  2. a transparent double-sided material: three.js draws it in two passes (back faces, then front
//     faces) and flags it needsUpdate before each, i.e. two program changes a frame. forceSinglePass
//     draws both sides in one pass, which is the same picture where the order of the faces can't
//     matter: flat geometry (each triangle faces the camera one way or the other, so it was drawn once
//     either way) and additive blending without depth writes (sums don't depend on the order). Other
//     transparent double-sided materials are left as they are.
//
// Run once everything is built and the models are in (main.js warmUp, before the shaders are compiled,
// so the twins' programs are warmed up as well). Objects whose material code swaps in later lose their
// twin and only cost the old rebuilds again.
import * as THREE from 'three';

let nextId = 1e6; // twin ids: past any id three.js hands out here

function twinOf(material) {
  const t = Object.create(material);
  Object.defineProperty(t, 'id', { value: nextId++ });
  t.uuid = THREE.MathUtils.generateUUID();
  return t;
}

const kindOf = (o) => (o.isInstancedMesh ? (o.instanceColor ? 'Ic' : 'I') : 'M');

function isFlat(geometry) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const s = geometry.boundingBox.getSize(new THREE.Vector3());
  const big = Math.max(s.x, s.y, s.z);
  return big > 0 && Math.min(s.x, s.y, s.z) <= big * 1e-4;
}

export function steadyPrograms(scene) {
  const users = new Map(); // material -> meshes drawing it
  scene.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || o.isBatchedMesh || Array.isArray(o.material) || !o.material) return;
    if (!users.has(o.material)) users.set(o.material, []);
    users.get(o.material).push(o);
  });

  // 2. transparent double-sided: one pass where it can't change the picture
  let singlePass = 0;
  for (const [m, os] of users) {
    if (!m.transparent || m.side !== THREE.DoubleSide || m.forceSinglePass) continue;
    const additive = m.blending === THREE.AdditiveBlending && !m.depthWrite;
    if (additive || os.every((o) => o.geometry.attributes.position && isFlat(o.geometry))) {
      m.forceSinglePass = true;
      singlePass++;
    }
  }

  // 1. one material object per kind of user
  let twins = 0;
  for (const [m, os] of users) {
    const kinds = [...new Set(os.map(kindOf))];
    if (kinds.length < 2) continue;
    for (const k of kinds.slice(1)) {
      const t = twinOf(m);
      for (const o of os) if (kindOf(o) === k) o.material = t;
      twins++;
    }
  }
  return { twins, singlePass };
}
