// The key light: the ONLY directional light in the scene (moon at night, sun at dawn), and the only light
// that draws the 3-tone shapes and casts real shadows (render/toon.js). Its shadow camera follows the
// car, covering only ~70 m ahead, so the map stays sharp: the car, traffic and roadside props drop
// shadows onto the road. Casters and receivers are both evaluated in the unbent world space, so the
// world-bend shader doesn't misplace the shadows. Colour and intensity come from main.js (look.moon at
// night, the sky keys of world/Atmosphere.js at dawn).
import * as THREE from 'three';
import { look } from './look.js';

// Self-shadowing guard, tuned for the moon (~49° up). A flat receiver (road, lots) seen by the light at
// elevation e changes depth by texel x cot(e) across one shadow-map texel: at dawn the sun is ~13° up
// (cot ~4.4 instead of ~0.87), so the fixed bias let the road shadow itself in stripes across the
// frame (crisp ones: the toon shadow edge), worst on phones (1024 map, twice the texel). The bias is
// scaled by cot(e) relative to the moon's, so every device keeps the margin it has at night.
const BIAS = -0.0006;
const NORMAL_BIAS = 0.05;
const cot = (y) => Math.sqrt(Math.max(0, 1 - y * y)) / Math.max(y, 0.05);

// Depth materials of their own for instanced casters. three.js draws every caster into the shadow map
// with ONE depth material; its program differs for instanced meshes (and for those with instance
// colours), so each time the casters switched between an InstancedMesh and a plain mesh it rebuilt the
// material's program parameters, cache key and uniform list: ~11 times a frame at the start, several MB
// of garbage a second, and the collections it brought on stalled the iPhone's main thread for 40-110 ms
// a few times a second. Each kind now keeps its own material, so none of them ever switches. They are
// what three.js uses itself (a default MeshDepthMaterial); it copies side, maps and the like onto a
// custom one per object the same way.
const DEPTH_INSTANCED = new THREE.MeshDepthMaterial();
const DEPTH_INSTANCED_COLOR = new THREE.MeshDepthMaterial();

export class Shadows {
  constructor(renderer, scene, quality = 'high') {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap; // (PCFSoft is gone from three.js; the toon edge does the rest)
    this.light = new THREE.DirectionalLight(0xbfc8ff, 0.9);
    this.light.castShadow = true;
    const size = quality === 'low' ? 1024 : 2048;
    this.light.shadow.mapSize.set(size, size);
    const cam = this.light.shadow.camera;
    cam.left = -26;
    cam.right = 26;
    cam.top = 42;
    cam.bottom = -42;
    cam.near = 1;
    cam.far = 120;
    this.light.shadow.bias = BIAS;
    this.light.shadow.normalBias = NORMAL_BIAS;
    this.light.shadow.radius = 1.5; // small filter: the toon edge (render/toon.js) does the rest
    scene.add(this.light, this.light.target);
    // from the moon's side, ahead and to the left: shadows fall back towards the camera and to the right,
    // long enough to read (they also block the street-lamp light, see render/toon.js)
    this.dir = new THREE.Vector3(-0.35, 0.8, -0.6).normalize();

    // Redraw the shadow map only when something in it moved. While we drive the whole world scrolls
    // past, so it redraws every frame as before; standing still (parked at the start and the end, the
    // pause) it is drawn once. The check runs inside the render, after the world matrices are updated:
    // every visible caster's matrix (instanced: the instances' matrices), geometry and material, and the
    // light's own position and target.
    this._sig = new Float64Array(0);
    this._n = 0;
    this.skipped = 0; // frames without a redraw (debug)
    const sm = renderer.shadowMap;
    const render = sm.render.bind(sm);
    sm.autoUpdate = false;
    sm.render = (lights, scn, camera) => {
      // (renders without shadow-casting lights, e.g. the post passes' full-screen quads, leave it alone)
      if (lights.length) {
        sm.needsUpdate = this._changed(scn) || sm.needsUpdate;
        if (!sm.needsUpdate) this.skipped++;
      }
      render(lights, scn, camera);
    };
  }

