// Light themes. The world and its objects are one; a theme only decides what colour the lights are.
//   pink : the main theme. The cover's hot pink as the accent (road lights, rings, signs, records) over
//          a deep-blue night, with warm lamps and windows (not everything is pink)
//   warm : the same accents in amber / honey, sodium everywhere
// Everything that glows refers to a named channel (ch.accent, ch.window...) instead of a colour. The
// channels are live THREE.Colors: switching themes eases `mix` from 0 (pink) to 1 (warm) and every
// channel follows, so the switch is a smooth crossfade with no reload.
//
// How things follow the theme:
//   - glowMat('accent', 1) binds a glow material to a channel (Factories.js)
//   - per-frame code (instance colours, shader uniforms) just reads ch.* (pass the object itself, never
//     mutate it: copy() it first)
//   - scalars: themed(pinkValue, warmValue) at the moment you need them
//   - canvas signs: themedCanvas(w, h, draw), redrawn while the theme changes
//   - anything else: onTheme(fn), called on every change
import * as THREE from 'three';

const THEMES = {
  pink: {
    accent: 0xff4fa3, // the cover pink
    accentDeep: 0xff3d9a,
    accentLight: 0xff7ab4,
    accentSoft: 0xff9ccf,
    second: 0xfff0f2, // pink-white (the cover's white), where the old look had cyan
    third: 0xff7a6a, // coral, where the old look had violet
    fourth: 0xffd6e6, // pale rose
    cable: 0xffc8de, // bridge cables
    beam: 0xffd6ea, // searchlights
    reflector: 0xffe0ec, // roadside reflector posts
    window: 0xffc79a, // windows stay warm in both themes
    windowAlt: 0xff9a9e, // the odd rose-lit window downtown
    glint: 0xffe6f4, // moonlight on the water
  },
  warm: {
    accent: 0xffa043, // amber
    accentDeep: 0xff7a35,
    accentLight: 0xff9a5a,
    accentSoft: 0xffc98a, // sodium
    second: 0xfff1d6, // warm white
    third: 0xff5a3a, // red-orange
    fourth: 0xffe08a, // honey
    cable: 0xffd9a0,
    beam: 0xffe4b8,
    reflector: 0xffdcae,
    window: 0xffc77a,
    windowAlt: 0xffc76b,
    glint: 0xfff0dc,
  },
};
export const THEME_NAMES = Object.keys(THEMES); // ['pink', 'warm']: mix 0 / 1

const A = {}; // pink colours
const B = {}; // warm colours
export const ch = {}; // live channels
for (const k of Object.keys(THEMES.pink)) {
  A[k] = new THREE.Color(THEMES.pink[k]);
  B[k] = new THREE.Color(THEMES.warm[k]);
  ch[k] = A[k].clone();
}

const initial = new URLSearchParams(location.search).get('theme') === 'warm' ? 'warm' : localStorage.getItem('rr.theme') === 'warm' ? 'warm' : 'pink';
export const theme = {
  name: initial,
  mix: initial === 'warm' ? 1 : 0,
  target: initial === 'warm' ? 1 : 0,
  k: 0, // eased mix (smoothstep): what the colours and themed() values actually use
  fade: 1.2, // seconds for a full crossfade
};

const listeners = [];
export function onTheme(fn) {
  listeners.push(fn);
  fn(theme.mix);
}

// value for the current mix (numbers or THREE.Colors via lerpColor)
export const themed = (pinkValue, warmValue) => pinkValue + (warmValue - pinkValue) * theme.k;
export function themedColor(out, pinkHex, warmHex) {
  return out.set(pinkHex).lerp(_tmp.set(warmHex), theme.k);
}
const _tmp = new THREE.Color();

export function setTheme(name, seconds = theme.fade) {
  if (!THEMES[name]) return;
  theme.name = name;
  theme.target = name === 'warm' ? 1 : 0;
  theme.fade = Math.max(0.001, seconds);
  localStorage.setItem('rr.theme', name);
  if (seconds <= 0.001) {
    theme.mix = theme.target;
    _apply();
  }
}
export const toggleTheme = () => setTheme(theme.name === 'pink' ? 'warm' : 'pink');

// call once per frame; returns true while the theme is changing
export function updateTheme(dt) {
  if (theme.mix === theme.target) return false;
  const step = dt / theme.fade;
  theme.mix = theme.target > theme.mix ? Math.min(theme.target, theme.mix + step) : Math.max(theme.target, theme.mix - step);
  _apply();
  return true;
}

function _apply() {
  // smoothstep in time, so the crossfade eases in and out
  const m = theme.mix * theme.mix * (3 - 2 * theme.mix);
  theme.k = m;
  for (const k of Object.keys(ch)) ch[k].copy(A[k]).lerp(B[k], m);
  for (const fn of listeners) fn(theme.mix);
}

_apply(); // channels for the initial theme

// a channel as a CSS colour (canvas drawing)
export const cssOf = (role) => '#' + ch[role].getHexString();
export const isChannel = (role) => typeof role === 'string' && role in ch;

// Canvas texture that follows the theme: draw(g, w, h) paints it; redrawn at most ~8 times a second
// while the theme changes, and once more when it settles.
export function themedCanvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  let last = -1;
  let lastMix = -1;
  onTheme((mix) => {
    const now = performance.now();
    const settled = mix === theme.target;
    if (mix === lastMix || (!settled && now - last < 120)) return;
    last = now;
    lastMix = mix;
    g.clearRect(0, 0, w, h);
    g.shadowBlur = 0;
    draw(g, w, h);
    tex.needsUpdate = true;
  });
  return tex;
}
