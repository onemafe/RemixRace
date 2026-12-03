// The waterfront where the bridge comes down (the build-up into drop 2, biome 'quay'): the city's
// embankment, the step from the open water to the town.
//   abutments : stone walls across the road's sides where the bridge lands, so the open water of the
//               bridge meets the land at a built edge, not at a cut in the ground
//   quay      : on the left a stone quay wall along the bay with a paved promenade, an iron railing,
//               benches and festoon string lights between poles that chase on the beat (the palms
//               and street lamps are World's rows)
//   harbour   : finger pontoons with sailboats bobbing at their moorings (masthead lights blink in
//               turn), a breakwater running out into the bay with lanterns and a red harbour light
//               that flashes on the kick, an anchored party yacht further out. The sea reflects them.
// The town's first houses on the right are the beach-town rows (LocationProps). Everything is placed
// by road distance and animated by song time (seek-safe); nothing casts shadows.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bendMaterial } from '../render/bend.js';
import { ch } from '../theme.js';
import { glowMat, radialTexture, setGlow } from './Factories.js';
import { makeYacht, danceLights } from './BridgeLife.js';
import { mergeStatic } from '../render/mergeStatic.js';
import { AHEAD, PropRow, ROAD_HALF, hash } from './road.js';

const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));
const WATER_Y = -1.6; // the ground shader sinks the sea by 1.6 m
const TILE = 6;
const FESTOON = 12; // poles of the string lights
const RED = new THREE.Color(0xff4058);
const WARM = new THREE.Color(0xffd9a0);

// the harbour, as fractions along the quay
const PONTOONS = [0.16, 0.3, 0.44]; // finger pontoons with a boat each side
const MOLE = { f: 0.6, len: 64, turn: 0.22 }; // breakwater: length out from the quay, angle (ahead)
const YACHT = { f: 0.86, x: -82 };
const BOAT_COLS = [0xf4efe6, 0x2f5d7c, 0xc8505a, 0xf4efe6, 0x4f8a8b, 0xe9c46a];