  // compare this frame's casters and light with the last frame's (and remember this frame's)
  _changed(scene) {
    let i = 0;
    let dirty = false;
    let sig = this._sig;
    const put = (v) => {
      if (i >= sig.length) {
        const grown = new Float64Array(Math.max(1024, sig.length * 2));
        grown.set(sig);
        sig = this._sig = grown;
        dirty = true;
      }
      // within 10 µm (or 1e-5 of a rotation) counts as unchanged: easings that never quite settle (the
      // car's lean, its approach to the stall) would otherwise redraw every frame; a slow drift still
      // adds up past it and redraws once
      if (sig[i] !== v && !(Math.abs(sig[i] - v) <= 1e-5)) {
        sig[i] = v;
        dirty = true;
      }
      i++;
    };
    const putM = (m) => {
      const e = m.elements;
      for (let k = 0; k < 16; k++) put(e[k]);
    };
    putM(this.light.matrixWorld);
    putM(this.light.target.matrixWorld);
    const walk = (o) => {
      if (!o.visible) return;
      if (o.castShadow && (o.isMesh || o.isPoints || o.isLine)) {
        putM(o.matrixWorld);
        put(o.geometry.id);
        put((Array.isArray(o.material) ? o.material[0] : o.material)?.id ?? -1);
        put(o.geometry.drawRange.count);
        if (o.isInstancedMesh) {
          // (by the current instanceColor: setColorAt creates it on first use)
          o.customDepthMaterial = o.instanceColor ? DEPTH_INSTANCED_COLOR : DEPTH_INSTANCED;
          // the instances themselves (writers flag their buffers every frame, moved or not)
          put(o.count);
          const a = o.instanceMatrix.array;
          for (let k = 0, e = o.count * 16; k < e; k++) put(a[k]);
        }
      }
      const ch = o.children;
      for (let k = 0; k < ch.length; k++) walk(ch[k]);
    };
    walk(scene);
    if (i !== this._n) dirty = true; // a caster appeared or went away
    this._n = i;
    return dirty;
  }

  // mark objects: casters cast, receivers receive (InstancedMesh works too)
  static cast(obj, receive = false) {
    obj.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        if (receive) o.receiveShadow = true;
      }
    });
  }
  static receive(obj) {
    obj.traverse((o) => {
      if (o.isMesh) o.receiveShadow = true;
    });
  }

  // sunDir/sunUp: at dawn the shadows come from the low sun (long shadows across the road)
  update(carX, color, intensity, sunDir, sunUp = 0) {
    const tx = carX;
    const tz = -22; // centre of the covered area: mostly ahead of the car
    const d = (this._d ||= new THREE.Vector3()).copy(this.dir);
    if (sunDir && sunUp > 0) {
      const sun = (this._s ||= new THREE.Vector3()).set(sunDir.x, Math.max(sunDir.y, 0.22), sunDir.z).normalize();
      d.lerp(sun, sunUp).normalize();
    }
    // the direction follows the rising sun in steps of ~0.1° (a couple of cm on a shadow 10 m long), the
    // covered area follows the car in 1 cm steps (it eases into the stall for ever): standing still,
    // the shadow map is then redrawn about once a second, not every frame
    const last = (this._dLast ||= new THREE.Vector3(0, 0, 0));
    if (!(Math.abs(tx - this._tx) < 0.01) || last.lengthSq() === 0 || last.angleTo(d) > 0.0017) {
      last.copy(d);
      this._tx = tx;
      this.light.target.position.set(tx, 0, tz);
      this.light.position.set(tx + d.x * 60, d.y * 60, tz + d.z * 60);
    }
    // bias for this light elevation (d is normalised: d.y = sin(e)); 1 at night, ~5 at sunrise
    const s = THREE.MathUtils.clamp(cot(d.y) / cot(this.dir.y), 1, 6);
    this.light.shadow.bias = BIAS * s;
    this.light.shadow.normalBias = NORMAL_BIAS * s;
    if (color) this.light.color.copy(color);
    this.light.intensity = intensity;
    this.light.shadow.intensity = look.shadow; // shadows keep part of the light: a mid tone, not black
  }
}
