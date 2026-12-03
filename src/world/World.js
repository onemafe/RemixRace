// The road and everything along it. Positions are a pure function of travelled distance D, so the
// world can be rebuilt for any song time (seek) without state. The player sits at z = 0 and the world
// slides toward +Z; an object located at road distance s is drawn at z = D - s.
import * as THREE from 'three';
import { bendUniforms, elev } from '../render/bend.js';
import { TOON } from '../render/toon.js';
import { PALETTE } from './palette.js';
import { themed, ch } from '../theme.js';
import {
  createMaterials,
  makeLampParts,
  makePalmParts,
  PARK_X,
  makeSearchlightMaterial,
  makeSearchlightBeam,
  makeTower,
  radialTexture,
  neon,
  setGlow,
  crease,
  CREASE,
} from './Factories.js';

import { LANES, LANE_W, ROAD_HALF, laneX, AHEAD, BEHIND, STRIP_LEN, hash, PropRow } from './road.js';
import { PowerLines } from './PowerLines.js';
import { Biomes } from './Biomes.js';
import { Ground } from './Ground.js';
import { createLocationProps, makePortal } from './LocationProps.js';
import { Atmosphere } from './Atmosphere.js';
import { makeRoadMaterial } from './RoadMaterial.js';
import { Billboards } from './Billboards.js';
import { makeGasStation } from './GasStation.js';
import { makeEndLot } from './EndLot.js';
import { Mountains } from './Mountains.js';
import { LightSweep } from './LightSweep.js';
import { LightPool } from './LightPool.js';
import { lookUniforms, LAMP_N } from '../render/stylize.js';
import { makeHalo, makeCone, glowUniforms } from './LampGlow.js';
import { BridgeHarp } from './BridgeHarp.js';
import { BridgeLife } from './BridgeLife.js';
import { CoastLife } from './CoastLife.js';
import { Ropeway } from './Ropeway.js';
import { ShoreLife } from './ShoreLife.js';
import { Vignettes } from './Vignettes.js';
import { Clouds } from './Clouds.js';
import { SkyLife } from './SkyLife.js';
import { Birds } from './Birds.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bendMaterial } from '../render/bend.js';

export { LANES, LANE_W, ROAD_HALF, laneX, hash };

const START_LOT_REACH = 175; // m: the gas station's farthest part ahead of its origin (measured bounding box)

export class World {
  constructor(scene, renderer, map) {
    this.scene = scene;
    this.map = map;
    this.mats = createMaterials();
    this.mats.skyline = new THREE.MeshBasicMaterial({ color: 0x0a0818, fog: false });
    this.dummy = new THREE.Object3D();
    this.dummy.userData = {};

    // Parking lots: start at s = 0, end where the song brings the car to rest.
    this.lotZones = [
      [-60, 90],
      [map.endDistance - 120, map.endDistance + 60],
    ];

    this.biomes = new Biomes(map);
    // the bridge is a hump: up over ~500 m, a plateau for the orbit shot with the pink car, then down
    // into the build-up before drop 2 (render/bend.js elev)
    const br = this.biomes.byId('bridge');
    elev.setProfile(br.s0 + 100, br.s0 + 560, br.s1 - 360, br.s1 - 20, 30);
    this._curve = 1;
    this._lastD = 0;

    this._sky(renderer);
    this._skyPieces();
    this.clouds = new Clouds(scene);
    this._ground();
    this._props();
    this._lots();
    this._portals();
    this.powerLines = new PowerLines(scene, this.mats, map, this.biomes);
    this.atmo = new Atmosphere(this, renderer);
    this._loadEnvModels();
    this.billboards = new Billboards(scene, map, this.biomes, this.mats);
    this.mountains = new Mountains(this);
    this.harp = new BridgeHarp(scene, map, this.biomes);
    this.bridgeLife = new BridgeLife(scene, map, this.biomes);
    this.ropeway = new Ropeway(this, map); // gondolas over the serpentine (we pass under them on bar 22)
    this.coastLife = new CoastLife(this, map); // lighthouse + its signal on the clouds, fleet, jetties, sea stacks
    this.shoreLife = new ShoreLife(this, map); // the waterfront where the bridge lands: quay, harbour, abutments
    this.vignettes = new Vignettes(scene, map, this.biomes); // train, paraglider, dolphins, yacht, stunt plane
    this.skyLife = new SkyLife(this, map);
    this.birds = new Birds(this, map);
    // shadow casters / receivers (see render/Shadows.js)
    // only the big things cast (palms, lamp posts, poles): thin rails and reflector posts only scattered
    // noise over the parapet and the road
    for (const row of [this.palms, this.lamps, this.powerLines.poles]) for (const m of row.meshes) m.castShadow = true;
    // (glow / transparent pieces — light pools, signs, glass — don't cast: a flat pool would shadow the ground)
    for (const lot of [this.startLot, this.endLot]) {
      lot.traverse((o) => {
        if (!o.isMesh || o.userData.noShadow) return; // (the pier opts out: see Pier.js)
        const m = [].concat(o.material)[0];
        o.castShadow = !(m.transparent || m.isMeshBasicMaterial);
        o.receiveShadow = true;
      });
    }
    for (const b of this.billboards.boards) b.g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    // street lamps light the world analytically (render/stylize.js: no real lights); tunnel lights
    // are point lights sweeping past the car (virtual: they take the pool's real lights in a tunnel)
    this.dawnOff = this.dawnOff.bind(this);
    this.lightPool = new LightPool(scene); // the only point lights in the game (world/LightPool.js)
    this.tunnelLights = new LightSweep(scene, 0xffa040, 1, 12, 16, (i) => {
      const s = i * 12 + 6;
      const tun = this.biomes.tunnelNear(s);
      return tun && s > tun.s0 + 4 && s < tun.s1 - 4 ? { s, x: 0, y: 9 } : null; // just under the lamps in the crown
    });
  }

