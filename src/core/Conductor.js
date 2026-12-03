// Audio playback + the master clock. Song time comes from the audio hardware clock, never from frame deltas.
// The track is played as two sample-aligned layers so the bass can be "played" by the driver:
//   mix_nobass (original minus the bass stem) + bass (Demucs bass stem); together = the original.
// Chain: [mix] + [bass -> bassGain] -> lowpass (muffle penalty) -> dry ----------------> master -> limiter -> out
//                                                     \-> tunnel reverb -> reverbGain -/
// Both files were encoded at 0.8 gain for headroom; master restores it.

const HEADROOM = 1 / 0.8;
// pause / resume ease the master volume out and in over this long (s): suspending the context mid-wave
// cuts the sound dead, and that cut is heard as a click
const PAUSE_FADE = 0.06;

function setPlaybackSession() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
  } catch {
    /* not supported */
  }
}

// 0.1 s of 8-bit mono silence as a WAV blob URL (for the iOS unlock element), at the context's sample
// rate so playing it never makes iOS switch the hardware rate under Web Audio
let _silentUrl = null;
function silentWavUrl(rate) {
  if (_silentUrl) return _silentUrl;
  const n = Math.round(rate / 10);
  const b = new DataView(new ArrayBuffer(44 + n));
  const str = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  b.setUint32(4, 36 + n, true);
  str(8, 'WAVEfmt ');
  b.setUint32(16, 16, true);
  b.setUint16(20, 1, true); // PCM
  b.setUint16(22, 1, true); // mono
  b.setUint32(24, rate, true);
  b.setUint32(28, rate, true);
  b.setUint16(32, 1, true);
  b.setUint16(34, 8, true);
  str(36, 'data');
  b.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
  _silentUrl = URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' }));
  return _silentUrl;
}

export class Conductor {
  constructor(urls) {
    this.urls = urls; // { mix, bass }
    this.ctx = null;
    this.buffers = null;
    this.sources = [];
    this.startCtxTime = 0; // context time at which startOffset began playing
    this.startOffset = 0;
    this.playing = false;
    this.ended = false;
    this._paused = false;
    this._last = 0;
  }

