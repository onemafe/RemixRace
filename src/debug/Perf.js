// Performance overlay and A/B switches for checking the graphics on a real phone (no keys there, and
// no GPU timers in Safari): everything is set from the URL, e.g. http://<pc>:5173/?perf&dpr=1&bloom=0
//
//   perf        show the overlay: fps, mean / worst frame time and JS time per frame over the last
//               second, the pixel ratio and the size the 3D view is drawn at
//   dpr=<n>     pixel ratio (default: 1.25 on phones, 2 on computers; the screen's own is the limit)
//   bloom=0     no bloom pass
//   shadows=0   the key light casts no shadows
//   ink=0       no ink outlines / crease lines (the grade pass skips its depth taps)
//   fxaa=0      no antialiasing pass
//   cull=0      no culling of the bent world (render/cull.js): everything drawn, as before
//   clock=raw   the world runs on the audio clock as it is (steps of an audio buffer on iPhone), not
//               the smoothed one (Conductor.frameTime)
//   draw=0      the game runs but draws no 3D (the view stays empty): is a stall in the drawing?
//   ui=0        no page layers over the 3D view (title, vignette, flash, hints, HUD, TV frame)
//
// Frame time is the time between frames, so it shows the GPU as well (the frame waits for it), capped
// by the screen's refresh rate; JS time is the game loop alone. Clock: how far each frame's step of song
// time is off its frame interval (mean / worst, ms): what makes the motion judder even at a steady rate.
const q = new URLSearchParams(location.search);
const num = (k) => (q.has(k) && q.get(k) !== '' && Number.isFinite(+q.get(k)) ? +q.get(k) : null);

export const perfOpts = {
  show: q.has('perf'),
  dpr: num('dpr'),
  bloom: num('bloom') !== 0,
  shadows: num('shadows') !== 0,
  ink: num('ink') !== 0,
  fxaa: num('fxaa') !== 0,
  cull: num('cull') !== 0,
  clock: q.get('clock') !== 'raw',
  draw: num('draw') !== 0,
  ui: num('ui') !== 0,
};
if (!perfOpts.ui) {
  const st = document.createElement('style');
  st.textContent = '#cinema,#hud,#keyHint,#pauseBtn,#news{display:none!important}';
  document.head.appendChild(st);
}

export class PerfHud {
  constructor(renderer) {
    this.renderer = renderer;
    this.el = document.createElement('div');
    this.el.className = 'perf-hud';
    document.body.appendChild(this.el);
    this._t0 = performance.now();
    this._last = 0;
    this._dts = [];
    this._js = [];
    this._jit = [];
    this._prev = null; // { raf, song } of the last frame (null after a pause)
    const off = Object.entries(perfOpts).filter(([k, v]) => v === false && k !== 'show').map(([k]) => (k === 'clock' ? 'clock raw' : `${k} off`));
    this._flags = off.join(' · ');
  }

  // once per drawn frame: now = the frame's start (performance.now()), js = ms spent in the game loop,
  // raf = the requestAnimationFrame timestamp, song = the song (edit) time the frame was drawn at
  frame(now, js, raf, song) {
    const p = this._prev;
    if (p && Math.abs(song - p.song) < 0.25) this._jit.push(Math.abs((song - p.song) * 1000 - (raf - p.raf)));
    this._prev = { raf, song };
    if (this._last) this._dts.push(now - this._last);
    this._last = now;
    this._js.push(js);
    if (now - this._t0 < 1000) return;
    const dts = this._dts;
    const n = dts.length || 1;
    const mean = dts.reduce((a, b) => a + b, 0) / n;
    const worst = Math.max(0, ...dts);
    const jsMean = this._js.reduce((a, b) => a + b, 0) / (this._js.length || 1);
    const c = this.renderer.domElement;
    this.el.textContent =
      `${(1000 / mean).toFixed(0)} fps   ${mean.toFixed(1)} ms  worst ${worst.toFixed(0)}\n` +
      `js ${jsMean.toFixed(1)} ms   dpr ${this.renderer.getPixelRatio()}  ${c.width}x${c.height}\n` +
      `clock ${(this._jit.reduce((a, b) => a + b, 0) / (this._jit.length || 1)).toFixed(1)} ms  worst ${Math.max(0, ...this._jit).toFixed(0)}` +
      (this._flags ? `\n${this._flags}` : '');
    this._t0 = now;
    dts.length = 0;
    this._js.length = 0;
    this._jit.length = 0;
  }

  // idle (start screen, pause): no frames are drawn; don't count the gap as one long frame
  idle() {
    this._last = 0;
    this._prev = null;
  }
}
