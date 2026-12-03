// The loading bar in the start patch, honest: it shows the work actually done.
//   - downloads (DL_SHARE of the bar): the bytes of the models and the music that have arrived, counted
//     off the response bodies as they stream in (fetch is wrapped: three's FileLoader and the Conductor
//     both download with it), against the files' sizes (virtual:asset-sizes, vite.config.js)
//   - preparing (the rest): the game's code built into a world, the music decoded, then the warm-up
//     (every shader compiled and drawn once, ../main.js), each reported as a share of its own work
// The bar never moves back; the label says "загрузка" while bytes are still coming, then "подготовка".
import sizes from 'virtual:asset-sizes';

const DL_SHARE = 0.8;
const PREP = { code: 0.2, audio: 0.1, warm: 0.7 }; // shares of the preparing part

export class Loading {
  constructor(ui) {
    this.ui = ui;
    this.files = new Map(); // path ("models/x.glb") -> { size, got, asked }
    this.bytes = 0;
    this.got = 0;
    this.prep = { code: 0, audio: 0, warm: 0 };
    this.p = 0;
    this._raf = 0;
    this.finished = false;
  }

  // the files the game will download (paths as in virtual:asset-sizes)
  expect(paths) {
    for (const p of paths) {
      const size = sizes[p];
      if (!size || this.files.has(p)) continue;
      this.files.set(p, { size, got: 0, asked: false });
      this.bytes += size;
    }
  }

  // Count the bytes of every expected file as its body is read. Must run before the first download.
  watchFetch() {
    const fetch0 = window.fetch.bind(window);
    if (typeof TransformStream === 'undefined') return; // old browsers: files count when they finish (done())
    window.fetch = async (input, init) => {
      const res = await fetch0(input, init);
      const key = this._key(typeof input === 'string' ? input : input?.url);
      if (key) this.files.get(key).asked = true;
      if (!key || !res.body || !res.ok) return res;
      const counted = res.body.pipeThrough(
        new TransformStream({
          transform: (chunk, c) => {
            this._add(key, chunk.byteLength);
            c.enqueue(chunk);
          },
        }),
      );
      return new Response(counted, { status: res.status, statusText: res.statusText, headers: res.headers });
    };
  }

  // a file has finished (whatever the stream counted)
  done(url) {
    const key = this._key(url);
    const f = key && this.files.get(key);
    if (f) this._add(key, f.size);
  }

  // All the files under prefix that the game wants have arrived: any that were expected but never asked
  // for (a model in the folder that nothing loads any more) leave the total.
  settle(prefix) {
    for (const [k, f] of this.files) {
      if (!k.startsWith(prefix) || f.asked || f.got) continue;
      this.files.delete(k);
      this.bytes -= f.size;
    }
    this._show();
  }

  // part: 'code' | 'audio' | 'warm', f: 0..1 of it done
  step(part, f) {
    if (f > this.prep[part]) {
      this.prep[part] = Math.min(1, f);
      this._show();
    }
  }

  _key(url) {
    if (!url) return null;
    let path;
    try {
      path = decodeURIComponent(new URL(url, location.href).pathname);
    } catch {
      return null;
    }
    for (const k of this.files.keys()) if (path.endsWith('/' + k)) return k;
    return null;
  }

  _add(key, n) {
    const f = this.files.get(key);
    const d = Math.min(n, f.size - f.got);
    if (d <= 0) return;
    f.got += d;
    this.got += d;
    this._show();
  }

  // one repaint per frame at most (the body chunks come in far more often)
  _show() {
    if (this._raf || this.finished) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      if (this.finished) return;
      const dl = this.bytes ? this.got / this.bytes : 1;
      const prep = PREP.code * this.prep.code + PREP.audio * this.prep.audio + PREP.warm * this.prep.warm;
      this.p = Math.max(this.p, DL_SHARE * dl + (1 - DL_SHARE) * prep);
      const pct = Math.min(99, Math.floor(this.p * 100));
      this.ui.set(this.p, `${dl < 1 ? 'загрузка' : 'подготовка'} ${pct}%`);
    });
  }

  ready() {
    this.finished = true;
    cancelAnimationFrame(this._raf);
    this.ui.ready();
  }

  fail(label) {
    this.finished = true;
    cancelAnimationFrame(this._raf);
    this.ui.set(0, label);
  }
}
