// Music -> visual signals. Computed purely from the song position, so it stays locked to the audio
// even after a seek. Who drives what:
//   kick (on the beat)      -> road-edge light wave, searchlights, scene "sidechain" duck, FOV punch
//   open hat (off-beat)     -> street-lamp heads (alternating sides), skyline beacons
//   bass (notes + level)    -> moon halo, horizon glow
//   kick also               -> glow pool under the car (set in main, together with record catches)
import { neon, setGlow } from '../world/Factories.js';

// searchlight level per section
const BEAM_LEVEL = { intro: 0, groove: 0.55, drop1: 1, break: 0.3, drop2: 1, peak: 1.25, outro: 0 };

export class BeatFX {
  constructor(map, renderer) {
    this.map = map;
    this.renderer = renderer;
    this.baseExposure = renderer.toneMappingExposure;
    this.bassStarts = map.data.bass.map((e) => e.b);
    this.state = {};
    this.S = (b) => map.S(b);
  }

  _bassHit(beat) {
    // envelope of the most recent bass note onset
    const a = this.bassStarts;
    let lo = 0;
    let hi = a.length - 1;
    if (!a.length || beat < a[0]) return 0;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (a[mid] <= beat) lo = mid;
      else hi = mid - 1;
    }
    return Math.exp(-(beat - a[lo]) * 5);
  }

  _sectionLevel(beat, table) {
    const map = this.map;
    const sec = map.sectionAtBeat(beat);
    const prev = sec.index > 0 ? map.sections[sec.index - 1] : sec;
    const k = Math.min(1, (beat - sec.startBeat) / 8); // 2-bar crossfade
    return table[prev.id] + (table[sec.id] - table[prev.id]) * k;
  }

  // Road-edge neon: dim through the intro, switches on like a fluorescent tube on the first kick,
  // dims again once the car is parked at the end.
  _neonLevel(beat) {
    const on = this.map.sections.find((s) => s.id === 'groove').startBeat;
    if (beat < on) return 0.12;
    const d = beat - on;
    if (d < 0.6) return [1, 0.15, 1.3, 0.3, 1.1, 0.5][Math.floor(d * 10)] ?? 1;
    const parked = this.map.stopBeat;
    return 1 - 0.7 * smoothstep(parked, parked + 16, beat);
  }

  update(t) {
    const map = this.map;
    const beat = map.beatAt(t);
    const bi = Math.floor(beat);
    const ph = beat - bi;
    const kick = map.isKick(bi);

    const pulse = kick ? Math.exp(-ph * 7) : 0;
    const duck = kick ? 1 - smoothstep(0.02, 0.55, ph) : 0;

    // off-beat open hat: flash at ph = 0.5
    const offHat = clamp01((map.offHatAt(bi) - 0.2) / 0.5);
    const hat = ph >= 0.5 ? offHat * Math.exp(-(ph - 0.5) * 7) : 0;
    let hatAvg = 0;
    for (let k = 0; k < 4; k++) hatAvg += map.offHatAt(bi - k);
    const hatLevel = clamp01((hatAvg / 4 - 0.15) / 0.3);

    const drums = map.energyAt('drums', beat);
    const bassSmooth = map.energyAt('bass', beat);
    const bassHit = bassSmooth > 0.15 ? this._bassHit(beat) : 0;
    const beamLevel = this._sectionLevel(beat, BEAM_LEVEL);
    const neonLevel = this._neonLevel(beat);

    setGlow(neon.tail, neon.tail.userData.base);
    setGlow(neon.lampHead, 1);
    setGlow(neon.reflector, 0.5 + hat * 7);

    this.renderer.toneMappingExposure = this.baseExposure * (1 - duck * 0.2 * Math.min(1, drums + 0.3));

    // ts / S: continuous clock and beat mapping for the short edit (identity on the full track)
    Object.assign(this.state, { t, ts: map.st(t), S: this.S, beat, bi, ph, kick, pulse, duck, hat, hatLevel, bassSmooth, bassHit, beamLevel, neonLevel });
    return this.state;
  }
}

function clamp01(x) {
  return Math.min(1, Math.max(0, x));
}
function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
