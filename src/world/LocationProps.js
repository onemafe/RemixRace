// Biome-specific props (blocking): cliff rocks, guard rails, the tunnel, downtown towers + neon signs,
// and the tunnel portals. All are PropRows placed by road distance, enabled per biome.
import * as THREE from 'three';
import { patchBend, bendMaterial } from '../render/bend.js';
import { glowMat, loadParts, neon, partOf, partsGroup, radialTexture, groundBanded } from './Factories.js';
import { ROAD_HALF, PropRow, hash } from './road.js';
import { ch } from '../theme.js';
import { whiteAlphaTexture } from '../render/canvasTex.js';

const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));

// ---------- downtown tower material: lit windows computed in the shader ----------
// Window grid in the tower's own metres (instance scale), so windows don't slide as the world moves.
// uWin = overall window level (kick pulse), uHat = some windows flash on the off-beat hats.
export function makeTowerMaterial() {
  const mat = new THREE.MeshBasicMaterial({ color: 0x0b0a18 });
  mat.userData.uniforms = { uWin: { value: 1 }, uHat: { value: 0 }, uWinAlt: { value: ch.windowAlt } };
  mat.onBeforeCompile = (sh) => {
    patchBend(sh);
    Object.assign(sh.uniforms, mat.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vLoc; varying vec3 vNrm; flat varying float vId;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vLoc = position * sc;
        vNrm = normal;
        vId = float(gl_InstanceID);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWin, uHat;
        uniform vec3 uWinAlt;
        varying vec3 vLoc; varying vec3 vNrm; flat varying float vId;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }`,
      )
      .replace(
        '#include <tonemapping_fragment>',
        `if (abs(vNrm.y) < 0.5) {
          float u = abs(vNrm.x) > 0.5 ? vLoc.z : vLoc.x;
          vec2 cell = floor(vec2(u / 2.2, vLoc.y / 3.0));
          vec2 f = fract(vec2(u / 2.2, vLoc.y / 3.0));
          // anti-aliased windows: far away (cell smaller than a pixel) they fade to their average
          // brightness instead of shimmering
          vec2 fw = fwidth(vec2(u / 2.2, vLoc.y / 3.0));
          float near = 1.0 - smoothstep(0.25, 0.7, max(fw.x, fw.y));
          vec2 aa = fw * 0.75 + 1e-4;
          float win = smoothstep(0.25 - aa.x, 0.25 + aa.x, f.x) * smoothstep(0.75 + aa.x, 0.75 - aa.x, f.x)
                    * smoothstep(0.3 - aa.y, 0.3 + aa.y, f.y) * smoothstep(0.72 + aa.y, 0.72 - aa.y, f.y);
          float h = h21(cell + vId * 7.31);
          float lit = step(0.74, h);
          vec3 wc = mix(vec3(1.0, 0.66, 0.5), uWinAlt, step(0.7, h21(cell * 1.7 + vId))); // the odd window lit in the theme's tint
          float flash = step(0.94, h) * uHat * 1.2;
          float sharp = win * lit * (0.32 * uWin + flash);
          float avg = 0.21 * 0.26 * 0.32 * uWin;
          gl_FragColor.rgb += wc * mix(avg, sharp, near) * step(3.0, vLoc.y);
        }
        #include <tonemapping_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'tower-windows';
  return mat;
}

// ---------- house window panes: each pane carries its own random number in its vertex colour (R, G;
// tools/blender/build_downtown.py). Lit or dark per pane and per house (instance), warm or the theme's
// tint; the lit ones breathe with the kick (uWin) and a few flash on the off-beat hats (uHat) - the
// same uniforms as the tower windows.
export function makeHouseWindowMaterial(towerMat) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide });
  const u = towerMat.userData.uniforms;
  mat.userData.uniforms = { uWin: u.uWin, uHat: u.uHat, uWinAlt: u.uWinAlt, uWarm: { value: ch.window } };
  mat.onBeforeCompile = (sh) => {
    patchBend(sh);
    Object.assign(sh.uniforms, mat.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nflat varying float vId;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvId = float(gl_InstanceID);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWin, uHat;
        uniform vec3 uWinAlt, uWarm;
        flat varying float vId;`,
      )
      .replace(
        '#include <color_fragment>',
        `float h = fract(vColor.r * 13.37 + vColor.g * 7.11 + vId * 0.6180339);
        float lit = step(0.5, h);
        vec3 wc = mix(uWarm, uWinAlt, step(0.82, fract(vColor.g * 5.3 + vId * 0.37)));
        float flash = step(0.93, h) * uHat * 1.4;
        vec3 dark = vec3(0.07, 0.065, 0.09);
        diffuseColor.rgb = mix(dark, wc * (0.85 * uWin + flash), lit);`,
      );
  };
  mat.customProgramCacheKey = () => 'house-windows';
  return mat;
}

export function createLocationProps(world) {
  const { biomes, mats } = world;
  const at = (s) => biomes.at(s);
  const rockMat = std({ color: 0x1b1630, roughness: 0.95 });
  const towerMat = makeTowerMaterial();
  neon.tunnel = glowMat(0xffe4f2, 1);
  neon.sign = neon.sign || glowMat('accent', 3);
  neon.signCyan = glowMat('second', 1);
  const unitBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const rows = {};

  // --- cliff: rock wall on the left (the serpentine) or on the right (the sea cliff along the coast),
  // two layers of tilted blocks ---
  rows.rocks = new PropRow({
    parts: [unitBox],
    materials: [rockMat],
    max: 2 * 60,
    spacing: 9,
    variants: 2,
    place: (i, v, o) => {
      const s = i * 9;
      const b = at(s);
      if (!b.rocksL && !b.rocksR) return false;
      const side = b.rocksL ? -1 : 1;
      const w = 8 + hash(i, 70 + v) * 10;
      const h = v === 0 ? 9 + hash(i, 71) * 14 : 26 + hash(i, 72) * 24;
      o.position.x = side * (ROAD_HALF + 6 + v * 12 + w / 2 + hash(i, 73 + v) * 3);
      o.position.y = -2;
      o.scale.set(w, h + 2, 10 + hash(i, 74 + v) * 6);
      o.rotation.set((hash(i, 75 + v) - 0.5) * 0.15, hash(i, 76 + v) * 0.8, (hash(i, 77 + v) - 0.5) * 0.25);
      o.userData.dz = hash(i, 78 + v) * 4;
      return true;
    },
  });

  // --- spruces along the mountain road (both sides) and in front of the cliff rocks (left) ---
  rows.spruces = new PropRow({
    parts: [new THREE.ConeGeometry(1.6, 6.5, 7).translate(0, 3.25, 0)],
    materials: [std({ color: 0x14202a, roughness: 0.95 })],
    max: 4 * 50,
    spacing: 11,
    variants: 4,
    place: (i, v, o) => {
      const s = i * 11;
      const b = at(s);
      const side = v % 2 === 0 ? 1 : -1;
      const row = v < 2 ? 0 : 1;
      if (b.id !== 'boulevard' && !(b.id === 'cliff' && side < 0)) return false;
      if (hash(i, 300 + v) < (row ? 0.35 : 0.5) || world.inLot(s, side)) return false;
      o.position.x = side * (ROAD_HALF + (b.id === 'cliff' ? 3.6 : 5 + row * 10) + hash(i, 301 + v) * (b.id === 'cliff' ? 1.5 : 7));
      o.userData.dz = hash(i, 302 + v) * 9;
      const sc = 0.75 + hash(i, 303 + v) * 0.7;
      o.scale.set(sc, sc * (0.9 + hash(i, 304 + v) * 0.3), sc);
      o.rotation.y = hash(i, 305 + v) * 6.28;
      return true;
    },
  });
  // Blender models (firstpart.glb): the boulder (a unit box, scaled per rock as before) and the spruce
  loadParts('firstpart.glb').then((parts) => {
    const rock = partOf(parts, 'Rock_Stone');
    if (rock) {
      rows.rocks.meshes[0].geometry = rock.geometry;
      rows.rocks.meshes[0].material = std({ color: 0x5a5560, roughness: 0.95, vertexColors: !!rock.geometry.attributes.color });
    }
    const spruce = partOf(parts, 'Spruce_Pine');
    if (spruce) {
      rows.spruces.meshes[0].geometry = spruce.geometry;
      rows.spruces.meshes[0].material = spruce.material;
    }
  });

  // --- guard rails (cliff edge, bridge): a metal railing on top of the road-edge parapet, in the
  // parapet's 6 m sections and at its position (World.edges); the top rail glows faintly (theme
  // reflector colour). Blocking boxes until roadside.glb loads (Rail_Post / Rail_Bar, World.js).
  const post = new THREE.BoxGeometry(0.07, 0.46, 0.07).translate(0, 0.78 + 0.23, 0);
  const rail = new THREE.BoxGeometry(0.08, 0.08, 6).translate(0, 0.78 + 0.42, 0);
  rows.rails = new PropRow({
    parts: [post, rail],
    materials: [mats.pole, neon.reflector],
    max: 2 * 90,
    spacing: 6,
    variants: 2,
    place: (i, v, o) => {
      const b = at(i * 6);
      const side = v === 0 ? 1 : -1;
      if (!b.rail || !b.rail[side > 0 ? 'R' : 'L']) return false;
      o.position.x = side * (ROAD_HALF + 0.32); // = the parapet
      o.rotation.y = side > 0 ? 0 : Math.PI;
      return true;
    },
  });

  // --- tunnel: a bored rock tube with the portal mouth's profile (straight sides up to the springing,
  // then the arch), so the mouth's rock and the inside meet without a gap. Chunky rock facets above a
  // smooth concrete kerb; two light strips that strobe with the kick wave ---
  const { geos: tubeGeos, wallX: TUBE_X, apexY: TUBE_TOP } = tunnelTubeGeometries(3);
  const tubeMat = std({ color: 0xffffff, vertexColors: true, roughness: 0.95, flatShading: true, side: THREE.DoubleSide });
  // a 6 m piece only where it lies wholly inside the tunnel: the portal slabs (14 m deep) cover the ends
  const inTube = (i) => {
    const t = biomes.tunnelNear(i * 6);
    return !!t && i * 6 - 3 >= t.s0 && i * 6 + 3 <= t.s1;
  };
  // three variants of the piece (same end rings, so any two join), each also used turned round
  tubeGeos.forEach((g, k) => {
    rows[k ? `tunnel${k}` : 'tunnel'] = new PropRow({
      parts: [g],
      materials: [tubeMat],
      max: 90,
      spacing: 6,
      place: (i, v, o) => {
        if (!inTube(i) || Math.floor(hash(i, 600) * tubeGeos.length) !== k) return false;
        if (hash(i, 601) < 0.5) o.rotation.y = Math.PI;
        return true;
      },
    });
  });
  // lighting: a central line of warm sodium lights in the crown (each is also a real point light,
  // see World.tunnelLights) + two LED bands on each wall (one along the kerb, one on a rock ledge).
  // The bands change colour every bar (pink / cyan / violet / amber) and a bright wave races forward
  // along them on every kick.
  const sodium = glowMat(0xffa040, 1);
  rows.tunnelCeil = new PropRow({
    parts: [new THREE.BoxGeometry(0.9, 0.1, 2.2).translate(0, TUBE_TOP - 0.15, 0)],
    materials: [sodium],
    max: 90,
    spacing: 6,
    brightMeshes: [0],
    place: inTube,
    bright: (s, i, v, c) => 2.4 + c.pulse * 1.2,
  });
  const band = (x, y) => new THREE.BoxGeometry(0.12, 0.16, 6.02).translate(x, y, 0);
  const ledMat = glowMat(0xffffff, 1);
  const BAR_COLS = [ch.accent, ch.second, ch.third, new THREE.Color(0xffb347)]; // live channels (read only)
  const LX = TUBE_X - 0.05;
  rows.tunnelLeds = new PropRow({
    parts: [band(-LX, 1.3), band(LX, 1.3), band(-LX, TUBE_LEDGE), band(LX, TUBE_LEDGE)],
    materials: [ledMat, ledMat, ledMat, ledMat],
    max: 90,
    spacing: 6,
    brightMeshes: [0, 1, 2, 3],
    place: inTube,
    bright: (s, i, v, c) => {
      const rel = s - c.D;
      const front = c.ph * 140;
      const wave = c.kick ? Math.exp(-(((rel - front) / 10) ** 2)) : 0;
      return 0.9 + c.pulse * 0.6 + wave * 6;
    },
  });
  rows.tunnelLeds.colorOf = () => BAR_COLS[Math.floor((rows.tunnelLeds._beat ?? 0) / 4) % BAR_COLS.length];
  // light pools on the asphalt under each ceiling lamp
  rows.tunnelPools = new PropRow({
    parts: [new THREE.PlaneGeometry(9, 5).rotateX(-Math.PI / 2).translate(0, 0.04, 0)],
    materials: [groundBanded(glowMat(0xffa040, 0.12, { map: radialTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))],
    max: 90,
    spacing: 6,
    place: inTube,
  });

  // --- downtown: a street of 5-9 storey town houses (tools/blender/build_downtown.py ->
  // downtown.glb, four types, 23 m along the road, fronts at ROAD_HALF + 7), and a lower skyline
  // behind them. Until the houses load, the old blocking towers stand in for the near rows.
  const town = { ready: false };
  const HOUSE_SPACING = 24;
  const HOUSE_TYPES = ['HouseA', 'HouseB', 'HouseC', 'HouseD'];
  const houseAt = (i, v) => {
    if (!at(i * HOUSE_SPACING).buildings || hash(i, 301 + v) < 0.06) return null; // now and then a gap
    return HOUSE_TYPES[Math.floor(hash(i, 300 + v) * HOUSE_TYPES.length)];
  };
  const towerDims = (i, v) => {
    const far = v >= 2;
    const w = 12 + hash(i, 80 + v) * 14;
    const d = 14 + hash(i, 81 + v) * 14;
    // far row: a skyline of taller blocks just behind the street (no more glass skyscrapers)
    const h = far ? 30 + hash(i, 82 + v) ** 2 * 22 : 22 + hash(i, 83 + v) ** 2 * 110;
    const inner = ROAD_HALF + 7 + (far ? 34 : hash(i, 84 + v) * 4);
    return { w, d, h, inner, skip: hash(i, 85 + v) < (far ? 0.25 : 0.12) };
  };
  rows.towers = new PropRow({
    parts: [unitBox],
    materials: [towerMat],
    max: 4 * 30,
    spacing: 26,
    variants: 4,
    place: (i, v, o) => {
      if (!at(i * 26).buildings) return false;
      if (town.ready && v < 2) return false; // the houses have taken the street
      const T = towerDims(i, v);
      if (T.skip) return false;
      const side = v % 2 === 0 ? 1 : -1;
      o.position.x = side * (T.inner + T.w / 2);
      o.scale.set(T.w, T.h, T.d);
      return true;
    },
  });
  // blocking only: vertical neon tubes on the near towers (pink on the kick, the theme's white on the hats)
  rows.signs = new PropRow({
    parts: [new THREE.BoxGeometry(0.6, 1, 0.6).translate(0, 0.5, 0)],
    materials: [glowMat(0xffffff, 1)],
    max: 2 * 30,
    spacing: 26,
    variants: 2,
    brightMeshes: [0],
    place: (i, v, o) => {
      if (town.ready || !at(i * 26).buildings) return false;
      const T = towerDims(i, v);
      if (T.skip || hash(i, 90 + v) < 0.35) return false;
      const side = v === 0 ? 1 : -1;
      o.position.set(side * (T.inner - 0.3), 6 + hash(i, 91 + v) * 6, 0);
      o.scale.set(1, Math.min(T.h - 10, 10 + hash(i, 92 + v) * 22), 1);
      o.userData.dz = T.d / 2 - 0.4;
      return true;
    },
    bright: (s, i, v, c) => (hash(i, 93 + v) < 0.5 ? 1.1 + c.pulse * 0.9 : 0.9 + c.hat * 1.2),
  });
  // sign colours: alternate pink / cyan per instance (fixed), multiplied by the bright() value
  const pink = ch.accent;
  const cyan = ch.second;
  rows.signs.colorOf = (i, v) => (hash(i, 93 + v) < 0.5 ? pink : cyan);

  // the houses: per type a row with walls / windows / shop windows / shop names (accent, on the kick)
  // and a row with the blade signs and marquee bulbs (the theme's white, on the hats)
  const houseWin = makeHouseWindowMaterial(towerMat);
  const shopMat = glowMat('window', 1.2);
  const signMat = glowMat('accent', 2.4);
  const sign2Mat = glowMat('second', 1.6);
  const empty = () => new THREE.BufferGeometry();
  const housePlace = (type) => (i, v, o) => {
    if (!town.ready || houseAt(i, v) !== type) return false;
    const side = v === 0 ? 1 : -1;
    o.position.x = side * (ROAD_HALF + 7 + 7);
    if (side < 0) o.rotation.y = Math.PI; // modelled with the front to -x
    return true;
  };
  const houseRows = {};
  for (const type of HOUSE_TYPES) {
    const main = new PropRow({
      parts: [empty(), empty(), empty(), empty()],
      materials: [mats.paint, houseWin, shopMat, signMat],
      max: 2 * 12,
      spacing: HOUSE_SPACING,
      variants: 2,
      brightMeshes: [3],
      place: housePlace(type),
      bright: (s, i, v, c) => 0.8 + c.pulse * 0.9,
    });
    const blade = new PropRow({
      parts: [empty()],
      materials: [sign2Mat],
      max: 2 * 12,
      spacing: HOUSE_SPACING,
      variants: 2,
      brightMeshes: [0],
      place: housePlace(type),
      bright: (s, i, v, c) => 0.7 + c.hat * 1.3 + hash(i, 310 + v) * 0.3,
    });
    rows[`house${type}`] = main;
    rows[`blade${type}`] = blade;
    houseRows[type] = { main, blade };
  }
  // street furniture on the pavements between the road and the shop fronts (left side turned round):
  // mast-arm traffic lights (green on, a touch brighter on the kick), bus stops and flower kiosks
  // with lit windows and names
  const goMat = glowMat(0x40ff90, 1.6);
  const street = {
    TrafficLight: { spacing: 130, dz: 0, x: ROAD_HALF + 0.9, glow: { GlowGo: goMat }, bright: 'GlowGo' },
    BusStop: { spacing: 170, dz: 64, x: ROAD_HALF + 4.6, glow: { GlowAd: shopMat, GlowSign: signMat }, bright: null },
    Kiosk: { spacing: 110, dz: 33, x: ROAD_HALF + 4.3, glow: { GlowAd: shopMat, GlowSign: signMat }, bright: null },
  };
  const streetRows = {};
  for (const [name, st] of Object.entries(street)) {
    const glowNames = Object.keys(st.glow);
    const row = new PropRow({
      parts: [empty(), ...glowNames.map(() => empty())],
      materials: [mats.paint, ...glowNames.map((g) => st.glow[g])],
      max: 8,
      spacing: st.spacing,
      variants: 1,
      brightMeshes: st.bright ? [1 + glowNames.indexOf(st.bright)] : [],
      place: (i, v, o) => {
        if (!town.ready || !at(i * st.spacing + st.dz).buildings) return false;
        const side = (name === 'TrafficLight' ? i % 2 === 0 : hash(i, 320 + name.length) < 0.5) ? 1 : -1;
        o.position.x = side * st.x;
        if (side < 0) o.rotation.y = Math.PI;
        o.userData.dz = st.dz;
        return true;
      },
      bright: st.bright ? (s, i, v, c) => 1 + c.pulse * 0.4 : null,
    });
    rows[`street${name}`] = row;
    streetRows[name] = { row, glowNames };
  }
  loadParts('downtown.glb').then((parts) => {
    for (const [name, { row, glowNames }] of Object.entries(streetRows)) {
      const body = partOf(parts, `${name}_Paint`);
      if (!body) continue;
      row.meshes[0].geometry = body.geometry;
      row.meshes[0].material = body.material;
      glowNames.forEach((g, k) => {
        const p = partOf(parts, `${name}_${g}`);
        if (p) row.meshes[k + 1].geometry = p.geometry;
      });
    }
  });
  loadParts('downtown.glb').then((parts) => {
    let ok = true;
    for (const type of HOUSE_TYPES) {
      const { main, blade } = houseRows[type];
      ['Paint', 'Win', 'GlowShop', 'GlowSign'].forEach((m, k) => {
        const p = partOf(parts, `${type}_${m}`);
        if (!p) return void (k < 2 && (ok = false));
        main.meshes[k].geometry = p.geometry;
        if (k === 0) main.meshes[k].material = p.material;
      });
      const b = partOf(parts, `${type}_GlowSign2`);
      if (b) blade.meshes[0].geometry = b.geometry;
    }
    town.ready = ok;
  });

  // --- the beach town: low pastel houses on the sand on the right, from the end of the city up to the
  // end lot (tools/blender/build_beachtown.py -> beachtown.glb), same parts as the city houses
  const beach = { ready: false };
  const BEACH_SPACING = 23; // the stretch is short (~190 m): a close-set row, and a second one behind
  const BEACH = {
    // front (towards the road) 23 m out, behind the palms, lamps and power lines; d = depth, porch / deck
    BeachA: { x: 23 + 5 + 2.4 }, // cottage with a porch
    BeachB: { x: 23 + 6 }, // deco apartments
    BeachC: { x: 23 + 4.5 + 3.3 }, // surf shop with a deck
  };
  const lotStart = world.map.endDistance - 150; // the end lot's pad begins ~125 m before our stall
  // the same houses make the fishing village on the dunes along the first half of the coast (right of
  // the road, across from the lighthouse): looser, with gaps, and not before the tunnel's rock face
  const coastB = biomes.byId('coast');
  const village = (s) => at(s).id === 'coast' && s > coastB.s0 + 70;
  // and the first houses of the town on the waterfront where the bridge comes down (right of the road,
  // across from the quay), clear of the abutment
  const quayB = biomes.byId('quay');
  const quayTown = (s) => at(s).id === 'quay' && s > quayB.s0 + 30;
  const beachAt = (i, v) => {
    const s = i * BEACH_SPACING + (v ? 11 : 0);
    if (quayTown(s)) {
      if (hash(i, 346 + v) < (v ? 0.25 : 0.1)) return null;
    } else if (village(s)) {
      if (hash(i, 343 + v) < (v ? 0.3 : 0.4)) return null;
    } else if (at(s).id !== 'beach' || s > lotStart || (v && hash(i, 342) < 0.35)) return null;
    const types = Object.keys(BEACH);
    return types[Math.floor(hash(i, 341 + v * 7) * types.length)];
  };
  const beachRows = {};
  for (const type of Object.keys(BEACH)) {
    const place = (i, v, o) => {
      if (!beach.ready || beachAt(i, v) !== type) return false;
      o.position.x = BEACH[type].x + v * 19; // the back row stands behind, in the gaps
      o.userData.dz = v ? 11 : 0;
      if (village(i * BEACH_SPACING)) {
        // a village, not a street: set back unevenly, each house turned a little
        o.position.x += 2 + hash(i, 344 + v) * 9;
        o.rotation.y = (hash(i, 345 + v) - 0.5) * 0.5;
      }
      return true;
    };
    const main = new PropRow({
      parts: [empty(), empty(), empty(), empty()],
      materials: [mats.paint, houseWin, shopMat, signMat],
      max: 16,
      spacing: BEACH_SPACING,
      variants: 2,
      brightMeshes: [3],
      place,
      bright: (s, i, v, c) => 0.8 + c.pulse * 0.9,
    });
    const lamps = new PropRow({
      parts: [empty()],
      materials: [sign2Mat],
      max: 16,
      spacing: BEACH_SPACING,
      variants: 2,
      brightMeshes: [0],
      place,
      bright: (s, i, v, c) => 0.7 + c.hat * 1.3,
    });
    rows[`beach${type}`] = main;
    rows[`beachLamps${type}`] = lamps;
    beachRows[type] = { main, lamps };
  }
  loadParts('beachtown.glb').then((parts) => {
    let ok = true;
    for (const [type, { main, lamps }] of Object.entries(beachRows)) {
      ['Paint', 'Win', 'GlowShop', 'GlowSign'].forEach((m, k) => {
        const p = partOf(parts, `${type}_${m}`);
        if (!p) return void (k === 0 && (ok = false));
        main.meshes[k].geometry = p.geometry;
        if (k === 0) main.meshes[k].material = p.material;
      });
      const l = partOf(parts, `${type}_GlowSign2`);
      if (l) lamps.meshes[0].geometry = l.geometry;
    }
    beach.ready = ok;
  });

  // --- cliff: banks of cloud drifting across the road (we are up in the clouds) ---
  // Soft sprites: transparent bottom edge (no hard line where they meet the asphalt) and they
  // dissolve as the camera gets close, so you drive through them instead of into a flat card.
  const mistMat = new THREE.MeshBasicMaterial({
    color: 0x9fb8ec,
    map: cloudTexture(),
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });
  mistMat.onBeforeCompile = (sh) => {
    patchBend(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vMistZ;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvMistZ = -mvPosition.z;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vMistZ;')
      .replace('#include <opaque_fragment>', 'diffuseColor.a *= smoothstep(8.0, 45.0, vMistZ);\n#include <opaque_fragment>');
  };
  mistMat.customProgramCacheKey = () => 'mist';
  rows.mist = new PropRow({
    parts: [new THREE.PlaneGeometry(1, 1)],
    materials: [mistMat],
    max: 60,
    spacing: 22,
    variants: 3,
    place: (i, v, o) => {
      if (!at(i * 22).mist) return false;
      const h = 12 + hash(i, 124 + v) * 10;
      if (v < 2) {
        // a layer of cloud BELOW the road over the drop on the right: we are high above it
        o.position.set(ROAD_HALF + 18 + v * 30 + hash(i, 121 + v) * 20, -9 - hash(i, 122 + v) * 8, 0);
        o.scale.set(70 + hash(i, 123 + v) * 40, h, 1);
      } else {
        // now and then a thin wisp drifts across the road
        if (hash(i, 120 + v) < 0.7) return false;
        o.position.set((hash(i, 121 + v) - 0.5) * 50, h * 0.42 + hash(i, 122 + v) * 3, 0);
        o.scale.set(45 + hash(i, 123 + v) * 35, h, 1);
      }
      o.userData.dz = hash(i, 125 + v) * 20;
      return true;
    },
  });

  return { rows, towerMat, rockMat };
}

// The tunnel mouth's profile, shared by the portal and the tube inside (and by the Blender facade,
// tools/blender/build_firstpart.py: OW 11.8, SPR 6, RISE 3.6): straight sides up to the springing,
// then a half-ellipse arch.
const PORTAL_OW = ROAD_HALF + 2.8; // half opening width
const PORTAL_SPR = 6; // springing height
const PORTAL_RISE = 3.6; // rise of the arch
const TUBE_LEDGE = 5; // the rock ledge carrying the upper LED band

// The tunnel's inside: 6 m pieces of a rock tube with the mouth's profile, pushed out a little and
// roughened into chunky facets (flat shaded, a few rock tones per face) above a smooth concrete kerb.
// The lamp line in the crown and the LED ledge stay on the profile so their fittings sit on the rock.
// The end rings are the same in every variant and symmetric, so any piece joins any other either way
// round. Returns `count` variants (non-indexed, vertex colours) + where the walls and the crown are.
function tunnelTubeGeometries(count) {
  const OW = PORTAL_OW, SPR = PORTAL_SPR, RISE = PORTAL_RISE;
  const KERB = 1.6;
  // the profile, left wall bottom -> arch -> right wall bottom: [x, y, outward nx, ny, roughness]
  const prof = [];
  const wall = [-0.6, KERB, 2.7, 3.9, TUBE_LEDGE];
  const rough = (y) => (y <= KERB || y === TUBE_LEDGE ? 0 : 1);
  for (const y of wall) prof.push([-OW, y, -1, 0, rough(y)]);
  const NA = 12; // arch segments (even: one vertex right at the crown)
  for (let j = 0; j <= NA; j++) {
    const a = Math.PI - (Math.PI * j) / NA;
    const nx = Math.cos(a) * RISE, ny = Math.sin(a) * OW, nl = Math.hypot(nx, ny);
    prof.push([OW * Math.cos(a), SPR + RISE * Math.sin(a), nx / nl, ny / nl, j === NA / 2 ? 0 : 1]);
  }
  for (const y of [...wall].reverse()) prof.push([OW, y, 1, 0, rough(y)]);
  const K = prof.length;

  const RINGS = 4; // 1.5 m apart
  const BASE = 0.15; // just outside the portal slab's hole (no z-fighting where they overlap)
  const ring = (v, r) => {
    const edge = r === 0 || r === RINGS;
    return prof.map(([x, y, nx, ny, e], k) => {
      const kk = edge ? Math.min(k, K - 1 - k) : k; // the end rings: symmetric, the same in every variant
      const seed = edge ? 0 : 1 + v * RINGS + r;
      const n = 0.75 * hash(kk * 31 + seed * 977, 610) + 0.25 * (0.5 + 0.5 * Math.sin(kk * 1.7 + seed * 2.3));
      const d = BASE + e * (0.3 + 2.1 * n);
      const z = -3 + r * 1.5 + (edge ? 0 : e * (hash(k * 31 + seed * 977, 611) - 0.5) * 0.9);
      return [x + nx * d, y + ny * d, z];
    });
  };
  const KERB_COL = new THREE.Color(0x77727f);
  const ROCK = [0x4a475e, 0x666074, 0x37354a].map((c) => new THREE.Color(c));
  const geos = [];
  for (let v = 0; v < count; v++) {
    const rings = [];
    for (let r = 0; r <= RINGS; r++) rings.push(ring(v, r));
    const pos = [], col = [];
    for (let r = 0; r < RINGS; r++) {
      for (let k = 0; k < K - 1; k++) {
        const a = rings[r][k], b = rings[r][k + 1], c = rings[r + 1][k + 1], d = rings[r + 1][k];
        const kerb = Math.max(prof[k][1], prof[k + 1][1]) <= KERB;
        for (const [tri, t] of [[[a, b, c], 0], [[a, c, d], 1]]) {
          const cc = kerb ? KERB_COL : ROCK[Math.floor(hash((v * RINGS + r) * 4096 + k * 2 + t, 612) * ROCK.length)];
          for (const p of tri) {
            pos.push(p[0], p[1], p[2]);
            col.push(cc.r, cc.g, cc.b);
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    geos.push(g);
  }
  return { geos, wallX: OW + BASE, apexY: SPR + RISE + BASE };
}

// Tunnel portal: a rock face with the road-sized opening, placed at the tunnel's start and end.
export function makePortal(rockMat) {
  // a rock face with a jagged mountain outline and an arched tunnel mouth, extruded into a slab,
  // with a concrete arch ring and a neon lip around the opening
  const OW = PORTAL_OW; // half opening width
  const shape = new THREE.Shape();
  const N = 28;
  shape.moveTo(-150, -40);
  for (let k = 0; k <= N; k++) {
    const x = -150 + (300 * k) / N;
    const ridge = 34 + 26 * Math.cos(x / 55) + 14 * Math.sin(x / 13 + 1.3) + 7 * Math.sin(x / 5.1) - Math.abs(x) * 0.12;
    shape.lineTo(x, Math.max(14, ridge));
  }
  shape.lineTo(150, -40);
  shape.lineTo(-150, -40);
  const hole = new THREE.Path();
  hole.moveTo(-OW, -1);
  hole.lineTo(-OW, 6);
  hole.absellipse(0, 6, OW, 3.6, Math.PI, 0, true);
  hole.lineTo(OW, -1);
  hole.lineTo(-OW, -1);
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 14, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -14).toNonIndexed();
  // jitter the front face for a rough rock surface
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    if (p.getZ(i) > -0.01 && (Math.abs(x) > OW + 1.5 || y > 11)) {
      p.setZ(i, (hash(Math.round(x * 3) + Math.round(y * 7) * 1000, 91) - 0.2) * 2.6);
    }
  }
  geo.computeVertexNormals();
  const rock = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x3a3f58, roughness: 0.95, flatShading: true }));
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, rock));
  // concrete arch ring
  const ring = new THREE.Shape();
  ring.moveTo(-OW - 1.4, -1);
  ring.lineTo(-OW - 1.4, 6);
  ring.absellipse(0, 6, OW + 1.4, 5.0, Math.PI, 0, true);
  ring.lineTo(OW + 1.4, -1);
  ring.lineTo(OW, -1);
  ring.lineTo(OW, 6);
  ring.absellipse(0, 6, OW, 3.6, 0, Math.PI, false);
  ring.lineTo(-OW, -1);
  const ringGeo = new THREE.ExtrudeGeometry(ring, { depth: 1.2, bevelEnabled: false, curveSegments: 18 }).translate(0, 0, 0.2);
  const ringMesh = new THREE.Mesh(ringGeo, bendMaterial(new THREE.MeshStandardMaterial({ color: 0x6a6878, roughness: 0.8 })));
  g.add(ringMesh);
  // the Blender portal facade (firstpart.glb: voussoir ring, headwall, cornice, buttresses, name plate,
  // wall lamps) replaces the plain ring once loaded
  const lampMat = glowMat(0xffe6c8, 2.2);
  loadParts('firstpart.glb').then((parts) => {
    const facade = partsGroup(parts, 'Portal', () => lampMat);
    if (!facade) return;
    ringMesh.removeFromParent();
    g.add(facade);
  });
  const lipCurve = new THREE.EllipseCurve(0, 6, OW + 0.2, 3.8, Math.PI, 0, true);
  const lipPts = [new THREE.Vector3(-OW - 0.2, 0, 1.5), ...lipCurve.getPoints(24).map((v) => new THREE.Vector3(v.x, v.y, 1.5)), new THREE.Vector3(OW + 0.2, 0, 1.5)];
  const lip = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lipPts), 60, 0.12, 6), neon.edge);
  g.add(lip);
  g.traverse((o) => (o.frustumCulled = false));
  void rockMat;
  return g;
}

// soft cloud sprite: blurred blobs inside an elliptical mask that fades out at every edge
let _cloud = null;
function cloudTexture() {
  if (_cloud) return _cloud;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  g.filter = 'blur(10px)';
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 14; k++) {
    const x = 60 + rnd() * 136;
    const y = 52 + rnd() * 24;
    const r = 26 + rnd() * 30;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(255,255,255,0.22)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 128);
  }
  // elliptical mask: nothing reaches the borders (bottom edge especially)
  g.filter = 'none';
  g.globalCompositeOperation = 'destination-in';
  const m = g.createRadialGradient(128, 64, 0, 128, 64, 128);
  m.addColorStop(0, 'rgba(0,0,0,1)');
  m.addColorStop(0.55, 'rgba(0,0,0,0.8)');
  m.addColorStop(1, 'rgba(0,0,0,0)');
  g.setTransform(1, 0, 0, 0.5, 0, 32);
  g.fillStyle = m;
  g.fillRect(0, -64, 256, 256);
  _cloud = whiteAlphaTexture(c, THREE.SRGBColorSpace); // not a CanvasTexture: colour speckles on iPhones
  return _cloud;
}
