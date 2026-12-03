// A flock of gulls drawn as 5 instanced meshes (body + inner / outer wing on each side) instead of 5
// meshes per bird: the end lot's 27 gulls were ~135 draw calls. Same shapes and hinges as makeGull()
// (world/EndLot.js), the Blender gull's geometry swapped in once skylife.glb is loaded.
//   flock.set(i, x, y, z, yaw, bank, flap)   bird i this frame (flap: wing rotation about the body axis)
//   flock.setCount(n)                         after the last set()
import * as THREE from 'three';
import { loadParts, partOf } from './Factories.js';

const SCALE = 1.7;
const PARTS = [
  // name, placeholder geometry, side (0 = body), outer segment?
  ['Gull_Paint', () => new THREE.BoxGeometry(0.16, 0.14, 0.7), 0, false],
  ['GullWingInL_Paint', () => new THREE.BoxGeometry(0.55, 0.03, 0.26).translate(-0.3, 0, 0), -1, false],
  ['GullWingOutL_Paint', () => new THREE.BoxGeometry(0.5, 0.03, 0.18).translate(-0.25, 0, 0.04), -1, true],
  ['GullWingInR_Paint', () => new THREE.BoxGeometry(0.55, 0.03, 0.26).translate(0.3, 0, 0), 1, false],
  ['GullWingOutR_Paint', () => new THREE.BoxGeometry(0.5, 0.03, 0.18).translate(0.25, 0, 0.04), 1, true],
];

const _g = new THREE.Matrix4();
const _w = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qz = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(SCALE, SCALE, SCALE);
const _z = new THREE.Vector3(0, 0, 1);
const _y = new THREE.Vector3(0, 1, 0);
// the outer wing segment on its pivot: out at the elbow, tips drooping (the gull "M")
const OUTER = [-1, 1].map((side) => new THREE.Matrix4().makeRotationZ(side * -0.35).setPosition(side * 0.55, 0, 0));

export class GullFlock {
  constructor(mat, max) {
    this.group = new THREE.Group();
    this.max = max;
    this.meshes = PARTS.map(([name, geo]) => {
      const m = new THREE.InstancedMesh(geo(), mat, max);
      m.name = name;
      m.frustumCulled = false;
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
      return m;
    });
    loadParts('skylife.glb').then((set) => {
      PARTS.forEach(([name], k) => {
        const p = partOf(set, name);
        if (p) this.meshes[k].geometry = p.geometry;
      });
    });
  }

  set(i, x, y, z, yaw, bank, flap) {
    _q.setFromAxisAngle(_y, yaw).multiply(_qz.setFromAxisAngle(_z, bank));
    _g.compose(_p.set(x, y, z), _q, _s);
    PARTS.forEach(([, , side, outer], k) => {
      if (side === 0) _m.copy(_g);
      else {
        _w.makeRotationZ(side * flap);
        _m.multiplyMatrices(_g, _w);
        if (outer) _m.multiply(OUTER[side < 0 ? 0 : 1]);
      }
      this.meshes[k].setMatrixAt(i, _m);
    });
  }

  setCount(n) {
    for (const m of this.meshes) {
      m.count = n;
      m.visible = n > 0;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, n * 16);
      m.instanceMatrix.needsUpdate = true;
    }
  }
}
