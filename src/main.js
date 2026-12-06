import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';

import trackData from './data/trackmap.json';
import cutsData from './data/cuts.json';
import { TrackMap } from './core/TrackMap.js';
import { Conductor } from './core/Conductor.js';
import { World } from './world/World.js';
import { makePlayerCar, makeShadowMaterial, neon } from './world/Factories.js';
import { CameraRig } from './camera/CameraRig.js';
import { Cinema } from './fx/Cinema.js';
import { Traffic, routeRecords } from './traffic/Traffic.js';
import { BassRoll } from './traffic/BassRoll.js';
import { LightTrails } from './fx/LightTrails.js';
import { createGradePass } from './render/GradePass.js';
import { MipBloomPass } from './render/Bloom.js';
import { elev, skyFogUniforms } from './render/bend.js';
import { Shadows } from './render/Shadows.js';
import { Spray, Fireworks, Exhaust } from './fx/Particles.js';
import { Lightning } from './fx/Lightning.js';
import { PinkCompanion, CLEAR as PINK_CLEAR } from './traffic/PinkCompanion.js';
import { HeliChase } from './traffic/HeliChase.js';
import { NewsCam } from './fx/NewsCam.js';
import { RainStreaks, rainLevel, wiperAngle, setRainEdit } from './fx/Rain.js';
import { Input } from './player/Input.js';
import { Player } from './player/Player.js';
import { BeatFX } from './fx/BeatFX.js';
import { Debug } from './debug/Debug.js';
import { LookPanel } from './debug/LookPanel.js';
import { theme, toggleTheme, updateTheme } from './theme.js';
import { lookUniforms } from './render/toon.js';
import { look, applyLook } from './render/look.js';
import { wetUniforms, TAIL_N } from './world/RoadMaterial.js';
import { loading, screens, SHORT, TRACK } from './boot.js';
import { perfOpts, PerfHud } from './debug/Perf.js';
import { prof } from './debug/Prof.js';
import { bendCulling } from './render/cull.js';
import { steadyPrograms } from './render/steadyPrograms.js';

const isMobile = matchMedia('(pointer: coarse)').matches;
const _moonCol = new THREE.Color();
const _skyKey = new THREE.Color();

// ---------- renderer ----------
const app = document.getElementById('app');
// no canvas MSAA: the frame reaches the canvas as one full-screen quad; antialiasing is the FXAA pass
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
// pixel ratio: fixed, 2 everywhere (phones too: 1.5 looked soft on an iPhone, 3 was too slow), never above
// the screen's own; ?dpr=<n> in the URL overrides it (debug/Perf.js)
renderer.setPixelRatio(Math.min(devicePixelRatio, perfOpts.dpr ?? 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// far 1800: the coast's lighthouse is in view from ~1.5 km (world/CoastLife.js)
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 1800);

const composer = new EffectComposer(renderer);
const scenePass = new RenderPass(scene, camera);
composer.addPass(scenePass);
// bloom: soft glow round the light sources (halation); its mips are added by the grade pass (render/Bloom.js)
const bloom = new MipBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.75, 0.3, 1.0);
bloom.enabled = perfOpts.bloom;
composer.addPass(bloom);
// painted look: ink outlines, themed split toning, vignette (+ hit penalty); also the output step (ACES
// tone mapping + sRGB), so there's no separate OutputPass
const grade = createGradePass({ composer, camera, bloom });
grade.uniforms.uFilm.value = new URLSearchParams(location.search).get('look') === 'off' ? 0 : 1;
composer.addPass(grade);
// every knob of the look: render/look.js; L (or ?tune): sliders, saved in localStorage
const lookPanel = new LookPanel();
if (!perfOpts.ink) look.ink = look.crease = 0; // ?ink=0 (after the panel: it loads saved knobs)
const perfHud = perfOpts.show ? new PerfHud(renderer) : null;
// antialiasing, last (on the final sRGB image), on every device. Not MSAA on the composer targets: the
// ink outlines need the scene depth as a texture, and resolving a multisampled depth into it fails on
// some drivers (the whole frame came out NaN, i.e. black).
const fxaa = new FXAAPass();
fxaa.enabled = perfOpts.fxaa;
composer.addPass(fxaa);
prof?.attach(renderer); // ?prof: counts programs / textures / buffers sent to the driver (debug/Prof.js)
prof?.attachGpu(renderer, [['scene', scenePass], ['bloom', bloom], ['grade', grade], ['fxaa', fxaa]]); // ?prof=gpu (debug/Prof.js)

