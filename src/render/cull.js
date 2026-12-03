// Frustum culling that knows about the world-bend. three.js culls an object by its bounding sphere in
// world space, but the bend shader (render/bend.js) moves everything in view space by depth² and lifts
// the bridge deck, so a plain test drops things that the shader brings into the frame: most of the
// world had culling switched off, and every frame drew all of it, also what's behind the camera and
// far off to the side. Here the test does what the shader does, to the sphere: lifted by the deck
// profile (its whole range over the sphere), then bent at its depth and grown by how much the bend
// changes across it. A sphere that's out of the frame after that is out for every vertex in it.
// The shadow map is drawn unbent (render/Shadows.js), so its pass gets the deck lift only.
//
// Taken over: plain meshes (not instanced, skinned or morphed) whose materials are all patched by
// patchBend alone, i.e. nothing else moves their vertices. Their frustumCulled is switched on. A mesh
// whose positions change on the CPU (its bounding sphere would go stale) is noticed by the attribute's
// version and drawn always from then on.
import * as THREE from 'three';
import { bendUniforms, patchBend } from './bend.js';

const bent = new WeakMap(); // mesh -> position attribute version its bounding sphere was taken at
let viewCam = null; // camera of the render under way (scene.onBeforeRender)
let shadowFrustum = null;

const _s = new THREE.Sphere();
const _v = new THREE.Vector3();
const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

// the deck lift's range over the sphere (render/bend.js elevAt): k(|x|) * h(s) - h(D), with h unimodal
// (up the ramp, the top, down again), so its extremes over [s - r, s + r] are at the ends or the top
function liftRange(x, z, r, out) {
  const A = bendUniforms.uElevA.value;
  const B = bendUniforms.uElevB.value;
  if (B.x === 0) return out.set(0, 0);
  const h = (s) => B.x * ss(A.x, A.y, s) * (1 - ss(A.z, A.w, s));
  const s0 = B.y - z - r;
  const s1 = B.y - z + r;
  const top = s0 < A.z && s1 > A.y; // reaches the top (h = H)
  const lo = Math.min(h(s0), h(s1), top ? B.x : Infinity);
  const hi = Math.max(h(s0), h(s1), top ? B.x : -Infinity);
  const ax = Math.abs(x);
  const k0 = 1 - ss(20, 30, ax + r); // the least and the most of the deck's share across the sphere
  const k1 = 1 - ss(20, 30, Math.max(0, ax - r));
  const c = [k0 * lo, k0 * hi, k1 * lo, k1 * hi];
  return out.set(Math.min(...c) - B.z, Math.max(...c) - B.z);
}
const _lift = new THREE.Vector2();

function sphereOf(o) {
  const g = o.geometry;
  const pos = g.attributes.position;
  const ver = bent.get(o);
  if (ver === undefined) return null;
  if (ver < 0 || !g.boundingSphere) {
    g.computeBoundingSphere();
    bent.set(o, pos.version);
  } else if (ver !== pos.version) {
    bent.delete(o); // moved on the CPU: no culling for it any more
    o.frustumCulled = false;
    return null;
  }
  return _s.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
}

function intersects(frustum, o) {
  const s = sphereOf(o);
  if (!s) return true;
  // the deck lift (world y), over the whole sphere
  liftRange(s.center.x, s.center.z, s.radius, _lift);
  s.center.y += (_lift.x + _lift.y) / 2;
  s.radius += (_lift.y - _lift.x) / 2;
  if (frustum === shadowFrustum || !viewCam) return frustum.intersectsSphere(s);
  // the bend, in the view space of the camera being rendered
  const c = _v.copy(s.center).applyMatrix4(viewCam.matrixWorldInverse);
  const bz = Math.max(0, -c.z - bendUniforms.uBendFrom.value);
  const b = bendUniforms.uBend.value;
  c.x += b.x * bz * bz;
  c.y += b.y * bz * bz;
  s.radius += Math.hypot(b.x, b.y) * (2 * bz + s.radius) * s.radius;
  s.center.copy(c).applyMatrix4(viewCam.matrixWorld);
  return frustum.intersectsSphere(s);
}

const plain = THREE.Frustum.prototype.intersectsObject;
THREE.Frustum.prototype.intersectsObject = function (object) {
  return bent.has(object) ? intersects(this, object) : plain.call(this, object);
};

const eligible = (o) =>
  o.isMesh &&
  !o.isInstancedMesh &&
  !o.isSkinnedMesh &&
  !o.isBatchedMesh &&
  !Object.keys(o.geometry.morphAttributes).length &&
  [o.material].flat().every((m) => m && m.onBeforeCompile === patchBend);

// once everything is built (main.js, before the warm-up)
export function bendCulling(scene, shadowLight) {
  shadowFrustum = shadowLight.shadow.getFrustum();
  const prev = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, scn, camera, ...rest) {
    viewCam = camera;
    prev.call(this, renderer, scn, camera, ...rest);
  };
  let n = 0;
  scene.traverse((o) => {
    if (!eligible(o)) return;
    bent.set(o, -1);
    o.frustumCulled = true;
    n++;
  });
  return n;
}
