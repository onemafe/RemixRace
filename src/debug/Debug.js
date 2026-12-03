// Prototype-only debug HUD + transport keys, to check sync by ear.
//   H        show/hide HUD
//   Space    pause / resume
//   [ / ]    seek -4 / +4 bars   (Shift: 16 bars)
//   1..7     jump to section start
//   M        simulate hitting a car (penalty: muffled music + desaturation)
export class Debug {
  constructor(el, conductor, map) {
    this.el = el;
    this.conductor = conductor;
    this.map = map;
    // phones: hidden (no H key there); ?hud in the URL shows it anyway
    this.visible = !matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('hud');
    this.frames = 0;
    this.fps = 0;
    this._fpsT = performance.now();
    el.classList.toggle('hidden', !this.visible);

    addEventListener('keydown', (e) => {
      if (e.repeat && e.code !== 'BracketLeft' && e.code !== 'BracketRight') return;
      const c = this.conductor;
      const bars = e.shiftKey ? 16 : 4;
      const t = this.map.songTime(c.time); // song time; seeks go back to the audio clock
      if (e.code === 'KeyH') {
        this.visible = !this.visible;
        el.classList.toggle('hidden', !this.visible);
      } else if (e.code === 'Space') {
        c.togglePause();
        e.preventDefault();
      } else if (e.code === 'BracketRight') {
        c.seek(this.map.audioTime(this._snap(t, bars)));
      } else if (e.code === 'BracketLeft') {
        c.seek(this.map.audioTime(this._snap(t, -bars)));
      } else if (/^Digit[1-7]$/.test(e.code)) {
        const s = this.map.sections[+e.code.slice(5) - 1];
        if (s) c.seek(this.map.audioTime(this.map.timeAtBeat(s.startBeat)));
      } else if (e.code === 'KeyM') {
        this.fakeHit = true;
      }
    });
  }

  _snap(t, deltaBars) {
    const bar = Math.floor(this.map.beatAt(t) / 4) + deltaBars;
    return this.map.timeAtBeat(Math.max(0, bar) * 4);
  }

  update(t, info, extra) {
    this.frames++;
    const now = performance.now();
    if (now - this._fpsT > 500) {
      this.fps = (this.frames * 1000) / (now - this._fpsT);
      this.frames = 0;
      this._fpsT = now;
    }
    if (!this.visible) return;
    const m = this.map;
    const sec = m.sectionAtBeat(info.beat);
    const bar = Math.floor(info.beat / 4);
    const beatInBar = (((info.bi % 4) + 4) % 4) + 1;
    const mm = Math.floor(t / 60);
    const ss = (t % 60).toFixed(2).padStart(5, '0');
    const dots = [1, 2, 3, 4].map((i) => (i === beatInBar ? (info.kick ? '●' : '○') : '·')).join(' ');
    this.el.textContent =
      `${mm}:${ss}   ${m.bpm.toFixed(2)} BPM   ${this.fps.toFixed(0)} fps\n` +
      `bar ${String(bar).padStart(3)}  ${dots}\n` +
      `section  ${sec.index + 1}:${sec.id}\n` +
      `speed ${(extra.speed * 3.6).toFixed(0)} km/h   lane ${extra.lane + 1}\n` +
      `[ ] seek · 1-7 sections · Space pause · M hit · H hide`;
  }
}
