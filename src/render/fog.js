// Fog shared by three.js materials (scene.fog) and the hand-written shaders (ground, wires).
// The Atmosphere sets it every frame so it always equals the sky colour at the horizon: far objects
// dissolve into the sky instead of popping in as dark silhouettes.
import * as THREE from 'three';

export const fogUniforms = {
  uFog: { value: new THREE.Color(0x150c2e) },
  uFogNear: { value: 110 },
  uFogFar: { value: 430 },
};
