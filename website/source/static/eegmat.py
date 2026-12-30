"""EEGMAT research model. Inputs are physical signals, never raw board counts."""

from pathlib import Path
import numpy as np
from scipy.signal import welch
from scipy.special import expit

CHANNELS = ["Fp1_uV", "Fp2_uV", "ECG_mV"]
WEIGHTS = Path(__file__).with_name("weights.npz")


def spectra(x):
    x = np.asarray(x, dtype=np.float64)
    if x.ndim != 3 or x.shape[1:] != (5000, 3) or not len(x):
        raise ValueError("Expected [windows, 5000 samples, 3 channels] at 500 Hz")
    signals = np.stack((x[:, :, 0] - x[:, :, 1], x[:, :, 2]), axis=1)
    if not np.isfinite(signals).all() or (np.ptp(signals, axis=-1) == 0).any():
        raise ValueError("Both differential EEG and ECG must be finite and non-flat")
    return differential_spectra(signals)


def differential_spectra(signals):
    _, power = welch(signals, fs=500, nperseg=1000, noverlap=500, axis=-1)
    power = power[..., 1:61]  # 0.5 to 30 Hz, excluding DC
    return np.log(1e-10 + power / power.sum(axis=-1, keepdims=True)).astype("float32")


def predict(x, weights=WEIGHTS, *, model="cnn"):
    """Return temperature-scaled arithmetic-task probabilities using only NumPy and SciPy."""
    return classify(spectra(x), weights, model)


def classify(features, weights, model):
    with np.load(weights, allow_pickle=False) as w:
        if "temperatures" not in w:
            raise ValueError("This export lacks calibration. Use the new weights or retrain.")
        temps = w["temperatures"]
        if temps.shape != (2,) or not np.isfinite(temps).all() or (temps <= 0).any():
            raise ValueError("Invalid calibration temperatures")
        z = (features - w["mean"]) / w["scale"]
        if model == "linear":
            logits = z.reshape(len(z), -1) @ w["linear_coef"].T + w["linear_intercept"]
            return expit(logits[:, 0] / temps[1])
        if model != "cnn":
            raise ValueError("Choose cnn or linear")
        for layer in ("0", "3"):
            windows = np.lib.stride_tricks.sliding_window_view(
                np.pad(z, ((0, 0), (0, 0), (2, 2))), 5, axis=-1)
            z = np.einsum("bcfk,ock->bof", windows, w[layer + ".weight"])
            z = np.maximum(0, z + w[layer + ".bias"][None, :, None])
            z = z.reshape(*z.shape[:2], -1, 2).mean(axis=-1)
        logits = z.reshape(len(z), -1) @ w["8.weight"].T + w["8.bias"]
        return expit(logits[:, 0] / temps[0])


def usable(segment, fs):
    # Reject sparse spikes, stuck levels, sustained dropouts and dominant mains noise.
    centered = segment - np.median(segment)
    energy = centered @ centered
    if not np.isfinite(energy) or np.ptp(segment) < 1 or energy <= 0 or np.max(centered**2) > .10 * energy:
        return False
    if np.any(np.ptp(segment.reshape(20, fs // 2), axis=1) == 0):
        return False
    for edge in (segment.min(), segment.max()):
        if np.mean(segment == edge) >= .1:
            return False
    freq, power = welch(segment, fs=fs, nperseg=fs*2)
    mains = (abs(freq-50) <= 1) | (abs(freq-60) <= 1)
    band = (freq >= .5) & (freq <= 30)
    total = power.sum()
    return total > 0 and power[mains].sum() < .25*total and power[band].sum() > .05*total


def compare_task(report, detected, fs):
    from scipy.signal import resample_poly
    if not all(key in detected for key in ('EEG', 'ECG')):
        return {"reason":"Record EEG and ECG together in one file for this comparison. EDA is optional."}
    if fs not in (100, 500, 1000):
        return {"reason":"Use 100, 500 or 1,000 Hz for the EEG and ECG comparison."}
    if not report['_continuous']:
        return {"reason":"Sample gaps detected. Try an uninterrupted recording."}
    n = len(detected['EEG'].raw) // (10*fs)
    if not n:
        return {"reason":"Record at least 10 continuous seconds of EEG and ECG."}
    if not all(report["quality_assessment"]["channels"][k]["usable"] for k in ('EEG','ECG')):
        return {"reason":"EEG or ECG failed the signal checks. Check electrode contact and record again."}
    rows = report['_windows']
    samples = []
    for i in range(n):
        if any('heart' not in row or 'alpha' not in row for row in rows[2*i:2*i+2]):
            continue
        pair = np.stack([detected[k].raw[i*10*fs:(i+1)*10*fs] for k in ('EEG','ECG')]).astype(float)
        if not all(usable(x,fs) for x in pair):
            continue
        # The board measures one differential EEG trace. Relative power removes
        # constant channel gain. Remove DC before polyphase rate conversion.
        pair -= pair.mean(axis=1,keepdims=True)
        samples.append(resample_poly(pair,500,fs,axis=1))
    if not samples:
        return {"reason":"No clean 10-second pairs. Check for poor contact, movement or electrical noise."}
    features = differential_spectra(np.stack(samples))
    if not np.isfinite(features).all():
        return {"reason":"Too little usable spectral power for a comparison."}
    # Exact two-group Shapley decomposition of the mean score. Replace
    # missing log-spectra by the training means, i.e. zero after scaling.
    result = dict(used=len(samples), total=n, attribution={})
    with np.load(WEIGHTS, allow_pickle=False) as weights:
        reference = weights['mean'].reshape(1,2,60)
    eeg_only, ecg_only = features.copy(), features.copy()
    eeg_only[:,1] = reference[:,1]
    ecg_only[:,0] = reference[:,0]
    for key in ('cnn','linear'):
        scores = classify(features, WEIGHTS, key)
        if not np.isfinite(scores).all():
            raise ValueError("Invalid model output")
        final = float(scores.mean())
        result[key] = round(final, 5)
        base, eeg, ecg = [float(classify(x, WEIGHTS, key).mean())
                          for x in (reference, eeg_only, ecg_only)]
        result["attribution"][key] = {
            "base": round(base, 6),
            "EEG": round(((eeg-base)+(final-ecg))/2, 6),
            "ECG": round(((ecg-base)+(final-eeg))/2, 6),
        }
    return result
