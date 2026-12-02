// Blocking (greybox) assets. Each factory is the single place that defines an object type, so later
// it can be swapped for a GLB from Blender without touching gameplay code.
// Conventions for Blender exports: 1 unit = 1 m, +Y up, object faces -Z (forward), pivot on the ground
// at the object's centre.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

// Toon shading needs flat faces to *be* flat: the Blender exports smooth normals across bevels and
// neighbouring panels (auto-smooth 35-50 deg), so a flat door or parapet face carries normals tilted by
// up to ~30 deg, and under the 3-tone light (grazing moonlight above all) that tilt breaks into dark
// wedges, a different tone on every block. Re-split the normals at a lower crease angle: faces meeting
// at a sharper angle get their own normals (one tone per panel), gentle curves stay smooth. One angle
// for everything (vehicles, concrete, poles, rails, gantries). Models whose normals are authored in
// Blender (node property rr_normals = "authored") skip it, see loadModel.
export const CREASE = 15;
export function crease(geometry, degrees) {
  if (!geometry?.attributes?.normal || geometry.attributes.position.count > 60000) return geometry;
  return toCreasedNormals(geometry, THREE.MathUtils.degToRad(degrees));
}
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bendMaterial } from '../render/bend.js';
import { PALETTE } from './palette.js';
import { ch, isChannel, onTheme } from '../theme.js';

// ---------- glow materials ----------
// Unlit, HDR colour (values > 1 feed the bloom). Works with InstancedMesh.setColorAt, so every
// instance can have its own brightness (running waves, alternating flashes...).
// `color` is a fixed colour, or the name of a light-theme channel ('accent', 'window'... see theme.js):
// then the material follows the theme (its last brightness is kept across a theme change).
const _bound = [];
export function glowMat(color, intensity = 1, opts = {}) {
  const role = isChannel(color) ? color : null;
  const c = role ? ch[role] : new THREE.Color(color);
  const m = bendMaterial(new THREE.MeshBasicMaterial({ color: c, ...opts }));
  m.userData.baseColor = c.clone();
  m.userData.base = intensity;
  setGlow(m, intensity);
  if (role) {
    m.userData.channel = role;
    _bound.push(m);
  }
  return m;
}
export function setGlow(m, intensity) {
  m.userData.glow = intensity;
  m.color.copy(m.userData.baseColor).multiplyScalar(intensity);
}
onTheme(() => {
  for (const m of _bound) {
    m.userData.baseColor.copy(ch[m.userData.channel]);
    setGlow(m, m.userData.glow);
  }
});

// Light and shade painted on the ground (glow pools under cars and lamps, the soft contact shadows):
// their texture falls off in flat steps with a crisp (one-pixel soft) edge instead of a smooth blur, the
// same cel look as the light on everything else (render/stylize.js bands). Light in the air (halos,
// beams, smoke) stays soft. Levels: render/look.js groundBands (0 = smooth).
export const groundBandUniforms = { uGroundBands: { value: new THREE.Vector2(3, 0.04) } }; // levels, edge softness
const GROUND_BANDS = /* glsl */ `
#include <map_fragment>
if ( uGroundBands.x > 0.5 ) {
  float base = max( opacity, 1e-4 );
  float y = diffuseColor.a / base * uGroundBands.x; // the texture's own falloff, not the fade
  float sw = min( max( uGroundBands.y, 0.75 * fwidth( y ) ), 0.5 );
  diffuseColor.a = ( floor( y ) + smoothstep( 0.5 - sw, 0.5 + sw, fract( y ) ) ) / uGroundBands.x * base;
}
`;
export function groundBanded(material) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    prev?.call(material, sh, r);
    Object.assign(sh.uniforms, groundBandUniforms);
    sh.fragmentShader = 'uniform vec2 uGroundBands;\n' + sh.fragmentShader.replace('#include <map_fragment>', GROUND_BANDS);
  };
  material.customProgramCacheKey = () => 'groundBands';
  return material;
}

// Glow materials that music drives (see BeatFX / World).
export const neon = {};

const std = (opts) => bendMaterial(new THREE.MeshStandardMaterial(opts));

