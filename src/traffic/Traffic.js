// Traffic generated from the music: rhythm patterns with behaviour, placed on bars and beats.
//   row     : a line of cars on the downbeat leaving a two-lane gap that walks across the road
//   changer : a car that swerves into the next lane exactly on a kick, two beats before you reach it
//   pair    : two cars side by side that split apart on a kick and open a corridor
//   convoy  : three vehicles in one lane, one per beat, hazards blinking on the off-beat hats
//   zigzag  : one car per beat in alternating lanes (slalom)
//   single  : a lone car (the calm break)
// Ramps and show cars (SpecialCars.js): car carriers to ride on, tow trucks and road-works mounds to
// jump from, a convertible full of speakers. All optional: from behind, a ramp is a way up, not a
// crash. Vehicles have a height profile, so we can ride on anything we land on, roofs included.
// Dance: in drop 2 and the peak, on every bar downbeat all non-row vehicles shift one lane together
// (right, back, left, back) so the whole traffic sways with the bars.
// The traffic is laid out first, as clean patterns; the bass records (BassRoll) come after it: they
// keep the bass notes' timing, and their lanes are routed through the traffic (routeRecords), so
// following the records is always a clean path, never into a car, with lane changes we can make and
// onto the rides (up the ramp, along the jump, on a deck or roof). Every vehicle moves forward at a share of our speed and its position is a
// pure function of song time. Overtaken vehicles light up pink; hitting one muffles the music.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bendMaterial } from '../render/bend.js';
import { glowMat, makeShadowMaterial, crease, CREASE } from '../world/Factories.js';
import { LANES, LANE_W, laneX, AHEAD, BEHIND, hash } from '../world/road.js';
import { SPECIAL, PROFILE, surfaceAt, buildSpecialModels, PARTY_CONES, JUMP_G } from './SpecialCars.js';
import { ch } from '../theme.js';
import { sendInstances } from '../render/sendInstances.js';

const CAR_HALF_W = 0.95;
const CAR_HALF_L = 2.2;
const SELF_SPEED = 0.5; // fraction of our speed at the meeting time
const MAX = 90; // max visible vehicles
// traffic paint: a palette of real car colours (sRGB), tinted per instance over the white model
const BODY_COLORS = [0xe8e4dc, 0x2f6f8f, 0xd9a441, 0x9b2335, 0x6f8f72, 0xc9c9cf, 0x3b3f58, 0xe07a5f, 0x81b0c8, 0x4a4a52, 0xf2d0a4, 0x5e548e].map(
  (h) => new THREE.Color(h),
);
const TYPES = {
  car: { L: 4.3, w: 2.0, h: 1.45 },
  van: { L: 6.2, w: 2.1, h: 2.1 },
  truck: { L: 12, w: 2.4, h: 2.7 },
  ...SPECIAL,
};
// special vehicles by meeting beat (bars 72-88 and 103-107 are cut in the short edit and drop out):
// [beat, type, chain?, side?]
//   chain: a plain truck in the same lane, placed so that flying off the first one's kicker lands us on
//          its roof (chainBeat); we roll off its front
//   side : a plain truck in the next lane, faster than the carrier, alongside as we ride its deck (roof about level):
//          swerve over onto it and drop off its front instead
// Their lane: one of the PREF order that's free of the others (the records are routed onto them later)
const SPECIALS = [
  // ramps (mound / tow / carrier) every 2-4 bars, a party car now and then in between; none in the
  // tunnel's ceiling, while the pink car is with us (212-248) or in the build-up into drop 2. Just two
  // in the groove (no bass there yet, so no records over them)
  [76, 'mound'], // groove: the serpentine
  [100, 'tow'],
  [122, 'party'], // in the tunnel (with its echo)
  [132, 'mound'], // drop 1: out of the tunnel along the coast
  [140, 'tow'],
  [152, 'mound'],
  [162, 'party'],
  // two combos, well apart (not three in a row): end of drop 1, then up the bridge hump
  [172, 'tow', 'truck'], // tow truck -> truck roof
  [200, 'carrier', null, 'side'], // the break: up the bridge hump
  [207, 'party'],
  [266, 'carrier'], // drop 2 downtown
  [274, 'tow', 'truck'], // tow truck -> truck roof
  [284, 'mound'],
  [296, 'tow'],
  [308, 'party'],
  [320, 'carrier'],
  [336, 'mound'],
  [348, 'party'],
  [360, 'tow'], // the peak
  [367, 'carrier'],
  [374, 'mound'],
  [390, 'mound'], // outro (after the bass: no records)
  [397, 'tow'],
  [405, 'party'],
];
// a chained pair drives at this share of our speed (both alike, so the gap between them holds)
const CHAIN_SELF = 0.65;
// where on the truck's roof we come down (our centre, metres from its rear), first choice first; the
// smallest gap between the two vehicles at take-off
const CHAIN_LAND = [6, 5, 4.5, 4];
const CHAIN_GAP = 1.2;
// a side truck drives faster than its carrier (our time on its roof is what we swerve over for): it
// draws up alongside as we climb the carrier, and when we're SIDE_DECK m along the carrier (up on the
// deck), its rear is SIDE_REAR m behind our centre
const SIDE_SELF = 0.92;
const SIDE_DECK = 7;
const SIDE_REAR = 1;
const SAME_LANE = 12; // beats: specials this close to each other go into different lanes
const BODY_SPECIAL = { carrier: new THREE.Color(0xe4e6f0), tow: new THREE.Color(0xf2c14e), mound: new THREE.Color(1, 1, 1), party: new THREE.Color(0xb3262f) }; // party: cherry red

const DANCE = [0, 1, 0, -1];
const DANCE_SECTIONS = new Set(['drop2', 'peak']);
const DANCERS = new Set(['zig', 'calm', 'hazard']); // rows and single-manoeuvre cars don't dance
const MIN_LEAD = 3; // beats: no lane change closer than this before we reach the vehicle
const reflect = (v) => (v < 0 ? -v : v > LANES - 1 ? 2 * (LANES - 1) - v : v);

