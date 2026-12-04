// Live TV inset while we're in the news helicopter's spotlight (traffic/HeliChase.js): a second
// camera films us from high up beside the road, and its feed plays in a picture-in-picture in the
// top-right corner with a LIVE badge, our on-air clock, the channel's bug and a ticker running the
// song's lyrics (src/data/lyrics.txt; plain lines or LRC with timestamps); on an upright phone it spans
// the top of the screen (style.css). It rolls in when we catch
// the beam and cuts away when we lose it. The ticker runs on all the time, shown or not (like a real
// channel's), so each time the inset comes back it is further along, not at its first word.
// Cost control: the feed is rendered into a small render target only every few frames (TV-like
// judder is fine) without post-processing, shadow-map updates or the rain around the main camera,
// then drawn each frame as one textured quad. ?news=0 turns it off (to compare frame rates).
import * as THREE from 'three';

import lyricsRaw from '../data/lyrics.txt?raw';

const ON = new URLSearchParams(location.search).get('news') !== '0';
// the story in one headline, echoing the song ("мне домой далеко, будто дома и нету")
const TICKER = 'ВОДИТЕЛЬ РОЗОВОЙ МАШИНЫ ВСЮ НОЧЬ ЕДЕТ ДОМОЙ. ДОМ ДАЛЕКО. А ЕСТЬ ЛИ ДОМ? СКОРО УЗНАЕМ! · ';
const CHARS_PER_S = 9; // ticker reading speed

