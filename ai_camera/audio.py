"""Audio cues: the referee's whistle and the roar of a goal.

The whistle is a strong, narrow, high-pitched tone (~2.5-4.5 kHz). A goal (or a
big moment) produces a sustained jump in loudness from crowd and players. Both
are strong corroborating evidence for events the camera may have missed.

This is best-effort and fully optional: it needs ``librosa`` (and ffmpeg) to
decode the video's audio. If either is missing, or the video has no audio, we
return an empty result and the system falls back to the visual/motion cues
alone — nothing breaks.
"""

from __future__ import annotations

from typing import List, Tuple

from .config import Config


def analyze_audio(video_path: str, cfg: Config) -> Tuple[List[float], List[Tuple[float, float]]]:
    """Return (whistle_times, roar_intervals). Empty if audio is unavailable."""
    if not cfg.enable_audio_cues:
        return [], []
    try:
        import numpy as np
        import librosa
    except ImportError:
        return [], []

    try:
        y, sr = librosa.load(video_path, sr=22050, mono=True)
    except Exception:
        # no audio stream, no ffmpeg, or an unreadable file — degrade silently
        return [], []
    if y is None or len(y) == 0:
        return [], []

    hop = 512
    times = librosa.frames_to_time(
        np.arange(1 + len(y) // hop), sr=sr, hop_length=hop
    )

    whistles = _detect_whistles(y, sr, hop, times, np, librosa)
    roars = _detect_roars(y, sr, hop, times, np)
    return whistles, roars


def _detect_whistles(y, sr, hop, times, np, librosa) -> List[float]:
    """A whistle = energy concentrated in the 2.5-4.5 kHz band, loud and brief."""
    S = np.abs(librosa.stft(y, n_fft=2048, hop_length=hop))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=2048)
    band = (freqs >= 2500) & (freqs <= 4500)
    if not band.any():
        return []
    band_energy = S[band].mean(axis=0)
    total_energy = S.mean(axis=0) + 1e-9
    ratio = band_energy / total_energy

    thr_ratio = np.percentile(ratio, 97)
    thr_loud = np.percentile(band_energy, 95)
    hot = (ratio >= thr_ratio) & (band_energy >= thr_loud)

    out: List[float] = []
    last = -10.0
    for i, on in enumerate(hot):
        if on and times[i] - last > 0.6:        # debounce repeated frames
            out.append(round(float(times[i]), 2))
            last = times[i]
    return out


def _detect_roars(y, sr, hop, times, np) -> List[Tuple[float, float]]:
    """A roar = sustained loudness well above the rolling baseline."""
    rms = librosa_rms(y, hop, np)
    if len(rms) == 0:
        return []
    baseline = np.median(rms)
    thr = baseline * 1.8 + 1e-6
    out: List[Tuple[float, float]] = []
    start = None
    for i, v in enumerate(rms):
        t = times[i] if i < len(times) else times[-1]
        if v >= thr and start is None:
            start = t
        elif v < thr and start is not None:
            if t - start >= 0.8:                # must be sustained, not a click
                out.append((round(start, 2), round(t, 2)))
            start = None
    return out


def librosa_rms(y, hop, np):
    import librosa
    return librosa.feature.rms(y=y, hop_length=hop)[0]
