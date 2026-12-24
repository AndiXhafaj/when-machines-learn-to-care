"""Exploratory single-channel EEG comparisons within one OpenSignals batch."""
from collections import defaultdict
from hashlib import sha256

import numpy as np
from scipy.signal import butter, resample_poly, sosfiltfilt, welch
from sklearn.ensemble import IsolationForest

BANDS = {"delta": (0.5, 4), "theta": (4, 8), "alpha": (8, 13),
         "beta": (13, 30), "gamma": (30, 45)}
WINDOW_SECONDS = 5
MIN_REFERENCES = 3


def extract(raw, fs):
    """Return relative band powers per usable window. No ADC calibration assumed."""
    size = WINDOW_SECONDS * fs
    count = len(raw) // size
    if fs < 100 or count < 2:
        raise ValueError("EEG requires at least 100 Hz and 10 seconds of data.")
    if not np.isfinite(raw).all():
        raise ValueError("EEG contains missing or non-finite samples.")
    windows = raw[:count * size].reshape(count, size)
    # Reject flat, heavily clipped or impulsive windows before filtering.
    centered = windows - np.median(windows, axis=1, keepdims=True)
    mad = np.median(np.abs(centered), axis=1)
    usable = (mad > 0) & (np.max(np.abs(centered), axis=1) < 15 * mad)
    for edge in (windows.min(axis=1), windows.max(axis=1)):
        usable &= (windows == edge[:, None]).mean(axis=1) < 0.1
    if usable.sum() < max(2, count / 2):
        raise ValueError("Too few usable EEG windows. Check contact, clipping and movement.")
    sos = butter(4, [0.5, 45], fs=fs, btype="bandpass", output="sos")
    filtered = sosfiltfilt(sos, centered[usable], axis=1)
    freq, psd = welch(filtered, fs=fs, nperseg=4 * fs, axis=1)
    power = np.column_stack([psd[:, (freq >= lo) & (freq < hi)].sum(axis=1)
                             for lo, hi in BANDS.values()])
    total = power.sum(axis=1, keepdims=True)
    if not np.isfinite(total).all() or (total <= 0).any():
        raise ValueError("EEG spectral power is unavailable.")
    features = power / total
    # Display one continuous, quality-checked window. Keep the model at native rate.
    preview = resample_poly(filtered[0], min(fs, 200), fs)
    return features, {
        "window_indices": np.flatnonzero(usable).tolist(),
        "waveform": preview.round(4).tolist(),
        "waveform_start_seconds": int(np.flatnonzero(usable)[0]) * WINDOW_SECONDS,
        "usable_windows": len(features), "total_windows": count,
        "relative_power_percent": dict(zip(BANDS, (100 * features.mean(axis=0)).round(2).tolist())),
    }


def analyze_eeg(report, raw, fs):
    quality = {"usable": False, "quality": "low", "issues": []}
    report["quality_assessment"]["channels"]["EEG"] = quality
    try:
        features, summary = extract(raw, fs)
    except ValueError as exc:
        quality["issues"].append(str(exc))
        return
    quality.update(usable=True, quality="passed basic checks")
    if len(features) < summary["total_windows"]:
        quality["issues"].append("Excluded suspect five-second windows.")
    report["analysis"]["eeg"] = summary
    report["_eeg"] = (sha256(raw.tobytes()).digest(), features)


def compare_eeg(reports):
    # Deduplicate renamed copies, and never score a reference against itself.
    references = defaultdict(dict)
    for r in reports:
        if "_eeg" in r and r["is_baseline"]:
            key, features = r["_eeg"]
            references[r["person"], r["sampling_rate_hz"]][key] = features
    models = {}
    for r in reports:
        if "EEG" not in r["detected_channels"]:
            continue
        group = (r["person"], r["sampling_rate_hz"])
        refs = references[group]
        result = {"reference_count": len(refs), "flagged": None}
        r["eeg_result"] = result
        if "_eeg" not in r:
            result.update(state="excluded", message="EEG failed the signal checks.")
            continue
        key, features = r["_eeg"]
        if key in refs:
            result.update(state="reference", message="EEG reference recording. No independent score.")
        elif len(refs) < MIN_REFERENCES or not group[0]:
            result.update(state="insufficient", message="Include three distinct calm EEG references for this person at the same sampling rate.")
        else:
            if group not in models:
                # Give each recording equal weight, even for unequal durations.
                n = min(100, min(map(len, refs.values())))
                train = np.vstack([x[np.linspace(0, len(x)-1, n, dtype=int)] for x in refs.values()])
                models[group] = IsolationForest(n_estimators=150, random_state=42,
                                                contamination="auto").fit(train)
            scores = models[group].decision_function(features)
            for row, score in zip((w for w in r["_windows"] if "alpha" in w), scores):
                row["eeg_flag"] = bool(score < 0)
            flagged = bool(np.median(scores) < 0)
            result.update(state="different" if flagged else "similar", flagged=flagged,
                          flagged_windows=int((scores < 0).sum()),
                          median_score=round(float(np.median(scores)), 5),
                          message="EEG differs from the reference." if flagged else
                                  "No broad EEG deviation flagged.")