// Road distance of a vehicle's rear at edit time ts (D = our distance then). Before we reach it, it
// drives at its own constant speed; from the meeting on it keeps a fixed fraction of OUR speed, so
// when we slow down (into the bridge) it slows down too and never catches up with us again. At the
// end (met from FLOW_FROM on) it doesn't stop with us: it keeps that share while we're fast, but
// never drops below FLOW_V, so as we ease into the lot the traffic pulls past us and drives on
export function vehicleS(v, ts, D) {
  if (v.endCar) {
    // an end card car: at FLOW_V up to our stall and on; until its last seconds of approach it keeps
    // out of sight behind us (we're still driving then)
    const s = v.sMeet + FLOW_V * (ts - v.tbs);
    return ts < v.tbs - END_APPROACH ? Math.min(s, D - END_HIDE) : s;
  }
  if (ts <= v.tbs) return v.sMeet + v.vSelf * (ts - v.tbs);
  if (v.flow) return v.sMeet + flowAt(v.flow, ts) - v.flow0;
  return v.sMeet + v.fAfter * (D - v.dMeet);
}
const FLOW_FROM = 376; // beat: out of the city, the way to the lot
const FLOW_V = 10; // m/s
// the way into the lot (metres before the stop): from the first, nothing we would meet on our way
// across to the right, wherever we start the parking manoeuvre from (Player.js: PARK_IN); from the
// second we're past the middle of the road and the two left lanes may have cars again
const PARK_CLEAR = [150, 80];
// the end card: cars coming up the two left lanes from behind and on past the lot [first, last, every]
const END_CARS = [442, 502, 8]; // (the first one well after we've stopped: see END_APPROACH)
const END_APPROACH = 4; // s
const END_HIDE = 40; // m behind us (out of the draw range)
// cumulative distance (edit time grid) of a vehicle at max(f x our speed, FLOW_V); one table per share
const _flows = new WeakMap();
function flowTable(map, f) {
  let byF = _flows.get(map);
  if (!byF) _flows.set(map, (byF = new Map()));
  if (byF.has(f)) return byF.get(f);
  const G = editGrid(map);
  const C = new Float64Array(G.n);
  for (let k = 1; k < G.n; k++) C[k] = C[k - 1] + Math.max(f * (G.Ds[k] - G.Ds[k - 1]), FLOW_V * G.STEP);
  const F = { STEP: G.STEP, n: G.n, C };
  byF.set(f, F);
  return F;
}
function flowAt(F, ts) {
  const x = Math.max(0, ts / F.STEP);
  const k = Math.floor(x);
  if (k >= F.n - 1) return F.C[F.n - 1] + FLOW_V * (ts - (F.n - 1) * F.STEP); // (after the song)
  return F.C[k] + (F.C[k + 1] - F.C[k]) * (x - k);
}

// Own speed before the meeting: a fraction of ours at the meeting beat, but never so fast that it
// would have come up from behind us on the way (we were slower a while ago, e.g. on the bridge):
// over every stretch before the meeting our average speed stays above its own.
function selfSpeed(map, tb, f) {
  const e0 = map.S(map.beatAt(tb)); // edit beat of the meeting
  const ts0 = map.st(tb);
  const D0 = map.distanceAt(tb);
  let v = map.speedAt(tb) * f;
  for (let k = 1; k <= 50; k++) {
    const e = e0 - k;
    if (e < 0) break;
    const t = map.timeAtBeat(map.unS(e));
    v = Math.min(v, (0.9 * (D0 - map.distanceAt(t))) / (ts0 - map.st(t)));
  }
  return Math.max(0, v);
}

// how a vehicle met on beat b, at `f` of our speed, moves (the fields vehicleS reads). like: another
// vehicle whose speeds it takes over exactly (the second of a chain: the gap between the two holds)
function motion(map, b, f, like = null) {
  const tb = map.timeAtBeat(b);
  const vSelf = like ? like.vSelf : selfSpeed(map, tb, f);
  const vUs = map.speedAt(tb);
  const dMeet = map.distanceAt(tb);
  const fAfter = like ? like.fAfter : vUs > 0.1 ? Math.min(0.92, vSelf / vUs) : 0;
  // sMeet: our front reaches its rear on the meeting beat
  return { tb, tbs: map.st(tb), vSelf, dMeet, fAfter, sMeet: dMeet + CAR_HALF_L };
}

// ---- jumps (pure functions of the song, like everything else): where we fly when we take a kicker
// edit time -> [song time, our distance]
const atEdit = (map, ts) => {
  const t = map.songTime(ts);
  return [t, map.distanceAt(t)];
};
// our centre in the vehicle's frame (metres from its rear) at edit time ts
function uAt(map, v, ts) {
  const [, D] = atEdit(map, ts);
  return D - vehicleS(v, ts, D);
}
// edit time at which our centre is u metres from the vehicle's rear (we close in on everything)
function editTimeAtU(map, v, u) {
  let a = v.tbs - 4;
  let b = v.tbs + 20;
  if (uAt(map, v, b) < u) return null;
  for (let k = 0; k < 40; k++) {
    const m = (a + b) / 2;
    if (uAt(map, v, m) < u) a = m;
    else b = m;
  }
  return (a + b) / 2;
}
// the kicker we fly off (its top edge: u, height, launch speed), or null
export function kickEdge(type) {
  const P = PROFILE[type];
  if (!P) return null;
  for (let i = P.length - 1; i >= 0; i--) if (P[i].kick) return { u: P[i].u1, h: P[i].h1, kick: P[i].kick };
  return null;
}
// seconds in the air off edge e until we come down to height h (null: we never get that high)
function airTime(e, h) {
  const disc = e.kick * e.kick - 2 * JUMP_G * (h - e.h);
  return disc < 0 ? null : (e.kick + Math.sqrt(disc)) / JUMP_G;
}
// height over the road after tau seconds in the air off edge e
const arcY = (e, tau) => e.h + e.kick * tau - (JUMP_G / 2) * tau * tau;

// Place a vehicle of `type` (driving just like `v`, in its lane) so that flying off the kicker of `v`
// (met on beat v.b) lands us on its roof. Returns its meeting beat, or null if it can't be done there
// (not enough speed to reach it with room between the two).
function chainBeat(map, v, type) {
  const e = kickEdge(v.type);
  const tsL = e && editTimeAtU(map, v, e.u);
  if (!e || tsL === null) return null;
  const tau = airTime(e, TYPES[type].h);
  if (tau === null) return null;
  const [, DL] = atEdit(map, tsL);
  const [, DLand] = atEdit(map, tsL + tau);
  const front = vehicleS(v, tsL, DL) + v.L;
  for (const uT of CHAIN_LAND) {
    // the later it is met, the further ahead it is: bisect its meeting beat
    let a = v.b;
    let b = v.b + 24;
    for (let k = 0; k < 40; k++) {
      const m = (a + b) / 2;
      const w = motion(map, m, 0, v);
      if (DLand - vehicleS(w, tsL + tau, DLand) > uT) a = m;
      else b = m;
    }
    const b2 = (a + b) / 2;
    const w = motion(map, b2, 0, v);
    if (vehicleS(w, tsL, DL) - front >= CHAIN_GAP) return b2;
  }
  return null;
}

