// Film-style framing in DOM overlays, all driven by the beat:
//   fade in from black, letterbox + title card through the intro (the bars hold one height), then a
//   flash and the bars snap open on the first kick (bar 16).
//   In the outro the bars come back and, as the camera's final crane settles, the end card fades in
//   (src/ui/Screens.js: the cassette, a link to the track, "Ещё раз"); the picture stays, no fade to
//   black. On phones the bars only frame the intro, and deeper there (no bars in the outro; the vignette
//   still closes in). Once the bars are gone, the control is shown: on phones a short lesson, first the
//   left half lights up with "Нажми для поворота налево" until the player has held it a moment (or 8
//   beats on), then the right half the same way; on computers a strip with the keys appears in the
//   upper part of the screen for a few bars.
import { KICK_IN } from '../core/TrackMap.js';
import { END_CARD, introBarsVh } from '../camera/CameraRig.js';

// the bars snap open over this many beats from the kick; the control hint comes in after them
const OPEN = 1.5;
const HINT_AT = KICK_IN + OPEN;

const ss = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Cinema {
  constructor(map) {
    this.map = map;
    this.el = document.getElementById('cinema');
    this.fade = this.el.querySelector('.fade');
    this.top = this.el.querySelector('.lb.top');
    this.bot = this.el.querySelector('.lb.bot');
    this.flash = this.el.querySelector('.flash');
    this.vignette = this.el.querySelector('.vignette');
    this.title = this.el.querySelector('.title');
    this.phone = matchMedia('(pointer: coarse)').matches;
    this.hintL = this.el.querySelector('.steer-hint.l');
    this.hintR = this.el.querySelector('.steer-hint.r');
    this.keyHint = document.getElementById('keyHint');
    this.endEl = document.getElementById('endcard');
    this.endCard = 0; // the end card's opacity (main.js hides the pause button under it)
    Object.assign(this, { step: 0, held: 0, stepAt: HINT_AT }); // the phone lesson (_lesson)
  }

  // pulse: the kick pulse (0..1); steer: the player's input (-1..1)
  update(beat, pulse = 0, steer = 0) {
    // black: fade in over the first 4 bars (with the music's own fade-in); the last shot stays up
    // under the end card
    const black = 1 - ss(0, 16, this.map.S(beat));

    // letterbox height (vh): on through the intro, snap open on the kick,
    // back for the outro
    // (the intro's height and phone depth: camera/CameraRig.js, whose camera keeps our car
    // above the bottom bar)
    let lb = introBarsVh(beat, this.phone);
    lb *= 1 - ss(KICK_IN, KICK_IN + OPEN, beat);
    const S = (b) => this.map.S(b); // short edit: the outro ramp is squeezed, not cut
    if (!this.phone) lb = Math.max(lb, 11 * ss(S(400), S(430), S(beat)));

    // flash on the first kick
    const fl = beat >= KICK_IN ? Math.exp(-(beat - KICK_IN) * 2.2) * 0.75 : 0;


    // vignette tightens before the kick
    const vig = 0.35 + 0.4 * ss(KICK_IN - 8, KICK_IN, beat) * (beat < KICK_IN ? 1 : 0);

    // title card in the intro; the end has the end card instead (in step with the camera's crane)
    const ib = this.map.introBeat(beat);
    const t1 = ss(12, 18, ib) * (1 - ss(40, 48, ib));
    const stop = this.map.stopBeat;
    const card = ss(stop + END_CARD[0], stop + END_CARD[1], beat);

    this.fade.style.opacity = black.toFixed(3);
    this.top.style.height = this.bot.style.height = `${lb.toFixed(2)}vh`;
    this.flash.style.opacity = fl.toFixed(3);
    this.vignette.style.opacity = (beat < KICK_IN || beat > 400 ? vig : 0.25).toFixed(3);
    this.title.style.opacity = t1.toFixed(3);
    if (card !== this.endCard) {
      this.endCard = card;
      this.endEl.style.opacity = card.toFixed(3);
      this.endEl.classList.toggle('live', card > 0.5);
    }

    if (this.phone) {
      this._lesson(beat, pulse, steer);
      return;
    }
    // control hint: in as the bars are gone (over a beat), up for 3 bars, gone over the 4th
    const h = ss(HINT_AT, HINT_AT + 1, beat) * (1 - ss(HINT_AT + 12, HINT_AT + 16, beat));
    if (h !== this._h) {
      this._h = h;
      this.keyHint.style.opacity = h.toFixed(3);
    }
  }

  // phones: the steering lesson. Step 0: the left half (in over a beat once the bars are gone), step 1:
  // the right half, step 2: done. A step is passed once its side has been held for half a beat while
  // shown, shown at least 1.5 beats; or after 8 beats.
  // Starts over on a restart or a seek back; a seek far past it skips it.
  _lesson(beat, pulse, steer) {
    const T0 = HINT_AT;
    const last = this._lastB ?? beat;
    if (beat < T0 || beat < last - 1) Object.assign(this, { step: 0, held: 0, stepAt: T0 });
    if (beat > KICK_IN + 24 && this.step < 2) Object.assign(this, { step: 2, stepAt: -1e9 });
    const db = Math.max(0, beat - last);
    this._lastB = beat;
    if (this.step < 2 && beat > T0) {
      const want = this.step === 0 ? -1 : 1;
      this.held = steer * want > 0.5 ? this.held + db : 0;
      const shown = beat - this.stepAt;
      if ((this.held > 0.5 && shown > 1.5) || shown > 8) Object.assign(this, { step: this.step + 1, stepAt: beat, held: 0 });
    }
    const s = this.step;
    const a = this.stepAt;
    const l = s === 0 ? ss(T0, T0 + 1, beat) : s === 1 ? 1 - ss(a, a + 0.5, beat) : 0;
    const r = s === 1 ? ss(a, a + 0.5, beat) : s === 2 ? 1 - ss(a, a + 1, beat) : 0;
    // the lit side breathes with the kick, and glows full while it is held
    const idle = 0.75 + 0.25 * pulse;
    this.hintL.style.opacity = (l * (steer < 0 ? 1 : idle)).toFixed(3);
    this.hintR.style.opacity = (r * (steer > 0 ? 1 : idle)).toFixed(3);
  }
}
