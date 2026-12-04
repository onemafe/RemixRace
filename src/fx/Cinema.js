// Film-style framing in DOM overlays, all driven by the beat:
//   fade in from black, letterbox + title card through the intro, a tension squeeze in the last two
//   bars before the kick, then a flash and the bars snap open on the first kick (bar 16).
//   In the outro the bars come back and, as the camera's final crane settles, the end card fades in
//   (src/ui/Screens.js: the cassette, a link to the track, "Ещё раз"); the picture stays, no fade to
//   black. On phones the bars only frame the intro, and deeper there (no bars in the outro; the vignette
//   still closes in). As the bars open, the control is shown for a few bars: on phones the two screen
//   halves light up (hold a half to steer; the half being held glows brighter), on computers a strip
//   with the keys appears in the upper part of the screen.
import { KICK_IN } from '../core/TrackMap.js';
import { END_CARD, introBarsVh } from '../camera/CameraRig.js';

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
  }

  // pulse: the kick pulse (0..1); steer: the player's input (-1..1)
  update(beat, pulse = 0, steer = 0) {
    // black: fade in over the first 4 bars (with the music's own fade-in); the last shot stays up
    // under the end card
    const black = 1 - ss(0, 16, this.map.S(beat));

    // letterbox height (vh): on through the intro, squeeze before the kick, snap open on it,
    // back for the outro
    // (the intro's height, squeeze and phone depth: camera/CameraRig.js, whose camera keeps our car
    // above the bottom bar)
    let lb = introBarsVh(beat, this.phone);
    lb *= 1 - ss(KICK_IN, KICK_IN + 1.5, beat);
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

    // control hint: in during the squeeze, full on the kick, gone 4 bars later
    const h = ss(KICK_IN - 4, KICK_IN, beat) * (1 - ss(KICK_IN + 12, KICK_IN + 16, beat));
    if (this.phone) {
      const idle = 0.55 + 0.35 * pulse;
      this.hintL.style.opacity = (h * (steer < 0 ? 1 : idle)).toFixed(3);
      this.hintR.style.opacity = (h * (steer > 0 ? 1 : idle)).toFixed(3);
    } else if (h !== this._h) {
      this._h = h;
      this.keyHint.style.opacity = h.toFixed(3);
    }
  }
}