export class ShoreLife {
  constructor(world, map) {
    const { scene, biomes } = world;
    this.world = world;
    this.map = map;
    const q = biomes.byId('quay');
    this.s0 = q.s0;
    this.s1 = q.s1;
    const SHORE = q.left.shore;
    const along = (f) => q.s0 + (q.s1 - q.s0) * f;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.items = []; // { obj, s }: placed at z = D - s each frame
    const add = (obj, s) => {
      this.items.push({ obj, s });
      this.root.add(obj);
      return obj;
    };

    const stone = std({ color: 0x8a8092, roughness: 0.9 });
    const coping = std({ color: 0xd2c6c4, roughness: 0.8 });
    const paving = std({ color: 0x5e5266, roughness: 0.85 });
    const iron = std({ color: 0x2b2533, roughness: 0.5, metalness: 0.4 });
    const wood = std({ color: 0x7a5a48, roughness: 0.9 });
    const rockMat = std({ color: 0x5a5560, roughness: 0.95, flatShading: true });

    // ---------------------------------------------------------------- the quay (rows of 6 m tiles)
    const WX = SHORE + 0.5; // wall centre: its face just over the water's edge
    const tile = (i) => i * TILE + 3 > q.s0 && i * TILE - 3 < q.s1;
    const promX0 = ROAD_HALF + 1.2;
    const promW = SHORE - promX0;
    const railGeo = mergeGeometries([
      new THREE.BoxGeometry(0.1, 1.0, 0.1).translate(0, 1.0, 0),
      new THREE.BoxGeometry(0.1, 1.0, 0.1).translate(0, 1.0, -3),
      new THREE.BoxGeometry(0.08, 0.08, TILE + 0.02).translate(0, 1.5, -1.5),
      new THREE.BoxGeometry(0.05, 0.05, TILE + 0.02).translate(0, 1.0, -1.5),
    ]).translate(-(SHORE + 0.15), 0, 1.5);
    this.rows = [];
    this.rows.push(
      new PropRow({
        parts: [
          new THREE.BoxGeometry(1.2, 2.7, TILE + 0.02).translate(-WX, -1.05, 0), // from under the water up to the promenade
          new THREE.BoxGeometry(1.6, 0.2, TILE + 0.02).translate(-(WX - 0.1), 0.4, 0),
          new THREE.PlaneGeometry(promW, TILE + 0.02).rotateX(-Math.PI / 2).translate(-(promX0 + promW / 2), 0.03, 0),
          railGeo,
        ],
        materials: [stone, coping, paving, iron],
        max: 120,
        spacing: TILE,
        place: tile,
      }),
    );

    // benches on the promenade, facing the water (between the festoon poles)
    const bench = mergeGeometries([
      new THREE.BoxGeometry(0.55, 0.08, 1.9).translate(0, 0.46, 0),
      new THREE.BoxGeometry(0.08, 0.45, 1.9).translate(0.27, 0.78, 0),
      new THREE.BoxGeometry(0.5, 0.42, 0.08).translate(0, 0.21, -0.85),
      new THREE.BoxGeometry(0.5, 0.42, 0.08).translate(0, 0.21, 0.85),
    ]).translate(-(SHORE - 2.4), 0, 0);
    this.rows.push(
      new PropRow({
        parts: [bench],
        materials: [wood],
        max: 30,
        spacing: 24,
        place: (i, v, o) => {
          const s = i * 24 + 6;
          if (s < q.s0 + 20 || s > q.s1 - 6) return false;
          o.userData.dz = 6;
          return true;
        },
      }),
    );

    // festoons: a pole every 12 m by the railing, a sagging string of bulbs to the next one. The bulbs
    // alternate warm / theme accent; one colour lights on the beat, the other on the off-beat
    const poleX = -(SHORE - 0.7);
    const sag = (t) => 4.35 - 1.1 * 4 * t * (1 - t);
    const N_BULB = 16;
    const bulbsOf = (odd) =>
      mergeGeometries(
        Array.from({ length: N_BULB }, (_, k) => k)
          .filter((k) => k % 2 === odd)
          .map((k) => {
            const t = (k + 0.5) / N_BULB;
            return new THREE.SphereGeometry(0.11, 6, 4).translate(poleX, sag(t) - 0.12, -t * FESTOON);
          }),
      );
    const wire = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, k) => new THREE.Vector3(poleX, sag(k / 8), (-k / 8) * FESTOON))),
      16,
      0.018,
      3,
    );
    const pole = mergeGeometries([
      new THREE.CylinderGeometry(0.07, 0.09, 4.5, 6).translate(poleX, 2.25, 0),
      new THREE.SphereGeometry(0.13, 8, 6).translate(poleX, 4.55, 0),
    ]);
    const festoonAt = (i) => i * FESTOON >= q.s0 + 8 && (i + 1) * FESTOON <= q.s1 + 2;
    const bulbA = new PropRow({
      parts: [pole, wire, bulbsOf(0)],
      materials: [iron, iron, glowMat(0xffffff, 1)],
      max: 40,
      spacing: FESTOON,
      brightMeshes: [2],
      place: festoonAt,
      bright: (s, i, v, c) => 0.9 + (Math.floor(c.beat) % 2 === 0 ? 1.3 : 0) * (0.6 + c.pulse * 0.6),
    });
    bulbA.colorOf = () => WARM;
    const bulbB = new PropRow({
      parts: [bulbsOf(1)],
      materials: [glowMat(0xffffff, 1)],
      max: 40,
      spacing: FESTOON,
      brightMeshes: [0],
      place: festoonAt,
      bright: (s, i, v, c) => 0.8 + c.hat * 2.2,
    });
    bulbB.colorOf = () => ch.accent;
    this.rows.push(bulbA, bulbB);
    for (const r of this.rows) for (const m of r.meshes) this.root.add(m);

    // ---------------------------------------------------------------- abutments where the bridge lands
    // across the road's sides at the end of the bridge: on the left from the deck edge to the quay,
    // on the right out to the far side of the bay (the open water of the bridge ends here)
    const wallGeo = (x0, x1) => {
      const w = x1 - x0;
      return mergeGeometries([
        new THREE.BoxGeometry(w, 2.7, 1.6, Math.ceil(w / 20), 1, 1).translate((x0 + x1) / 2, -1.05, 0),
        new THREE.BoxGeometry(w, 0.2, 2.0, Math.ceil(w / 20), 1, 1).translate((x0 + x1) / 2, 0.4, 0),
      ]);
    };
    const abut = new THREE.Group();
    abut.add(new THREE.Mesh(wallGeo(-(SHORE + 1.1), -13), stone), new THREE.Mesh(wallGeo(13, 420), stone));
    // boulders piled along the foot of the right-hand wall
    const boulder = new THREE.DodecahedronGeometry(1, 0);
    for (let k = 0; k < 26; k++) {
      const r = new THREE.Mesh(boulder, rockMat);
      const sz = 0.9 + hash(k, 901) * 1.4;
      r.scale.set(sz * 1.3, sz * 0.8, sz);
      r.position.set(16 + k * 6 + hash(k, 902) * 4, WATER_Y + 0.1, 1.6 + hash(k, 903) * 1.5);
      r.rotation.set(hash(k, 904) * 3, hash(k, 905) * 3, 0);
      abut.add(r);
    }
    mergeStatic(abut); // walls + 26 boulders: one mesh per material (render/mergeStatic.js)
    add(abut, q.s0 + 0.8);

    // ---------------------------------------------------------------- the harbour
    // finger pontoons from the quay wall, a sailboat moored each side (bow out to sea)
    this.boats = [];
    PONTOONS.forEach((f, k) => {
      const g = new THREE.Group();
      const deck = new THREE.Mesh(new THREE.BoxGeometry(15, 0.3, 2), wood);
      deck.position.set(-(SHORE + 1.1 + 7.5), WATER_Y + 0.45, 0);
      g.add(deck);
      for (let x = SHORE + 3; x < SHORE + 17; x += 5) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.6, 6), wood);
        p.position.set(-x, WATER_Y + 0.5, 1.05);
        g.add(p);
      }
      for (const side of [-1, 1]) {
        const j = k * 2 + (side > 0 ? 1 : 0);
        const b = makeSailboat(BOAT_COLS[j % BOAT_COLS.length], 0.85 + hash(j, 910) * 0.35);
        b.group.position.set(-(SHORE + 9 + hash(j, 911) * 3), WATER_Y, side * 3.1);
        g.add(b.group);
        this.boats.push({ ...b, k: j, phase: j * 1.7 });
      }
      mergeStatic(g, this.boats.slice(-2).map((b) => b.group)); // deck + posts (the boats rock)
      add(g, along(f));
    });

    // the breakwater: a stone mole out into the bay, turned to run a little ahead, boulders along its
    // sides, lanterns along the top and the red harbour light on a white tower at its head
    const mole = new THREE.Group();
    const arm = new THREE.Group();
    arm.rotation.y = -MOLE.turn;
    arm.position.x = -SHORE;
    mole.add(arm);
    const body = new THREE.Mesh(new THREE.BoxGeometry(MOLE.len, 3.0, 5, 8, 1, 1), stone);
    body.position.set(-MOLE.len / 2, -1.0, 0);
    const top = new THREE.Mesh(new THREE.BoxGeometry(MOLE.len, 0.2, 5.6, 8, 1, 1), coping);
    top.position.set(-MOLE.len / 2, 0.6, 0);
    arm.add(body, top);
    for (let k = 0; k < 30; k++) {
      const r = new THREE.Mesh(boulder, rockMat);
      const sz = 0.9 + hash(k, 920) * 1.3;
      r.scale.set(sz * 1.2, sz * 0.8, sz);
      r.position.set(-3 - (k >> 1) * 4.2 - hash(k, 921) * 2, WATER_Y + 0.1, (k % 2 ? 1 : -1) * (3.1 + hash(k, 922)));
      r.rotation.set(hash(k, 923) * 3, hash(k, 924) * 3, 0);
      arm.add(r);
    }
    this.lanternMat = glowMat('window', 1.4);
    this.haloMat = bendMaterial(
      new THREE.MeshBasicMaterial({ map: radialTexture(), color: 0xffc890, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }),
    );
    this.halos = [];
    const halo = (mat, size, x, y, z, parent) => {
      const h = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
      h.position.set(x, y, z);
      parent.add(h);
      this.halos.push(h);
      return h;
    };
    for (let x = -10, k = 0; x > -MOLE.len + 6; x -= 12, k++) {
      const z = k % 2 ? 2.2 : -2.2;
      const lp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3, 6).translate(0, 2.2, 0), iron);
      lp.position.set(x, 0, z);
      const ln = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), this.lanternMat);
      ln.position.set(x, 3.8, z);
      arm.add(lp, ln);
      halo(this.haloMat, 3, x, 3.8, z, arm);
    }
    // the harbour light
    const hx = -MOLE.len + 2;
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 6, 12).translate(0, 3.6, 0), std({ color: 0xf2eeea, roughness: 0.6 }));
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.08, 1.2, 12).translate(0, 4.8, 0), std({ color: 0xc8283c, roughness: 0.5 }));
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.2, 12).translate(0, 6.7, 0), iron);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.0, 12).translate(0, 8.4, 0), iron);
    this.redMat = glowMat(RED, 2);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.1, 12).translate(0, 7.35, 0), this.redMat);
    for (const o of [tower, band, gallery, roof, lamp]) o.position.x = hx;
    arm.add(tower, band, gallery, roof, lamp);
    this.redHaloMat = bendMaterial(
      new THREE.MeshBasicMaterial({ map: radialTexture(), color: RED, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.7 }),
    );
    this.redHalo = halo(this.redHaloMat, 9, hx, 7.35, 0, arm);
    mergeStatic(mole); // the mole, its 30 boulders, lantern posts and the light tower (halos stay apart)
    add(mole, along(MOLE.f));
    // where the harbour light stands (for the reflection on the water)
    this.redX = -SHORE + Math.cos(MOLE.turn) * hx;
    this.redS = along(MOLE.f) + Math.sin(MOLE.turn) * -hx;

    // a party yacht at anchor further out
    const y = makeYacht();
    y.group.rotation.y = 0.5;
    y.group.position.set(YACHT.x, -1.4, 0);
    this.yacht = { ...y, s: along(YACHT.f) };
    add(y.group, along(YACHT.f));

    this.root.traverse((o) => {
      o.frustumCulled = false;
      if (o.isMesh) o.castShadow = false;
    });
    this._refl = [];
  }

  update(c, D, camera, dummy) {
    const vis = D > this.s0 - AHEAD - 120 && D < this.s1 + 160;
    this.root.visible = vis;
    if (!vis) return;
    const ctx = { ...c, D };
    for (const r of this.rows) r.update(D, dummy, ctx);
    for (const it of this.items) {
      const rel = it.s - D;
      it.obj.visible = rel > -200 && rel < AHEAD + 160;
      it.obj.position.z = -rel;
    }
    const beat = c.beat;
    const t = c.t;
    // boats bob at their moorings; the masthead lights blink in turn round the harbour
    for (const b of this.boats) {
      b.group.position.y = WATER_Y + Math.sin(t * 1.2 + b.phase) * 0.12 + c.pulse * 0.06;
      b.group.rotation.x = Math.sin(t * 0.9 + b.phase) * 0.05;
      b.group.rotation.z = Math.sin(t * 0.7 + b.phase * 1.3) * 0.02;
      setGlow(b.lamp, (b.k + Math.floor(beat)) % 3 === 0 ? 2.6 + c.hat * 1.5 : 0.9);
    }
    this.yacht.group.position.y = -1.4 + Math.sin(t * 1.1) * 0.15;
    danceLights(this.yacht.lights, beat, c.hat);
    // the harbour light flashes on the kick, the lanterns breathe with the hats
    const kick = Math.exp(-(beat % 1) * 5);
    setGlow(this.redMat, 1.2 + kick * 3.5);
    this.redHaloMat.opacity = 0.25 + kick * 0.6;
    setGlow(this.lanternMat, 1.2 + c.hat * 2);
    this.haloMat.opacity = 0.35 + c.hat * 0.4;
    for (const h of this.halos) h.quaternion.copy(camera.quaternion);
    // (halos are children of a turned arm: undo its turn so they still face the camera)
    for (const h of this.halos) if (h.parent !== this.root) h.quaternion.premultiply(_q.copy(h.parent.getWorldQuaternion(_q2)).invert());

    // the sea reflects the harbour light, the yacht and the brightest masthead lights
    const refl = this._refl;
    refl.length = 0;
    refl.push({ x: this.redX, y: 7.4, z: D - this.redS, i: 0.5 + kick * 1.2, col: RED });
    refl.push({ x: YACHT.x, y: 7, z: D - this.yacht.s, i: 0.45 + c.hat * 0.7, col: ch.accent });
    this.world.ground.setReflections?.(refl); // (the sea reflections come with the coast work in Ground.js)
  }
}

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();

