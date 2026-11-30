"""Build src/data/trackmap.json from Demucs stems + lyrics.

Usage (from a venv with librosa, scipy, numpy):
    python -I tools/build_trackmap.py analysis/stems data/lyrics_draft.txt src/data/trackmap.json

Stems are produced by:  python -m demucs -n htdemucs <track.wav>
Beat grid was fitted on kick onsets: 118.000 BPM, kick enters exactly on bar 16.
"""
import json
import re
import sys

import librosa
import numpy as np
import scipy.signal as sg

STEMS, LYRICS, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
SR = 22050
HOP = 256

y = {k: librosa.load(f"{STEMS}/{k}.wav", sr=SR, mono=True)[0] for k in ("drums", "bass", "vocals", "other")}
duration = len(y["drums"]) / SR

# ---------- beat grid (fit on kicks) ----------
b, a = sg.butter(4, 150 / (SR / 2), "low")
lo = sg.filtfilt(b, a, y["drums"])
env = librosa.onset.onset_strength(y=lo, sr=SR, hop_length=128)
tt = librosa.frames_to_time(np.arange(len(env)), sr=SR, hop_length=128)
pk = librosa.util.peak_pick(env, pre_max=20, post_max=20, pre_avg=50, post_avg=50, delta=env.max() * 0.15, wait=60)
kicks_all = tt[pk]
k = kicks_all[(kicks_all > 32) & (kicks_all < 196)]
T, t0 = 60 / 118, k[0]
for _ in range(5):
    n = np.round((k - t0) / T)
    (t0, T), *_ = np.linalg.lstsq(np.vstack([np.ones_like(n), n]).T, k, rcond=None)
offset = t0 - np.floor(t0 / T) * T  # time of beat 0
bpm = 60 / T
n_beats = int((duration - offset) / T)
n_bars = n_beats // 4
beat_t = offset + np.arange(n_beats + 1) * T


def beat_of(t):
    return (np.asarray(t) - offset) / T


# ---------- per-beat stem energies (0..1, normalized to 98th pct) ----------
def per_slot(sig, slots_per_beat=1, band=None):
    if band:
        bb, aa = sg.butter(4, [band[0] / (SR / 2), band[1] / (SR / 2)], "band")
        sig = sg.filtfilt(bb, aa, sig)
    r = librosa.feature.rms(y=sig, hop_length=HOP)[0]
    rt = librosa.frames_to_time(np.arange(len(r)), sr=SR, hop_length=HOP)
    step = T / slots_per_beat
    n = n_beats * slots_per_beat
    v = np.zeros(n)
    for i in range(n):
        s = offset + i * step
        m = (rt >= s) & (rt < s + step)
        v[i] = r[m].mean() if m.any() else 0
    v = v / (np.percentile(v, 98) + 1e-9)
    return np.round(np.clip(v, 0, 1), 3).tolist()


energy = {k2: per_slot(y[k2]) for k2 in y}
hats16 = per_slot(y["drums"], 4, band=(7000, 10500))

# kick flag per beat
kick_beats = np.round(beat_of(kicks_all)).astype(int)
kick_err = np.abs(beat_of(kicks_all) - np.round(beat_of(kicks_all)))
kick = np.zeros(n_beats, dtype=int)
for kb, e in zip(kick_beats, kick_err):
    if 0 <= kb < n_beats and e < 0.1:
        kick[kb] = 1


# ---------- note events on a 16th grid ----------
def note_events(sig, fmin, fmax, min_voiced=0.5, split_on_onset=True, beat_range=None):
    f0, vf, _ = librosa.pyin(sig, fmin=fmin, fmax=fmax, sr=SR, hop_length=HOP, frame_length=2048)
    ft = librosa.frames_to_time(np.arange(len(f0)), sr=SR, hop_length=HOP)
    midi = librosa.hz_to_midi(f0)
    on = librosa.onset.onset_strength(y=sig, sr=SR, hop_length=HOP)
    on_pk = set(np.round(beat_of(ft[librosa.util.peak_pick(on, pre_max=3, post_max=3, pre_avg=8, post_avg=8,
                                                             delta=on.max() * 0.08, wait=4)]) * 4).astype(int))
    step = T / 4
    slots = []
    for i in range(n_beats * 4):
        s = offset + i * step
        m = (ft >= s) & (ft < s + step)
        if m.sum() and vf[m].mean() >= min_voiced:
            slots.append(int(round(np.nanmedian(midi[m & vf]))))
        else:
            slots.append(None)
    ev = []
    for i, p in enumerate(slots):
        if p is None:
            continue
        if beat_range and not (beat_range[0] <= i / 4 < beat_range[1]):
            continue
        prev = ev[-1] if ev else None
        contiguous = prev and abs(prev["b"] + prev["d"] - i / 4) < 1e-6 and prev["m"] == p
        if contiguous and not (split_on_onset and i in on_pk):
            prev["d"] += 0.25
        else:
            ev.append({"b": i / 4, "d": 0.25, "m": p})
    return ev