// ---------- game objects ----------
// the short edit or the full track (boot.js)
const map = new TrackMap(trackData, SHORT ? cutsData.short : []);
const conductor = new Conductor(`${import.meta.env.BASE_URL}${TRACK}`);
setRainEdit((b) => map.S(b));
const world = new World(scene, renderer, map);
const car = makePlayerCar(world.mats);
// contact shadow under the car (drawn before the additive glow pool)
const carShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 5.5).rotateX(-Math.PI / 2), makeShadowMaterial(0.85));
carShadow.position.y = 0.025;
carShadow.renderOrder = -1;
carShadow.frustumCulled = false;
scene.add(car, carShadow);
const input = new Input(renderer.domElement);
const player = new Player(car, input, map.endDistance);
const fx = new BeatFX(map, renderer);
let debug = null;

const bassRoll = new BassRoll(scene, map);
const heli = new HeliChase(scene, map);
// traffic keeps clear, in the helicopter's show, of its beam; of the pink car's lane while she drives
// off ahead and of the middle lane in the dolly zoom
const traffic = new Traffic(scene, map, world.mats, (lane, b) => heli.beamBusy(lane, b), PINK_CLEAR);
// then the records find their lanes through it (onto the rides and into the beam where they can)
routeRecords(map, traffic.vehicles, bassRoll.items, (b) => heli.beamLanes(b)?.[0] ?? null);
const trails = new LightTrails(scene);
const rain = new RainStreaks(scene);
const _wq = new THREE.Quaternion();
const _wy = new THREE.Vector3(0, 1, 0);
const rig = new CameraRig(camera, player, map);
const shadows = new Shadows(renderer, scene, isMobile ? 'low' : 'high');
shadows.light.castShadow = perfOpts.shadows; // ?shadows=0 (before the warm-up: no recompile later)
const spray = new Spray(scene);
const pinkSpray = new Spray(scene, 1.4); // the pink car's wheels throw water too
const exhaust = new Exhaust(scene);
// fireworks launched from the rooftops all through the city: from the second bar of drop 2, every
// 2 bars, then every bar and on beat 3 at the peak, and a finale on the last bar of the peak
const fwBeats = [];
for (let bar = 65; bar < 88; bar += 2) fwBeats.push(bar * 4, bar * 4 + 2.5);
for (let bar = 88; bar < 96; bar++) fwBeats.push(bar * 4, bar * 4 + 2);
fwBeats.push(380.5, 381, 381.5, 382);
const fireworks = new Fireworks(scene, map, fwBeats.filter((b) => !map.inCut(b)));
const lightning = new Lightning(world.skyRig, map);
const sprayCol = new THREE.Color();
const pink = new PinkCompanion(scene, map);
const news = new NewsCam(renderer, scene, { mobile: isMobile });
rig.companion = pink;
let rainClock = 0;
// our headlights: on while driving
const headlights = new THREE.SpotLight(0xeef2ff, 30, 70, 0.42, 0.6, 1.5);
headlights.position.set(0, 0.7, -2.0);
headlights.target.position.set(0, 0, -30);
car.add(headlights, headlights.target);
window.__rr = { scene, world, renderer, camera, composer, conductor, map, rig, elev, heli, look, lookUniforms, skyFogUniforms }; // debug handle

// Penalty for hitting a car: no death, the music muffles and the world loses its colour, then both
// recover over ~2 s. Repeated hits stack up to the maximum.
let penalty = 0;
function updatePenalty(dt, hits) {
  if (hits) penalty = 1;
  else penalty = Math.max(0, penalty - dt / 2.2);
  const p = penalty * penalty * (3 - 2 * penalty);
  conductor.setMuffle(p * 0.95);
  grade.uniforms.uSat.value = 1 - 0.85 * p;
  grade.uniforms.uDim.value = 1 - 0.3 * p;
}
const cinema = new Cinema(map);

