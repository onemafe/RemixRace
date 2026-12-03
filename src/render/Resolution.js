// Dynamic resolution. The game is fill-bound: GPU time follows the number of pixels drawn (measured:
// pixel ratio 1.5 -> 1.0 takes ~45% off the frame), so the pixel ratio is the knob that trades sharpness
// for frame rate. It starts at the device's cap and steps down while the frames are slow:
//
//   - judged on the median time between drawn frames over ~1.5 s of driving (a hitch, a tab switch or the
//     first frame after a pause don't count), slow = slower than ~50 fps
//   - one step at a time (STEP), never below MIN, at most one change per window (each change reallocates
//     the composer's render targets: a short hitch)
//   - a level that was too slow is never tried again this session (no sharp / blurry / sharp flicker);
//     after a long run of full-rate frames it climbs back one step, up to the level below that one
//
// ?dpr=<n> in the URL fixes the ratio instead (debug/Perf.js).
const STEP = 0.125;
const MIN = 1;
const WINDOW_MS = 1500;
const SLOW_MS = 20; // median frame time above this: too slow (< 50 fps)
const FAST_MS = 17.5; // below this: at the refresh rate (60 Hz)
const RAISE_AFTER = 4; // full-rate windows in a row before stepping back up

export class DynamicResolution {
  // apply(ratio): set the new pixel ratio on the renderer and the composer
  constructor(max, apply) {
    this.max = max;
    this.ratio = max;
    this.ceiling = Infinity; // lowest ratio found too slow
    this.apply = apply;
    this._dts = [];
    this._t = 0;
    this._fast = 0;
  }

  // every drawn frame while driving; dt = ms since the previous drawn frame
  update(dt) {
    if (dt > 0 && dt < 250) {
      this._dts.push(dt);
      this._t += dt;
    }
    if (this._t < WINDOW_MS) return;
    const d = this._dts.sort((a, b) => a - b);
    const med = d[d.length >> 1];
    this._dts.length = 0;
    this._t = 0;
    if (med > SLOW_MS && this.ratio > MIN) {
      this.ceiling = Math.min(this.ceiling, this.ratio);
      this._fast = 0;
      this._set(this.ratio - STEP);
    } else if (med < FAST_MS && this.ratio + STEP < Math.min(this.ceiling, this.max + 1e-6)) {
      if (++this._fast >= RAISE_AFTER) {
        this._fast = 0;
        this._set(this.ratio + STEP);
      }
    } else {
      this._fast = 0;
    }
  }

  // no frames (start screen, pause): the next window starts afresh
  reset() {
    this._dts.length = 0;
    this._t = 0;
  }

  _set(r) {
    this.ratio = Math.max(MIN, Math.min(this.max, Math.round(r / STEP) * STEP));
    this.apply(this.ratio);
  }
}