// a small sailboat, bow to -x, sail furled on the boom; its masthead light is `lamp` (own material)
function makeSailboat(color, size) {
  const g = new THREE.Group();
  const hullGeo = new THREE.BoxGeometry(5, 0.9, 1.8, 6, 1, 1);
  const p = hullGeo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const bow = THREE.MathUtils.smoothstep(-x, 0.4, 2.5);
    let z = p.getZ(i) * (1 - 0.85 * bow);
    if (y < 0) z *= 0.55;
    p.setZ(i, z);
    if (y > 0) p.setY(i, y + bow * 0.2);
  }
  hullGeo.computeVertexNormals();
  const hull = new THREE.Mesh(hullGeo, std({ color, roughness: 0.55 }));
  hull.position.y = 0.35;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.08, 1.5), std({ color: 0x9a7a5e, roughness: 0.8 }));
  deck.position.set(0.5, 0.82, 0);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 1.1), std({ color: 0xf1ece2, roughness: 0.7 }));
  cabin.position.set(0.4, 1.1, 0);
  const win = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, 1.12), glowMat('window', 1.2));
  win.position.set(0.4, 1.12, 0);
  const spar = std({ color: 0xd8d2cc, roughness: 0.5, metalness: 0.3 });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 7, 6), spar);
  mast.position.set(-0.4, 4.3, 0);
  const boom = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.09, 0.09), spar);
  boom.position.set(0.95, 1.9, 0);
  const sail = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 2.6, 6).rotateZ(Math.PI / 2), std({ color: 0xeee4d4, roughness: 0.9 }));
  sail.position.set(0.95, 2.08, 0);
  const lamp = glowMat(0xffe0b0, 1);
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), lamp);
  top.position.set(-0.4, 7.85, 0);
  g.add(hull, deck, cabin, win, mast, boom, sail, top);
  g.scale.setScalar(size);
  return { group: g, lamp };
}