// The meeting beat of a side truck (at SIDE_SELF of our speed) for carrier v, or null
function sideBeat(map, v) {
  const ts = editTimeAtU(map, v, SIDE_DECK);
  if (ts === null) return null;
  // the later it is met, the further ahead it is then
  let a = v.b - 6;
  let b = v.b + 12;
  for (let k = 0; k < 40; k++) {
    const m = (a + b) / 2;
    if (uAt(map, { ...motion(map, m, SIDE_SELF) }, ts) > SIDE_REAR) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

// ---- records on the rides: a bass record in a ramp's lane, met while we'd be up on it or flying off
// it, is lifted to that height (BassRoll catches it by height then). Song time stays as it is: the
// records are still the bass notes, the ramps are placed under them.
const REC_Y = 0.95; // a record's height over what we drive on (as on the road)
// edit time at which we're at road distance s
function editTimeAtS(map, s) {
  let a = 0;
  let b = map.duration;
  for (let k = 0; k < 44; k++) {
    const m = (a + b) / 2;
    if (map.distanceAt(m) < s) a = m;
    else b = m;
  }
  return map.st((a + b) / 2);
}
// a ride's jump: its kicker edge, when we leave it, how long we fly (down to nextH: road or a roof)
function liftOf(map, v, nextH = 0) {
  const e = kickEdge(v.type);
  const tsL = e ? editTimeAtU(map, v, e.u) : null;
  return { e, tsL, T: (e && airTime(e, nextH)) || 0 };
}
// how high we are at edit time ts if we take ride v in its lane, or null (not on it or over it then)
function rideHeight(map, v, ts, L) {
  if (L.tsL !== null && ts > L.tsL) {
    const tau = ts - L.tsL;
    return tau < L.T ? arcY(L.e, tau) : null;
  }
  const u = uAt(map, v, ts);
  return u < 0 || u > v.L ? null : surfaceAt(v, u).h;
}
const isRide = (v) => !!PROFILE[v.type] || !!v.ride;
// BassRoll's records [{ s, lane, y? }]: sets y on the ones up on a ride
export function liftRecords(map, V, items) {
  const rides = V.filter(isRide).map((v) => [v, liftOf(map, v, v.next ? v.next.h : 0)]);
  for (const it of items) {
    if (it.lane < 0) continue;
    const ts = editTimeAtS(map, it.s);
    let y = -1;
    for (const [v, L] of rides) {
      if (v.lane0 !== it.lane || Math.abs(v.tbs - ts) > 20) continue;
      const h = rideHeight(map, v, ts, L);
      if (h !== null && h > 0.05) y = Math.max(y, h);
    }
    if (y > 0) it.y = y + REC_Y;
  }
}

// ---- the records' lanes, routed through the traffic. Each record keeps its bass note's time; its lane
// is the cheapest path over all records (dynamic programming, lane by lane):
//   - never where a car is when we pass the record, and from one record to the next a way that hits
//     nothing: a lane change needs a moment when the lanes it crosses are free, done at a steering
//     speed we can manage; a ramp is entered from behind only, a truck's roof only from above
//   - few lane changes (none inside one long note if it can be helped), small ones
//   - a soft pull towards the note's pitch lane (the riff still swings the line about)
//   - onto the rides (the records there go up with them, liftRecords) and into the helicopter's beam
const STEER = 13 * 0.7; // m/s sideways we ask of the player (Player.js KEY_SPEED, with room to spare)
const CATCH_X = 1.7; // m: how far off a record we still catch it (BassRoll)
const CLEAR_U = CAR_HALF_L + 1.2; // our centre this close behind a vehicle's rear (or past its front): too close
const CLEAR_PAD = 0.3; // s more around each vehicle: no threading through a tight gap (inside a convoy)
const R_PITCH = 0.45; // per lane away from the pitch lane
const R_SWITCH = 0.5; // a lane change
const R_LANE = 0.3; // per lane crossed
const R_NOTE = 1; // a lane change inside one note's chain of records
const R_LIFT = 1.2; // a record up on a ride (bonus)
const R_BEAM = 0.25; // a record in the beam's lane (bonus)
const R_STUCK = 50; // no clean way at all (shouldn't happen): the least bad one

// items: BassRoll's records [{ s, b, note, pitch }] -> sets lane, x (and y on the rides)
// beamLane(beat): the lane the helicopter's beam is on, or null
export function routeRecords(map, V, items, beamLane = () => null) {
  if (!items.length) return;
  const rides = V.filter(isRide).map((v) => [v, liftOf(map, v, v.next ? v.next.h : 0)]);
  // where each vehicle is in our way: in its (final) lane over the edit times [t0, t1]; a ramp from
  // its foot on (from behind it's a way up, not a crash)
  const spans = Array.from({ length: LANES }, () => []);
  for (const v of V) {
    if (v.endCar) continue;
    const ramp = !!PROFILE[v.type];
    const t0 = editTimeAtU(map, v, ramp ? 0 : -CLEAR_U);
    const t1 = editTimeAtU(map, v, v.L + CLEAR_U);
    if (t0 === null || t1 === null) continue;
    const lane = v.moves.length ? v.moves[v.moves.length - 1].to : v.lane0;
    spans[lane].push({ v, t0: t0 - (ramp ? 0 : CLEAR_PAD), t1: t1 + CLEAR_PAD, ramp });
  }
  // is the lane free from a to b (we're in it from a on)? A ramp whose foot we reach after a is fine
  // (we drive up it), one already beside us at a is not; skip: the vehicles we're riding on
  const clear = (lane, a, b, s1 = null, s2 = null) => {
    for (const sp of spans[lane]) {
      if (sp.t0 > b || sp.t1 < a || sp.v === s1 || sp.v === s2) continue;
      if (sp.ramp && sp.t0 >= a) continue;
      return false;
    }
    return true;
  };

  const n = items.length;
  const ts = items.map((it) => editTimeAtS(map, it.s));
  // lift[i][l]: the ride that carries the record i if it's in lane l (null: on the road)
  const lift = ts.map((t) => {
    const r = new Array(LANES).fill(null);
    for (const [v, L] of rides) {
      if (Math.abs(v.tbs - t) > 20) continue;
      const h = rideHeight(map, v, t, L);
      if (h !== null && h > 0.05 && (!r[v.lane0] || h > r[v.lane0].h0)) r[v.lane0] = { v, h0: h };
    }
    return r.map((x) => x && x.v);
  });
  const stateCost = (i, l) => {
    const it = items[i];
    let c = R_PITCH * Math.abs(l - it.pitch);
    if (lift[i][l]) c -= R_LIFT;
    else if (!clear(l, ts[i], ts[i])) c += R_STUCK; // in a car
    if (beamLane(map.beatAt(map.songTime(ts[i]))) === l) c -= R_BEAM;
    return c;
  };
  // can we get from record i-1 in lane a to record i in lane b without hitting anything?
  const canGo = (i, a, b) => {
    const t1 = ts[i - 1];
    const t2 = ts[i];
    const wa = lift[i - 1][a];
    const wb = lift[i][b];
    const travel = Math.max(0, Math.abs(a - b) * LANE_W - CATCH_X) / STEER;
    if (wb && !PROFILE[wb.type] && !wa) return false; // up on a truck's roof only from a deck or a jump
    if (wa && wb) return t1 + travel <= t2; // up there we're over everything
    const roof = wb && !PROFILE[wb.type] ? wb : null;
    if (a === b) return clear(a, t1, t2, wa, roof);
    // a moment [x, x + travel] for the lane change
    const last = t2 - travel;
    if (last < t1) return false;
    for (let k = 0; k <= 6; k++) {
      const x = t1 + ((last - t1) * k) / 6;
      const mid = x + travel / 2;
      if (!clear(a, t1, mid, wa) || !clear(b, mid, t2, wa, roof)) continue;
      let ok = true;
      for (let l = Math.min(a, b) + 1; ok && l < Math.max(a, b); l++) ok = clear(l, x, x + travel, wa);
      if (ok) return true;
    }
    return false;
  };

  const cost = new Float64Array(LANES);
  const next = new Float64Array(LANES);
  const back = items.map(() => new Int8Array(LANES));
  for (let l = 0; l < LANES; l++) cost[l] = stateCost(0, l);
  for (let i = 1; i < n; i++) {
    const sameNote = items[i].note === items[i - 1].note;
    for (let b = 0; b < LANES; b++) {
      let best = Infinity;
      for (let a = 0; a < LANES; a++) {
        let c = cost[a];
        if (a !== b) c += R_SWITCH + R_LANE * Math.abs(a - b) + (sameNote ? R_NOTE : 0);
        if (c >= best) continue;
        if (!canGo(i, a, b)) c += R_STUCK;
        if (c < best) {
          best = c;
          back[i][b] = a;
        }
      }
      next[b] = best + stateCost(i, b);
    }
    cost.set(next);
  }
  let l = 0;
  for (let k = 1; k < LANES; k++) if (cost[k] < cost[l]) l = k;
  for (let i = n - 1; i >= 0; i--) {
    items[i].lane = l;
    items[i].x = laneX(l);
    l = back[i][l];
  }
  liftRecords(map, V, items);
}

// Each vehicle gets a precomputed list of lane changes. Rules:
//   - nothing changes lane in the last MIN_LEAD beats before we reach it (no cutting in front of us)
//   - `avoid(lane, beat)`: the lane it ends up in when we reach it must not be one of these (the
//     helicopter's beam in its show); moves that would end there are dropped (the car simply stays
//     where it was)
//   - nothing minds the bass line: the records are routed through the traffic afterwards (routeRecords)
//   - `clear`: [{ lane, b0, b1 }]: nothing met between those beats is in that lane at any point (the
//     middle lane in the dolly zoom, the pink car's lane while she drives off ahead)
export function buildVehicles(map, avoid = () => false, clear = []) {
  const V = [];
  const free = (lane, beat) => lane >= 0 && lane < LANES && !avoid(lane, beat);
  const danceOn = (bar) => DANCE_SECTIONS.has(map.sectionAtBeat(bar * 4).id);
  const add = (o) => {
    // o: { b (meeting beat), lane, lane2?, change? (beat), kind, type, flash (beats) }
    let lane = o.lane;
    const moves = [];
    const push = (beat, to) => {
      if (to === lane || to < 0 || to >= LANES) return;
      moves.push({ beat, from: lane, to });
      lane = to;
    };
    if (o.change !== undefined && o.b - o.change >= MIN_LEAD - 1e-6) push(o.change, o.lane2);
    if (DANCERS.has(o.kind)) {
      for (let bar = Math.ceil((o.b - 14) / 4); bar * 4 <= o.b - MIN_LEAD; bar++) {
        if (danceOn(bar)) push(bar * 4, reflect(o.lane + DANCE[((bar % 4) + 4) % 4]));
      }
    }
    while (moves.length && !free(lane, o.b)) {
      moves.pop();
      lane = moves.length ? moves[moves.length - 1].to : o.lane;
    }
    if (!free(lane, o.b)) return;
    if (map.inCut(o.b)) return; // short edit: we never reach it

    const T = TYPES[o.type || 'car'];
    const flash = o.kind === 'move' ? moves.map((m) => m.beat) : [o.b];
    V.push({
      ...o,
      ...T,
      ...motion(map, o.b, o.self ?? T.self ?? SELF_SPEED, o.like),
      lane0: o.lane,
      moves: moves.map((m) => ({ t: map.timeAtBeat(m.beat), from: m.from, to: m.to })),
      notes: (flash.length ? flash : [o.b]).map((x) => map.timeAtBeat(x)),
    });
    return V[V.length - 1];
  };
  const rnd = (bar, k) => hash(bar, 300 + k);
  const pickLane = (bar, k, lo = 0, hi = LANES - 1) => lo + Math.floor(rnd(bar, k) * (hi - lo + 1));

  const GAP_WALK = [1, 2, 3, 2, 1, 0, 1, 3];
  const P = {
    row(B, bar) {
      const g = GAP_WALK[bar % GAP_WALK.length];
      for (let lane = 0; lane < LANES; lane++) if (lane !== g && lane !== g + 1) add({ b: B, lane, kind: 'row' });
    },
    changer(B, bar) {
      const l = pickLane(bar, 1);
      const dir = l === 0 ? 1 : l === LANES - 1 ? -1 : rnd(bar, 2) < 0.5 ? -1 : 1;
      add({ b: B + 3, lane: l, lane2: l + dir, change: B, kind: 'move', type: rnd(bar, 3) < 0.35 ? 'van' : 'car' });
    },
    pair(B, bar) {
      const l = pickLane(bar, 4, 1, 2);
      add({ b: B + 2, lane: l, lane2: l - 1, change: B - 1, kind: 'move' });
      add({ b: B + 2, lane: l + 1, lane2: l + 2, change: B - 1, kind: 'move' });
    },
    convoy(B, bar) {
      const l = pickLane(bar, 5);
      add({ b: B, lane: l, kind: 'hazard' });
      add({ b: B + 1.5, lane: l, kind: 'hazard', type: 'truck' });
      add({ b: B + 3.5, lane: l, kind: 'hazard' });
    },
    zigzag(B, bar) {
      const base = rnd(bar, 6) < 0.5 ? [1, 3] : [0, 2, 4, 2];
      for (let k = 0; k < 4; k++) add({ b: B + k, lane: base[k % base.length], kind: 'zig' });
    },
    single(B, bar) {
      add({ b: B + 2, lane: pickLane(bar, 7), kind: 'calm', type: rnd(bar, 8) < 0.3 ? 'truck' : 'car' });
    },
  };

  const plan = (fromBar, toBar, every, cycle) => {
    for (let bar = fromBar, k = 0; bar < toBar; bar += every, k++) P[cycle[k % cycle.length]](bar * 4, bar);
  };
  plan(20, 32, 2, ['zigzag', 'single', 'pair']); // groove: light warm-up, no bass yet
  plan(21, 32, 4, ['single']); // (and a lone car in between, every other time)
  plan(32, 48, 2, ['changer', 'convoy', 'pair', 'zigzag']); // drop 1: room to breathe and follow the bass
  plan(35, 48, 8, ['single']);
  // break (the bridge): calm cars up the hump (a pattern per bar plus a lone car on beat 3, still
  // lighter than the drops), none while the pink car is with us (bars 53-61), then a few more on
  // the way down
  plan(48, 53, 1, ['single', 'pair', 'single', 'convoy', 'pair']);
  for (let bar = 48; bar < 52; bar++) P.single(bar * 4 + 2, bar + 40);
  plan(62, 64, 1, ['single', 'pair']);
  // drop 2 and the peak: the helicopter's show. Lighter than before (one pattern per bar, the peak
  // a row on the downbeat + a swerver), and the beam's lanes are kept clear (avoid), so we can stay
  // in the spotlight without weaving through cars
  plan(64, 88, 1, ['row', 'changer', 'single', 'pair', 'single', 'changer']);
  for (let bar = 65; bar < 88; bar += 4) P.single(bar * 4 + 2, bar + 60); // now and then a lone car on beat 3
  plan(97, 105, 2, ['single', 'changer', 'pair', 'single']); // outro: slower, until we head for the lot
  plan(98, 104, 4, ['single']);
  for (let bar = 88; bar < 96; bar++) {
    P.row(bar * 4, bar);
    P.changer(bar * 4 - 2, bar + 11); // swerves on beat 3 of the previous bar, met on beat 2
  }

  // specials: each on its beat, in the first lane of its PREF order that's free (ties alternate the
  // sides of the road); a carrier with a truck alongside where the truck fits into a lane next to it.
  // Their lane is cleared of other traffic around them and ahead (where we ride the deck or come down
  // from the jump). The records are routed onto them afterwards (routeRecords)
  const specials = [];
  const PREF = [1, 3, 0, 4, 2, 3, 1, 4, 0, 2];
  const inRoad = (l) => l >= 0 && l < LANES;
  // a lane another special (or a ride truck) took: within SAME_LANE beats, or anywhere they'd drive
  // into each other while we watch (a slow one is on screen long before we meet it)
  const G = editGrid(map);
  const taken = (lane, w) => specials.some((sp) => sp.lane0 === lane && (Math.abs(sp.b - w.b) < SAME_LANE || overlap(G, sp, w)));
  SPECIALS.forEach(([b, type, then, side], i) => {
    if (map.inCut(b)) return;
    const self = then ? CHAIN_SELF : undefined; // a chain: both at the same share of our speed
    const start = PREF[i % PREF.length];
    const order = [];
    for (let k = 0; k < LANES; k++) order.push((start + (k % 2 ? -1 : 1) * Math.ceil(k / 2) + LANES) % LANES);
    const probe = { b, type, L: TYPES[type].L, ...motion(map, b, self ?? TYPES[type].self ?? SELF_SPEED) };
    // where the second one of a chain goes doesn't depend on the lane (none if it can't be reached)
    const b2 = then ? chainBeat(map, probe, then) : null;
    const next = b2 !== null ? { b: b2, type: then, L: TYPES[then].L, ...motion(map, b2, 0, probe) } : null;
    const bs = side ? sideBeat(map, probe) : null;
    const truck = bs !== null ? { b: bs, type: 'truck', L: TYPES.truck.L, ...motion(map, bs, SIDE_SELF) } : null;
    const sideLanes = (lane) =>
      truck ? [lane + 1, lane - 1].filter((l) => inRoad(l) && !avoid(l, b) && !avoid(l, bs) && !taken(l, truck)) : [];
    const fits = order.filter((lane) => !avoid(lane, b) && !taken(lane, probe) && !(next && (avoid(lane, b2) || taken(lane, next))));
    const lane = fits.find((l) => sideLanes(l).length) ?? fits[0];
    if (lane === undefined) return;
    const v = add({ b, lane, kind: type === 'party' ? 'show' : 'ramp', type, self });
    if (!v) return;
    specials.push(v);
    if (next) {
      const w = add({ b: b2, lane, kind: 'ride', type: then, like: probe, ride: true });
      if (w) {
        v.next = w;
        specials.push(w);
      }
    }
    for (const sl of sideLanes(lane)) {
      const w = add({ b: bs, lane: sl, kind: 'ride', type: 'truck', self: SIDE_SELF, ride: true });
      if (w) {
        specials.push(w);
        break;
      }
    }
  });
  // the end card's cars: met (pass our stall) on their beat, at FLOW_V all along (vehicleS: flow)
  for (let b = END_CARS[0], k = 0; b <= END_CARS[1]; b += END_CARS[2], k++) {
    const v = add({ b, lane: k % 2, kind: 'calm', type: rnd(k, 9) < 0.25 ? 'van' : 'car' });
    if (v) Object.assign(v, { vSelf: FLOW_V, fAfter: 0, endCar: true, flow: true });
  }
  const lanesOf = (v) => [v.lane0, ...v.moves.map((m) => m.to)];
  const leftOnly = (v) => lanesOf(v).every((l) => l <= 1);
  const beatAtS = (s) => map.beatAt(map.songTime(editTimeAtS(map, s)));
  const parkB = beatAtS(map.endDistance - PARK_CLEAR[0]);
  const leftB = beatAtS(map.endDistance - PARK_CLEAR[1]);
  const out = V.filter(
    (v) =>
      (v.endCar || v.b < parkB || (v.b >= leftB && leftOnly(v))) &&
      !clear.some((c) => v.b >= c.b0 && v.b <= c.b1 && lanesOf(v).includes(c.lane)) &&
      (SPECIAL[v.type] ||
        v.ride ||
        !specials.some((sp) => {
          const db = v.b - sp.b;
          const [lo, hi] = sp.type === 'party' ? [-1.5, 1.5] : [-1.5, 8]; // (room to come down and steer away)
          return db >= lo && db <= hi && lanesOf(v).includes(sp.lane0);
        })),
  );
  // the end's traffic in the left lanes doesn't stop with us (the rest falls behind and stays there)
  for (const v of out) {
    if (v.endCar) continue;
    if (v.b >= FLOW_FROM && v.fAfter > 0 && leftOnly(v)) v.flow = flowTable(map, v.fAfter);
    else continue;
    v.flow0 = flowAt(v.flow, v.tbs);
  }
  out.sort((a, b) => a.tb - b.tb);
  return dropClashes(map, out);
}

// time grid in edit time: song time and our distance at each step (built once per map)
const _grids = new WeakMap();
function editGrid(map) {
  if (_grids.has(map)) return _grids.get(map);
  const STEP = 0.25; // s
  const n = Math.ceil(map.st(map.duration) / STEP) + 1;
  const songT = new Float64Array(n);
  const Ds = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const ts = k * STEP;
    songT[k] = ts < map.offset ? ts : map.timeAtBeat(map.unS(map.beatAt(ts)));
    Ds[k] = map.distanceAt(songT[k]);
  }
  const G = { STEP, n, songT, Ds };
  _grids.set(map, G);
  return G;
}
// do two vehicles in the same lane (no lane changes) drive into each other while one is on screen?
// a, c: { tbs, L, and the motion fields }
function overlap(G, a, c) {
  const [p, q] = a.tbs <= c.tbs ? [a, c] : [c, a];
  const k0 = Math.max(0, Math.floor((q.tbs - 25) / G.STEP));
  const k1 = Math.min(G.n - 1, Math.ceil((p.tbs + 8) / G.STEP));
  for (let k = k0; k <= k1; k++) {
    const ts = k * G.STEP;
    const D = G.Ds[k];
    const sp = vehicleS(p, ts, D);
    const sq = vehicleS(q, ts, D);
    if (sp - D > AHEAD || sq - D > AHEAD || sp + p.L - D < -BEHIND) continue;
    if (sp > sq + q.L + 1 || sq > sp + p.L + 1) continue;
    return true;
  }
  return false;
}

// Vehicles drive at different speeds (a car carrier is faster than a party car), so one could run
// through another in the same lane while we watch. Simulate every nearby pair over the time both are
// on screen; of a clashing pair the plain vehicle goes, or the later of two specials.
function dropClashes(map, V) {
  const lanesOf = (v) => new Set([v.lane0, ...v.moves.map((m) => m.to)]);
  const laneAt = (v, t) => {
    let lane = v.lane0;
    for (const m of v.moves) {
      if (t <= m.t) break;
      lane = m.from + (m.to - m.from) * THREE.MathUtils.smoothstep(t, m.t, m.t + map.spb * 0.5);
    }
    return lane;
  };
  const { STEP, n, songT, Ds } = editGrid(map);
  const gone = new Set();
  const sets = V.map(lanesOf);
  for (let i = 0; i < V.length; i++) {
    const a = V[i];
    for (let j = i + 1; j < V.length && V[j].tbs - a.tbs < 30; j++) {
      const c = V[j];
      if (gone.has(a)) break;
      if (gone.has(c)) continue;
      if (![...sets[i]].some((l) => sets[j].has(l))) continue;
      // c is drawn from 25 s before its meeting; a is gone ~BEHIND metres after ours
      const k0 = Math.max(0, Math.floor((c.tbs - 25) / STEP));
      const k1 = Math.min(n - 1, Math.ceil((a.tbs + 8) / STEP));
      for (let k = k0; k <= k1; k++) {
        const ts = k * STEP;
        const D = Ds[k];
        const sa = vehicleS(a, ts, D);
        const sc = vehicleS(c, ts, D);
        if (sa - D > AHEAD || sc - D > AHEAD || sa + a.L - D < -BEHIND) continue;
        if (sa > sc + c.L + 1 || sc > sa + a.L + 1) continue;
        if (Math.abs(laneAt(a, songT[k]) - laneAt(c, songT[k])) > 0.85) continue;
        const sa_ = !!SPECIAL[a.type] || !!a.ride;
        const sc_ = !!SPECIAL[c.type] || !!c.ride;
        gone.add(sa_ && !sc_ ? c : !sa_ && sc_ ? a : c);
        break;
      }
    }
  }
  return V.filter((v) => !gone.has(v));
}

export class Traffic {
  constructor(scene, map, mats, avoid, clear) {
    this.map = map;
    this.vehicles = buildVehicles(map, avoid, clear);
    this._flow0 = this.vehicles.findIndex((v) => v.flow);
    this.state = new Uint8Array(this.vehicles.length); // 0 ahead, 1 passed, 2 hit
    this.tEvent = new Float32Array(this.vehicles.length);
    this._lastT = -1;

    const body = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const cabin = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const tail = new THREE.BoxGeometry(1, 1, 1);
    const strip = new THREE.BoxGeometry(1, 1, 1);

    const bodyMat = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x2e2a4a, roughness: 0.45, metalness: 0.3 }));
    const mk = (g, m) => {
      const mesh = new THREE.InstancedMesh(g, m, MAX);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      return mesh;
    };
    this.bodies = mk(body, bodyMat);
    this.cabins = mk(cabin, mats.glass);
    this.tails = mk(tail, glowMat(0xffffff, 1));
    this.strips = mk(strip, glowMat(0xffffff, 1));
    this.shadows = mk(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), makeShadowMaterial(0.85));
    this.shadows.renderOrder = -1;
    for (const m of [this.tails, this.strips]) m.setColorAt(0, new THREE.Color());
    this.scene = scene;
    this.models = null; // per-type instanced Blender models, once loaded (boxes until then)
    this._loadModels();
    this.special = buildSpecialModels(scene, 8);
    this.ground = 0; // height of whatever we're on (road 0, a ramp, a deck, a roof)
    this.kick = 0; // launch speed if we leave it over its top edge

    this._m = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    // light colours: live theme channels (theme.js), only ever copied from
    this._pink = ch.accent;
    this._red = new THREE.Color(0xff2030);
    this._tail = new THREE.Color(0xff3355);
    this._cyan = ch.second;
    this._violet = ch.third;
    this._amber = new THREE.Color(0xffa21f);
    this._e = new THREE.Euler();
    this._q2 = new THREE.Quaternion();
    this._m2 = new THREE.Matrix4();
    this._np = 0;
    this._up = new THREE.Vector3(0, 1, 0);
  }

  // public/models/traffic.glb: <Prefix>_Body/_Dark/_Tail/_Strip per vehicle type (see build_traffic.py)
  _loadModels() {
    const PREFIX = { car: 'Sedan', van: 'Van', truck: 'Truck' };
    new GLTFLoader().load(
      `${import.meta.env.BASE_URL}models/traffic.glb`,
      (gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const geo = (name) => {
          const o = gltf.scene.getObjectByName(name);
          const mesh = o?.isMesh ? o : o?.children.find((c) => c.isMesh);
          return mesh ? crease(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld), CREASE) : null; // one tone per panel
        };
        const paint = bendMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.25, vertexColors: true }));
        // white: the dark pieces carry their colours (glass, rubber, chrome, plates) in the vertex colours
        const dark = bendMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.4, vertexColors: true }));
        const tail = glowMat(0xffffff, 1);
        const strip = glowMat(0xffffff, 1);
        const models = {};
        for (const [type, pre] of Object.entries(PREFIX)) {
          const parts = {};
          for (const [part, m] of [['body', paint], ['dark', dark], ['tail', tail], ['strip', strip]]) {
            const g = geo(`${pre}_${part === 'body' ? 'Body' : part[0].toUpperCase() + part.slice(1)}`);
            if (!g) return console.warn('traffic model incomplete, keeping boxes', pre, part);
            if (m === tail || m === strip) g.deleteAttribute('color');
            const mesh = new THREE.InstancedMesh(g, m, MAX);
            mesh.frustumCulled = false;
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.count = 0;
            mesh.castShadow = part === 'body' || part === 'dark';
            mesh.receiveShadow = false; // no self-shadowing on cars
            if (part !== 'dark') mesh.setColorAt(0, new THREE.Color());
            this.scene.add(mesh);
            parts[part] = mesh;
          }
          models[type] = parts;
        }
        for (const m of [this.bodies, this.cabins, this.tails, this.strips]) m.visible = false;
        this.models = models;
      },
      undefined,
      (e) => console.warn('traffic models failed, keeping boxes', e),
    );
  }

  // one special vehicle: body / dark / glow instances (+ the party car's speaker cones); returns cones used
  _drawSpecial(v, i, x, zc, k, cones, fx) {
    const SP = this.special;
    const S = SP[v.type];
    const party = v.type === 'party';
    const hit = this.state[i] === 2 ? 0.3 : 1;
    // the party car dances: jumps on its hydraulics on the kick, rocks side to side beat by beat,
    // nods to the bass
    if (party) {
      const side = fx.bi % 2 ? 1 : -1;
      this._e.set(-0.06 * fx.pulse - 0.04 * (fx.bassHit ?? 0), 0, side * 0.07 * fx.pulse + 0.03 * Math.sin(fx.beat * Math.PI));
      this._q.setFromEuler(this._e);
    }
    const yb = party ? 0.28 * fx.pulse + 0.06 * fx.hat : 0;
    this._m.compose(this._p.set(x, yb, zc), this._q, this._s.set(1, 1, 1));
    S.body.setMatrixAt(k, this._m);
    S.dark.setMatrixAt(k, this._m);
    S.glow.setMatrixAt(k, this._m);
    S.accent?.setMatrixAt(k, this._m);
    S.body.setColorAt(k, BODY_SPECIAL[v.type]);
    let g;
    if (v.type === 'mound') g = 2 + 3 * fx.pulse + (fx.beat % 1 < 0.5 ? 2 : 0); // lamps blink on the beat
    else if (party) g = 2 + 6 * fx.hat + 5 * fx.pulse;
    else g = 2.4 + 4.5 * fx.pulse; // ramp edges and chevrons pump on the kick
    S.glow.setColorAt(k, this._c.setScalar(g * hit));
    S.accent?.setColorAt(k, this._c);

    // light on the road: an amber glow leading into the road-works mound (none before the trucks'
    // ramps, none under the party car)
    const np = this._np;
    if (v.type === 'mound' && np < SP.pool.instanceMatrix.count) {
      this._q2.identity();
      // behind the ramp's foot (rear is at zc + L/2, +z = towards us)
      this._m2.compose(this._p.set(x, 0.04, zc + v.L / 2 + 5), this._q2, this._s.set(v.w * 2.2, 1, 14));
      this._c.copy(v.type === 'mound' ? this._amber : this._pink).multiplyScalar((0.45 + 1.1 * fx.pulse) * hit);
      SP.pool.setMatrixAt(np, this._m2);
      SP.pool.setColorAt(np, this._c);
      this._np = np + 1;
    }

    if (party) {
      // speaker cones: pumped out and up on the kick, rings flashing on the hats (in the car's frame)
      const pump = 0.16 * fx.pulse;
      const sc0 = 1 + 0.4 * fx.pulse + 0.1 * fx.hat;
      for (let j = 0; j < PARTY_CONES.length && cones < SP.cones.instanceMatrix.count; j++) {
        const [cx, cy, cz, axis, sgn, r] = PARTY_CONES[j];
        if (axis === 'z') this._q2.identity();
        else this._q2.setFromAxisAngle(this._up, (sgn * Math.PI) / 2);
        const nx = axis === 'x' ? sgn * pump : 0;
        const nz = axis === 'z' ? sgn * pump : 0;
        this._m2.compose(this._p.set(cx + nx, cy, cz + nz), this._q2, this._s.set(r * sc0, r * sc0, r));
        this._m2.premultiply(this._m); // car frame -> world
        SP.cones.setMatrixAt(cones, this._m2);
        SP.rings.setMatrixAt(cones, this._m2);
        const flash = (j + fx.bi) % 3 === 0 ? 1.6 : 1; // a chase running round the speakers
        SP.rings.setColorAt(cones, this._c.copy(j % 2 ? this._pink : this._cyan).multiplyScalar((1.5 + 6 * fx.hat + 5 * fx.pulse) * flash * hit));
        cones++;
      }
    }
    this._q.identity();
    return cones;
  }

  _laneAt(v, t) {
    let lane = v.lane0;
    const half = this.map.spb * 0.5;
    for (const m of v.moves) {
      if (t <= m.t) break;
      lane = m.from + (m.to - m.from) * THREE.MathUtils.smoothstep(t, m.t, m.t + half);
    }
    return lane;
  }

  _first(t) {
    // first vehicle whose meeting time is >= t - window
    const V = this.vehicles;
    let lo = 0;
    let hi = V.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (V[mid].tbs < t) lo = mid + 1; // edit time (same order as song time)
      else hi = mid;
    }
    return lo;
  }

  _resync(t, D) {
    // after a seek: everything already behind us counts as passed, the rest is fresh
    this.vehicles.forEach((v, i) => {
      const sr = vehicleS(v, this.map.st(t), D);
      this.state[i] = sr + v.L < D - CAR_HALF_L && !v.endCar ? 1 : 0;
      this.tEvent[i] = -1e9;
    });
  }

  // returns number of new hits this frame; also sets this.ground / this.kick for the player's height
  update(t, D, playerX, fx, playerY = 0) {
    const ts = this.map.st(t);
    if (Math.abs(ts - this._lastT) > 0.4) this._resync(t, D);
    this._lastT = ts;

    const V = this.vehicles;
    let n = 0;
    let nb = 0; // generic boxes (plain vehicles only)
    // tail lights of the plain vehicles this frame, flat: x, y, z, half width, r, g, b (road reflections)
    const tails = (this.tailLights ||= []);
    tails.length = 0;
    let hits = 0;
    const M = this.models;
    const SP = this.special;
    const cnt = { car: 0, van: 0, truck: 0, carrier: 0, tow: 0, mound: 0, party: 0 };
    let cones = 0;
    this._np = 0;
    let ground = 0;
    let kick = 0;
    // (the end's traffic comes back past us long after we met it)
    const i0 = Math.min(this._first(ts - 6), this._flow0 !== -1 && ts > V[this._flow0].tbs ? this._flow0 : Infinity);
    for (let i = i0; i < V.length && n < MAX; i++) {
      const v = V[i];
      if (v.tbs > ts + 25) break;
      const sr = vehicleS(v, ts, D); // rear of the vehicle, road distance (edit time: no jump at a cut)
      const ahead = sr - D;
      if (ahead > AHEAD || ahead + v.L < -BEHIND) continue;

      // lateral position: lane changes ease over half a beat starting on their beat
      const x = laneX(this._laneAt(v, t));

      // --- interaction ---
      const zRear = D - sr; // world z of its rear
      const zFront = zRear - v.L;
      // our rear / centre / front in its own frame (metres from its rear)
      const uC = D - sr;
      const uF = uC + CAR_HALF_L;
      const uB = uC - CAR_HALF_L;
      const reachX = CAR_HALF_W + v.w / 2 - 0.3;
      const dx = Math.abs(playerX - x);
      if (uF >= 0 && uB <= v.L) {
        // ride on top: ramps from below, any top surface from above (a little beyond the crash
        // width, so sliding off the side is a fall, not a crash)
        // ride: the height it puts us at this frame (playerY is still last frame's: going up a ramp
        // fast it lagged behind the ramp, and the deck at its top counted as a crash)
        let ride = playerY;
        if (dx < reachX + 0.05 && uC >= 0 && uC <= v.L) {
          const sf = surfaceAt(v, uC);
          if (playerY >= sf.h - (sf.ramp ? sf.tol : 0.3)) {
            ride = Math.max(ride, sf.h);
            if (sf.h >= ground) {
              ground = sf.h;
              kick = sf.kick;
            }
          }
        }
        // crash: any part of us below its surface by more than its tolerance
        if (this.state[i] === 0 && dx < reachX) {
          for (const u of [uB, uC, uF]) {
            const sf = surfaceAt(v, Math.min(v.L, Math.max(0, u)));
            if (sf.ramp && u !== uC) continue; // a ramp only counts under our centre: we drive up it
            // our centre past its front while we drop off it (everything is slower than us, so it's
            // falling behind): leaving a roof, not a crash
            if (uC > v.L) break;
            if (ride < sf.h - sf.tol) {
              this.state[i] = 2;
              this.tEvent[i] = t;
              hits++;
              break;
            }
          }
        }
      }
      if (this.state[i] === 0 && zFront > CAR_HALF_L && !v.endCar) {
        this.state[i] = 1;
        this.tEvent[i] = t;
      }

      // --- draw ---
      const zc = (zRear + zFront) / 2;
      this._q.identity();
      if (SP[v.type]) {
        cones = this._drawSpecial(v, i, x, zc, cnt[v.type]++, cones, fx);
        if (v.type !== 'mound') {
          this._m.compose(this._p.set(x, 0.02, zc), this._q, this._s.set(v.w * 1.3, 1, v.L * 1.05));
          this.shadows.setMatrixAt(n, this._m);
          n++;
        }
        continue;
      }
      const T = M && M[v.type || 'car'];
      let k = 0;
      if (T) {
        k = cnt[v.type || 'car']++;
        this._m.compose(this._p.set(x, 0, zc), this._q, this._s.set(1, 1, 1));
        for (const part of Object.values(T)) part.setMatrixAt(k, this._m);
        T.body.setColorAt(k, BODY_COLORS[i % BODY_COLORS.length]);
      }
      this._m.compose(this._p.set(x, 0.32, zc), this._q, this._s.set(v.w, v.h - 0.32, v.L));
      this.bodies.setMatrixAt(nb, this._m);
      const cabL = v.L > 9 ? 2.4 : v.L * 0.5;
      const cabZ = v.L > 9 ? zFront + 1.2 : zc + 0.2;
      this._m.compose(this._p.set(x, v.h - 0.05, cabZ), this._q, this._s.set(v.w * 0.82, v.L > 9 ? 0.01 : 0.5, cabL));
      this.cabins.setMatrixAt(nb, this._m);
      this._m.compose(this._p.set(x, 0.85, zRear + 0.03), this._q, this._s.set(v.w * 0.9, 0.16, 0.06));
      this.tails.setMatrixAt(nb, this._m);
      this._m.compose(this._p.set(x, 0.16, zc), this._q, this._s.set(v.w + 0.06, 0.1, v.L));
      this.strips.setMatrixAt(nb, this._m);
      this._m.compose(this._p.set(x, 0.02, zc), this._q, this._s.set(v.w * 1.4, 1, v.L * 1.15));
      this.shadows.setMatrixAt(n, this._m);

      // tail-lights: fire on this vehicle's own note(s); rows blink hazards on the off-beat hats
      let lastNote = -1e9;
      for (const tn of v.notes) if (tn <= t) lastNote = tn;
      let tl = 0.9 + 5 * Math.exp(-(t - lastNote) * 7);
      if (v.kind === 'hazard') tl += fx.hat * 6;
      this.tails.setColorAt(nb, this._c.copy(this._tail).multiplyScalar(tl));
      tails.push(x, 0.85, zRear + 0.03, v.w * 0.45, this._c.r, this._c.g, this._c.b);
      if (T) T.tail.setColorAt(k, this._c);

      // side strip: dim before, pink after overtaking (bright flash fading to a glow), red if hit
      const st = this.state[i];
      if (st === 1) this._c.copy(this._pink).multiplyScalar(1.4 + 4 * Math.exp(-(t - this.tEvent[i]) * 2.5));
      else if (st === 2) this._c.copy(this._red).multiplyScalar(2.5);
      else this._c.copy(this._pink).multiplyScalar(0.18);
      this.strips.setColorAt(nb, this._c);
      if (T) T.strip.setColorAt(k, this._c);
      n++;
      nb++;
    }
    for (const m of [this.bodies, this.cabins, this.tails, this.strips, this.shadows]) {
      m.count = m === this.shadows ? n : nb;
      sendInstances(m);
    }
    for (const type of Object.keys(SPECIAL)) {
      for (const m of Object.values(SP[type])) {
        m.count = cnt[type];
        sendInstances(m);
      }
    }
    SP.pool.count = this._np;
    sendInstances(SP.pool);
    for (const m of [SP.cones, SP.rings]) {
      m.count = cones;
      sendInstances(m);
    }
    this.ground = ground;
    this.kick = kick;
    if (M) {
      for (const [type, T] of Object.entries(M)) {
        if (SPECIAL[type]) continue;
        for (const m of Object.values(T)) {
          m.count = cnt[type];
          sendInstances(m);
        }
      }
    }
    return hits;
  }
}
