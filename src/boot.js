// The page's entry: a few kilobytes that put the start screen up right away (its pink mass, the title,
// the start patch with the loading bar), and the pause and end cards with it. Only then is the game
// itself loaded (./main.js: three.js and the whole world, most of the code), and it downloads the
// models and the music. The bar shows all of that as it happens (ui/Loading.js).
import { StartButton, fitMass, cassette, bakeCassette, TRACK_URL } from './ui/Screens.js';
import { watchPatches, bakeRag } from './ui/bake.js';
import { Loading } from './ui/Loading.js';
import sizes from 'virtual:asset-sizes';

const startEl = document.getElementById('start');
const pauseEl = document.getElementById('pause');
const endEl = document.getElementById('endcard');

export const startUi = new StartButton(document.getElementById('startBtn'));
export const loading = new Loading(startUi);
// The game plays the short edit: it leaves whole bars out (src/data/cuts.json), built by
// tools/make_short_audio.mjs. The full track (the source mp3) is kept for development only (?v=full);
// there's no switch for it on the start screen. TRACK: the music file, a path under public/.
export const SHORT = new URLSearchParams(location.search).get('v') !== 'full';
export const TRACK = SHORT ? 'audio/short/track.m4a' : 'audio/track.mp3';
// what the game downloads: every model (they all load up front) and the music
loading.expect([...Object.keys(sizes).filter((p) => p.startsWith('models/')), TRACK]);
loading.watchFetch();

// ---------- screens: start, pause, end card (ui/Screens.js) ----------
const coverUrl = `${import.meta.env.BASE_URL}cover.webp`;
const tapes = [...document.querySelectorAll('.tape')];
tapes.forEach((el) => {
  el.innerHTML = cassette();
  bakeCassette(el, coverUrl);
});
// the torn patches (buttons, stickers, the pause button) and the torn type, baked (ui/bake.js)
watchPatches();
const ragEls = [...document.querySelectorAll('.rag')];
for (const a of document.querySelectorAll('.track-link')) a.href = TRACK_URL;
// each screen's pink mass is fitted round its text: again when the size or the font changes.
// endBottom: where the end card's mass ends (px from the top; the end shot frames the cars under it)
export const screens = { endBottom: null, onFit: null };
function fitScreens() {
  fitMass(startEl, 'start');
  fitMass(pauseEl, 'pause');
  screens.endBottom = fitMass(endEl, 'end');
  ragEls.forEach(bakeRag); // (waits for the fonts itself)
  screens.onFit?.();
}
fitScreens();
document.fonts?.ready.then(fitScreens);
let fitTimer = 0;
const refitScreens = () => (clearTimeout(fitTimer), (fitTimer = setTimeout(fitScreens, 150)));
addEventListener('resize', refitScreens);
addEventListener('orientationchange', refitScreens);

// ---------- the game ----------
// (main.js builds the whole world while it runs: that is the "code" part of the preparing)
import('./main.js')
  .then(() => loading.step('code', 1))
  .catch((err) => {
    loading.fail('ошибка загрузки');
    console.error(err);
  });
