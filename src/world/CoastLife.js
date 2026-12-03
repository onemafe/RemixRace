// The coast in drop 1, sea on the left all the way:
//   lighthouse : the landmark of the drop: a big lighthouse on a crag island out in the bay. From the
//                tunnel exit it stands still in the picture, ahead-left, like the moon (it keeps its
//                distance from us); halfway through the signal it stays put in the world and we drive
//                towards it and past it under the sea cliff. The road holds still meanwhile (lhBend,
//                World.js: no sweeps, which would slide a tower that far out across the sea).
//                Its beam sweeps one turn per 2 bars; on bar 35 it stops,
//                swings up onto the clouds and turns pink, throwing the cover onto the cloud deck like a
//                bat-signal (world/Clouds.js setProjector), and the picture drifts slowly right. Then the
//                light shifts to warm and the picture changes to the title card; by the time it fades
//                the tower has gone out of the frame on the left, and the beam comes down and turns again.
//   fleet      : party yachts (BridgeLife makeYacht) and big fishing boats strung with lights, cruising
//                along the shore; the lights dance on the beat, each boat rocks on the kick and fires a
//                salute (fireworks) as we come alongside. The sea reflects their lights and the lamp.
//   jetties    : two wooden jetties from the beach into the water, lanterns on posts (flash on the hats)
//   sea stacks : rock pillars and a rock arch standing in the water under the sea cliff (second half,
//                'seacliffs'), with a ring of surf round each foot that swells on the kick
// The village houses themselves are the beach-town rows (LocationProps), the cliff wall on the right
// is the rocks row. Everything is a function of road distance / song time (seek-safe), no shadows.
import * as THREE from 'three';
import { bendMaterial, bendUniforms } from '../render/bend.js';
import { CLOUD_H } from '../render/cloudField.js';
import { Fireworks } from '../fx/Particles.js';
import { ch } from '../theme.js';
import { glowMat, loadParts, makeSearchlightMaterial, partOf, partsGroup, radialTexture, setGlow } from './Factories.js';
import { makeYacht, danceLights } from './BridgeLife.js';
import { BULBS, makeBulbString } from './BulbString.js';
import { mergeStatic } from '../render/mergeStatic.js';
import { AHEAD } from './road.js';

const std = (o) => bendMaterial(new THREE.MeshStandardMaterial(o));
const ss = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const WATER_Y = -1.6; // the ground shader sinks the sea by 1.6 m
const TAU = Math.PI * 2;
const wrap = (a) => a - Math.round(a / TAU) * TAU;

// lighthouse: x of the crag (the island spans ~100 m either way at this scale); hold = how far ahead
// it keeps until RELEASE (then we come up on it: it leaves the frame ~20 beats later, we pass it ~28)
const LH = { x: -340, hold: 950, scale: 4.2, lampY: 59.5, baseY: -6 };
const TURN_BEATS = 8; // one sweep of the beam every 2 bars
// the signal, in song beats: the beam swings up onto the clouds over `up`, the picture lights over
// `img`; over `swap` pink turns warm and the cover becomes the title card (~22 beats of cover, ~11 of
// title); over `down` it fades and the beam drops back to sweeping the sea
const SIGNAL = { up: [136, 138], img: [137.5, 138.5], swap: [160, 162], down: [173, 175] };
const RELEASE = 152; // beat the tower stops riding along (off screen ~172, passed ~180: before the bridge)
// where the picture sits on the deck, relative to us: ahead, a little left, drifting slowly right and
// a little nearer all through the signal
const SPOT = { x0: -160, z0: -1000, x1: 10, z1: -880, r: 190 }; // far, so it sits low in the sky
const WARM = new THREE.Color(0xfff1c9);
const PINK = new THREE.Color(0xff5fb0);
const AMBER = new THREE.Color(0xffbf6a);

