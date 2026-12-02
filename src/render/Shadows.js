// The key light: the ONLY directional light in the scene (moon at night, sun at dawn), and the only light
// that draws the 3-tone shapes and casts real shadows (render/stylize.js). Its shadow camera follows the
// car, covering only ~70 m ahead, so the map stays sharp: the car, traffic and roadside props drop
// shadows onto the road. Casters and receivers are both evaluated in the unbent world space, so the
// world-bend shader doesn't misplace the shadows. Colour and intensity come from main.js (look.moon at
// night, the sky keys of world/Atmosphere.js at dawn).
import * as THREE from 'three';
import { look } from './look.js';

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
    this.light.shadow.bias = -0.0006;
    this.light.shadow.normalBias = 0.05;
    this.light.shadow.radius = 1.5; // small filter: the toon edge (render/stylize.js) does the rest
    scene.add(this.light, this.light.target);
    // from the moon's side, ahead and to the left: shadows fall back towards the camera and to the right,
    // long enough to read (they also block the street-lamp light, see render/stylize.js)
    this.dir = new THREE.Vector3(-0.35, 0.8, -0.6).normalize();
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
    this.light.target.position.set(tx, 0, tz);
    this.light.position.set(tx + d.x * 60, d.y * 60, tz + d.z * 60);
    if (color) this.light.color.copy(color);
    this.light.intensity = intensity;
    this.light.shadow.intensity = look.shadow; // shadows keep part of the light: a mid tone, not black
  }
}
