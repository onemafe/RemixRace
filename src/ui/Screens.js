// The menus, in the cover's look. The cover (public/cover.webp) is a blurred photo pushed through a
// threshold until only white and pink #ff99c7 grain is left: shapes dissolve into speckle at their
// edges and run off the frame. The screens borrow that:
//   - a dithered pink mass fitted round each screen's text (SVG filter #dither, index.html)
//   - torn, grainy patches for buttons and stickers (#ragS on a pseudo-element: the text stays crisp)
//   - the cover's ripple on every surface: faint small blotches of shade and light in grain (#mottle)
//   - grain in the type, the small type too (#rag, gentler #ragT)
//   - flat white drops like the one on the cover
//   - the loading bar: white grain that develops left to right inside the start patch (#grainDev)
//   (all but the loading grain baked into bitmaps once: ui/bake.js)
// Screens (index.html): #start (title + start patch), #pause (cassette with the reels stopped,
// "пауза", buttons) and #endcard (the same card without the heading, reels turning; faded in by the
// ending, fx/Cinema.js). The pink mass is drawn round whatever the text block measures, so it is
// always centred on it (refit on resize).
// Every filtered drawing is baked into a bitmap (ui/bake.js): the filters run once, not on each show.
import { bakeCanvas, density } from './bake.js';
export const TRACK_URL =
  'https://music.yandex.ru/album/32639089?utm_source=bandlink&utm_medium=%D0%9F%D0%B0%D0%B9%D1%82%D0%B0%2C+FMSAO&utm_campaign=%D0%9D%D0%B0+%D0%BB%D0%BE%D0%B1%D0%BE%D0%B2%D0%BE%D0%BC+%D1%81%D1%82%D0%B5%D0%BA%D0%BB%D0%B5+%28feat.+Ophanim+Dione%29+%5BOphanim+Dione+Remix%5D';

let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const f1 = (v) => v.toFixed(1);

// a rectangle with torn edges: jitter along each side, now and then a bigger chip
function torn(x, y, w, h, step, amp) {
  const pts = [];
  const side = (x0, y0, x1, y1) => {
    const L = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(2, Math.round(L / step));
    const nx = -(y1 - y0) / L;
    const ny = (x1 - x0) / L;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const j = (rnd() - 0.5) * 2 * amp * (rnd() < 0.12 ? 2.6 : 1);
      pts.push([x0 + (x1 - x0) * t + nx * j, y0 + (y1 - y0) * t + ny * j]);
    }
  };
  side(x, y, x + w, y);
  side(x + w, y, x + w, y + h);
  side(x + w, y + h, x, y + h);
  side(x, y + h, x, y);
  return 'M' + pts.map((p) => f1(p[0]) + ' ' + f1(p[1])).join(' L') + 'Z';
}

// a soft irregular oval (the dither filter blurs and thresholds it)
function blob(cx, cy, rx, ry) {
  const n = 9;
  const p = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 0.97 + rnd() * 0.08;
    p.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]);
  }
  let d = `M${f1((p[0][0] + p[n - 1][0]) / 2)} ${f1((p[0][1] + p[n - 1][1]) / 2)}`;
  for (let i = 0; i < n; i++) {
    const a = p[i];
    const b = p[(i + 1) % n];
    d += ` Q${f1(a[0])} ${f1(a[1])} ${f1((a[0] + b[0]) / 2)} ${f1((a[1] + b[1]) / 2)}`;
  }
  return d + 'Z';
}