// Tail lights reflected on the wet road (world/RoadMaterial.js): ours in slot 0, the pink car's in
// slot 1 while she's with us, then the nearest traffic ahead. tails: flat x, y, z, half width, r, g, b
// per vehicle (Traffic.tailLights).
const _tailOrder = [];
function setTailReflections(tails = []) {
  const P = wetUniforms.uTailP.value;
  const C = wetUniforms.uTailC.value;
  P[0].set(player.x, 0.72 + player.y, 2.21, 0.55);
  C[0].copy(neon.tail.color).multiplyScalar(0.3);
  // hers: the same lamps on her tail (pink_car.glb), wherever she is (also in front of the orbit camera)
  let k0 = 1;
  if (pink.active) {
    const pc = pink.car;
    P[1].set(pc.position.x + Math.sin(pc.rotation.y) * 2.2, 0.72, pc.position.z + Math.cos(pc.rotation.y) * 2.2, 0.55);
    C[1].copy(neon.tail.color).multiplyScalar(0.3);
    k0 = 2;
  }
  _tailOrder.length = 0;
  for (let i = 0; i < tails.length; i += 7) if (tails[i + 2] < 4) _tailOrder.push(i); // ahead of the camera
  _tailOrder.sort((a, b) => tails[b + 2] - tails[a + 2]); // nearest first (largest z)
  for (let k = k0; k < TAIL_N; k++) {
    const i = _tailOrder[k - k0];
    if (i === undefined) {
      P[k].w = 0;
      continue;
    }
    P[k].set(tails[i], tails[i + 1], tails[i + 2], tails[i + 3]);
    C[k].setRGB(tails[i + 4], tails[i + 5], tails[i + 6]).multiplyScalar(0.6);
  }
}

// ---------- loop ----------
let last = performance.now();
let running = false;
// Nothing on screen moves unless the song plays: the whole world runs on the song clock. On the start
// screen (the scene is hidden behind it: not drawn at all), on pause and once the song has ended, frames are skipped: the
// canvas keeps showing the last one. A resize (which clears the canvas), the theme fade and the look
// panel still draw.
let redraw = true;

