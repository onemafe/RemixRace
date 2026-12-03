// The page's entry: a few kilobytes that put the start screen up right away (its pink mass, the title,
// the start patch with the loading bar), and the pause and end cards with it. Only then is the game
// itself loaded (./main.js: three.js and the whole world, most of the code), and it downloads the
// models and the music. The bar shows all of that as it happens (ui/Loading.js).
import { StartButton, fitMass, cassette, TRACK_URL } from './ui/Screens.js';
import { Loading } from './ui/Loading.js';
import sizes from 'virtual:asset-sizes';

const startEl = document.getElementById('start');
const pauseEl = document.getElementById('pause');
const endEl = document.getElementById('endcard');

export const startUi = new StartButton(document.getElementById('startBtn'));
export const loading = new Loading(startUi);
// what the game downloads: every model (they all load up front) and the music of the edit it plays
// (main.js: the short edit unless ?v=full)
const SHORT = new URLSearchParams(location.search).get('v') !== 'full';
const audio = `audio/${SHORT ? 'short/' : ''}`;
loading.expect([...Object.keys(sizes).filter((p) => p.startsWith('models/')), `${audio}mix_nobass.mp3`, `${audio}bass.mp3`]);
loading.watchFetch();

// ---------- screens: start, pause, end card (ui/Screens.js) ----------
document.querySelectorAll('.tape').forEach((el, i) => (el.innerHTML = cassette(i, `${import.meta.env.BASE_URL}cover.webp`)));
for (const a of document.querySelectorAll('.track-link')) a.href = TRACK_URL;
// each screen's pink mass is fitted round its text: again when the size or the font changes.
// endBottom: where the end card's mass ends (px from the top; the end shot frames the cars under it)
export const screens = { endBottom: null, onFit: null };
function fitScreens() {
  fitMass(startEl, 'start');
  fitMass(pauseEl, 'pause');
  screens.endBottom = fitMass(endEl, 'end');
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
