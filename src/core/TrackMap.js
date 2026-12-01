// Read-only view over src/data/trackmap.json (built by tools/build_trackmap.py).
// Everything in the game is a function of song time, so seeking is free and the world is deterministic.

// Cruise speed (m/s) per section. Distance travelled is derived from this, never from frame time.
const SECTION_SPEED = {
  intro: 24,
  groove: 40,
  drop1: 66,
  break: 36,
  drop2: 70,
  peak: 78,
  outro: 30,
};
export const MAX_SPEED = 78;
// beat of the first kick: the letterbox opens, the intro camera lands behind the car, control is handed over
export const KICK_IN = 64;
// how fast speed follows the section target, per beat: drops punch in hard, the rest eases
const RESPONSE = { drop1: 0.3, drop2: 0.3, peak: 0.25 };
const DEPART_BEAT = 16; // car stays parked for the first 4 bars (establishing shot)
const LAUNCH_BEATS = 30; // gentle pull-out from the parking lot
const PARKED_BEAT_FROM_END = 80; // car is parked (speed 0) for the last 20 bars while the music plays out

export class TrackMap {
  // cuts: bar ranges [from, to) of the full track that the short edit leaves out (src/data/cuts.json).
  // Game code keeps working in full-track time and beats ("song time"); the audio plays the edit and
  // songTime()/audioTime() convert between the two. Across a cut song time jumps forward, while
  // distance and speed are built over the kept beats only, so the drive itself never jumps.
  constructor(data, cuts = []) {
    const m = data.meta;
    this.cuts = cuts.map(([a, b]) => [a * 4, b * 4]).sort((x, y) => x[0] - y[0]); // in beats
    this.isShort = this.cuts.length > 0;
    const keep = (b) => !this.inCut(b);
    this.data = this.isShort
      ? {
          ...data,
          bass: data.bass.filter((e) => keep(e.b)),
          vocal: data.vocal.filter((e) => keep(e.b)),
          guitar: data.guitar.filter((e) => keep(e.b)),
          lyrics: data.lyrics.filter((e) => keep(e.b)),
          vocalRanges: data.vocalRanges.filter(([a]) => keep(a)),
        }
      : data;
    this.bpm = m.bpm;
    this.spb = 60 / m.bpm; // seconds per beat
    this.offset = m.offset; // time of beat 0
    this.duration = m.duration;
    this.beats = m.beats;
    this.bars = m.bars;

    this.sections = data.sections.map((s, i, arr) => ({
      ...s,
      index: i,
      startBeat: s.bar * 4,
      endBeat: i + 1 < arr.length ? arr[i + 1].bar * 4 : this.beats,
    }));

    this.kick = data.kick;
    this.energy = data.energy;
    this.hats16 = data.hats16;
    this._buildDistance();
  }

  beatAt(t) {
    return (t - this.offset) / this.spb;
  }

  timeAtBeat(b) {
    return this.offset + b * this.spb;
  }

  // ---- short edit ----
  inCut(beat) {
    for (const [a, b] of this.cuts) if (beat >= a && beat < b) return true;
    return false;
  }

  // song beat -> beat of the edit (identity for the full track). Inside a cut: the cut's start.
  // Use it for slow ramps keyed to song beats (sky, letterbox...) so they don't jump at a cut:
  // compare S(beat) against S(key) instead of beat against key.
  S(beat) {
    let r = beat;
    for (const [a, b] of this.cuts) r -= Math.min(Math.max(beat - a, 0), b - a);
    return r;
  }

  // beat of the edit -> song beat
  unS(sb) {
    let b = sb;
    for (const [c0, c1] of this.cuts) if (b >= c0) b += c1 - c0;
    return b;
  }

  // song time -> continuous "edit" time (for motion that must not jump at a cut)
  st(t) {
    return t < this.offset ? t : this.timeAtBeat(this.S(this.beatAt(t)));
  }

  // audio clock (position in the file being played) -> song time, and back
  songTime(audioT) {
    return audioT < this.offset ? audioT : this.timeAtBeat(this.unS(this.beatAt(audioT)));
  }

  audioTime(songT) {
    return this.st(songT);
  }