function frame(now) {
  requestAnimationFrame(frame);
  const t0 = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const themeFading = updateTheme(dt); // light-theme crossfade (also while paused / on the start screen)
  const idle = !running || conductor.paused || conductor.ended;
  if (idle && !redraw && !themeFading && lookPanel.el.style.display !== 'block') {
    perfHud?.idle();
    prof?.idle();
    return;
  }
  redraw = false;
  prof?.start(now);

  // song time: the full-track clock, also in the edit (smoothed onto the frame clock: Conductor.frameTime)
  const editT = running ? conductor.frameTime(now, !perfOpts.clock) : 0;
  const t = running ? map.songTime(editT) : 0;
  const D = map.distanceAt(t);
  const speed = map.speedAt(t);
  elev.setD(D); // bridge hump: everything (camera, lights, shaders) reads it this frame

  const fxState = fx.update(t);
  const playing = running && !conductor.paused;
  const B = fxState.beat;
  if (prof) prof.beat = B;
  player.update(running && !conductor.paused ? dt : 0, D, speed, B);
  // build-up into drop 2 (last 2 bars of the break): the camera does a dolly zoom (CameraRig) and the
  // rain hangs in the air; on the drop the city's searchlights and windows flare up
  fxState.buildup = THREE.MathUtils.smoothstep(B, 248, 255.6) * (B < 256 ? 1 : 0);
  fxState.dropFlash = B >= 256 ? Math.exp(-(B - 256) * 1.2) : 0;
  fxState.beamLevel += 1.5 * fxState.dropFlash;
  pink.update(playing ? dt : 0, t, B, D, player.x);
  rig.update(dt, fxState.beat, D, speed, fxState.pulse);
  prof?.lap('player');
  carShadow.position.x = player.x;
  // contact shadow fades and spreads as we leave the road
  const lift = THREE.MathUtils.clamp(player.y / 4, 0, 1);
  carShadow.material.opacity = 0.85 * (1 - 0.8 * lift);
  carShadow.scale.setScalar(1 + 0.5 * lift);
  carShadow.rotation.y = car.rotation.y;
  fxState.playerX = player.x;
  world.update(D, camera, fxState);
  prof?.lap('world');
  // shadow light = the sky's light from above; off inside the tunnel
  const inTunnel = world.biomes.at(D).tunnel ? 1 : 0;
  const sunUp = world.atmo.sunUp ?? 0;
  // the contact shadow is the night's stand-in: by day the sun's own shadow is there (the parked pink
  // car has only that), and the blob under it read as a dark rectangle
  carShadow.material.opacity *= 1 - sunUp;
  // the stylised look (render/look.js): light, lamps, palette, sky, bloom, post
  applyLook(sunUp, { bloom, grade });
  // the key light (the only directional light, render/Shadows.js) is the moon at night (lavender,
  // strong enough to model shapes and drop readable shadows), the sky / sun at dawn; the sky's own key
  // (world.keyLight, from the sky keys) is folded into it
  const skyKey = _skyKey.copy(world.keyLight.color).lerp(world.hemi.color, 1 - sunUp);
  const keyCol = _moonCol.copy(look.moonColor).lerp(skyKey, sunUp);
  const keyI = THREE.MathUtils.lerp(look.moon, 0.7 + world.hemi.intensity * 0.6 + sunUp * 1.4, sunUp) + world.keyLight.intensity;
  shadows.update(player.x, keyCol, keyI * (1 - inTunnel), world.atmo.sunDir, sunUp);
  prof?.lap('look');
  // rain: drizzle all night, a downpour in the break; wet road with puddles; wipers on the car
  const wet = rainLevel(fxState.beat);
  rainClock += (playing ? dt : 0) * (1 - 0.94 * fxState.buildup);
  rain.update(rainClock, D, speed, camera, wet);
  world.setWetness(wet);
  const ru = world.roadMat.userData.uniforms;
  ru.uLampCol.value.copy(neon.lampHead.userData.baseColor).multiplyScalar(0.8 + fxState.hat * 1.5);
  ru.uEdgeCol.value.copy(neon.edge.userData.baseColor).multiplyScalar((0.8 + fxState.pulse) * fxState.neonLevel * look.neon);
  ru.uLamps.value = world.biomes.at(D + 60).lamps ? 1 : 0;
  sprayCol.copy(world.hemi.color).lerp(new THREE.Color(1, 1, 1), 0.7).multiplyScalar(0.9);
  spray.update(playing ? dt : 0, D, speed, player.x, player.y > 0.3 ? 0 : wet, sprayCol, 0, car.rotation.y);
  // hers in her own road frame (she's at world z, i.e. D - z along the road), drawn back in ours
  const pz = pink.car.position.z;
  pinkSpray.update(playing ? dt : 0, D - pz, pink.speedAt(B, speed), pink.x, pink.active ? wet : 0, sprayCol, pz, pink.car.rotation.y);
  exhaust.update(running && conductor.paused ? 0 : dt, D, speed, player.x, car.rotation.y);
  prof?.lap('rain');
  fireworks.update(t, D);
  const flash = lightning.update(t);
  world.skyMat.uniforms.flash.value = flash;
  world.hemi.intensity += flash * 1.4;
  // headlights: on while driving, off once we're parked (they lit up the whole lot in the last shot)
  headlights.intensity = 30 * (1 - THREE.MathUtils.smoothstep(B, map.stopBeat - 8, map.stopBeat));
  for (const w of car.userData.wipers ?? []) {
    w.obj.quaternion.copy(w.base).multiply(_wq.setFromAxisAngle(_wy, wiperAngle(fxState.beat, w.rear)));
  }
  bassRoll.update(t, D, player.x, playing ? dt : 0, fxState.beat, player.y);
  trails.update(D, player.x, car.rotation.y, bassRoll.streak);
  prof?.lap('fx');
  if (playing) conductor.setBass(bassRoll.bassLevel(t));
  // tunnel reverb: ramps over the first / last 15 m of the tunnel (the tail then rings past the exit)
  if (playing) {
    const tun = world.biomes.tunnelNear(D, 20);
    const into = tun ? THREE.MathUtils.clamp((D - tun.s0 + 5) / 15, 0, 1) * THREE.MathUtils.clamp((tun.s1 - D) / 15, 0, 1) : 0;
    conductor.setReverb(into);
  }
  let hits = traffic.update(t, D, player.x, fxState, player.y);
  setTailReflections(traffic.tailLights);
  prof?.lap('traffic');
  // ride ramps, decks and roofs; fly off kickers. A landing drops a ring on the road.
  player.updateVertical(playing ? dt : 0, D, traffic.ground, traffic.kick);
  if (player.landed > 4) bassRoll._spawnRing(D, player.x, t);
  player.landed = 0;
  heli.update(fxState, D, player.x, playing ? dt : 0, camera);
  news.update(dt, fxState.t, running ? heli.onAir : 0, player.x, heli.pos, heli.airTime);
  prof?.lap('heli');
  if (debug?.fakeHit) {
    debug.fakeHit = false;
    hits++;
  }
  if (running) {
    updatePenalty(conductor.paused ? 0 : dt, hits);
    cinema.update(fxState.beat, fxState.pulse, input.steer);
    // the pause button steps aside once the end card is up
    const hidePause = cinema.endCard > 0.05;
    if (hidePause !== pauseBtnHidden) pauseBtn.classList.toggle('hidden', (pauseBtnHidden = hidePause));
  }
  debug?.update(t, fxState, { speed, lane: player.lane });

  // nothing is drawn before the start: the start screen covers the canvas, and a first frame drawn
  // behind it compiled every shader at once, blocking the page for seconds while it loaded (the
  // warm-up compiles them in parallel instead)
  if (!running) return prof?.end();
  prof?.lap('ui');
  if (perfOpts.draw) composer.render();
  prof?.lap('render');
  if (perfOpts.draw) news.render([rain.lines]); // live TV inset while we're in the helicopter's spotlight (after the main frame)
  prof?.sync(); // (prof=gpu: the inset's GPU time goes into its lap)
  prof?.lap('news');
  perfHud?.frame(t0, performance.now() - t0, now, editT);
  prof?.end();
}
requestAnimationFrame(frame);

