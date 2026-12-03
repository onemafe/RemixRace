// String lights (the yachts, the fishing fleet): every bulb of a string in one mesh, with one material
// shared by all strings, instead of a mesh and a material per bulb (a yacht was 23 draw calls, a boat
// 15). The dance is computed in the shader, exactly as danceLights() did it per material: bulb k has
// colour COLS[k % 4] and is "on" when (k + floor(beat)) % 3 == 0, brightness 1.2 x on (else 0.35) plus
// a flash on the hats. The colours are the live theme channels, so a theme switch carries over.
//   group.add(makeBulbString(points, radius)); then danceLights(BULBS, beat, hat) every frame
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bendMaterial } from '../render/bend.js';
import { ch } from '../theme.js';

const uniforms = {
  uBulbBeat: { value: 0 }, // floor(beat)
  uBulbHat: { value: 0 },
  uBulbCols: { value: [ch.accent, new THREE.Color(0xffcf5a), ch.second, ch.third] }, // live channels
};

// what makeYacht / makeFishingBoat hand out as their "lights": danceLights() only sets the uniforms
export const BULBS = { isBulbString: true };
export function danceBulbs(beat, hat) {
  uniforms.uBulbBeat.value = Math.floor(beat);
  uniforms.uBulbHat.value = hat;
}

let _mat = null;
function bulbMaterial() {
  if (_mat) return _mat;
  const m = bendMaterial(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const bend = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    bend(sh);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBulb;\nvarying float vBulb;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBulb = aBulb;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBulbBeat, uBulbHat;\nuniform vec3 uBulbCols[ 4 ];\nvarying float vBulb;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float k = floor( vBulb + 0.5 );
          float ci = mod( k, 4.0 );
          vec3 c = ci < 0.5 ? uBulbCols[ 0 ] : ci < 1.5 ? uBulbCols[ 1 ] : ci < 2.5 ? uBulbCols[ 2 ] : uBulbCols[ 3 ];
          float on = mod( k + uBulbBeat, 3.0 ) < 0.5 ? 1.0 : 0.35;
          diffuseColor.rgb = c * ( 1.2 * on + uBulbHat * 3.0 );
        }`,
      );
  };
  m.customProgramCacheKey = () => 'bulbs';
  _mat = m;
  return m;
}

// one mesh: a bulb of `radius` at each point, bulb k = points[k]
export function makeBulbString(points, radius) {
  const geos = points.map((p, k) => {
    const g = new THREE.SphereGeometry(radius, 6, 4).translate(p.x, p.y, p.z);
    g.setAttribute('aBulb', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(k), 1));
    return g;
  });
  const mesh = new THREE.Mesh(mergeGeometries(geos), bulbMaterial());
  for (const g of geos) g.dispose();
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  return mesh;
}
