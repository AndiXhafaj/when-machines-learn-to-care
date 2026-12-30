"""EEGMAT research model. Inputs are physical signals, never raw board counts."""
import argparse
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
    _, power = welch(signals, fs=500, nperseg=1000, noverlap=500, axis=-1)
    power = power[..., 1:61]  # 0.5 to 30 Hz, excluding DC
    return np.log(1e-10 + power / power.sum(axis=-1, keepdims=True)).astype("float32")


def predict(x, weights=WEIGHTS, *, model="cnn"):
    """Return temperature-scaled arithmetic-task probabilities using only NumPy and SciPy."""
    with np.load(weights, allow_pickle=False) as w:
        if "temperatures" not in w:
            raise ValueError("This export lacks calibration. Use the new weights or retrain.")
        temps = w["temperatures"]
        if temps.shape != (2,) or not np.isfinite(temps).all() or (temps <= 0).any():
            raise ValueError("Invalid calibration temperatures")
        z = (spectra(x) - w["mean"]) / w["scale"]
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    parser.add_argument("--index", type=int, default=0)
    parser.add_argument("--model", choices=("cnn", "linear"), default="cnn")
    args = parser.parse_args()
    with np.load(args.data, allow_pickle=False) as data:
        if int(data["fs"]) != 500 or data["channels"].tolist() != CHANNELS:
            parser.error("Expected 500 Hz and channels " + str(CHANNELS))
        score = predict(data["X"][[args.index]], model=args.model)[0]
    print(f"Estimated arithmetic task probability {score:.1%} (EEGMAT research only)")