// lyrics: [{ t (s, full-track time) | null, text }]
function parseLyrics(raw) {
  const out = [];
  for (const line of raw.split(String.fromCharCode(10))) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = /^\s*\[(\d+):(\d+(?:[.,]\d+)?)\]\s*(.*)$/.exec(line.trim()); // trim: Windows line ends
    if (m) out.push({ t: +m[1] * 60 + parseFloat(m[2].replace(',', '.')), text: m[3].trim() });
    else out.push({ t: null, text: line.trim() });
  }
  return out.filter((l) => l.text);
}
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export class NewsCam {
  constructor(renderer, scene, { mobile = false } = {}) {
    this.on = ON;
    if (!ON) return;
    this.renderer = renderer;
    this.scene = scene;
    this.every = 2; // render the feed every other frame (every 3rd read as stutter on a phone at 30 fps)
    const W = mobile ? 480 : 960; // the inset is big now: full width on an upright phone, half the screen on a PC
    this.rt = new THREE.WebGLRenderTarget(W, Math.round((W * 9) / 16), { type: THREE.HalfFloatType });
    // far 260: the shot looks steeply down (its top edge meets the ground ~100 m away), so the sky dome
    // and the cloud deck (spheres of ~900 m round the main camera, drawn full screen with heavy shaders)
    // are clipped away and far scenery is culled: most of the cost of this second view
    this.cam = new THREE.PerspectiveCamera(26, 16 / 9, 1, 260);
    this.look = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this.frame = 0;
    this.k = 0; // 0 hidden .. 1 shown

    // the quad: TV look (scanlines, a little noise and a vignette), tone mapped like the main view
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tMap: { value: this.rt.texture }, uTime: { value: 0 }, uOpen: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tMap; uniform float uTime, uOpen;
        varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          // opening: the picture rolls in from a bright horizontal line, like an old TV
          float band = smoothstep(0.0, 0.08, uOpen * 1.1 - abs(vUv.y - 0.5) * 2.0);
          vec3 c = texture2D(tMap, vUv).rgb;
          c *= 0.92 + 0.08 * sin(vUv.y * 540.0);
          c += (hash(vUv * 400.0 + uTime) - 0.5) * 0.05;
          vec2 q = vUv - 0.5;
          c *= 1.0 - dot(q, q) * 0.9;
          gl_FragColor = vec4(c * band + vec3(0.9) * (1.0 - band) * step(abs(vUv.y - 0.5), 0.02), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
    });
    this.quadScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // DOM frame over the picture
    const el = document.createElement('div');
    el.id = 'news';
    el.innerHTML =
      '<div class="news-live"><span class="dot"></span>ПРЯМОЙ ЭФИР <span class="clock">0:00</span></div>' +
      '<div class="news-bug">НЕОН<b>ТВ</b></div>' +
      '<div class="news-ticker"><div class="news-run"></div></div>';
    document.body.appendChild(el);
    this.el = el;
    this.clock = el.querySelector('.clock');
    this.run = el.querySelector('.news-run');
    this._sec = -1;

    // ticker text: timed lyrics follow the song, untimed ones loop, no lyrics -> channel news
    const lyr = parseLyrics(lyricsRaw);
    this.timed = lyr.filter((l) => l.t !== null).sort((a, b) => a.t - b.t);
    const loop = this.timed.length ? '' : (lyr.length ? lyr.map((l) => l.text).join(' · ') + ' · ' : TICKER);
    if (loop) this._setRun(loop.repeat(loop.length < 120 ? 3 : 1));
    this._line = -2;
  }

  // a new text scrolls in from its start, at a steady reading speed
  _setRun(text) {
    this.run.innerHTML = esc(text);
    this._runS = Math.max(6, text.length / CHARS_PER_S);
    this._runT = 0;
  }

  // k: 0..1 on air (in the spotlight); airTime: seconds on air; carX: our car; heli: its world position
  update(dt, t, k, carX, heli, airTime = 0) {
    if (!this.on) return;
    // the ticker's clock: the game's own (main.js calls this only while the game runs: it stands still
    // on pause), not reset when the inset goes away
    this._runT = (this._runT ?? 0) + dt;
    const sec = Math.floor(airTime);
    if (sec !== this._sec) {
      this._sec = sec;
      this.clock.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    }
    if (this.timed.length) {
      // the line being sung now (and the next one), restarted when it changes
      let i = -1;
      while (i + 1 < this.timed.length && this.timed[i + 1].t <= t) i++;
      if (i !== this._line) {
        this._line = i;
        const cur = i >= 0 ? this.timed[i].text : '';
        const next = this.timed[i + 1]?.text ?? '';
        this._setRun([cur, next].filter(Boolean).join('   ·   ') || TICKER);
      }
    }
    const target = k > 0.5 ? 1 : 0;
    this.k += (target - this.k) * (1 - Math.exp(-9 * dt)); // quick roll in / cut away
    if (Math.abs(this.k - target) < 0.005) this.k = target;
    const shown = this.k > 0.02;
    this.el.classList.toggle('on', shown);
    // the scroll: across the whole bar and on round, at its own pace (style.css: padding-left 100%,
    // so -100% of its own width has it come in from the right edge and leave past the left one)
    if (shown) this.run.style.transform = `translateX(${(-100 * ((this._runT / this._runS) % 1)).toFixed(2)}%)`;
    this.el.style.opacity = Math.min(1, this.k * 3).toFixed(3);
    this.mat.uniforms.uOpen.value = this.k;
    this.mat.uniforms.uTime.value = t % 100;
    if (this.k <= 0.02) return;
    // high over the street behind us (the towers stand on both sides), drifting; a long lens that
    // slowly breathes
    const cam = this.cam;
    cam.position.set(carX * 0.5 + 7 * Math.sin(t * 0.21), 62 + 4 * Math.sin(t * 0.33), 40 + 8 * Math.sin(t * 0.17));
    // aim at our car, pulled a little towards the police helicopter so its beam is in the shot
    this._v.set(carX, 0.8, 0).lerp(heli, 0.22);
    if (this.look.lengthSq() === 0) this.look.copy(this._v);
    this.look.lerp(this._v, 1 - Math.exp(-3 * dt)); // the camera operator lags a little
    cam.lookAt(this.look);
    cam.fov = 24 + 3 * Math.sin(t * 0.27);
    cam.updateProjectionMatrix();
  }

  // for the loading warm-up (main.js): the inset's shader and its render target made ready before the
  // run instead of when the inset first comes up. Compiled, then drawn once (a program's first use
  // still sets up its uniforms): onto the canvas, which the start screen covers until the run.
  async warmUp() {
    if (!this.on) return;
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.initRenderTarget(this.rt);
    r.setRenderTarget(null); // as in render(): the quad goes to the screen
    let compiled;
    try {
      compiled = r.compileAsync(this.quadScene, this.quadCam);
    } finally {
      r.setRenderTarget(prev);
    }
    await compiled;
    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCam);
    r.setRenderTarget(prev);
  }

  // after the main frame: refresh the feed now and then, draw the inset every frame
  render(hide = []) {
    if (!this.on || this.k <= 0.02) return;
    const r = this.renderer;
    if (this.frame++ % this.every === 0) {
      const shadowAuto = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      const vis = hide.map((o) => o.visible);
      hide.forEach((o) => (o.visible = false));
      r.setRenderTarget(this.rt);
      r.clear();
      r.render(this.scene, this.cam);
      r.setRenderTarget(null);
      hide.forEach((o, i) => (o.visible = vis[i]));
      r.shadowMap.autoUpdate = shadowAuto;
    }
    // the inset sits where the DOM frame is (top right)
    const b = this.el.getBoundingClientRect();
    const autoClear = r.autoClear;
    r.autoClear = false;
    r.setViewport(b.left, innerHeight - b.bottom, b.width, b.height);
    r.render(this.quadScene, this.quadCam);
    r.setViewport(0, 0, innerWidth, innerHeight);
    r.autoClear = autoClear;
  }
}