  // Once we're parked, the lamps go out one per beat, starting next to our stall and running away
  // along the road both ways (street lamps, lot and boardwalk lamps). 1 = on, 0 = off.
  dawnOff(s, beat) {
    const off = this.map.stopBeat + 4 + Math.floor(Math.abs(s - this.map.endDistance) / 16);
    const d = (beat - off) * 8;
    return d < 0 ? 1 : d < DAWN_STUTTER.length ? DAWN_STUTTER[Math.floor(d)] : 0;
  }

  inLot(s, side) {
    if (side < 0) return false; // lots are on the right
    for (const [a, b] of this.lotZones) if (s > a && s < b) return true;
    return false;
  }

  // street lamps keep out of the lots, except the one at the start lot's merge nose (s = 64): it
  // stands beyond the exit lane's kerb (GasStation.js) and lights the car onto the road
  _lampInLot(s, side) {
    return this.inLot(s, side) && !(s > 60 && s < 70);
  }

  _sky(renderer) {
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(PALETTE.skyTop) },
        mid: { value: new THREE.Color(PALETTE.skyMid) },
        horizon: { value: new THREE.Color(PALETTE.horizon) },
        glow: { value: 1 },
        sunDir: { value: new THREE.Vector3(0, -1, 0) },
        sunCol: { value: new THREE.Color(0xffb070) },
        sunAmt: { value: 0 },
        flash: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top, mid, horizon, sunDir, sunCol; uniform float glow, sunAmt, flash;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 c = mix(mid, top, smoothstep(0.05, 0.55, h));
          c = mix(c, horizon * glow, pow(1.0 - clamp(abs(h) * 4.0, 0.0, 1.0), 3.0) * 0.55);
          float sd = max(dot(d, sunDir), 0.0);
          c += sunCol * (pow(sd, 5.0) * 0.55 + pow(sd, 40.0) * 0.8) * sunAmt;
          c += vec3(0.55, 0.6, 0.85) * flash * (0.35 + 0.65 * smoothstep(-0.05, 0.5, h)); // lightning
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.skyMat = skyMat;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMat);
    this.sky.renderOrder = -2;
    this.scene.add(this.sky);

    // Environment map from the sky so the car body picks up the pink horizon (only for ?mat=pbr: the
    // toon material, render/toon.js, computes the sky's light and reflections from the sky colours)
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat));
    this.envScene = envScene;
    if (!TOON) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      this.scene.environment = pmrem.fromScene(envScene, 0.02).texture;
      // the one environment level for every lit material (material.envMapIntensity is ignored when the
      // map comes from scene.environment); render/look.js `env` dims it further on matte things
      this.scene.environmentIntensity = 0.6;
      pmrem.dispose();
    }

    // stars
    const n = 900;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const th = hash(i, 7) * Math.PI * 2;
      const ph = 0.04 + hash(i, 8) * 0.9;
      pos.set([Math.cos(th) * Math.cos(ph) * 850, Math.sin(ph) * 850, Math.sin(th) * Math.cos(ph) * 850], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    // stars: round, of different sizes, twinkling (each at its own pace)
    const starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, depthWrite: false });
    this.starTime = { value: 0 };
    starMat.onBeforeCompile = (sh) => {
      sh.uniforms.uStarT = this.starTime;
      sh.vertexShader = 'uniform float uStarT;\nvarying float vTw;\n' + sh.vertexShader.replace(
        'gl_PointSize = size;',
        `float sh = fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453);
        float big = step(0.93, sh);
        gl_PointSize = size * (0.75 + 0.9 * sh * sh + 1.4 * big);
        vTw = 0.55 + 0.45 * sin(uStarT * (1.2 + 3.0 * sh) + sh * 60.0);
        vTw *= 0.7 + 0.6 * big;`,
      );
      sh.fragmentShader = 'varying float vTw;\n' + sh.fragmentShader.replace(
        '#include <tonemapping_fragment>',
        `gl_FragColor.rgb *= vTw;
        gl_FragColor.a *= 1.0 - smoothstep(0.25, 0.5, length(gl_PointCoord - 0.5));
        #include <tonemapping_fragment>`,
      );
    };
    this.stars = new THREE.Points(g, starMat);
    this.stars.renderOrder = -1.7; // behind the distant ridges too
    this.scene.add(this.stars);

    this.scene.fog = new THREE.Fog(PALETTE.fog, 110, AHEAD - 10);
    this.hemi = new THREE.HemisphereLight(0x6b4cff, 0x0a0614, 0.5);
    // the sky's key (moon at night, sun at dawn): colour / strength / direction from the sky keys
    // (Atmosphere). Not in the scene: main.js folds it into the one key light (render/Shadows.js), so
    // every lit shader has a single directional light (one set of tones, one shadow)
    this.keyLight = new THREE.DirectionalLight(0xb9c4ff, 0.35);
    this.keyLight.position.set(-30, 60, -80);
    this.scene.add(this.hemi);
  }

  // Far set pieces that ride with the camera (they read as "at the horizon").
  _skyPieces() {
    this.skyRig = new THREE.Group();
    this.scene.add(this.skyRig);

    // Moon + halo: the bass.
    // cool, dimmer moon with maria and craters (procedural canvas texture)
    // (no depth write: the cloud deck, drawn at the far plane, must be able to cover it)
    const moonMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.78, 0.84, 0.98), map: moonTexture(), fog: false, transparent: true, depthWrite: false });
    this.moon = new THREE.Mesh(new THREE.CircleGeometry(26, 48), moonMat);
    this.moon.position.set(-170, 95, -780);
    this.moon.lookAt(0, 0, 0);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: PALETTE.neonPink,
      map: radialTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), this.haloMat);
    this.halo.position.copy(this.moon.position).multiplyScalar(1.01);
    this.halo.lookAt(0, 0, 0);
    // drawn before the distant ridges (renderOrder -1, transparent, no depth write) so the moon and
    // its halo sit behind the mountains instead of on top of them
    this.halo.renderOrder = -1.6;
    this.moon.renderOrder = -1.5;
    this.skyRig.add(this.halo, this.moon);

    // Sun: rises over the sea in the outro.
    this.sun = new THREE.Mesh(new THREE.CircleGeometry(30, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.45, 0.85), fog: false, depthWrite: false }));
    this.sunHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffa060,
      map: radialTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.sunHalo = new THREE.Mesh(new THREE.PlaneGeometry(360, 360), this.sunHaloMat);
    this.skyRig.add(this.sunHalo, this.sun);

    // Skyline towers with red beacons: the off-beat hats.
    this.beacons = [];
    this.skyTowers = [];
    const beaconMat = (k) => {
      const m = new THREE.MeshBasicMaterial({ color: 0xff2a3a, fog: false });
      m.userData.k = k;
      return m;
    };
    const towers = [
      [-420, 120],
      [-360, 80],
      [-300, 150],
      [-250, 95],
      [260, 110],
      [330, 170],
      [400, 90],
    ];
    towers.forEach(([x, h], k) => {
      const t = makeTower(h + 40, this.mats);
      t.position.set(x, -40, -720 + (k % 3) * 25);
      const b = new THREE.Mesh(new THREE.SphereGeometry(2.6, 10, 8), beaconMat(k));
      b.position.y = h * 1.25 + 1 + 40;
      t.add(b);
      this.beacons.push(b);
      this.skyTowers.push(t);
      this.skyRig.add(t);
    });

    // Searchlights behind the horizon: the kick + bar changes. They sit behind the mountains:
    // solid peaks cover them by depth (far-plane depth, see makeSearchlightMaterial) and they draw
    // before the distant ridges (renderOrder -1), which paint over their feet.
    this.beamMats = [];
    this.beams = [];
    const bases = [-380, -230, -90, 120, 250, 390];
    bases.forEach((x, k) => {
      const mat = makeSearchlightMaterial({ behind: true });
      const beam = makeSearchlightBeam(mat);
      beam.renderOrder = -1.2;
      beam.position.set(x, -5, -700);
      beam.userData.k = k;
      this.beams.push(beam);
      this.beamMats.push(mat);
      this.skyRig.add(beam);
    });
  }

  _ground() {
    // Long strips that ride with the player; many Z segments so the bend shader can curve them.
    const zc = -(AHEAD - BEHIND) / 2;
    const segs = 160;
    this.ground = new Ground(this.scene, this.biomes);
    this.roadMat = makeRoadMaterial();
    const end = this.map.endDistance;
    this.roadMat.userData.uniforms.uEdgeGap.value.set(-10, 85, end - 115, end + 10); // = _lotGap
    const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2 + 1.2, STRIP_LEN, 1, segs).rotateX(-Math.PI / 2), this.roadMat);
    road.position.set(0, 0, zc);
    road.frustumCulled = false;
    road.receiveShadow = true;
    this.road = road;
    this.scene.add(road);
  }

  _props() {
    const map = this.map;

    // road edges: a low concrete parapet in 6 m sections with lights set into its road face
    // (public/models/roadside.glb, tools/blender/build_roadside.py; blocking boxes until it loads).
    // Part 0 = concrete, part 1 = its lights (theme accent): a light wave runs forward along them on
    // every kick.
    this.parapetMat = bendMaterial(new THREE.MeshStandardMaterial({ color: 0xb8b0a4, roughness: 0.85, vertexColors: false }));
    this.edges = new PropRow({
      parts: [new THREE.BoxGeometry(0.5, 0.75, 5.9).translate(0, 0.375, 0), new THREE.BoxGeometry(0.04, 0.05, 5.6).translate(-0.27, 0.18, 0)],
      materials: [this.parapetMat, neon.edge],
      max: 2 * 90,
      spacing: 6,
      variants: 2,
      brightMeshes: [1],
      place: (i, v, o) => {
        const side = v === 0 ? 1 : -1;
        if (this.inLot(i * 6, side) && this._lotGap(i * 6)) return false;
        o.position.set(side * (ROAD_HALF + 0.32), 0, 0);
        o.rotation.y = side > 0 ? 0 : Math.PI; // the lit face (-x in the model) towards the road
        return true;
      },
      bright: (s, i, v, c) => {
        const rel = s - c.D;
        const front = c.ph * 170; // wave front, metres ahead of the car
        const wave = c.kick ? Math.exp(-(((rel - front) / 12) ** 2)) * (1 - c.ph * 0.5) : 0;
        return (1.6 + c.pulse * 1.2 + wave * 7) * c.neonLevel;
      },
    });

    // street lamps both sides; heads flash on the off-beat hats
    const lp = makeLampParts();
    const lampPlace = (i, v, o) => {
      const side = v === 0 ? 1 : -1;
      const s = i * 32 + v * 16;
      if (this._lampInLot(s, side) || !this.biomes.at(s).lamps) return false;
      o.position.x = side * (ROAD_HALF + 2.6);
      o.rotation.y = side > 0 ? 0 : Math.PI;
      o.userData.dz = v * 16; // stagger sides
      return true;
    };
    this.lamps = new PropRow({ parts: [lp.pole, lp.arm], materials: [this.mats.pole, this.mats.pole], max: 40, spacing: 32, variants: 2, place: lampPlace });
    const halo = makeHalo();
    const cone = makeCone();
    this.lampHeads = new PropRow({
      parts: [lp.head, halo.geo, cone.geo],
      materials: [neon.lampHead, halo.mat, cone.mat],
      max: 40,
      spacing: 32,
      variants: 2,
      place: lampPlace,
      brightMeshes: [0, 1, 2], // head, halo, cone
      // alternate sides each off-beat: left on even beats, right on odd beats
      bright: (s, i, v, c) => (0.9 + c.hat * (((c.bi + v) & 1) === 0 ? 5.5 : 1.2)) * this.dawnOff(s, c.beat),
    });

    // palms: two rows per side, jittered
    const pp = makePalmParts();
    this.palms = new PropRow({
      parts: [pp.trunk, pp.crown],
      materials: [this.mats.silhouette, this.mats.silhouette],
      max: 4 * 40,
      spacing: 13,
      variants: 4,
      place: (i, v, o) => {
        const side = v % 2 === 0 ? 1 : -1;
        const row = v < 2 ? 0 : 1;
        if (hash(i, 11 + v) < 0.25) return false;
        if (this.inLot(i * 13, side)) return false;
        const pb = this.biomes.at(i * 13).palms;
        const dens = (side > 0 ? pb.R : pb.L)[row]; // share of the spots that get a palm
        if (!dens || hash(i, 21 + v) > dens) return false;
        o.position.x = side * (ROAD_HALF + 6 + row * 9 + hash(i, 3 + v) * 4);
        o.userData.dz = hash(i, 5 + v) * 8;
        const sc = 0.8 + hash(i, 9 + v) * 0.5;
        o.scale.set(sc, sc, sc);
        o.rotation.y = hash(i, 13 + v) * Math.PI;
        o.rotation.z = (hash(i, 17 + v) - 0.5) * 0.12;
        return true;
      },
    });

    const loc = createLocationProps(this);
    this.towerMat = loc.towerMat;
    this.locRows = loc.rows;
    this.rockMat = loc.rockMat;
    this.rows = [this.edges, this.lamps, this.lampHeads, this.palms, ...Object.values(loc.rows)];
    for (const row of this.rows) for (const m of row.meshes) this.scene.add(m);
    void map;
  }

  // gap in the right edge line where the car drives out of / into the lot (mirrored in uEdgeGap above)
  _lotGap(s) {
    const end = this.map.endDistance;
    return (s > -10 && s < 85) || (s > end - 115 && s < end + 10);
  }

  // public/models/environment.glb (tools/blender/build_environment.py): swap the blocking geometry of
  // the instanced rows for the Blender models. Their AO is baked into vertex colours.
  _loadEnvModels() {
    // the parapet: concrete (AO in vertex colours) + its lights
    new GLTFLoader().load(
      `${import.meta.env.BASE_URL}models/roadside.glb`,
      (gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const geo = (name) => {
          const o = gltf.scene.getObjectByName(name);
          const mesh = o?.isMesh ? o : o?.children.find((c) => c.isMesh);
          return mesh ? mesh.geometry.clone().applyMatrix4(mesh.matrixWorld) : null;
        };
        const body = crease(geo('Parapet_Body'), CREASE); // one tone per face, the same on every block
        const light = geo('Parapet_Light');
        if (body) {
          this.edges.meshes[0].geometry = body;
          this.parapetMat.vertexColors = !!body.attributes.color;
          this.parapetMat.needsUpdate = true;
        }
        if (light) {
          light.deleteAttribute('color');
          this.edges.meshes[1].geometry = light;
        }
        // railing on the parapet (cliff edge, bridge): posts + lower tube (metal, AO) and the top rail
        const rPost = crease(geo('Rail_Post'), CREASE);
        const rBar = geo('Rail_Bar');
        if (rPost && rBar) {
          rBar.deleteAttribute('color');
          const rails = this.locRows.rails;
          rails.meshes[0].geometry = rPost;
          rails.meshes[0].material = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x8a8c98, vertexColors: !!rPost.attributes.color, metalness: 0.6, roughness: 0.4 }));
          rails.meshes[1].geometry = rBar;
        }
        // street lamp: pole + arm + housing in one (metal, AO), the lens is the glowing head
        const pole = crease(geo('Lamp_Pole'), CREASE);
        const lens = geo('Lamp_Head');
        if (pole && lens) {
          lens.deleteAttribute('color');
          this.lamps.meshes[0].geometry = pole;
          this.lamps.meshes[0].material = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x5a5c6a, vertexColors: !!pole.attributes.color, metalness: 0.5, roughness: 0.45 }));
          this.lamps.meshes[1].geometry = new THREE.BufferGeometry();
          this.lampHeads.meshes[0].geometry = lens;
          // halo and cone hang from the real lens
          lens.computeBoundingBox();
          lens.boundingBox.getCenter(glowUniforms.uAnchor.value);
          const [hx, hy, hz] = glowUniforms.uAnchor.value.toArray();
          const cg = this.lampHeads.meshes[2].geometry; // the rain cone
          cg.translate(hx + 2.0, 0, hz);
          cg.scale(1, (hy - 0.1) / 7.6, 1);
        }
        // palm: trunk (bark, AO) + crown (double-sided fronds, AO); the end lot's palms share it
        const trunk = geo('Palm_Trunk');
        const crown = geo('Palm_Crown');
        if (trunk && crown) {
          const std = (color, o = {}) => bendMaterial(new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: 0.8, ...o }));
          this.palms.meshes[0].geometry = trunk;
          this.palms.meshes[0].material = std(0x5a4636, { roughness: 0.9 });
          this.palms.meshes[1].geometry = crown;
          this.palms.meshes[1].material = std(0x2f6a4e, { roughness: 0.7, side: THREE.DoubleSide });
          const lotPalms = this.endLot.userData.palmMeshes;
          if (lotPalms) for (const k of [0, 1]) Object.assign(lotPalms[k], { geometry: this.palms.meshes[k].geometry, material: this.palms.meshes[k].material });
        }
      },
      undefined,
      (e) => console.warn('roadside models failed, keeping blocking', e),
    );
    // (environment.glb is retired: palms, lamps come from roadside.glb, the power-line pole from
    // firstpart.glb, see PowerLines.js)
  }

  setWetness(w) {
    this._wet = w;
    this.roadMat.userData.uniforms.uWet.value = w;
    glowUniforms.uCone.value.x = THREE.MathUtils.smoothstep(w, 0.15, 0.8); // light cones only in real rain
  }

  // a rock face at both ends of every tunnel (the exit one turned round)
  _portals() {
    this.portals = [];
    for (const t of this.biomes.tunnels) {
      for (const [s, out] of [[t.s0, false], [t.s1, true]]) {
        const p = makePortal(this.rockMat);
        if (out) p.rotation.y = Math.PI;
        p.userData.s = s;
        this.portals.push(p);
        this.scene.add(p);
      }
    }
  }

  _lots() {
    this.startLot = makeGasStation(this.mats, PARK_X, this.map, this.roadMat); // its exit lane is road asphalt
    this.endLot = makeEndLot(this.mats, PARK_X, this.map);
    this.scene.add(this.startLot, this.endLot);
  }

  update(D, camera, c) {
    const ctx = { ...c, D };
    this.locRows.tunnelLeds._beat = c.beat;
    for (const row of this.rows) row.update(D, this.dummy, ctx);
    this.powerLines.update(D, c.t, c.beat, this.dummy);

    // lots: visible only near their position
    const end = this.map.endDistance;
    this.startLot.position.z = D;
    // hidden once all of it is behind the camera (its exit lane reaches ~175 m ahead of its origin):
    // kept on, its 4 point lights were shaded on every lit pixel and its ~250 draw calls ran all
    // through the serpentine
    this.startLot.visible = D < START_LOT_REACH + BEHIND + 15;
    if (this.startLot.visible) this.startLot.userData.update({ ...c, wet: this._wet ?? 0.5 });
    this.endLot.position.z = D - end;
    this.endLot.visible = end - D < AHEAD + 40;
    if (this.endLot.visible) this.endLot.userData.update(c, this.dawnOff);

    // tunnel portals
    this.portals.forEach((p) => {
      const rel = p.userData.s - D;
      p.visible = rel > -40 && rel < AHEAD + 20;
      p.position.z = -rel;
    });

    this.ground.update(D, c.t, camera);
    this.mountains.update(D, this.dummy, { mid: this.skyMat.uniforms.mid.value, hor: this.skyMat.uniforms.horizon.value });
    this._updateLampLight(D, c);
    this.harp.update(c.t, D, c.beat);
    this.bridgeLife.update(c.t, D, c.beat, c, this.dummy);
    this.ropeway.update(c, D);
    this.coastLife.update(c, D, camera);
    this.shoreLife.update(c, D, camera, this.dummy); // (after the coast: both set the sea's reflections)
    this.vignettes.update(c, D, camera, this.dummy);
    this.tunnelLights.update(D, () => 90 * (0.8 + c.pulse * 0.8));
    // the 2 real point lights go to whichever virtual ones are on (the lots and the tunnel never overlap)
    const pool = this.lightPool;
    pool.begin();
    for (const v of this.startLot.userData.lights ?? []) pool.add(v);
    for (const v of this.endLot.userData.lights ?? []) pool.add(v);
    for (const { L } of this.tunnelLights.lights) pool.add(L);
    pool.end();
    this.roadMat.userData.uniforms.uD.value = D;
    this.billboards.update(c.t, D);
    // the windows flare up with the drop
    this.towerMat.userData.uniforms.uWin.value = (0.75 + c.pulse * 0.5) * (1 + 3 * (c.dropFlash || 0));
    this.towerMat.userData.uniforms.uHat.value = c.hat;

    // Curves and hills per location (serpentine on the cliff, straight downtown), eased by distance
    // so changing biome never jerks the horizon; the road straightens out near the lots.
    const ahead = this.biomes.at(D + 220);
    const dD = Math.abs(D - this._lastD);
    this._curve = dD > 200 ? ahead.curve : this._curve + (ahead.curve - this._curve) * (1 - Math.exp(-dD / 160));
    this._serp = (this._serp ?? 0) + ((ahead.serpentine ?? 0) - (this._serp ?? 0)) * (dD > 200 ? 1 : 1 - Math.exp(-dD / 160));
    this._hill = (this._hill ?? 0) + ((ahead.hill ?? 0) - (this._hill ?? 0)) * (dD > 200 ? 1 : 1 - Math.exp(-dD / 160));
    this._lastD = D;
    const calm = Math.min(1, Math.max(0, (D - 60) / 200)) * Math.min(1, Math.max(0, (end - D - 60) / 300));
    // two smooth sweeps everywhere + a fast, deep left-right swing on the cliff serpentine (hairpin
    // after hairpin); all terms are sines of distance, so even the tight bends ease in and out
    // while the lighthouse stands far out ahead the road holds still (CoastLife lhBend, from inside
    // the tunnel): at that distance the smallest change of bend would slide it across the sea
    const lhK = this.coastLife.lhBend(D);
    const cx =
      ((Math.sin(D / 260) * 0.00026 + Math.sin(D / 113 + 1.3) * 0.0001) * this._curve * (1 - lhK) +
        (Math.sin(D / 92) * 0.00062 + Math.sin(D / 41 + 0.4) * 0.00016) * this._serp) *
      calm;
    // gentle rolling hills, plus a steady climb where a biome has one (the serpentine goes up into
    // the clouds towards the tunnel); the climb breathes a little so it never looks like a ramp
    const cy =
      ((Math.sin(D / 610 + 0.7) * 0.00006 * (1 - lhK) - 0.00002) * Math.min(1, this._curve) + // (still for the lighthouse too)
        this._hill * (0.00016 + Math.sin(D / 170) * 0.00004)) * calm;
    bendUniforms.uBend.value.set(cx, cy);

    this.atmo.update(c.beat, D);
    this.sky.position.copy(camera.position);
    this.stars.position.copy(camera.position);
    this.skyRig.position.set(camera.position.x, 0, camera.position.z);
    this._updateSkyline(D);

    this._updateSky(c);
    this.skyLife.update(c, D, camera);
    this.birds.update(c, D);
    this.clouds.update(c, D, camera, this.atmo, this.skyMat.uniforms, this.keyLight, this.beams, this.skyMat.uniforms.flash.value);
  }

  // the far skyline is the city: none along the coast (village, lighthouse, sea cliffs). The towers
  // are gone when we come out of the first tunnel and rise again over the horizon as the bridge nears.
  _updateSkyline(D) {
    const c0 = this.biomes.byId('coast').s0;
    const c1 = this.biomes.byId('bridge').s0;
    const ss = THREE.MathUtils.smoothstep;
    const k = ss(D, c0 - 140, c0 - 20) * (1 - ss(D, c1 - 520, c1 - 60)); // 1 = hidden
    for (const t of this.skyTowers) {
      t.visible = k < 0.995;
      t.scale.y = Math.max(0.001, 1 - k);
    }
  }

  // street lamp light (render/stylize.js): which of the next LAMP_N lamps of each row exist and are on,
  // the row brightness (the heads flash on the off-beat hats, left and right in turn) and the colour
  _updateLampLight(D, c) {
    const u = lookUniforms;
    const i0 = Math.floor((D - BEHIND - 16) / 32);
    u.uStLampP.value.x = i0;
    u.uStLampP.value.y = D;
    for (let k = 0; k < LAMP_N; k++) {
      const i = i0 + k;
      const on = u.uStLampOn.value[k];
      for (let v = 0; v < 2; v++) {
        const s = i * 32 + v * 16;
        const ok = !this._lampInLot(s, v === 0 ? 1 : -1) && this.biomes.at(s).lamps;
        on.setComponent(v, ok ? this.dawnOff(s, c.beat) : 0);
      }
    }
    u.uStLampP.value.z = 1 + c.hat * ((c.bi & 1) === 0 ? 2.0 : 0.6);
    u.uStLampP.value.w = 1 + c.hat * ((c.bi & 1) === 1 ? 2.0 : 0.6);
    // the light is warm sodium in both themes (the theme's window channel), only tinted by the head's
    // colour: warm pools against the pink / amber neon of the parapets
    u.uStLampCol.value.copy(ch.window).lerp(neon.lampHead.userData.baseColor, 0.2);
  }

  _updateSky(c) {
    this.starTime.value = c.t;
    // bass -> moon halo + horizon
    const b = c.bassSmooth;
    // cool blue-white halo; the bass still breathes it, but gently
    this.haloMat.color.set(0x8fa6ff).multiplyScalar(0.12 + b * 0.45 + c.bassHit * 0.25);
    this.halo.scale.setScalar(0.75 + b * 0.3 + c.bassHit * 0.08);
    this.skyMat.uniforms.glow.value = 0.75 + b * 0.75;

    // hats -> tower beacons (slow aviation blink when there are no hats)
    for (const m of this.beacons) {
      const k = m.material.userData.k;
      const idle = Math.sin((c.t + k * 0.37) * 2.2) > 0.6 ? 1.5 : 0.25;
      const hatOn = c.hat * (((c.bi + k) & 1) === 0 ? 7 : 3);
      m.material.color.setRGB(1, 0.16, 0.22).multiplyScalar(Math.max(idle * (1 - c.hatLevel), hatOn + 0.3 * c.hatLevel));
    }

    // kick -> searchlights; they re-aim on every bar downbeat
    const bar = Math.floor(c.beat / 4);
    const inBar = c.beat / 4 - bar;
    const swing = smooth(Math.min(1, inBar * 4)); // move during the first beat of the bar
    this.beams.forEach((beam, k) => {
      const a0 = aim(bar - 1, k);
      const a1 = aim(bar, k);
      beam.rotation.z = a0.z + (a1.z - a0.z) * swing;
      beam.rotation.x = a0.x + (a1.x - a0.x) * swing;
      this.beamMats[k].uniforms.uI.value = c.beamLevel * (0.25 + c.pulse * 0.9) * themed(0.6, 0.5); // soft: a glow over the town, not a rave
    });
  }
}

