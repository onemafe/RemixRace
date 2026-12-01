// Film-style framing in DOM overlays, all driven by the beat:
//   fade in from black, letterbox + title card through the intro, a tension squeeze in the last two
//   bars before the kick, then a flash and the bars snap open on the first kick (bar 16).
//   In the outro the bars come back, the credits return and the picture fades to black.
import { KICK_IN } from '../core/TrackMap.js';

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
    this.end = map.beats;
  }

  update(beat) {
    const end = this.end;

    // build-up into drop 2: the frame closes in
    const bu = ss(248, 255.7, beat) * (beat < 256 ? 1 : 0);

    // black: fade in over the first 4 bars (with the music's own fade-in), fade out over the last 3
    const black = Math.max(1 - ss(0, 16, this.map.S(beat)), ss(end - 12, end - 1, beat));

    // letterbox height (vh): on through the intro, squeeze before the kick, snap open on it,
    // back for the outro
    let lb = 11;
    lb += 3 * ss(KICK_IN - 8, KICK_IN - 0.2, beat); // tension
    lb *= 1 - ss(KICK_IN, KICK_IN + 1.5, beat);
    const S = (b) => this.map.S(b); // short edit: the outro ramp is squeezed, not cut
    lb = Math.max(lb, 11 * ss(S(400), S(430), S(beat)), 9 * bu);

    // flash on the first kick
    let fl = beat >= KICK_IN ? Math.exp(-(beat - KICK_IN) * 2.2) * 0.75 : 0;
    if (beat >= 256) fl = Math.max(fl, Math.exp(-(beat - 256) * 1.8) * 0.85); // drop 2: the city switches on


    // vignette tightens before the kick
    const vig = 0.35 + 0.4 * ss(KICK_IN - 8, KICK_IN, beat) * (beat < KICK_IN ? 1 : 0);

    // title card: intro and end credits
    const ib = this.map.introBeat(beat);
    const t1 = ss(12, 18, ib) * (1 - ss(40, 48, ib));
    const stop = this.map.stopBeat;
    const t2 = ss(stop + 24, stop + 32, beat) * (1 - ss(end - 6, end - 2, beat));

    this.fade.style.opacity = black.toFixed(3);
    this.top.style.height = this.bot.style.height = `${lb.toFixed(2)}vh`;
    this.flash.style.opacity = fl.toFixed(3);
    this.vignette.style.opacity = Math.max(beat < KICK_IN || beat > 400 ? vig : 0.25, 0.85 * bu).toFixed(3);
    this.title.style.opacity = Math.max(t1, t2).toFixed(3);
    this.title.classList.toggle('end', t2 > t1); // end credits sit at the top: the cars are below
  }
}