// the fleet: pass = beat we come alongside, x across, v its own speed along the road (m/s). All of them
// stay beyond the dolphins (33-55 m out) and the jetty ends while we can see them
const FLEET = [
  { type: 'yacht', pass: 133, x: -56, v: 24 },
  { type: 'boat', pass: 139, x: -60, v: 14, col: 0x4f8a8b },
  { type: 'yacht', pass: 146, x: -78, v: 28 },
  { type: 'boat', pass: 152, x: -62, v: 12, col: 0xc8505a },
  { type: 'yacht', pass: 158, x: -84, v: 26 },
];
const BOAT_SCALE = 2.2;

// jetties: where along the coast (0..1), from x0 on the sand to x1 out over the water
const PIERS = [
  { f: 0.22, x0: -15, x1: -56 },
  { f: 0.8, x0: -15, x1: -50 },
];
// sea stacks under the cliff: f along 'seacliffs', x, footprint w, height h (the nearest stay clear
// of the dolphins)
const STACKS = [
  { f: 0.04, x: -72, w: 15, h: 32 },
  { f: 0.13, x: -122, w: 22, h: 48 },
  { f: 0.21, x: -60, w: 10, h: 21 },
  { f: 0.31, x: -96, w: 18, h: 40 },
  { f: 0.57, x: -142, w: 26, h: 56 },
  { f: 0.65, x: -63, w: 12, h: 25 },
  { f: 0.74, x: -106, w: 16, h: 36 },
  { f: 0.86, x: -76, w: 14, h: 30 },
  { f: 0.95, x: -132, w: 20, h: 44 },
];
const ARCH = { f: 0.45, x0: -64, x1: -104, h: 25 };