  // Beat for the intro choreography (parked hold, pull-out, camera orbit, title). Full track: the song
  // beat. The short edit cuts the quiet first bars, so its intro is shorter: the same choreography
  // (0..58) is replayed smoothly compressed into the kept bars, landing on the real beats before the
  // kick (64). Hermite curve: slope 1 at the start, 2 at the join, then linear up to the kick.
  introBeat(beat) {
    const L = this.S(64);
    if (L >= 64 || beat >= 64) return beat;
    const e = this.S(beat);
    if (e <= 0) return e;
    const E = L - 3;
    if (e >= E) return 58 + ((e - E) * 6) / 3;
    const t = e / E;
    const t2 = t * t;
    const t3 = t2 * t;
    return (t3 - 2 * t2 + t) * E * 1 + (-2 * t3 + 3 * t2) * 58 + (t3 - t2) * E * 2;
  }

  sectionAtBeat(beat) {
    for (let i = this.sections.length - 1; i >= 0; i--) {
      if (beat >= this.sections[i].startBeat) return this.sections[i];
    }
    return this.sections[0];
  }

  // Stem energy (drums|bass|vocals|other) at a fractional beat, linearly interpolated, 0..1.
  energyAt(stem, beat) {
    const a = this.energy[stem];
    if (beat <= 0) return a[0];
    const i = Math.floor(beat);
    if (i >= a.length - 1) return a[a.length - 1];
    const f = beat - i;
    return a[i] * (1 - f) + a[i + 1] * f;
  }

  hatAt(beat) {
    const i = Math.floor(beat * 4);
    return i >= 0 && i < this.hats16.length ? this.hats16[i] : 0;
  }

  isKick(beatIndex) {
    return beatIndex >= 0 && beatIndex < this.kick.length && this.kick[beatIndex] === 1;
  }

  // ---- speed / distance as a function of song time ----
  // Built over the beats of the edit (= all beats for the full track); song beats map in with S().
  _buildDistance() {
    const n = this.S(this.beats) + 1;
    this.sBeats = n - 1;
    this.speed = new Float32Array(n);
    this.dist = new Float64Array(n + 1);
    const outro = this.sections.find((s) => s.id === 'outro');
    const outroS = this.S(outro.startBeat);
    const stopS = this.sBeats - PARKED_BEAT_FROM_END;
    this.stopBeat = this.unS(stopS);
    let v = 0;
    for (let j = 0; j < n; j++) {
      const i = this.unS(j); // song beat
      const sec = this.sectionAtBeat(i);
      let target = SECTION_SPEED[sec.id] ?? 30;
      if (sec.id === 'intro') {
        // parked, then a calm launch
        const k = Math.min(Math.max((this.introBeat(i) - DEPART_BEAT) / LAUNCH_BEATS, 0), 1);
        target *= k * k * (3 - 2 * k);
        v = target; // no smoothing lag: the launch curve is already smooth
      } else if (sec.id === 'outro') {
        // ease down and come to rest in the parking spot
        const k = Math.min((j - outroS) / Math.max(1, stopS - outroS), 1);
        target = SECTION_SPEED.outro * (1 - k * k * (3 - 2 * k));
        v = j >= stopS ? 0 : v + (target - v) * 0.25;
      } else {
        v += (target - v) * (RESPONSE[sec.id] ?? 0.12);
      }
      this.speed[j] = v;
    }
    // speed is linear inside a beat -> trapezoid integration, smooth acceleration
    for (let j = 0; j < n; j++) {
      const v1 = j + 1 < n ? this.speed[j + 1] : this.speed[j];
      this.dist[j + 1] = this.dist[j] + ((this.speed[j] + v1) / 2) * this.spb;
    }
    this.endDistance = this.dist[n];
  }

  // Open-hat strength on the off-beat ("and") of beat i.
  offHatAt(beatIndex) {
    const j = beatIndex * 4 + 2;
    return j >= 0 && j < this.hats16.length ? this.hats16[j] : 0;
  }

  speedAt(t) {
    const b = Math.min(Math.max(this.S(this.beatAt(t)), 0), this.sBeats);
    const i = Math.floor(b);
    const v1 = i + 1 <= this.sBeats ? this.speed[i + 1] : this.speed[i];
    return this.speed[i] + (v1 - this.speed[i]) * (b - i);
  }

  distanceAt(t) {
    if (t < this.offset) return 0;
    const b = Math.min(this.S(this.beatAt(t)), this.sBeats);
    const i = Math.floor(b);
    const f = b - i;
    const v0 = this.speed[i];
    const v1 = i + 1 <= this.sBeats ? this.speed[i + 1] : v0;
    return this.dist[i] + (v0 * f + ((v1 - v0) * f * f) / 2) * this.spb;
  }
}