export function createMaterials() {
  // edge / lamp colours are set every frame by Atmosphere (per location and theme)
  neon.edge = glowMat(PALETTE.neonPink, 1); // instanced, brightness per segment
  neon.lampHead = glowMat(PALETTE.neonSoft, 1); // instanced, flashes on off-beat hats
  neon.tail = glowMat(0xff1a24, 6); // red tail lights: bright enough to bloom, like every light source
  neon.reflector = glowMat('reflector', 1); // reflectors on the location props
  neon.sign = glowMat('accent', 3.0);
  neon.window = glowMat('window', 1.2);
  return {
    paint: std({ color: 0x8a8aa0, roughness: 0.7 }),
    lot: std({ color: 0x101122, roughness: 0.5, metalness: 0.1 }),
    silhouette: std({ color: PALETTE.silhouette, roughness: 1 }),
    pole: std({ color: 0x1c1b2c, roughness: 0.6, metalness: 0.4 }),
    body: std({ color: PALETTE.playerBody, roughness: 0.25, metalness: 0.6 }),
    glass: std({ color: 0x0b0d1a, roughness: 0.05, metalness: 0.9 }),
    tyre: std({ color: 0x0a0a0a, roughness: 0.8 }),
  };
}

// soft car-shaped contact shadow (black, alpha falls off towards the edges). The dense core fills
// ~3/4 of the plane's width and ~4/5 of its length, so a plane ~1.4x the car's width shows a dark
// footprint a little wider than the body (otherwise it hides under the car).
let _shadow = null;
export function shadowTexture() {
  if (_shadow) return _shadow;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d');
  g.filter = 'blur(6px)';
  g.fillStyle = 'rgba(0,0,0,0.95)';
  g.beginPath();
  g.roundRect(9, 12, 46, 104, 10);
  g.fill();
  _shadow = new THREE.CanvasTexture(c);
  return _shadow;
}
export function makeShadowMaterial(opacity = 0.75) {
  return groundBanded(bendMaterial(new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, opacity, depthWrite: false, color: 0xffffff })));
}

// soft radial texture used for glow pools / halos
let _radial = null;
export function radialTexture() {
  if (_radial) return _radial;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  _radial = new THREE.CanvasTexture(c);
  return _radial;
}

// ---------- cars ----------
function carBody(mats, bodyMat) {
  const car = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.6, 4.4), bodyMat);
  body.position.y = 0.55;
  car.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 2.1), mats.glass);
  cabin.position.set(0, 1.1, 0.25);
  car.add(cabin);
  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 14).rotateZ(Math.PI / 2);
  for (const [x, z] of [[-0.95, -1.4], [0.95, -1.4], [-0.95, 1.4], [0.95, 1.4]]) {
    const w = new THREE.Mesh(wheelGeo, mats.tyre);
    w.position.set(x, 0.36, z);
    car.add(w);
  }
  return car;
}

export function makePlayerCar(mats) {
  const car = carBody(mats, mats.body);
  car.name = 'PlayerCar';

  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.35), mats.body);
  spoiler.position.set(0, 1.05, 2.05);
  car.add(spoiler);

  const tailGeo = new THREE.BoxGeometry(0.55, 0.14, 0.06);
  for (const x of [-0.62, 0.62]) {
    const t = new THREE.Mesh(tailGeo, neon.tail);
    t.position.set(x, 0.72, 2.21);
    car.add(t);
  }

  // swap the blocking for the Blender model once it has loaded (tools/blender/build_player_car.py)
  loadModel(`${import.meta.env.BASE_URL}models/player_car.glb`, car);
  return car;
}

