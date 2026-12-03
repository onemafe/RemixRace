// On-phone profiler: no Mac, so no Safari Web Inspector for the iPhone; this shows on screen what a
// frame is made of. Off unless the URL asks for it:
//
//   prof        a strip of the last ~3 s of frames (one bar per frame, its interval: green one vsync,
//               yellow two, red three or more) and, per second, the share of each; the game loop's
//               JS split into its parts (mean / worst ms); what went to the GPU driver per second
//               (shader programs linked, textures uploaded, buffer data); the last long frames (> 40 ms
//               between frames) with what happened since the frame before them: its JS, its biggest
//               parts, and the programs / textures / buffers sent in that time
//   prof=gpu    also the GPU: the frame waits for the GPU before and after every pass of the chain
//               (scene, shadow map, bloom, grade, fxaa) and after the news inset, so each one's time
//               is its own. The waits spoil the frame pacing: for the numbers only. The wait reads one
//               pixel of the canvas back (readPixels): gl.finish() alone returned at once in Safari
//               (the whole scene came out at 2 ms on an iPhone), a read-back has to wait for the queue.
//
// A long frame whose previous frame was short in JS and sent nothing big was held up by the GPU, or by
// the browser (garbage collection, compositing) outside our code. A long frame after "+prog" waited for
// a shader to compile; after "tex" for a texture upload.
// Beat: main.js sets prof.beat each frame; the strip marks every beat (white tick) and half beat (grey),
// and a long frame shows the beat phase of the frame before it (@0.50 = on the off-beat), to see if the
// hitches follow the music. Main: a timer ticks every ~4 ms; "main N" is the longest the main thread went
// without running it since the frame before. N about the frame's length: the thread was busy (style /
// layout of the HTML overlays, garbage collection, other tasks); N small: the frame waited on the GPU or
// the browser's compositor with the thread free.
// The header shows the build (the bundle's hash), to tell a fresh page from a cached one.
// (The profiler itself allocates next to nothing per frame, so it doesn't bring on collections.)
const q = new URLSearchParams(location.search);
const MODE = q.has('prof') ? (q.get('prof') === 'gpu' ? 'gpu' : 'cpu') : null;
const BUILD = /-([A-Za-z0-9_-]{6,})\.js/.exec(import.meta.url)?.[1] ?? 'dev';

