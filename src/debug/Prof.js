// On-phone profiler: no Mac, so no Safari Web Inspector for the iPhone; this shows on screen what a
// frame is made of. Off unless the URL asks for it:
//
//   prof        a strip of the last ~3 s of frames (one bar per frame, its interval: green one vsync,
//               yellow two, red three or more) and, per second, the share of each; the game loop's
//               JS split into its parts (mean / worst ms); the last long frames (> 40 ms between
//               frames) with what the frame before them spent its time on
//   prof=gpu    also the GPU: the frame waits for the GPU before and after every pass of the chain
//               (scene, shadow map, bloom, grade, fxaa) and after the news inset, so each one's time
//               is its own. The waits spoil the frame pacing: for the numbers only. The wait reads one
//               pixel of the canvas back (readPixels): gl.finish() alone returned at once in Safari
//               (the whole scene came out at 2 ms on an iPhone), a read-back has to wait for the queue.
//
// A long frame whose previous frame was short in JS was held up by the GPU, or by the browser (garbage
// collection, compositing) outside our code.
const q = new URLSearchParams(location.search);
const MODE = q.has('prof') ? (q.get('prof') === 'gpu' ? 'gpu' : 'cpu') : null;

const N = 180; // frames in the strip
const LONG = 40; // ms: a long frame
const now = () => performance.now();
const fmt = (v) => (v < 10 ? v.toFixed(1) : v.toFixed(0));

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
    this.head = 0;
    this.lastRaf = 0;
    this.sums = {}; // lap -> { sum, max, n } over the current second (CPU, and gpu:<pass>)
    this.cur = {}; // this frame's laps
    this.prevFrame = null; // { js, laps } of the frame before
    this.longs = [];
    this.buckets = [0, 0, 0];
    this.t1 = now();
  }

  // (main.js) start of a drawn frame; raf = the requestAnimationFrame timestamp
  start(raf) {
    if (this.lastRaf) {
      const dt = raf - this.lastRaf;
      this.dts[this.head] = dt;
      this.head = (this.head + 1) % N;
      this.buckets[dt < 20 ? 0 : dt < 37 ? 1 : 2]++;
      if (dt > LONG && this.prevFrame) {
        const top = Object.entries(this.prevFrame.laps)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([k, v]) => `${k} ${fmt(v)}`)
          .join(', ');
        this.longs.unshift(`${dt.toFixed(0)} ms  before: js ${fmt(this.prevFrame.js)} (${top})`);
        this.longs.length = Math.min(this.longs.length, 5);
      }
    }
    this.lastRaf = raf;
    this.cur = {};
    this.f0 = this.lap0 = now();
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
    s.max = Math.max(s.max, v);
    s.n++;
  }

  end() {
    const js = now() - this.f0;
    for (const [k, v] of Object.entries(this.cur)) this._add(k, v);
    this._add('js', js);
    this.prevFrame = { js, laps: this.cur };
    this._strip();
    if (now() - this.t1 >= 1000) this._text();
  }

  // paused / not drawing: the gap is no frame
  idle() {
    this.lastRaf = 0;
    this.prevFrame = null;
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
      pass.render = (...a) => {
        wait();
        shadowIn = 0;
        const s = now();
        r(...a);
        wait();
        this.cur[`gpu ${name}`] = (this.cur[`gpu ${name}`] ?? 0) + now() - s - shadowIn;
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
    for (const ms of [16.7, 33.3, 50]) g.fillRect(0, Math.round(y(ms)), W, 1);
    for (let i = 0; i < N; i++) {
      const dt = this.dts[(this.head + i) % N];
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
    const lines = [`frames 16: ${pct(0)}  33: ${pct(1)}  50+: ${pct(2)}   (${n}/s)`];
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
    if (this.longs.length) lines.push('long frames:', ...this.longs.map((l) => '  ' + l));
    this.txt.textContent = lines.join('\n');
    this.sums = {};
    this.buckets = [0, 0, 0];
    this.t1 = now();
  }
}

export const prof = MODE ? new Prof(MODE) : null;