// Load a GLB into `target`, replacing its children. Materials named Glow_* become game-driven glow
// materials (see docs/assets.md); everything else gets the world-bend patch.
const GLOW_BY_NAME = { Glow_Tail: () => neon.tail };
// Glow_* names that follow the light theme (theme.js): [channel, brightness]
const GLOW_CHANNEL = {
  Glow_Accent: ['accent', 2.2], // the theme's accent: pink / amber
  Glow_AccentSoft: ['accentSoft', 1.6],
  Glow_Second: ['second', 1.6], // the theme's white
  Glow_Window: ['window', 1.2],
  Glow_Sign: ['accent', 3.0],
  Glow_Neon: null, // old name of the sill strip: now a chrome trim (see below)
};
export function loadModel(url, target) {
  new GLTFLoader().load(
    url,
    (gltf) => {
      const root = gltf.scene;
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.frustumCulled = false;
        // a node exported with rr_normals = "authored" (Blender custom property; a multi-material mesh
        // is a group of meshes, so look at the parent too) brings normals computed from its shape:
        // re-creasing would bring back the face-averaged tilt (build_player_car.py, shell_normal)
        const authored = o.userData.rr_normals === 'authored' || o.parent?.userData.rr_normals === 'authored';
        if (!authored) o.geometry = crease(o.geometry, CREASE);
        o.castShadow = true;
        o.receiveShadow = false; // cars don't shadow themselves (stripes on low-poly bodies); the tones model them
        const fix = (m) => {
          if (m.name.startsWith('Glow_')) {
            if (GLOW_BY_NAME[m.name]) return GLOW_BY_NAME[m.name]();
            const chan = GLOW_CHANNEL[m.name];
            if (chan) {
              const g = glowMat(chan[0], chan[1]);
              g.name = m.name;
              return g;
            }
            // no neon strip along the sills: a chrome trim line
            if (m.name === 'Glow_Neon') return bendMaterial(new THREE.MeshStandardMaterial({ color: 0xd8d2c6, metalness: 0.9, roughness: 0.28 }));
            // headlights face away from the camera: keep them modest or the bloom glows through the car
            const g = glowMat(m.emissive && m.emissive.getHex() ? m.emissive : m.color, m.name === 'Glow_Head' ? 0.35 : 2.2);
            g.name = m.name;
            return g;
          }
          // chrome trim keeps its Blender PBR (exhausts, handles, bumper strip): glossy class as it is
          if (m.isMeshStandardMaterial && m.name.startsWith('Trim_Chrome')) return bendMaterial(m);
          // car paint and glass are the glossy class (render/stylize.js): lacquer that reflects the sky and
          // picks up a crisp highlight under every lamp, so the car shines at least as much as the wet road
          if (m.isMeshStandardMaterial) {
            const glass = m.name.startsWith('Glass');
            m.roughness = glass ? 0.12 : THREE.MathUtils.clamp(m.roughness, 0.22, 0.4);
            m.metalness = Math.min(m.metalness, glass ? 0.2 : 0.3);
            if ('clearcoat' in m) m.clearcoat = Math.min(m.clearcoat, 0.3);
          }
          return bendMaterial(m);
        };
        o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
      });
      target.clear();
      target.add(root);
      // animatable wheels (pivot at the wheel centre, axle along X)
      // (names may carry a model prefix, e.g. Pink_Wheel_FL)
      const wheels = {};
      root.traverse((o) => {
        const m = /(?:^|_)Wheel_(FL|FR|RL|RR)$/.exec(o.name);
        if (m && !wheels[`Wheel_${m[1]}`]) {
          o.rotation.order = 'YXZ'; // steer (Y) applied after spin (X)
          wheels[`Wheel_${m[1]}`] = o;
        }
      });
      if (Object.keys(wheels).length) target.userData.wheels = wheels;
      // wipers: rotate about their local Y (= the glass normal) on top of their rest orientation
      const wipers = [];
      root.traverse((o) => {
        const m = /Wiper_(FL|FR|Rear)$/.exec(o.name);
        if (m) wipers.push({ obj: o, base: o.quaternion.clone(), rear: m[1] === 'Rear' });
      });
      if (wipers.length) target.userData.wipers = wipers;
      // pop-up headlights: hinge pivot, axle along X; exported closed, rotation.x = 0 is fully open
      const popups = {};
      root.traverse((o) => {
        const m = /(?:^|_)Popup_(L|R)$/.exec(o.name);
        if (m && !popups[m[1]]) popups[m[1]] = { obj: o, closed: o.rotation.x };
      });
      if (Object.keys(popups).length) target.userData.popups = popups;
    },
    undefined,
    (err) => console.warn('model load failed, keeping blocking:', url, err),
  );
}