// Fit the canvas to the window. Phones: turning the phone or the browser bars sliding in and out
// change the size, and iOS reports the old size for a moment after a rotation, so the size is checked
// again for a few frames after any such event (the camera rig reframes from camera.aspect itself).
let fitW = 0;
let fitH = 0;
function fit() {
  const w = innerWidth;
  const h = innerHeight;
  if (w === fitW && h === fitH) return;
  fitW = w;
  fitH = h;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  redraw = true; // the resize cleared the canvas: draw it again, even when idle
}
function refit() {
  fit();
  let n = 0;
  const again = () => (fit(), ++n < 30 && requestAnimationFrame(again));
  requestAnimationFrame(again);
}
fit();
addEventListener('resize', refit);
addEventListener('orientationchange', refit);
visualViewport?.addEventListener('resize', refit);

// ---------- start ----------
const startEl = document.getElementById('start');
// Light theme (theme.js): pink for players. Warm is a dev comparison only: the T key (or ?theme=warm).
const showTheme = () => document.body.classList.toggle('warm', theme.name === 'warm');
addEventListener('keydown', (e) => {
  if (e.code === 'KeyT' && !e.repeat) (toggleTheme(), showTheme());
  // G: painted look on / off (to compare); also ?look=off in the URL
  if (e.code === 'KeyG' && !e.repeat) grade.uniforms.uFilm.value = grade.uniforms.uFilm.value > 0 ? 0 : 1;
});
showTheme();
const startBtn = document.getElementById('startBtn');

// ---------- screens: start, pause, end card (drawn by boot.js, ui/Screens.js) ----------
const pauseEl = document.getElementById('pause');
const pauseBtn = document.getElementById('pauseBtn');
let pauseBtnHidden = true;
// the upright end shot puts the two cars in the middle of the strip the end card leaves free below its
// pink mass (camera/CameraRig.js; the dithered edge reaches a little past the mass's outline)
screens.onFit = () => {
  if (screens.endBottom !== null) rig.endCarsY = THREE.MathUtils.clamp(screens.endBottom / innerHeight + 0.02, 0.35, 0.8);
};
screens.onFit();

