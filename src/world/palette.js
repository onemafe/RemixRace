// Base colours of the world (the same in every light theme). Sky and fog are driven by Atmosphere.js;
// the colour of the lights comes from the theme channels (src/theme.js).
// neonPink / neonSoft are the cover's pink: used where something is pink in every theme (the pink car).
export const PALETTE = {
  skyTop: 0x03060f,
  skyMid: 0x0e1730,
  horizon: 0xff9a55,
  fog: 0x111522,
  ground: 0x0b0c10,
  asphalt: 0x27272f, // light enough to show the lamp pools (it was 0x17171b: ~1% albedo swallowed all light)
  neonPink: 0xff4fa3,
  neonSoft: 0xff9ccf,
  white: 0xfff4e4,
  silhouette: 0x07070a,
  playerBody: 0xd9dbe6,
};