const DROP = 'M0 -1.7 C.45 -.9 1 -.35 1 .25 A1 1 0 0 1 -1 .25 C-1 -.35 -.45 -.9 0 -1.7Z';
// per screen, landscape (l) / portrait (p): a second, smaller mass cut by the frame edge, and the drops
// [x, y, size] in fractions of the viewport (size: of its width). The second drop is pink.
const EXTRA = {
  start: {
    l: { corner: [0.97, 0.03, 0.13, 0.14], drops: [[0.58, 0.17, 0.032], [0.9, 0.42, 0.015], [0.46, 0.86, 0.02], [0.75, 0.88, 0.012], [1.005, 0.6, 0.03]] },
    p: { corner: [1.02, 0.62, 0.18, 0.08], drops: [[0.82, 0.5, 0.065], [0.14, 0.58, 0.032], [0.6, 0.86, 0.045], [1.01, 0.4, 0.05]] },
  },
  pause: {
    l: { corner: [0.98, 0.06, 0.12, 0.13], drops: [[0.56, 0.2, 0.025], [0.66, 0.74, 0.016], [0.44, 0.9, 0.02], [1.005, 0.38, 0.028]] },
    p: { corner: [-0.05, 0.9, 0.2, 0.07], drops: [[0.86, 0.72, 0.052], [0.12, 0.8, 0.028], [0.99, 0.55, 0.04]] },
  },
  end: {
    l: { drops: [[0.52, 0.16, 0.022], [0.4, 0.88, 0.016], [1.005, 0.3, 0.026]] },
    p: { drops: [[0.88, 0.62, 0.05], [0.1, 0.7, 0.028]] },
  },
};

// Draw the screen's pink mass round its text block (the union of its visible children), centred on it
// and large enough that the dithered edge stays outside the text, plus the corner mass and the drops.
// Returns where the main mass ends at the bottom (px from the top), or null.
export function fitMass(screen, kind) {
  const canvas = screen.querySelector('.mass');
  const box = screen.querySelector('.tblock, .col');
  if (!canvas || !box) return null;
  const W = innerWidth;
  const H = innerHeight;
  const ex = EXTRA[kind][H > W ? 'p' : 'l'];
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const c of box.children) {
    if (c.offsetParent === null) continue; // display: none (e.g. the key hint on phones)
    const q = c.getBoundingClientRect();
    l = Math.min(l, q.left);
    t = Math.min(t, q.top);
    r = Math.max(r, q.right);
    b = Math.max(b, q.bottom);
  }
  if (!(r > l)) return null;
  seed = 31;
  const pad = Math.max(28, Math.min(W, H) * 0.07);
  // an ellipse through the corners of the block (x sqrt 2), plus room for the dithered edge
  const masses = [[(l + r) / 2, (t + b) / 2, ((r - l) / 2) * 1.42 + pad, ((b - t) / 2) * 1.42 + pad]];
  if (ex.corner) masses.push([ex.corner[0] * W, ex.corner[1] * H, ex.corner[2] * W, ex.corner[3] * H]);
  const content =
    `<g filter="url(#mottle)"><g filter="url(#dither)">${masses.map(([x, y, rx, ry]) => `<path d="${blob(x, y, rx, ry)}"/>`).join('')}</g></g>` +
    `<g filter="url(#ragS)">${ex.drops
      .map(([x, y, s], i) => `<path d="${DROP}" transform="translate(${f1(x * W)} ${f1(y * H)}) scale(${f1(s * W)})" fill="${i === 1 ? '#ff99c7' : '#fff'}"/>`)
      .join('')}</g>`;
  bakeCanvas(canvas, content, [0, 0, W, H], density(2));
  const [, cy, , ry] = masses[0];
  return cy + ry;
}

// The cassette (pause / end card): a flat white body with torn edges, the cover as its label, reels
// that turn unless the .tape is .stopped. The filtered drawing is a baked bitmap (bakeCassette), the
// label's type stays live SVG on top (an SVG image has no access to the page's web font). The reels are
// HTML elements of their own over it (each its own compositor layer, style.css): turning them only
// rotates those layers, nothing under them is painted again.
export function cassette() {
  const teeth = (cx) =>
    Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2;
      return `<rect x="${f1(cx + Math.cos(a) * 8 - 1.8)}" y="${f1(99 + Math.sin(a) * 8 - 1.8)}" width="3.6" height="3.6" fill="#2b0a22"/>`;
    }).join('');
  const reel = (side) =>
    `<div class="reel ${side}"><svg viewBox="109 86 26 26"><circle cx="122" cy="99" r="13" fill="#fff"/>${teeth(122)}<circle cx="122" cy="99" r="4" fill="#2b0a22"/></svg></div>`;
  return `<canvas class="tape-art" aria-hidden="true"></canvas><svg viewBox="0 0 320 204" aria-hidden="true">
    <text x="36" y="46" font-family="Rubik, sans-serif" font-weight="700" font-size="17" fill="#2b0a22">На лобовом стекле</text>
  </svg>${reel('l')}${reel('r')}`;
}