const N = 180; // frames in the strip
const LONG = 40; // ms: a long frame
const now = () => performance.now();
const fmt = (v) => (v < 10 ? v.toFixed(1) : v.toFixed(0));
const kb = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)}M` : `${Math.round(b / 1024)}K`);

// texture size in pixels from the upload call's arguments (a source with width / height, else numbers)
function texPx(name, a) {
  for (const x of a) if (x && typeof x === 'object' && !ArrayBuffer.isView(x) && 'width' in x) return x.width * x.height;
  if (name === 'texImage2D' || name === 'compressedTexImage2D') return a[3] * a[4] || 0;
  if (name === 'texSubImage2D') return a[4] * a[5] || 0;
  if (name === 'texImage3D') return a[3] * a[4] * a[5] || 0;
  if (name === 'texSubImage3D') return a[5] * a[6] * a[7] || 0;
  return 0;
}
const bufBytes = (x) => (typeof x === 'number' ? x : (x?.byteLength ?? 0));

class Prof {
  constructor(mode) {
    this.gpuMode = mode === 'gpu';
    this.el = document.createElement('div');
    this.el.style.cssText =
      'position:fixed;left:6px;top:calc(6px + env(safe-area-inset-top));z-index:101;padding:5px 7px;' +
      'font:10px/1.35 ui-monospace,Consolas,monospace;color:#fff;background:rgba(0,0,0,.62);' +
      'border-radius:6px;white-space:pre;pointer-events:none;max-width:calc(100vw - 12px);overflow:hidden';
    this.cv = document.createElement('canvas');
    this.cv.width = N * 2;
    this.cv.height = 70;
    this.cv.style.cssText = `display:block;width:${N}px;height:35px;margin-bottom:3px`;
    this.txt = document.createElement('div');
    this.el.append(this.cv, this.txt);
    document.body.appendChild(this.el);
    this.g = this.cv.getContext('2d');

    this.dts = new Float32Array(N); // frame intervals, a ring
    this.ticks = new Uint8Array(N); // 2: a beat started this frame, 1: a half beat
    this.beat = 0; // (main.js) the song beat of this frame
    this.prevBeat = 0;
    // main thread pulse: the longest gap between timer ticks since the last frame start
    this.mt = 0;
    this.tick = now();
    const tick = () => {
      const t = now();
      if (t - this.tick > this.mt) this.mt = t - this.tick;
      this.tick = t;
      setTimeout(tick, 4);
    };
    setTimeout(tick, 4);
    this.head = 0;
    this.lastRaf = 0;
    this.sums = {}; // lap -> { sum, max, n } over the current second (CPU, and gpu <pass>)
    this.cur = {}; // this frame's laps (the object is reused: keys stay, values go back to 0)
    this.prev = {}; // the laps of the frame before (copied into)
    this.prevJs = -1; // its JS (-1: none)
    // sent to the driver since the last frame start / over the current second
    this.io = { prog: 0, tex: 0, texPx: 0, buf: 0 };
    this.ioSec = { prog: 0, tex: 0, texPx: 0, buf: 0 };
    this.longs = [];
    this.buckets = [0, 0, 0];
    this.t1 = now();
  }

  // (main.js, once the renderer is up) count what goes to the driver: programs, textures, buffers
  attach(renderer) {
    const gl = renderer.getContext();
    const io = this.io;
    const wrap = (name, count) => {
      const f = gl[name];
      if (typeof f !== 'function') return;
      gl[name] = function (...a) {
        count(a);
        return f.apply(gl, a);
      };
    };
    wrap('linkProgram', () => io.prog++);
    for (const name of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'compressedTexImage2D']) {
      wrap(name, (a) => {
        io.tex++;
        io.texPx += texPx(name, a);
      });
    }
    wrap('bufferData', (a) => (io.buf += bufBytes(a[1])));
    wrap('bufferSubData', (a) => (io.buf += a[4] ? a[4] * (a[2]?.BYTES_PER_ELEMENT ?? 1) : bufBytes(a[2])));
  }

  // (main.js) start of a drawn frame; raf = the requestAnimationFrame timestamp
  start(raf) {
    const io = this.io;
    const gap = now() - this.tick; // (the gap still open now counts too)
    if (gap > this.mt) this.mt = gap;
    if (this.lastRaf) {
      const dt = raf - this.lastRaf;
      this.dts[this.head] = dt;
      this.head = (this.head + 1) % N;
      this.buckets[dt < 20 ? 0 : dt < 37 ? 1 : 2]++;
      if (dt > LONG && this.prevJs >= 0) this._long(dt);
    }
    for (const k in io) {
      this.ioSec[k] += io[k];
      io[k] = 0;
    }
    this.mt = 0;
    this.lastRaf = raf;
    for (const k in this.cur) this.cur[k] = 0;
    this.f0 = this.lap0 = now();
  }

  _long(dt) {
    const io = this.io;
    let a = '';
    let av = -1;
    let b = '';
    let bv = -1;
    for (const k in this.prev) {
      const v = this.prev[k];
      if (v > av) [b, bv, a, av] = [a, av, k, v];
      else if (v > bv) [b, bv] = [k, v];
    }
    let s = `${dt.toFixed(0)} ms  js ${fmt(this.prevJs)} (${a} ${fmt(av)}${b ? `, ${b} ${fmt(bv)}` : ''})`;
    s += ` main ${this.mt.toFixed(0)} @${(((this.prevBeat % 1) + 1) % 1).toFixed(2)}`;
    if (io.prog) s += ` +prog ${io.prog}`;
    if (io.tex) s += ` tex ${io.tex}×${kb(io.texPx * 4)}`;
    if (io.buf > 65536) s += ` buf ${kb(io.buf)}`;
    this.longs.unshift(s);
    this.longs.length = Math.min(this.longs.length, 5);
  }

  // the time since the previous lap (or the start) goes to `name`
  lap(name) {
    const t = now();
    this.cur[name] = (this.cur[name] ?? 0) + t - this.lap0;
    this.lap0 = t;
  }

  _add(name, v) {
    const s = (this.sums[name] ??= { sum: 0, max: 0, n: 0 });
    s.sum += v;
    if (v > s.max) s.max = v;
    s.n++;
  }

  end() {
    const js = now() - this.f0;
    for (const k in this.cur) {
      this._add(k, this.cur[k]);
      this.prev[k] = this.cur[k];
    }
    this._add('js', js);
    this.prevJs = js;
    const i = (this.head + N - 1) % N; // this frame's slot in the strip
    this.ticks[i] = Math.floor(this.beat) !== Math.floor(this.prevBeat) ? 2 : Math.floor(this.beat * 2) !== Math.floor(this.prevBeat * 2) ? 1 : 0;
    this.prevBeat = this.beat;
    this._strip();
    if (now() - this.t1 >= 1000) this._text();
  }

  // paused / not drawing: the gap is no frame
  idle() {
    this.lastRaf = 0;
    this.prevJs = -1;
  }

  // prof=gpu: time every pass of the chain and the shadow map on the GPU (wait before and after)
  attachGpu(renderer, passes) {
    if (!this.gpuMode) return;
    const gl = renderer.getContext();
    const px = new Uint8Array(4);
    // wait for the GPU: read a pixel of the canvas (the read framebuffer is put back as it was, so
    // three.js' cached bindings stay true)
    const wait = () => {
      const prev = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, prev);
    };
    this._wait = wait;
    let shadowIn = 0; // shadow map time spent inside the current pass (taken out of it)
    const sm = renderer.shadowMap;
    const smRender = sm.render.bind(sm);
    sm.render = (...a) => {
      wait();
      const s = now();
      smRender(...a);
      wait();
      const d = now() - s;
      shadowIn += d;
      this.cur['gpu shadows'] = (this.cur['gpu shadows'] ?? 0) + d;
    };
    for (const [name, pass] of passes) {
      const r = pass.render.bind(pass);
      const key = `gpu ${name}`;
      pass.render = (...a) => {
        wait();
        shadowIn = 0;
        const s = now();
        r(...a);
        wait();
        this.cur[key] = (this.cur[key] ?? 0) + now() - s - shadowIn;
      };
    }
  }

  // prof=gpu: wait for the GPU here (before the lap that should include it)
  sync() {
    this._wait?.();
  }

  _strip() {
    const g = this.g;
    const W = this.cv.width;
    const H = this.cv.height;
    const y = (ms) => H - (Math.min(ms, 66) / 66) * H;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.25)';
    g.fillRect(0, Math.round(y(16.7)), W, 1);
    g.fillRect(0, Math.round(y(33.3)), W, 1);
    g.fillRect(0, Math.round(y(50)), W, 1);
    for (let i = 0; i < N; i++) {
      const k = (this.head + i) % N;
      if (this.ticks[k]) {
        g.fillStyle = this.ticks[k] === 2 ? '#fff' : '#888';
        g.fillRect(i * 2, 0, 2, 8);
      }
      const dt = this.dts[k];
      if (!dt) continue;
      g.fillStyle = dt < 20 ? '#5fd16a' : dt < 37 ? '#f2c94c' : '#ff5a5a';
      const top = y(dt);
      g.fillRect(i * 2, top, 2, H - top);
    }
  }

  _text() {
    const b = this.buckets;
    const n = b[0] + b[1] + b[2] || 1;
    const pct = (k) => `${Math.round((b[k] / n) * 100)}%`;
    const lines = [`prof ${BUILD}${this.gpuMode ? ' gpu' : ''}`, `frames 16: ${pct(0)}  33: ${pct(1)}  50+: ${pct(2)}   (${n}/s)`];
    const s = this.sums;
    const row = (k) => `${k} ${fmt(s[k].sum / s[k].n)}/${fmt(s[k].max)}`;
    if (s.js) lines.push(`js ${fmt(s.js.sum / s.js.n)} ms, worst ${fmt(s.js.max)}`);
    const cpu = Object.keys(s).filter((k) => k !== 'js' && !k.startsWith('gpu '));
    for (let i = 0; i < cpu.length; i += 3) lines.push('  ' + cpu.slice(i, i + 3).map(row).join('  '));
    const gpu = Object.keys(s).filter((k) => k.startsWith('gpu '));
    if (gpu.length) {
      const total = gpu.reduce((a, k) => a + s[k].sum / s[k].n, 0);
      lines.push(`gpu ${fmt(total)} ms (mean/worst):`);
      for (let i = 0; i < gpu.length; i += 3) lines.push('  ' + gpu.slice(i, i + 3).map((k) => row(k).slice(4)).join('  '));
    }
    const io = this.ioSec;
    lines.push(`sent/s: prog ${io.prog}  tex ${io.tex} (${kb(io.texPx * 4)})  buf ${kb(io.buf)}`);
    if (this.longs.length) lines.push('long frames (since the frame before):', ...this.longs.map((l) => '  ' + l));
    this.txt.textContent = lines.join('\n');
    this.sums = {};
    for (const k in io) io[k] = 0;
    this.buckets = [0, 0, 0];
    this.t1 = now();
  }
}

export const prof = MODE ? new Prof(MODE) : null;