bass_notes = note_events(y["bass"], 30, 250, beat_range=(32 * 4, 96 * 4))
vocal_notes = note_events(y["vocals"], 80, 900, min_voiced=0.6, split_on_onset=False)
vocal_notes = [e for e in vocal_notes if e["d"] >= 0.5]  # drop flickers

# ---------- guitar / keys plucks from the "other" stem ----------
# onset + dominant CQT pitch at the onset; lives mostly in intro, groove, break and outro.
# Off-beat hats bleed into this stem once the drums enter, so outside the break the onsets are taken
# from the harmonic part only (HPSS) in the guitar band. In the break the guitar plays a dense 8th-note
# arpeggio that HPSS would wipe out, and hats there are weak, so the plain stem is used.
def pluck_events(sig, onset_env, delta):
    pk = librosa.onset.onset_detect(onset_envelope=onset_env, sr=SR, hop_length=HOP, delta=delta, wait=8)
    C = np.abs(librosa.cqt(sig, sr=SR, hop_length=HOP, fmin=librosa.note_to_hz("E2"), n_bins=60))
    ev = []
    for f in pk:
        t = librosa.frames_to_time(f, sr=SR, hop_length=HOP)
        m = 40 + int(np.argmax(C[:, f : f + 6].mean(1)))  # E2 = midi 40
        ev.append({"b": round(float(beat_of(t)), 3), "m": m, "v": round(float(onset_env[f] / onset_env.max()), 2)})
    return ev


harm, _ = librosa.effects.hpss(y["other"], margin=(1.0, 3.0))
mel = librosa.feature.melspectrogram(y=harm, sr=SR, hop_length=HOP, fmin=120, fmax=2200, n_mels=48)
env_clean = librosa.onset.onset_strength(S=librosa.power_to_db(mel), sr=SR, hop_length=HOP)
env_plain = librosa.onset.onset_strength(y=y["other"], sr=SR, hop_length=HOP)
BREAK = (48 * 4, 64 * 4)
clean = [e for e in pluck_events(harm, env_clean, 0.2) if not BREAK[0] <= e["b"] < BREAK[1]]
plain = [e for e in pluck_events(y["other"], env_plain, 0.15) if BREAK[0] <= e["b"] < BREAK[1]]
guitar = sorted(clean + plain, key=lambda e: e["b"])

# ---------- vocal activity ranges (beats) ----------
vr = np.array(energy["vocals"])
active = vr > 0.12
ranges, start = [], None
for i, a_ in enumerate(np.append(active, False)):
    if a_ and start is None:
        start = i
    elif not a_ and start is not None:
        if i - start >= 2:
            ranges.append([start, i])
        start = None

# ---------- lyrics ----------
lines = []
for ln in open(LYRICS, encoding="utf-8"):
    m = re.match(r"\s*(\d+):([\d.]+)-(\d+):([\d.]+)\s*\|\s*(.+)", ln)
    if m:
        s = int(m[1]) * 60 + float(m[2])
        e = int(m[3]) * 60 + float(m[4])
        lines.append({"b": round(float(beat_of(s)), 2), "e": round(float(beat_of(e)), 2), "text": m[5].strip()})

sections = [
    {"id": "intro", "bar": 0},
    {"id": "groove", "bar": 16},
    {"id": "drop1", "bar": 32},
    {"id": "break", "bar": 48},
    {"id": "drop2", "bar": 64},
    {"id": "peak", "bar": 88},
    {"id": "outro", "bar": 96},
]

out = {
    "meta": {
        "title": "Payta & FMSAO — На лобовом стекле (Ophanim & Dione Outsider House Remix)",
        "bpm": round(float(bpm), 4),
        "offset": round(float(offset), 4),
        "duration": round(duration, 3),
        "beats": n_beats,
        "bars": n_bars,
    },
    "sections": sections,
    "kick": kick.tolist(),
    "energy": energy,
    "hats16": hats16,
    "bass": bass_notes,
    "vocal": vocal_notes,
    "guitar": guitar,
    "vocalRanges": ranges,
    "lyrics": lines,
}
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print(f"bpm {bpm:.4f} offset {offset:.4f} beats {n_beats} bars {n_bars}")
print(f"guitar plucks {len(guitar)}")
print(f"kicks {kick.sum()} bass notes {len(bass_notes)} vocal notes {len(vocal_notes)} vocal ranges {len(ranges)} lyrics {len(lines)}")
