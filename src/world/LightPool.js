// A fixed set of real point lights shared by every place that needs one (gas station, tunnel, diner).
// The number of point lights is part of every lit shader's program key: lots that brought their own
// lights recompiled the whole world when they came into view (so the loading warm-up compiled every
// shader three times over), and lights at zero strength still cost every lit pixel. Here the count
// never changes: places declare virtual lights, and each frame the pool hands its real lights to the
// strongest ones that are on (the places never overlap: at most 2 are on at a time).
//
//   const v = virtualLight(color, intensity, distance)   an Object3D: put it where the light is
//   v.intensity = ...                                      every frame, like a PointLight
//   pool.begin(); pool.add(v) ...; pool.end()              World.update
import * as THREE from 'three';

export const POOL_SIZE = 2;

export function virtualLight(color, intensity, distance, decay = 2) {
  const v = new THREE.Object3D();
  v.isVirtualLight = true;
  v.color = new THREE.Color(color);
  v.intensity = intensity;
  v.distance = distance;
  v.decay = decay;
  return v;
}

const _p = new THREE.Vector3();

export class LightPool {
  constructor(scene) {
    this.lights = Array.from({ length: POOL_SIZE }, () => {
      const L = new THREE.PointLight(0xffffff, 0, 10, 2);
      scene.add(L);
      return L;
    });
    this.req = [];
  }

  begin() {
    this.req.length = 0;
  }

  // a virtual light (skipped while off or inside a hidden group)
  add(v) {
    if (!(v.intensity > 0)) return;
    for (let o = v; o; o = o.parent) if (!o.visible) return;
    this.req.push(v);
  }

  end() {
    const r = this.req;
    if (r.length > POOL_SIZE) r.sort((a, b) => b.intensity - a.intensity);
    this.lights.forEach((L, k) => {
      const v = r[k];
      if (!v) {
        L.intensity = 0;
        return;
      }
      v.getWorldPosition(_p);
      L.position.copy(_p);
      L.color.copy(v.color);
      L.intensity = v.intensity;
      L.distance = v.distance;
      L.decay = v.decay;
    });
  }
}
