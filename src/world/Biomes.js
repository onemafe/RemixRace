// Locations along the road, one per musical section. Each biome starts at the road distance where the
// car will be on the section's first beat, so the scenery changes exactly on the music. Because every
// prop is placed by road distance, a new biome simply appears on the horizon as we approach it.
//
// Side settings: kind 'land' | 'water' | 'valley' (cliff drop with city lights far below),
// palms: per side, two rows, each the share of palm spots that get one (0..1).
// shore = |x| where the land ends, sand = width of the beach strip before the water (on 'land': the
// width of the dunes from the road edge, so a coast never shows bare black ground on its inland side).

const KIND = { land: 0, water: 1, valley: 2 };
export const GROUND_N = 12; // biome slots in the ground shader (Ground.js)

export const BIOME_DEFS = {
  // mountain road from the gas station: no palms, power lines, peaks all around
  boulevard: {
    left: { kind: 'land' },
    right: { kind: 'land' },
    palms: { L: [0, 0], R: [0, 0] },
    mountains: true,
    lamps: true,
    reflectors: true,
    lines: { L: true, R: true },
    curve: 1.2,
  },
  cliff: {
    left: { kind: 'land' },
    right: { kind: 'valley', shore: 13.5 },
    palms: { L: [0, 0], R: [0, 0] },
    rocksL: true,
    mountains: true,
    rail: { R: true },
    lamps: true,
    reflectors: true,
    lines: { L: true, R: false },
    curve: 1.3,
    serpentine: 1,
    hill: 1, // the serpentine climbs (render bend: the road ahead rises)
    mist: 0.6, // up in the clouds
  },
  tunnel: {
    left: { kind: 'land' },
    right: { kind: 'land' },
    palms: { L: [0, 0], R: [0, 0] },
    tunnel: true,
    mountains: true,
    lamps: false,
    reflectors: true,
    lines: { L: false, R: false },
    curve: 0.4,
  },
  coast: {
    // a narrow beach (sparse palms), so the sea starts close: the fleet, the lighthouse
    left: { kind: 'water', shore: 20, sand: 8 },
    // landward: dune sand under the palms that thins into dark scrub (Ground: sand on 'land')
    right: { kind: 'land', sand: 70 },
    palms: { L: [0.45, 0], R: [1, 1] },
    lamps: true,
    reflectors: true,
    lines: { L: true, R: true },
    curve: 1.35,
  },
  // the second half of drop 1: the road runs along the foot of a sea cliff (rock wall close on the
  // right), sea stacks and a rock arch stand in the water on the left (CoastLife)
  seacliffs: {
    left: { kind: 'water', shore: 20, sand: 7 },
    right: { kind: 'land', sand: 10 },
    palms: { L: [0.45, 0], R: [0, 0] },
    rocksR: true,
    lamps: true,
    reflectors: true,
    lines: { L: true, R: false },
    curve: 1.25,
  },
  bridge: {
    // water right under the deck (BridgeHarp builds the girder and piers): the bridge climbs a hump
    left: { kind: 'water', shore: 6, sand: 0 },
    right: { kind: 'water', shore: 6, sand: 0 },
    palms: { L: [0, 0], R: [0, 0] },
    rail: { L: true, R: true },
    lamps: true,
    reflectors: false,
    lines: { L: false, R: false }, // the guitar plays on the bridge cables instead (BridgeHarp)
    curve: 0.8,
  },
  // the waterfront where the bridge comes down (build-up into drop 2): a stone quay with a promenade
  // along the bay on the left, the harbour in the water (ShoreLife); on the right the first houses of
  // the town on a strip of sand (LocationProps beach-town rows). The city street begins on the drop.
  quay: {
    left: { kind: 'water', shore: 24, sand: 0 },
    right: { kind: 'land', sand: 16 },
    palms: { L: [0.7, 0], R: [0.5, 0] },
    lamps: true,
    reflectors: true,
    lines: { L: true, R: true },
    curve: 0.7,
  },
  downtown: {
    left: { kind: 'land' },
    right: { kind: 'land' },
    palms: { L: [0, 0], R: [0, 0] },
    buildings: true,
    lamps: true,
    reflectors: true,
    lines: { L: true, R: false },
    curve: 1, // gentle bends between the houses (World.js sweeps)
  },
  beach: {
    left: { kind: 'water', shore: 28, sand: 16 },
    // a wide beach on the right as well (the end lot stands on it), the sea beyond: the pier with the
    // Ferris wheel runs out into it, right of the diner
    right: { kind: 'water', shore: 80, sand: 69 },
    palms: { L: [1, 0], R: [1, 1] },
    lamps: true,
    reflectors: true,
    lines: { L: true, R: true },
    curve: 1.1,
  },
};

// biome per section start (beat), in order
const SCHEDULE = [
  ['boulevard', 0],
  ['cliff', 64], // the kick comes in
  ['tunnel', 120], // last 2 bars of the groove
  ['coast', 128], // burst out of the tunnel on the first beat of drop 1: fishing village + lighthouse
  ['seacliffs', 160], // second half of drop 1: under the sea cliff, sea stacks in the water
  ['bridge', 192], // the break
  ['quay', 248], // the bridge comes down onto the waterfront in the build-up
  ['downtown', 260], // drop 2 lands on the quay with the street ahead: into the city a bar later
  ['beach', 384], // outro, towards the parking lot
];

export class Biomes {
  constructor(map) {
    this.list = SCHEDULE.map(([id, beat]) => ({
      id,
      beat,
      s0: beat === 0 ? -1e9 : map.distanceAt(map.timeAtBeat(beat)),
      ...BIOME_DEFS[id],
    }));
    this.list.forEach((b, i) => (b.s1 = i + 1 < this.list.length ? this.list[i + 1].s0 : 1e12));
    this.tunnels = this.list.filter((b) => b.tunnel); // (byId('tunnel') is the first one)
  }

  // the tunnel we are in or near (within \`margin\` m of either portal), or null
  tunnelNear(s, margin = 0) {
    for (const t of this.tunnels) if (s > t.s0 - margin && s < t.s1 + margin) return t;
    return null;
  }

  at(s) {
    const L = this.list;
    for (let i = L.length - 1; i > 0; i--) if (s >= L[i].s0) return L[i];
    return L[0];
  }

  byId(id) {
    return this.list.find((b) => b.id === id);
  }

  // packed uniforms for the ground shader (max GROUND_N biomes)
  groundUniforms() {
    const S = new Float32Array(GROUND_N).fill(1e12);
    const Lp = [];
    const Rp = [];
    this.list.forEach((b, i) => {
      S[i] = i === 0 ? -1e12 : b.s0;
    });
    for (let i = 0; i < GROUND_N; i++) {
      const b = this.list[Math.min(i, this.list.length - 1)];
      const pack = (side) => [KIND[side.kind], side.shore ?? 1e5, side.sand ?? 0];
      Lp.push(...pack(b.left));
      Rp.push(...pack(b.right));
    }
    return { S, L: new Float32Array(Lp), R: new Float32Array(Rp) };
  }
}