// ---------- preload ----------
// The start button waits for everything: the music (downloaded + decoded), every GLB (all model
// loads go through THREE.DefaultLoadingManager and were started synchronously above), then a warm-up
// that compiles every shader and uploads every texture, so nothing stalls the first time it shows up.
// The bar (ui/Loading.js) counts the bytes as they arrive and each of these steps as it is done.
const modelsLoaded = new Promise((resolve) => {
  const m = THREE.DefaultLoadingManager;
  // onLoad fires right after the last loader callback; promise-based consumers (e.g. parked cars) attach
  // their meshes a microtask later, hence the extra macrotask
  m.onLoad = () => (loading.settle('models/'), setTimeout(resolve, 0));
  m.onProgress = (url) => loading.done(url); // (counts in full even where the bytes couldn't be streamed)
  m.onError = (url) => console.warn('preload failed:', url);
  if (m.itemsTotal === 0) resolve(); // nothing pending (should not happen)
});

// The number of visible point lights is part of every lit shader's key, so each change in it recompiles
// the whole world at once (the big hitch when a parking lot comes into view). Point lights that live
// inside a location group (gas station, end lot) only exist while that group is shown, and those groups
// are never on screen together: warm up the light setups "no lot" and "each lot alone".
async function warmUp() {
  // everything is built by now: cull the bent world by what the bend shader shows (render/cull.js)
  if (perfOpts.cull) bendCulling(scene, shadows.light);
  // no material program rebuilt every frame (their garbage stalled the iPhone): render/steadyPrograms.js
  steadyPrograms(scene);
  const groups = new Map(); // top-level group -> its point lights
  scene.traverse((o) => {
    if (!o.isPointLight || o.parent === scene) return;
    let top = o;
    while (top.parent !== scene) top = top.parent;
    if (!groups.has(top)) groups.set(top, []);
    groups.get(top).push(o);
  });
  const setups = [null, ...groups.keys()];
  // Everything shown (compile/render skip hidden objects) and nothing culled, lights of setup g only;
  // always undone in the same task, so the game loop never draws this state.
  const withSetup = (g, fn) => {
    const restore = [];
    const set = (o, k, v) => {
      restore.push([o, k, o[k]]);
      o[k] = v;
    };
    scene.traverse((o) => {
      if (!o.visible && !o.isLight) set(o, 'visible', true);
      if (o.frustumCulled) set(o, 'frustumCulled', false);
    });
    for (const [k, lights] of groups) for (const L of lights) set(L, 'visible', k === g);
    const prevTarget = renderer.getRenderTarget();
    // the composer's target, so tone mapping / colour space match RenderPass in game
    renderer.setRenderTarget(composer.readBuffer);
    try {
      return fn();
    } finally {
      renderer.setRenderTarget(prevTarget);
      for (let i = restore.length - 1; i >= 0; i--) {
        const [o, k, v] = restore[i];
        o[k] = v;
      }
    }
  };
  const textures = new Set();
  scene.traverse((o) => {
    for (const m of [o.material ?? []].flat()) {
      for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
      for (const u of Object.values(m.uniforms ?? {})) if (u?.value?.isTexture) textures.add(u.value);
    }
  });
  // progress: the textures, then each setup compiled, then each drawn once, then the post chain
  const steps = 2 + 2 * setups.length;
  let done = 0;
  const tick = () => loading.step('warm', ++done / steps);
  for (const t of textures) renderer.initTexture(t);
  tick();

  // 1) compile in parallel where the driver supports it (keeps the page responsive)
  await Promise.all(setups.map((g) => withSetup(g, () => renderer.compileAsync(scene, camera)).then(tick)));
  // 2) one real frame per setup catches what compile() doesn't (shadow-map depth shaders etc.); a
  //    frame apart so the loading label keeps painting
  for (const g of setups) {
    await new Promise((r) => requestAnimationFrame(r));
    withSetup(g, () => {
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
    });
    tick();
  }
  // 3) the full-screen shaders: the post chain (bloom, grade, FXAA) was first built on the run's first
  //    frame (a hitch right after the start), the news inset's quad when the inset first came up (a
  //    hitch mid-song). One pass through the composer with every draw turned into compileAsync: each
  //    pass sets its own target and defines as in game, so the programs are the very ones the game
  //    will use, built in parallel, and nothing is drawn (the scene itself was done above).
  //    Then one real frame of the chain: a program's first use still looks up its uniforms and sets
  //    up its vertex arrays, which was most of the first frame's time after the start (~70 ms at
  //    phone CPU speed). It goes onto the canvas, which the start screen covers until the run.
  const ready = [news.warmUp()];
  const draw = renderer.render;
  renderer.render = (s, c) => {
    if (s !== scene) ready.push(renderer.compileAsync(s, c));
  };
  try {
    composer.render();
  } finally {
    renderer.render = draw;
  }
  await Promise.all(ready);
  await new Promise((r) => requestAnimationFrame(r)); // (the loading label keeps painting)
  renderer.shadowMap.needsUpdate = true;
  composer.render();
  tick();
}

