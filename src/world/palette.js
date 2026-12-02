import { WARM } from '../look.js';

// Palette taken from the track cover (hot pink + white) over a deep night blue.
const NEON = {
  skyTop: 0x050817,
  skyMid: 0x1a1040,
  horizon: 0xff5fa2,
  fog: 0x150c2e,
  ground: 0x0a0b1c,
  asphalt: 0x14152a,
  neonPink: 0xff4fa3,
  neonSoft: 0xff9ccf,
  white: 0xffffff,
  cyan: 0x63e6ff,
  silhouette: 0x07060f,
  playerBody: 0xd9dbe6,
};

// Warm look (?look=warm): the same roles in sodium / amber over a neutral deep-blue night. The keys keep
// their names (neonPink = "the accent glow"), so every consumer just follows the look.
const WARM_PALETTE = {
  skyTop: 0x03060f,
  skyMid: 0x0e1730,
  horizon: 0xff9a55,
  fog: 0x111522,
  ground: 0x0b0c10,
  asphalt: 0x17171b,
  neonPink: 0xffa043,
  neonSoft: 0xffc98a,
  white: 0xfff4e4,
  cyan: 0xfff1d6,
  silhouette: 0x07070a,
  playerBody: 0xe8dcc4,
};

export const PALETTE = WARM ? WARM_PALETTE : NEON;
