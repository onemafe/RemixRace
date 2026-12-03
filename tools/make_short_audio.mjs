// Builds the short edit of the track: cuts whole bars out of the track and joins the two sides
// with a crossfade centred on the bar line, so the beat grid of the kept parts stays exactly in place.
//   node tools/make_short_audio.mjs        (FFMPEG=path/to/ffmpeg if it isn't on the PATH)
// Cuts (in bars of the full track) come from src/data/cuts.json -> "short". Output: public/audio/short/.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('src/data/trackmap.json', root), 'utf8')).meta;
const cuts = JSON.parse(readFileSync(new URL('src/data/cuts.json', root), 'utf8')).short;

const spb = 60 / meta.bpm;
const barT = (bar) => meta.offset + bar * 4 * spb;
const FADE = spb; // one beat, half on each side of the bar line
const FADE_IN = 16 * spb; // 4 bars: our own fade-in when the edit cuts the quiet start of the intro

// The game downloads one file, the whole track (most of the loading time on a phone). It used to be two
// sample-aligned layers, the mix without the bass and the bass stem, so a caught record could lift the
// bass alone; a low shelf on the one track does that now (src/core/Conductor.js), 2026-12-03: 4.9 -> 3.3 MB.
// The edit is AAC in .m4a (smaller than mp3 for the same sound; every browser decodes it). The source is
// public/audio/track.mp3, the only copy of the track here (no lossless master), so this is lossy from lossy.
const FILES = [{ name: 'track', bitrate: '112k', channels: 2 }];
const FFMPEG = process.env.FFMPEG || 'ffmpeg';

// kept segments [from, to] in seconds, each padded by half a fade into the cut. A cut at bar 0 trims
// the start instead: the file then begins one beat-0 offset before the first kept bar (so the game's
// clock lines up) and fades in over FADE_IN.
const segs = [];
let from = 0;
let fadeIn = 0;
for (const [b0, b1] of cuts) {
  if (b0 === 0) {
    from = barT(b1) - meta.offset;
    fadeIn = FADE_IN;
    continue;
  }
  segs.push([from, barT(b0) + FADE / 2]);
  from = barT(b1) - FADE / 2;
}
segs.push([from, null]);

const f = (x) => x.toFixed(6);
let graph = `[0:a]asplit=${segs.length}${segs.map((_, i) => `[s${i}]`).join('')};`;
segs.forEach(([a, b], i) => {
  graph += `[s${i}]atrim=start=${f(a)}${b !== null ? `:end=${f(b)}` : ''},asetpts=PTS-STARTPTS[k${i}];`;
});
let prev = 'k0';
for (let i = 1; i < segs.length; i++) {
  const out = i === segs.length - 1 ? 'out' : `x${i}`;
  graph += `[${prev}][k${i}]acrossfade=d=${f(FADE)}:c1=tri:c2=tri[${out}];`;
  prev = out;
}
if (fadeIn) graph = graph.replace(/\[out\];$/, `[pre];[pre]afade=t=in:st=0:d=${f(fadeIn)}:curve=cub[out];`);
graph = graph.replace(/;$/, '');

const outDir = new URL('public/audio/short/', root);
mkdirSync(outDir, { recursive: true });
for (const { name, bitrate, channels } of FILES) {
  const src = new URL(`public/audio/${name}.mp3`, root).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const dst = new URL(`${name}.m4a`, outDir).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  execFileSync(FFMPEG, ['-y', '-v', 'error', '-i', src, '-filter_complex', graph, '-map', '[out]',
    '-ac', String(channels), '-c:a', 'aac', '-b:a', bitrate, '-movflags', '+faststart', dst], { stdio: 'inherit' });
  console.log('wrote', dst);
}
const removed = cuts.reduce((s, [a, b]) => s + (b - a) * 4 * spb, 0);
console.log(`cut ${cuts.map(([a, b]) => `${a}-${b}`).join(', ')} bars -> ${(meta.duration - removed).toFixed(2)} s`);