export class CoastLife {
  constructor(world, map) {
    const { scene, biomes } = world;
    this.world = world;
    this.map = map;
    const coast = biomes.byId('coast');
    const cliffs = biomes.byId('seacliffs');
    this.s0 = coast.s0;
    this.s1 = cliffs.s1;
    // the lighthouse shows up only once we are inside the tunnel (its walls hide it until the exit):
    // riding 950 m ahead it would otherwise swing right across the sky in the serpentine's bends
    this.lhFrom = biomes.tunnelNear(coast.s0 - 1)?.s0 + 15 || coast.s0 - 120;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.items = []; // { obj, s, far }: placed at z = D - s each frame
    const add = (obj, s, far = AHEAD + 380) => {
      this.items.push({ obj, s, far });
      this.root.add(obj);
      return obj;
    };
    const along = (b, f) => b.s0 + (b.s1 - b.s0) * f;

    // ---------------------------------------------------------------- lighthouse
    // no fog on it: the landmark stands out against the sky from the moment we leave the tunnel
    const lh = new THREE.Group();
    const lhBody = new THREE.Group(); // blocking until the Blender lighthouse (sealife.glb) loads
    const nf = (o) => std({ ...o, fog: false });
    const rock = new THREE.Mesh(new THREE.ConeGeometry(24, 31, 7).translate(0, 12.5, 0), nf({ color: 0x2c2f40, roughness: 0.95, flatShading: true }));
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.8, 30, 12).translate(0, 43, 0), nf({ color: 0xece8e4, roughness: 0.6 }));
    const band1 = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.5, 4, 12).translate(0, 37, 0), nf({ color: 0xc8283c, roughness: 0.5 }));
    const band2 = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 3.05, 4, 12).translate(0, 49, 0), nf({ color: 0xc8283c, roughness: 0.5 }));
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.8, 3, 10).translate(0, 62.5, 0), nf({ color: 0x1a1b22 }));
    lhBody.add(rock, tower, band1, band2, cap);
    this.lampMat = glowMat(0xfff1c9, 3, { fog: false });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 3, 10).translate(0, LH.lampY, 0), this.lampMat);
    // a big soft halo round the lamp, so it reads as the light of the whole bay
    this.lampHaloMat = new THREE.MeshBasicMaterial({ map: radialTexture(), color: 0xfff1c9, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.lampHalo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.lampHaloMat);
    lh.add(lhBody, lamp);
    loadParts('sealife.glb').then((parts) => {
      const winMat = glowMat('window', 1.3, { fog: false });
      const model = partsGroup(parts, 'Lighthouse', (k) => (k === 'GlowWin' ? winMat : null), { shadows: false });
      if (!model) return;
      model.traverse((m) => {
        if (!m.isMesh || m.material === winMat) return;
        m.material = bendMaterial(m.material.clone()); // the model's materials may be shared: own copies
        m.material.fog = false;
      });
      lhBody.clear();
      lhBody.add(model);
    });
    lh.scale.setScalar(LH.scale);
    lh.position.set(LH.x, LH.baseY * LH.scale, 0);
    this.relD = map.distanceAt(map.timeAtBeat(RELEASE)); // where it stops riding along
    this.passS = this.relD + LH.hold; // where it stands for good
    this.lighthouse = lh;
    this.root.add(lh);
    // the beam lives in the root (unscaled): a unit cone along +z, wide end at z = 1, scaled to length
    // and spread every frame (+ a back beam while it sweeps). Its own colour, not the theme's beam channel.
    this.beamMat = makeSearchlightMaterial();
    this.beamMat.uniforms.uColor = { value: WARM.clone() };
    const beamGeo = new THREE.CylinderGeometry(1, 0.05, 1, 24, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    this.beamPivot = new THREE.Group();
    this.beam = new THREE.Mesh(beamGeo, this.beamMat);
    this.beamBack = new THREE.Mesh(beamGeo, this.beamMat);
    this.beamBack.rotation.y = Math.PI;
    this.beamPivot.add(this.beam, this.beamBack);
    this.root.add(this.beamPivot, this.lampHalo);
    this._lampW = new THREE.Vector3();
    this._lampB = new THREE.Vector3();
    this._spot = new THREE.Vector3();
    this._col = new THREE.Color();
    this.signal = makeSignalPictures();

    // ---------------------------------------------------------------- the fleet
    this.fleet = FLEET.map((f, k) => {
      const tPass = map.timeAtBeat(f.pass);
      const made = f.type === 'yacht' ? makeYacht() : makeFishingBoat(f.col);
      const g = made.group;
      if (f.type === 'boat') g.scale.setScalar(BOAT_SCALE);
      this.root.add(g);
      return { ...f, g, lights: made.lights, tPass, sPass: map.distanceAt(tPass), phase: k * 1.9 };
    });
    // salutes: two rockets from each boat as we come alongside (it is ~60 m ahead by then)
    const gold = new THREE.Color(0xffcf5a);
    this.fireworks = new Fireworks(scene, map, []);
    this.fireworks.bursts = this.fleet.flatMap((b, k) =>
      [b.pass - 3, b.pass - 2.5].map((beat, j) => {
        const t = map.timeAtBeat(beat);
        const roof = b.type === 'yacht' ? 12 : 9;
        return {
          t,
          s: b.sPass + b.v * (t - b.tPass),
          x: b.x,
          roof,
          y: roof + 30 + j * 8,
          speed: 14 + j * 3,
          col: j ? gold : ch.accent,
          col2: j ? ch.accent : gold,
          k: k * 2 + j,
        };
      }),
    );

    // ---------------------------------------------------------------- jetties
    const wood = std({ color: 0x6b5242, roughness: 0.9 });
    this.lanternMat = glowMat('window', 1.4);
    this.haloMat = bendMaterial(
      new THREE.MeshBasicMaterial({ map: radialTexture(), color: 0xffc890, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }),
    );
    const post = new THREE.CylinderGeometry(0.16, 0.2, 3.4, 6).translate(0, -0.6, 0);
    const lanternPost = new THREE.CylinderGeometry(0.08, 0.08, 2.2, 6).translate(0, 1.6, 0);
    const lanternGeo = new THREE.SphereGeometry(0.32, 10, 8).translate(0, 2.8, 0);
    const halo = new THREE.PlaneGeometry(3.2, 3.2).translate(0, 2.8, 0);
    this.halos = [];
    for (const p of PIERS) {
      const g = new THREE.Group();
      const len = Math.abs(p.x1 - p.x0);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(len, 0.25, 2.6), wood);
      deck.position.set((p.x0 + p.x1) / 2, 0.55, 0);
      g.add(deck);
      for (let x = p.x0; x >= p.x1 - 0.1; x -= 4) {
        for (const z of [-1.2, 1.2]) {
          const m = new THREE.Mesh(post, wood);
          m.position.set(x, 0.55, z);
          g.add(m);
        }
      }
      // lanterns every 11 m on alternate edges
      for (let x = p.x0 - 6, k = 0; x >= p.x1 - 0.1; x -= 11, k++) {
        const z = k % 2 ? -1.25 : 1.25;
        const lp = new THREE.Mesh(lanternPost, wood);
        lp.position.set(x, 0.55, z);
        const ln = new THREE.Mesh(lanternGeo, this.lanternMat);
        ln.position.copy(lp.position);
        const hl = new THREE.Mesh(halo, this.haloMat);
        hl.position.copy(lp.position);
        this.halos.push(hl);
        g.add(lp, ln, hl);
      }
      mergeStatic(g); // deck + posts in one mesh, the lanterns in another (the halos stay: they fade)
      add(g, along(coast, p.f));
    }

    // ---------------------------------------------------------------- sea stacks + the arch
    const rockMat = std({ color: 0x5a5560, roughness: 0.95 });
    const unit = new THREE.DodecahedronGeometry(0.6, 0).scale(1, 0.85, 1).translate(0, 0.5, 0); // blocking
    const rocks = []; // meshes that take the Blender boulder once it loads
    const rockMesh = (sx, sy, sz) => {
      const m = new THREE.Mesh(unit, rockMat);
      m.scale.set(sx, sy, sz);
      rocks.push(m);
      return m;
    };
    this.foamMat = bendMaterial(
      new THREE.MeshBasicMaterial({ color: 0xdfe6ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 }),
    );
    const foamGeo = new THREE.RingGeometry(0.62, 1, 28).rotateX(-Math.PI / 2);
    const foam = (w) => {
      const f = new THREE.Mesh(foamGeo, this.foamMat);
      f.scale.setScalar(w * 0.75);
      f.position.y = WATER_Y + 0.12;
      f.userData.w = w;
      return f;
    };
    this.foams = [];
    STACKS.forEach((st, k) => {
      const g = new THREE.Group();
      // a broad foot and a narrower, leaning top: a pillar, not one stretched boulder
      const base = rockMesh(st.w, st.h * 0.62, st.w * 0.9);
      base.position.y = -3;
      base.rotation.y = k * 1.7;
      const top = rockMesh(st.w * 0.68, st.h * 0.48, st.w * 0.6);
      top.position.set((k % 2 ? 1 : -1) * st.w * 0.08, st.h * 0.5 - 3, 0);
      top.rotation.set(0.05 * ((k % 3) - 1), k * 2.3, 0.07 * (((k + 1) % 3) - 1));
      const f = foam(st.w);
      g.add(base, top, f);
      this.foams.push(f);
      g.position.x = st.x;
      add(g, along(cliffs, st.f));
    });
    {
      const g = new THREE.Group();
      const span = Math.abs(ARCH.x1 - ARCH.x0);
      for (const [x, k] of [
        [ARCH.x0, 0],
        [ARCH.x1, 1],
      ]) {
        const leg = rockMesh(13, ARCH.h + 6, 12);
        leg.position.set(x, -3, 0);
        leg.rotation.set(0, k * 2.1 + 0.4, (k ? 1 : -1) * 0.06);
        const f = foam(14);
        f.position.x = x;
        g.add(leg, f);
        this.foams.push(f);
      }
      const lintel = rockMesh(span + 16, 10, 12);
      lintel.position.set((ARCH.x0 + ARCH.x1) / 2, ARCH.h - 4, 0);
      lintel.rotation.set(0, 0.05, 0.04);
      const crown = rockMesh(span * 0.6, 6, 9);
      crown.position.set((ARCH.x0 + ARCH.x1) / 2 - 3, ARCH.h + 4, 0.5);
      crown.rotation.y = 0.8;
      g.add(lintel, crown);
      add(g, along(cliffs, ARCH.f));
    }
    // the cliff's Blender boulder (firstpart.glb, a unit block standing on y = 0), as the rocks row
    loadParts('firstpart.glb').then((parts) => {
      const r = partOf(parts, 'Rock_Stone');
      if (!r) return;
      rockMat.vertexColors = !!r.geometry.attributes.color;
      rockMat.needsUpdate = true;
      for (const m of rocks) m.geometry = r.geometry;
    });

    this.root.traverse((o) => {
      o.frustumCulled = false;
      if (o.isMesh) o.castShadow = false;
    });
    this._refl = [];
  }

  update(c, D, camera) {
    const vis = D > this.s0 - AHEAD - 200 && D < this.s1 + 300;
    this.root.visible = vis;
    if (!vis) {
      this.world.clouds.setProjector({ i: 0 });
      this.world.ground.setReflections([]);
      return;
    }
    const beat = c.beat;
    for (const it of this.items) {
      const rel = it.s - D;
      it.obj.visible = rel > -260 && rel < it.far;
      it.obj.position.z = -rel;
    }
    const refl = this._refl;
    refl.length = 0;

    this._updateLighthouse(c, beat, camera, refl, D);
    this._updateFleet(c, D, beat, refl);
    this.fireworks.update(c.t, D);

    // jetty lanterns flash on the off-beat hats
    setGlow(this.lanternMat, 1.2 + c.hat * 2.2);
    this.haloMat.opacity = 0.35 + c.hat * 0.45;
    // surf rings round the stacks swell on the kick
    this.foamMat.opacity = 0.22 + c.pulse * 0.35;
    const sw = 1 + c.pulse * 0.12;
    for (const f of this.foams) f.scale.setScalar(f.userData.w * 0.75 * sw);
    for (const h of this.halos) h.quaternion.copy(camera.quaternion);

    this.world.ground.setReflections(refl);
  }

  // 0..1: how still the road holds for the lighthouse (World.js turns the usual sweeps off): from
  // inside the tunnel, so nothing moves as we come out, until we are level with it
  lhBend(D) {
    return ss(this.s0 - 260, this.s0 - 50, D) * (1 - ss(this.passS - 350, this.passS, D));
  }

  _updateLighthouse(c, beat, camera, refl, D) {
    const lh = this.lighthouse;
    // rides along at LH.hold ahead until the release, then stays where it is
    const rel = Math.min(D, this.relD) + LH.hold - D;
    lh.position.z = -rel;
    lh.visible = rel > -260 && D > this.lhFrom;
    const on = lh.visible;
    this.beamPivot.visible = on;
    this.lampHalo.visible = on;
    if (!on) {
      this.world.clouds.setProjector({ i: 0 });
      return;
    }
    // the lamp in the world, and where the bend shader shows it (the beam itself is not bent, so it
    // starts from the bent lamp: view-space offset uBend * depth^2, as in render/bend.js)
    const lampW = this._lampW.set(lh.position.x, lh.position.y + LH.lampY * LH.scale, lh.position.z);
    const v = this._lampB.copy(lampW).applyMatrix4(camera.matrixWorldInverse);
    const bz = Math.max(0, -v.z - bendUniforms.uBendFrom.value);
    v.x += bendUniforms.uBend.value.x * bz * bz;
    v.y += bendUniforms.uBend.value.y * bz * bz;
    v.applyMatrix4(camera.matrixWorld);
    this.beamPivot.position.copy(v);
    this.lampHalo.position.copy(v);
    this.lampHalo.quaternion.copy(camera.quaternion);

    // the signal: k = locked on the clouds, img = picture, pink, swap = cover -> title card
    const k = ss(...SIGNAL.up, beat) * (1 - ss(...SIGNAL.down, beat));
    const img = ss(...SIGNAL.img, beat) * (1 - ss(SIGNAL.down[0], SIGNAL.down[0] + 1.5, beat));
    const swap = ss(...SIGNAL.swap, beat);
    const pink = ss(...SIGNAL.up, beat) * (1 - swap);
    const col = this._col.copy(WARM).lerp(PINK, pink);
    if (swap > 0 && k > 0) col.lerp(AMBER, swap * (1 - ss(...SIGNAL.down, beat)));

    // where the picture sits on the deck (rides with us, drifting right while it's up)
    const prog = ss(SIGNAL.img[0], SIGNAL.down[1], beat);
    const sx = THREE.MathUtils.lerp(SPOT.x0, SPOT.x1, prog);
    const sz = THREE.MathUtils.lerp(SPOT.z0, SPOT.z1, prog);
    const spot = this._spot.set(camera.position.x + sx, CLOUD_H, camera.position.z + sz);

    // yaw: the sweep (one turn per bar), blended to the spot without ever spinning back
    const rot = (b) => -(b / TURN_BEATS) * TAU;
    const dx = spot.x - v.x;
    const dy = spot.y - v.y;
    const dz = spot.z - v.z;
    const thT = Math.atan2(dx, dz);
    const phT = Math.atan2(dy, Math.hypot(dx, dz));
    const ref = beat < (SIGNAL.up[1] + SIGNAL.down[0]) / 2 ? SIGNAL.up[0] : SIGNAL.down[1];
    const dRef = wrap(thT - rot(ref)) + (rot(ref) - rot(beat));
    const d = dRef + wrap(thT - rot(beat) - dRef);
    const th = rot(beat) + k * d;
    const ph = THREE.MathUtils.lerp(0.03, phT, k);
    this.beamPivot.rotation.set(-ph, th, 0, 'YXZ');
    const len = THREE.MathUtils.lerp(900, Math.hypot(dx, dy, dz), k);
    const R = THREE.MathUtils.lerp(55, SPOT.r * 0.7, k); // narrower than the picture: a shaft, not a wall
    this.beam.scale.set(R, R, len);
    this.beamBack.scale.set(R, R, len * (1 - k));
    this.beamBack.visible = k < 0.99;
    this.beamMat.uniforms.uColor.value.copy(col);
    this.beamMat.uniforms.uI.value = THREE.MathUtils.lerp(0.55 + c.pulse * 0.25, 0.4 + c.pulse * 0.2, k);
    this.lampMat.userData.baseColor.copy(col);
    setGlow(this.lampMat, 1.6 + c.pulse * 0.8); // no fog on it: kept modest, or it blooms into a sun
    this.lampHaloMat.color.copy(col).multiplyScalar(0.3 + 0.2 * c.pulse + 0.15 * k);
    this.lampHalo.scale.setScalar(45 + 15 * k);

    // the picture on the clouds: foreshortened along the view, so it reads round from the road
    const hd = Math.hypot(sx, sz);
    const elev = Math.atan2(CLOUD_H - camera.position.y, hd);
    const fx = sx / hd;
    const fz = sz / hd;
    this.world.clouds.setProjector({
      i: img * (1.15 + 0.35 * c.pulse),
      cx: spot.x,
      cz: spot.z,
      fx,
      fz,
      rx: SPOT.r,
      rz: Math.min(SPOT.r / Math.max(Math.sin(elev), 0.3), SPOT.r * 2.6),
      col,
      mix: swap,
      tex0: this.signal.cover,
      tex1: this.signal.title,
    });

    // the sea reflects the lamp: a long column of light across the bay towards us
    refl.push({ x: lampW.x, y: lampW.y, z: lampW.z, i: 0.9 + 0.4 * c.pulse, col });
  }

  _updateFleet(c, D, beat, refl) {
    for (const b of this.fleet) {
      const s = b.sPass + b.v * (c.t - b.tPass);
      const rel = s - D;
      const on = rel > -150 && rel < 700;
      b.g.visible = on;
      if (!on) continue;
      const p = b.phase;
      // bob on the swell, and a little kick on every beat
      b.g.position.set(b.x, (b.type === 'yacht' ? -1.4 : WATER_Y) + Math.sin(c.t * 1.3 + p) * 0.15 + c.pulse * 0.12, -rel);
      b.g.rotation.set(Math.sin(c.t * 0.8 + p) * 0.02 - c.pulse * 0.015, b.type === 'yacht' ? 0.06 : -Math.PI / 2, Math.sin(c.t * 1.1 + p) * 0.03);
      danceLights(b.lights, beat, c.hat);
      if (refl.length < 8) refl.push({ x: b.x, y: 7, z: -rel, i: 0.45 + c.hat * 0.7, col: b.type === 'yacht' ? ch.accent : ch.window });
    }
  }
}

