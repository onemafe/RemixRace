// Visual style, picked on the start screen and carried in the URL (?look=warm), because the world is
// built once at page load: switching reloads the page.
//   neon : the original synthwave look (hot pink + cyan over a violet night)
//   warm : the same game, no futurism: sodium-orange lamps, amber road lights, warm windows, red tail
//          lights, deep-blue night; one pink accent left (the pink car)
// Gameplay is identical in both; only colours, a few materials and the film grade differ.
export const LOOK = new URLSearchParams(location.search).get('look') === 'warm' ? 'warm' : 'neon';
export const WARM = LOOK === 'warm';

// neon colour -> its warm counterpart. Brightness stays roughly the same, so the bloom and the music
// pulses keep their weight.
const WARM_OF = {
  0xff4fa3: 0xffa043, // hot pink -> amber
  0xff3d9a: 0xff7a35, // deep pink -> orange
  0xff6fae: 0xff9a5a, // light pink -> apricot
  0xff9ccf: 0xffc98a, // soft pink -> sodium
  0xffc6e4: 0xffe4b8, // pale pink (searchlights) -> warm white
  0xffd6ea: 0xffdcae, // reflector pink -> pale amber
  0xffb3d9: 0xffc77a, // pink windows -> warm windows
  0xff5fa2: 0xff9a55, // pink horizon -> orange
  0x3de8ff: 0xfff1d6, // cyan -> warm white
  0x63e6ff: 0xfff1d6,
  0x5ee7ff: 0xfff1d6,
  0x9a6bff: 0xff5a3a, // violet -> red-orange
  0x5dffc8: 0xffd27a, // mint -> honey
  0x7dffb2: 0xffe08a,
  0x7dffd8: 0xffd9a0, // bridge cables: mint -> honey
  0xff5fa8: 0xffa043, // sign pinks
  0xff3d8a: 0xff7a35,
  0xffc2d8: 0xffe0b0, // pink-white windows -> warm white
  0x8fd8ff: 0xfff1d6, // pale blues on signs -> warm white
  0x7fe3ff: 0xfff1d6,
};

// colour for the current look (numbers only; anything else passes through)
export const col = (c) => (WARM && typeof c === 'number' && WARM_OF[c] !== undefined ? WARM_OF[c] : c);
// the same for CSS colour strings ('#rrggbb'), for canvas-drawn signs and textures
export const css = (s) => {
  if (!WARM || typeof s !== 'string' || !/^#[0-9a-f]{6}$/i.test(s)) return s;
  return '#' + col(parseInt(s.slice(1), 16)).toString(16).padStart(6, '0');
};
// pick a value per look
export const pick = (neon, warm) => (WARM ? warm : neon);