// Blender model sets (tools/blender/build_*.py): every object is a set of meshes named
// <Object>_<Material>, modelled round its own origin. loadParts(file) resolves to { meshName: {
// geometry, material } } (geometry baked to its node transform, loaded once per file and shared);
// partsGroup() builds one object's meshes as a group. Loads go through THREE.DefaultLoadingManager, so
// the start button waits for them.
const _partSets = {};
export function loadParts(file) {
  const url = `${import.meta.env.BASE_URL}models/${file}`;
  _partSets[url] ??= new Promise((resolve) => {
    new GLTFLoader().load(
      url,
      (gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const out = {};
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          const m = o.material;
          out[o.name] = { geometry: crease(o.geometry.clone().applyMatrix4(o.matrixWorld), CREASE), material: bendMaterial(m) };
        });
        resolve(out);
      },
      undefined,
      (e) => {
        console.warn('model set failed, keeping blocking:', url, e);
        resolve({});
      },
    );
  });
  return _partSets[url];
}
// one object of a set as a group; glow(materialSuffix) returns the game's material for Glow* meshes
// (null: leave the mesh out). Returns null if the set has no such object.
export function partsGroup(parts, prefix, glow = () => null, { shadows = true } = {}) {
  const g = new THREE.Group();
  g.name = prefix;
  for (const [name, p] of Object.entries(parts)) {
    if (!name.startsWith(prefix + '_')) continue;
    const suffix = name.slice(prefix.length + 1);
    const isGlow = suffix.startsWith('Glow');
    const material = isGlow ? glow(suffix) : p.material;
    if (!material) continue;
    const geometry = isGlow ? p.geometry.clone() : p.geometry;
    if (isGlow) geometry.deleteAttribute('color');
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = shadows && !isGlow;
    mesh.frustumCulled = false;
    g.add(mesh);
  }
  return g.children.length ? g : null;
}
// one mesh of a set: { geometry, material } or null
export const partOf = (parts, name) => parts[name] ?? null;

// Parked vehicle from public/models/traffic.glb (Sedan | Van | Truck, see build_traffic.py) as a plain
// group: painted body (AO in vertex colours), dark trim, tail lights. Filled in once the GLB loads.
let _trafficGLB = null;
export function makeTrafficVehicle(prefix, color, { tail = 0.25, strip = 0 } = {}) {
  const g = new THREE.Group();
  g.name = `Parked_${prefix}`;
  _trafficGLB ??= new Promise((res, rej) => new GLTFLoader().load(`${import.meta.env.BASE_URL}models/traffic.glb`, res, undefined, rej));
  _trafficGLB.then(
    (gltf) => {
      gltf.scene.updateMatrixWorld(true);
      const mats = {
        Body: std({ color, roughness: 0.38, metalness: 0.25, vertexColors: true }),
        Dark: std({ color: 0xffffff, roughness: 0.3, metalness: 0.4, vertexColors: true }), // colours in the vertex colours
        Tail: glowMat(0xff2a4a, tail),
        Strip: glowMat('accentSoft', strip),
      };
      for (const [part, m] of Object.entries(mats)) {
        const o = gltf.scene.getObjectByName(`${prefix}_${part}`);
        const src = o?.isMesh ? o : o?.children.find((c) => c.isMesh);
        if (!src) continue;
        let geo = src.geometry.clone().applyMatrix4(src.matrixWorld);
        if (part === 'Tail' || part === 'Strip') geo.deleteAttribute('color');
        else geo = crease(geo, CREASE);
        const mesh = new THREE.Mesh(geo, m);
        mesh.castShadow = part === 'Body' || part === 'Dark';
        mesh.receiveShadow = false; // no self-shadowing on cars
        mesh.frustumCulled = false;
        g.add(mesh);
      }
    },
    (e) => console.warn('traffic models failed', e),
  );
  return g;
}

// Underglow: a soft rectangular halo hugging the car's outline, dimmer in the middle so the contact
// shadow under the body still reads.
let _underglow = null;
function underglowTexture() {
  if (_underglow) return _underglow;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  g.filter = 'blur(14px)';
  g.fillStyle = '#fff';
  g.beginPath();
  g.roundRect(26, 34, 76, 188, 14);
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.filter = 'blur(12px)';
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.beginPath();
  g.roundRect(42, 62, 44, 132, 10);
  g.fill();
  _underglow = new THREE.CanvasTexture(c);
  return _underglow;
}