// The warm-up only needs the models, so it runs while the music (most of the download) is still coming
// in: on a phone network the shader compile is hidden behind the download instead of following it.
const audioLoaded = conductor.load().then(() => {
  loading.done(conductor.url);
  loading.step('audio', 1); // downloaded and decoded
});
const warmedUp = modelsLoaded.then(async () => {
  await new Promise((r) => requestAnimationFrame(r)); // let the label paint
  try {
    await warmUp();
  } catch (err) {
    console.warn('warm-up failed', err);
  }
});
Promise.all([audioLoaded, warmedUp])
  .then(() => loading.ready())
  .catch((err) => {
    loading.fail('ошибка загрузки трека');
    console.error(err);
  });

// Pause: the button top left, Space / Esc on a computer, and on its own when the screen is locked, the
// app switched or the tab hidden (some phones keep web audio playing in the background, and the song
// clock drives everything, so the ride would carry on unseen). The music and the song clock stop and
// the pause card waits for "Продолжить" (a tap or a key: iOS only resumes audio from a gesture).
// The card shows and goes at once (style.css: no fade, painted up front); inert while it's away.
const showPause = (on) => {
  pauseEl.classList.toggle('gone', !on);
  pauseEl.inert = !on;
};
// hard: the page went to the background, the audio context is put to sleep too (Conductor.pause)
function openPause(hard = false) {
  if (!running || conductor.ended) return;
  if (pauseEl.classList.contains('gone')) showPause(true);
  else if (!hard) return;
  conductor.pause(hard);
}
function closePause() {
  if (pauseEl.classList.contains('gone')) return;
  showPause(false);
  conductor.resume();
  document.activeElement?.blur?.();
}
// "Заново" / "Ещё раз": back to the start of the song (everything follows the song clock)
async function restart() {
  conductor.unlock(); // inside the tap
  conductor.resume();
  showPause(false);
  document.activeElement?.blur?.();
  await conductor.start(0);
}
document.addEventListener('visibilitychange', () => document.hidden && openPause(true));
addEventListener('pagehide', () => openPause(true));
pauseBtn.addEventListener('click', () => (pauseBtn.blur(), openPause()));
document.getElementById('resumeBtn').addEventListener('click', closePause);
document.getElementById('restartBtn').addEventListener('click', restart);
document.getElementById('againBtn').addEventListener('click', restart);
addEventListener('keydown', (e) => {
  if (!running || e.repeat || (e.code !== 'Space' && e.code !== 'Escape')) return;
  if (e.code === 'Space' && e.target.closest?.('button, a')) return; // a focused button takes its own Space
  e.preventDefault();
  if (pauseEl.classList.contains('gone')) openPause();
  else closePause();
});

// iOS also counts the first touch of the page as a chance to unlock audio
addEventListener('pointerdown', () => (running ? conductor.resumeIfInterrupted() : conductor.unlock()), { capture: true });
startBtn.addEventListener('click', async () => {
  conductor.unlock(); // must run synchronously inside the tap
  startEl.classList.add('gone');
  startBtn.blur();
  pauseBtn.classList.remove('hidden');
  pauseBtnHidden = false;
  await conductor.start(0);
  running = true;
  debug = new Debug(document.getElementById('hud'), conductor, map);
});