const DAWN_STUTTER = [0.3, 1.2, 0.15, 0.8, 0.05];

function smooth(x) {
  return x * x * (3 - 2 * x);
}
function aim(bar, k) {
  return { z: (hash(bar, 40 + k) - 0.5) * 0.9, x: -0.15 + (hash(bar, 60 + k) - 0.5) * 0.3 };
}

// moon disc: soft limb darkening, darker maria, a few craters with bright rims
function moonTexture() {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const base = g.createRadialGradient(N * 0.45, N * 0.42, 0, N / 2, N / 2, N / 2);
  base.addColorStop(0, '#ffffff');
  base.addColorStop(0.8, '#e2e6f0');
  base.addColorStop(1, '#b9bfd0');
  g.fillStyle = base;
  g.beginPath();
  g.arc(N / 2, N / 2, N / 2 - 1, 0, Math.PI * 2);
  g.fill();
  g.save();
  g.clip();
  g.filter = 'blur(6px)';
  for (const [x, y, r] of [[0.38, 0.36, 0.2], [0.58, 0.3, 0.13], [0.62, 0.55, 0.17], [0.4, 0.62, 0.11], [0.3, 0.48, 0.09]]) {
    g.fillStyle = 'rgba(120,130,160,0.45)';
    g.beginPath();
    g.ellipse(x * N, y * N, r * N, r * N * 0.8, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.filter = 'none';
  for (let k = 0; k < 26; k++) {
    const x = (0.15 + rnd() * 0.7) * N;
    const y = (0.15 + rnd() * 0.7) * N;
    const r = (0.008 + rnd() ** 2 * 0.045) * N;
    g.fillStyle = 'rgba(110,118,145,0.5)';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = Math.max(1, r * 0.25);
    g.beginPath();
    g.arc(x - r * 0.15, y - r * 0.15, r, Math.PI * 0.9, Math.PI * 1.9);
    g.stroke();
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