// a fishing boat, bow to -x (scaled up in the fleet and turned to sail along the road): hull,
// wheelhouse, mast, and a string of lights from the bow over the mast to the stern
function makeFishingBoat(color) {
  const g = new THREE.Group();
  const hullGeo = new THREE.BoxGeometry(6, 1.1, 2.2, 6, 1, 1);
  const p = hullGeo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    // pointed bow, narrower keel
    const bow = THREE.MathUtils.smoothstep(-x, 0.5, 3);
    let z = p.getZ(i) * (1 - 0.85 * bow);
    if (y < 0) z *= 0.6;
    p.setZ(i, z);
    if (y > 0) p.setY(i, y + bow * 0.25);
  }
  hullGeo.computeVertexNormals();
  const hull = new THREE.Mesh(hullGeo, std({ color, roughness: 0.6 }));
  hull.position.y = 0.35;
  const trim = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.12, 2.0), std({ color: 0x3a2a24, roughness: 0.8 }));
  trim.position.set(0.2, 0.95, 0);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 1.5), std({ color: 0xf1ece2, roughness: 0.7 }));
  cabin.position.set(0.9, 1.6, 0);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 1.8), std({ color: 0x2d4a5a, roughness: 0.6 }));
  roof.position.set(0.9, 2.3, 0);
  const win = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 1.0), glowMat('window', 1.4));
  win.position.set(0.08, 1.75, 0);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.2, 6), std({ color: 0x3a2a24 }));
  mast.position.set(-0.9, 2.4, 0);
  g.add(hull, trim, cabin, roof, win, mast);
  // string lights: bow -> mast top -> stern (one mesh, danced in its shader: world/BulbString.js)
  const pts = [];
  const bowP = new THREE.Vector3(-3, 1.25, 0);
  const top = new THREE.Vector3(-0.9, 4.0, 0);
  const stern = new THREE.Vector3(3, 1.2, 0);
  for (let k = 0; k <= 7; k++) pts.push(bowP.clone().lerp(top, k / 7));
  for (let k = 1; k <= 8; k++) pts.push(top.clone().lerp(stern, k / 8));
  g.add(makeBulbString(pts, 0.11));
  g.traverse((o) => {
    o.frustumCulled = false;
    if (o.isMesh) o.castShadow = false;
  });
  return { group: g, lights: BULBS };
}