// Glow pool on the asphalt around the player car (driven by the kick). Not parented to the car, so
// it stays flat on the road when the car rolls (main.js copies the car's yaw).
export function makeGlowPool() {
  neon.pool = groundBanded(
    glowMat('accent', 0.3, {
      map: underglowTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 6.6).rotateX(-Math.PI / 2), neon.pool);
  pool.position.y = 0.04;
  pool.name = 'CarGlowPool';
  pool.frustumCulled = false;
  return pool;
}

export function makeParkedCar(mats, color) {
  const mat =
    color === undefined
      ? mats.silhouette
      : std({ color, roughness: 0.3, metalness: 0.4, emissive: color, emissiveIntensity: 0.18 });
  const car = carBody(mats, mat);
  if (color !== undefined) {
    const tailGeo = new THREE.BoxGeometry(0.55, 0.14, 0.06);
    for (const x of [-0.62, 0.62]) {
      const t = new THREE.Mesh(tailGeo, neon.tail);
      t.position.set(x, 0.72, 2.21);
      car.add(t);
    }
  }
  return car;
}

// Local origin of the lots = our parking stall (car centre). Lots extend to the right of the road
// (start: GasStation.js, end: EndLot.js).
export const PARK_X = 16; // x of our stall, metres from road centre

// ---------- instanced roadside props ----------
export function makeLampParts() {
  const pole = new THREE.CylinderGeometry(0.09, 0.12, 8, 6).translate(0, 4, 0);
  const arm = new THREE.BoxGeometry(2.2, 0.12, 0.12).translate(-1.1, 8, 0); // reaches toward the road (-X), mirrored per side
  return {
    pole,
    arm,
    head: new THREE.BoxGeometry(1.4, 0.16, 0.5).translate(-2.0, 7.9, 0),
  };
}

export function makePalmParts() {
  const trunk = new THREE.CylinderGeometry(0.16, 0.28, 9, 6).translate(0, 4.5, 0);
  // crown: drooping fronds, each a thin two-segment blade
  const leaves = [];
  const N = 8;
  for (let k = 0; k < N; k++) {
    const yaw = (k / N) * Math.PI * 2 + (k % 2) * 0.2;
    const inner = new THREE.BoxGeometry(0.55, 0.05, 1.8).translate(0, 0, 0.9).rotateX(-0.25);
    const outer = new THREE.BoxGeometry(0.45, 0.05, 1.8)
      .translate(0, 0, 0.9)
      .rotateX(0.55)
      .translate(0, Math.sin(0.25) * 1.8, Math.cos(0.25) * 1.8);
    for (const g of [inner, outer]) leaves.push(g.rotateY(yaw).translate(0, 9, 0));
  }
  const crown = mergeGeometries(leaves);
  return { trunk, crown };
}

// ---------- sky set pieces (far away, unbent, no fog) ----------
export function makeSearchlightMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: { uColor: { value: ch.beam }, uI: { value: 0 } }, // live theme channel
    vertexShader: /* glsl */ `
      varying float vH; varying vec3 vN; varying vec3 vV;
      void main() {
        vH = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uI;
      varying float vH; varying vec3 vN; varying vec3 vV;
      void main() {
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
        float fade = pow(1.0 - vH, 1.6) * smoothstep(0.0, 0.03, vH);
        gl_FragColor = vec4(uColor * uI * edge * fade, 1.0);
      }`,
  });
}

export function makeSearchlightBeam(mat) {
  // cone from the ground up, pivot at its base
  const g = new THREE.CylinderGeometry(22, 2.5, 700, 20, 1, true).translate(0, 350, 0);
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

export function makeTower(height, mats) {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(height * 0.12, height, height * 0.12).translate(0, height / 2, 0), mats.skyline);
  g.add(shaft);
  const antenna = new THREE.Mesh(new THREE.BoxGeometry(1.2, height * 0.25, 1.2).translate(0, height * 1.125, 0), mats.skyline);
  g.add(antenna);
  return g;
}
