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
//   mat=pbr     the old lighting: three's physical material + the stylize patch and the sky environment
//               map, instead of our own toon material (render/toon.js)
//
// Frame time is the time between frames, so it shows the GPU as well (the frame waits for it), capped
// by the screen's refresh rate; JS time is the game loop alone.
const q = new URLSearchParams(location.search);
const num = (k) => (q.has(k) && q.get(k) !== '' && Number.isFinite(+q.get(k)) ? +q.get(k) : null);

export const perfOpts = {
  show: q.has('perf'),
  dpr: num('dpr'),
  bloom: num('bloom') !== 0,
  shadows: num('shadows') !== 0,
  ink: num('ink') !== 0,
  fxaa: num('fxaa') !== 0,
  toon: q.get('mat') !== 'pbr',
};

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
    const off = Object.entries(perfOpts).filter(([k, v]) => v === false && k !== 'show').map(([k]) => `${k} off`);
    this._flags = off.join(' · ');
  }

  // once per drawn frame: now = the frame's start (performance.now()), js = ms spent in the game loop
  frame(now, js) {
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
      `js ${jsMean.toFixed(1)} ms   dpr ${this.renderer.getPixelRatio()}  ${c.width}x${c.height}` +
      (this._flags ? `\n${this._flags}` : '');
    this._t0 = now;
    dts.length = 0;
    this._js.length = 0;
  }

  // idle (start screen, pause): no frames are drawn; don't count the gap as one long frame
  idle() {
    this._last = 0;
  }
}