// the cover as a data URL: an SVG image can't load anything from outside itself
let coverData = null;
const coverDataUrl = (url) =>
  (coverData ??= fetch(url)
    .then((r) => r.blob())
    .then((b) => new Promise((ok) => {
      const fr = new FileReader();
      fr.onload = () => ok(fr.result);
      fr.readAsDataURL(b);
    })));

// bake the cassette drawing of a .tape (filled by cassette()) into its canvas. The bitmap covers the
// 320 x 204 drawing plus a margin for the torn edges (style.css places it), at 3 px per unit (sharp at
// the largest the tape is shown).
export async function bakeCassette(tape, coverUrl) {
  seed = 44;
  const body = torn(4, 4, 312, 196, 18, 3);
  const cover = await coverDataUrl(coverUrl).catch(() => '');
  const content = `<defs><clipPath id="tapeLab"><rect x="24" y="20" width="272" height="114"/></clipPath></defs>
    <g filter="url(#mottle)"><g filter="url(#ragS)"><path d="${body}" fill="#fff"/></g></g>
    ${cover ? `<image href="${cover}" xlink:href="${cover}" x="24" y="-60" width="272" height="272" clip-path="url(#tapeLab)" preserveAspectRatio="xMidYMid slice"/>` : ''}
    <g filter="url(#ragS)"><rect x="24" y="20" width="272" height="114" fill="none" stroke="#2b0a22" stroke-width="2"/></g>
    <g filter="url(#mottle)"><g filter="url(#ragS)"><rect x="92" y="76" width="136" height="46" fill="#2b0a22"/></g></g>
    <g filter="url(#mottle)"><g filter="url(#ragS)"><path d="M72 200 L84 154 L236 154 L248 200 Z" fill="#ff99c7"/></g></g>
    <circle cx="112" cy="180" r="5" fill="#2b0a22"/><circle cx="208" cy="180" r="5" fill="#2b0a22"/>`;
  return bakeCanvas(tape.querySelector('canvas.tape-art'), content, [-6, -6, 332, 216], 3);
}

// The start patch: a dashed torn outline that fills with white grain left to right as things load,
// then a solid torn white patch with "Поехали!".
export class StartButton {
  constructor(btn) {
    this.btn = btn;
    seed = 12;
    const d = torn(4, 4, 252, 82, 14, 3.2);
    btn.insertAdjacentHTML(
      'afterbegin',
      `<svg viewBox="0 0 260 90" aria-hidden="true">
        <defs><linearGradient id="loadG" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="0" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
        <path d="${d}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="1.5" stroke-dasharray="3 5"/>
        <path class="dev" d="${d}" fill="url(#loadG)" filter="url(#grainDev)"/>
      </svg><canvas class="full" aria-hidden="true"></canvas>`,
    );
    // the ready patch (torn, white) is baked; the loading grain stays live (it only runs while loading)
    bakeCanvas(btn.querySelector('canvas.full'), `<g filter="url(#mottle)"><g filter="url(#ragS)"><path d="${d}" fill="#fff"/></g></g>`, [0, 0, 260, 90], 4);
    this.stops = btn.querySelectorAll('stop');
    this.lab = btn.querySelector('.lab');
    this.set(0, 'загрузка 0%');
  }

  // p: 0..1 (the grain front, with an 18% speckled ramp ahead of it)
  set(p, label) {
    const a = p * 1.18 - 0.18;
    this.stops[0].setAttribute('offset', Math.max(0, a).toFixed(3));
    this.stops[1].setAttribute('offset', Math.max(0, a + 0.18).toFixed(3));
    if (label !== undefined) this.lab.textContent = label;
  }

  ready() {
    this.set(1);
    this.btn.disabled = false;
    this.btn.classList.add('ready');
    this.btn.setAttribute('aria-label', 'Поехали');
  }
}