// the two pictures the lighthouse throws onto the clouds (light = white, no light = black):
//   cover : the track's cover art (public/cover.webp, or .jpg / .png), else a drawn stand-in
//   title : the title card it changes to once the light turns warm
function makeSignalPictures() {
  const N = 512;
  const canvas = (draw) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const g = cv.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, N, N);
    draw(g);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { tex, g };
  };
  const ring = (g) => {
    g.strokeStyle = '#fff';
    g.lineWidth = 14;
    g.beginPath();
    g.arc(N / 2, N / 2, N / 2 - 14, 0, TAU);
    g.stroke();
  };
  const heart = (g, cx, cy, r) => {
    g.beginPath();
    g.moveTo(cx, cy + r * 0.9);
    g.bezierCurveTo(cx - r * 1.5, cy - r * 0.1, cx - r * 0.7, cy - r * 1.2, cx, cy - r * 0.45);
    g.bezierCurveTo(cx + r * 0.7, cy - r * 1.2, cx + r * 1.5, cy - r * 0.1, cx, cy + r * 0.9);
    g.fill();
  };
  const text = (g, lines) => {
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const [str, y, px] of lines) {
      g.font = `bold ${px}px system-ui, sans-serif`;
      g.fillText(str, N / 2, y);
    }
  };
  const cover = canvas((g) => {
    ring(g);
    g.fillStyle = 'rgba(255,255,255,0.92)';
    heart(g, N / 2, N / 2 - 40, 110);
    text(g, [
      ['НА ЛОБОВОМ', 352, 44],
      ['СТЕКЛЕ', 400, 44],
    ]);
  });
  // just the artists: the song's two, a rule, the remix's two. High in the disc: thrown obliquely onto
  // the clouds, the picture lands lower than it is drawn
  const titleText = (g) => {
    ring(g);
    text(g, [
      ['PAYTA & FMSAO', 128, 46],
      ['OPHANIM', 236, 46],
      ['& DIONE', 290, 46],
    ]);
    g.fillStyle = '#fff';
    g.fillRect(N / 2 - 90, 178, 180, 6);
  };
  const title = canvas(titleText);
  // the real cover, if it's there (a plain Image, outside the loading manager: a missing file must not
  // hold the start button), clipped to the disc
  const tryLoad = (exts) => {
    if (!exts.length) return;
    const im = new Image();
    im.onload = () => {
      const g = cover.g;
      g.fillStyle = '#000';
      g.fillRect(0, 0, N, N);
      g.save();
      g.beginPath();
      g.arc(N / 2, N / 2, N / 2 - 14, 0, TAU);
      g.clip();
      const k = Math.max(N / im.width, N / im.height);
      g.drawImage(im, (N - im.width * k) / 2, (N - im.height * k) / 2, im.width * k, im.height * k);
      g.restore();
      // as light: the cover is pink and white, so keep its brightness, stretched: the white figure
      // lights up, the pink around it stays dim (in the pink beam both would read as the same pink)
      const px = g.getImageData(0, 0, N, N);
      const d = px.data;
      for (let i = 0; i < d.length; i += 4) {
        const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
        const v = Math.round(255 * Math.min(1, Math.max(0, (l - 0.6) / 0.36)) ** 1.2);
        d[i] = d[i + 1] = d[i + 2] = v;
      }
      g.putImageData(px, 0, 0);
      ring(g);
      cover.tex.needsUpdate = true;
      // the title card keeps the cover behind its text, dimmed so the names read over it
      const tg = title.g;
      tg.fillStyle = '#000';
      tg.fillRect(0, 0, N, N);
      tg.globalAlpha = 0.3;
      tg.drawImage(g.canvas, 0, 0);
      tg.globalAlpha = 1;
      titleText(tg);
      title.tex.needsUpdate = true;
    };
    im.onerror = () => tryLoad(exts.slice(1));
    im.src = `${import.meta.env.BASE_URL}cover.${exts[0]}`;
  };
  tryLoad(['webp', 'jpg', 'png']);
  return { cover: cover.tex, title: title.tex };
}