  // onProgress(0..1): bytes downloaded over both files (decoding follows the download).
  async load(onProgress = () => {}) {
    // iOS: Web Audio defaults to the "ambient" audio session, which the silent switch mutes
    setPlaybackSession();
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const got = [0, 0];
    const size = [0, 0];
    const report = () => {
      const total = size[0] && size[1] ? size[0] + size[1] : 0;
      if (total) onProgress(Math.min(1, (got[0] + got[1]) / total));
    };
    const get = async (url, i) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      size[i] = +res.headers.get('content-length') || 0;
      let buf;
      if (res.body && size[i]) {
        const reader = res.body.getReader();
        const chunks = [];
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          got[i] += value.length;
          report();
        }
        const all = new Uint8Array(got[i]);
        let o = 0;
        for (const c of chunks) {
          all.set(c, o);
          o += c.length;
        }
        buf = all.buffer;
      } else buf = await res.arrayBuffer();
      return this.ctx.decodeAudioData(buf);
    };
    const [mix, bass] = await Promise.all([get(this.urls.mix, 0), get(this.urls.bass, 1)]);
    onProgress(1);
    this.buffers = { mix, bass };

    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 22000;
    this.filter.Q.value = 0.7;
    this.bassGain = this.ctx.createGain();
    this.master = this.ctx.createGain();
    this.master.gain.value = HEADROOM;
    // soft limiter: catches the short bass boosts on caught records so the mix never clips
    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.12;
    this.bassGain.connect(this.filter);
    this.dry = this.ctx.createGain();
    this.filter.connect(this.dry).connect(this.master).connect(this.limiter).connect(this.ctx.destination);
    // tunnel reverb: a send that is silent until we drive into the tunnel
    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = tunnelImpulse(this.ctx);
    this.reverbTone = this.ctx.createBiquadFilter();
    this.reverbTone.type = 'lowpass';
    this.reverbTone.frequency.value = 4200; // concrete swallows the highs
    this.reverbGain = this.ctx.createGain();
    this.reverbGain.gain.value = 0;
    this.filter.connect(this.reverb).connect(this.reverbTone).connect(this.reverbGain).connect(this.master);
    this._reverb = 0;
  }

  get duration() {
    return this.buffers ? this.buffers.mix.duration : 0;
  }

  // Call synchronously inside the user's tap: mobile browsers only start audio from a gesture.
  unlock() {
    setPlaybackSession();
    // older iOS (no audioSession API): a playing media element switches the page to the "playback"
    // category, so the silent switch no longer mutes us; it plays silence on a loop
    if (!this._unlockEl) {
      const a = (this._unlockEl = document.createElement('audio'));
      a.src = silentWavUrl(this.ctx?.sampleRate ?? 48000);
      a.loop = true;
      a.setAttribute('playsinline', '');
      a.play().catch(() => {});
    }
    if (!this.ctx) return;
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    // a one-sample buffer started inside the gesture fully unlocks older WebKit
    const s = this.ctx.createBufferSource();
    s.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
    s.connect(this.ctx.destination);
    s.start(0);
  }

  // iOS puts the context into "interrupted" after a call, Siri or a trip to the background; bring it
  // back on the next tap (a "suspended" context is our own pause and stays paused).
  resumeIfInterrupted() {
    if (this.ctx && this.ctx.state === 'interrupted') this.ctx.resume().catch(() => {});
  }

  async start(at = 0) {
    this._paused = false;
    this._pauseToken = (this._pauseToken ?? 0) + 1; // (cancels a pause still fading out)
    if (this.ctx.state !== 'running') await this.ctx.resume();
    this._rampMaster(HEADROOM); // (down after a pause)
    this._stopSources();
    at = Math.max(0, Math.min(at, this.duration - 0.05));
    const when = this.ctx.currentTime + 0.03; // both layers start on the exact same sample
    const mk = (buffer, dest) => {
      const s = this.ctx.createBufferSource();
      s.buffer = buffer;
      s.connect(dest);
      s.start(when, at);
      return s;
    };
    const mix = mk(this.buffers.mix, this.filter);
    const bass = mk(this.buffers.bass, this.bassGain);
    mix.onended = () => {
      if (this.sources[0] === mix) {
        this.playing = false;
        this.ended = true;
      }
    };
    this.sources = [mix, bass];
    this.startCtxTime = when;
    this.startOffset = at;
    this._last = at;
    this.playing = true;
    this.ended = false;
  }

  seek(t) {
    return this.start(t);
  }

  // Pause (the pause menu, or the page went to the background: screen locked, another app): stop the
  // music, and with it the song clock, so the ride doesn't run on unseen. The clock freezes at once; the
  // volume eases out (no click) and then the sources are stopped. The context keeps running, so going
  // on is instant (resuming a suspended context takes a noticeable moment on phones). Only when the
  // page is hidden (hard) is it suspended as well, and the silent unlock element stops (no media session).
  async pause(hard = false) {
    if (hard) this._unlockEl?.pause();
    if (!this.ctx) return;
    if (!this._paused) {
      this.time; // (freezes the clock at this moment: _last)
      this._paused = true;
      if (this.ctx.state === 'running') this._rampMaster(0);
    }
    const token = (this._pauseToken = (this._pauseToken ?? 0) + 1);
    await new Promise((r) => setTimeout(r, PAUSE_FADE * 1000 + 20));
    if (token !== this._pauseToken) return; // resumed during the fade
    this._stopSources(true);
    if (hard && this.ctx.state === 'running') await this.ctx.suspend();
  }

  // back from pause(): call inside a tap (iOS only resumes audio from a gesture). The music starts again
  // where the clock stopped; the volume eases in.
  resume() {
    if (!this._paused) return;
    this._unlockEl?.play().catch(() => {});
    if (!this.ctx) return;
    this.start(this._last);
  }

  _rampMaster(to) {
    const g = this.master.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(to, now + PAUSE_FADE);
  }

  async togglePause() {
    if (this.paused) this.resume();
    else await this.pause();
  }

  get paused() {
    return !this.ctx || this._paused || this.ctx.state !== 'running';
  }

  // Context time of the sample currently reaching the speakers.
  _heardNow() {
    const ctx = this.ctx;
    if (ctx.getOutputTimestamp && ctx.state === 'running') {
      const ts = ctx.getOutputTimestamp();
      // Right after a resume the timestamp is still the one from before the pause: extrapolating it
      // would add the whole pause to the song time (and time() never goes back, so the jump would
      // stick: after a long pause the game skipped to the black end screen). Only trust a fresh one.
      const age = (performance.now() - ts.performanceTime) / 1000;
      if (ts.contextTime > 0 && age >= 0 && age < 0.1) return ts.contextTime + age;
    }
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  // Song time in seconds (monotonic while playing).
  get time() {
    if (!this.sources.length) return 0;
    if (this.ended) return this.duration;
    if (this.paused) return this._last;
    const t = this.startOffset + Math.max(0, this._heardNow() - this.startCtxTime);
    this._last = Math.max(this._last, Math.min(t, this.duration));
    return this._last;
  }

  // 0 = clear, 1 = fully muffled. Smooth ramp so it never clicks.
  setMuffle(amount) {
    const f = 22000 * Math.pow(400 / 22000, Math.min(Math.max(amount, 0), 1));
    if (!Number.isFinite(f)) return console.warn('setMuffle non-finite', amount);
    // called every frame: only schedule a change (a pile of automation events makes mobile Safari crackle)
    if (Math.abs(Math.log(f / (this._muffleF ?? 0.001))) < 0.01) return;
    this._muffleF = f;
    this.filter.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.08);
  }

  // 0 = open air, 1 = inside the tunnel. Fast in, slower out so the tail rings on past the exit.
  setReverb(amount) {
    if (!Number.isFinite(amount) || Math.abs(amount - this._reverb) < 0.002) return;
    const tc = amount > this._reverb ? 0.12 : 0.45;
    this._reverb = amount;
    const now = this.ctx.currentTime;
    this.reverbGain.gain.setTargetAtTime(amount * 0.55, now, tc);
    this.dry.gain.setTargetAtTime(1 - 0.22 * amount, now, tc);
  }

  // bass layer level (1 = as in the original track; >1 = short boost on a caught record)
  setBass(level) {
    if (!Number.isFinite(level)) return console.warn('setBass non-finite', level);
    if (Math.abs(level - (this._bass ?? -1)) < 0.003) return; // see setMuffle
    this._bass = level;
    this.bassGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.05);
  }

  // keepClock: the sources stop but the song stays where it is (pause): sources keeps its length, so
  // time keeps answering (it returns the frozen _last while paused)
  _stopSources(keepClock = false) {
    const old = this.sources;
    this.sources = keepClock ? old.map(() => null) : [];
    for (const s of old) {
      if (!s) continue;
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
      s.disconnect();
    }
  }
}

// Synthetic tunnel impulse: a short pre-delay, a flutter echo between the walls (taps every ~26 ms,
// fading), and a dense ~2.5 s concrete tail. Left/right decorrelated for width.
function tunnelImpulse(ctx) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 2.6);
  const buf = ctx.createBuffer(2, len, sr);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    const pre = Math.floor(sr * (0.012 + ch * 0.003));
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const fadeIn = Math.min(1, t / 0.03);
      d[i] = rnd() * Math.exp(-t / 0.62) * 0.32 * fadeIn;
    }
    const gap = sr * (0.026 + ch * 0.0017);
    for (let k = 1; k < 16; k++) {
      const i = Math.floor(pre + k * gap);
      if (i < len) d[i] += (ch === k % 2 ? 0.7 : -0.6) * Math.pow(0.8, k);
    }
  }
  return buf;
}
