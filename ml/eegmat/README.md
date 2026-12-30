# Medaur EEG and ECG experiment

This offline experiment predicts whether a ten-second window came from the pre-task recording (0) or the mental arithmetic recording (1). Both models use the same simultaneous EEG and ECG. The production Isolation Forest and demo labels are unchanged.

## Results on unseen participants

| Model | Balanced accuracy | ROC AUC | Correct background / 216 | Correct task / 216 |
| --- | ---: | ---: | ---: | ---: |
| Spectral 1D CNN, 761 parameters | 62.50% | 0.668 | 139 | 131 |
| Logistic regression | 67.82% | 0.712 | 150 | 143 |

These are pooled window predictions from six subject-disjoint folds. Every fold trained on 30 participants and evaluated on six. All 36 people appeared in the test set once. The decision threshold was 0.5. The CNN ranged from 48.6% to 70.8% across folds. See metrics.json for per-person scores and confusion matrices. The windows from one participant are correlated. Generalization beyond this small study remains uncertain.

The simpler model performed better here. Before using either model with BITalino, collect separate evaluation recordings with equivalent placement and tasks, check signal quality, match units and sampling rates, and counterbalance task order. The study recorded background first, so time and task may be confounded. These outputs cannot establish stress, overthinking or health risk.

## Use the trained weights

Extract eeg_ecg.npz from the Medaur training pack outside the repository. From this directory with Python 3.12, NumPy and SciPy installed, run

```sh
python check_export.py
python model.py /path/to/eeg_ecg.npz --index 0 --model cnn
python model.py /path/to/eeg_ecg.npz --index 0 --model linear
```

The distributed weights.npz contains both final models fitted on all 432 windows after cross-validation. Predictions on those original windows are in-sample. Use the held-out metrics above to assess performance. Scores are uncalibrated. Input X must have shape (windows, 5000, 3) at 500 Hz in channel order Fp1 and Fp2 in microvolts, then ECG in millivolts. The code computes Fp1 minus Fp2. A raw BITalino TXT file cannot be supplied directly.

## Reproduce

The training pack includes prepare.py and PhysioNet checksums. Use that script with the original 72 EDFs to recreate the dataset. It takes the first 60 seconds per condition per person in six non-overlapping windows. Fold assignment uses participant number modulo six. No personal recordings are included in this repository change.

In a separate Python 3.12 environment, run

```sh
python -m pip install torch==2.6.0 --index-url https://download.pytorch.org/whl/cpu
python -m pip install -r requirements.txt
OPENBLAS_NUM_THREADS=1 python train.py /path/to/eeg_ecg.npz --out /tmp/medaur-results
```

Welch spectra use a two-second Hann window with 50% overlap. Each signal is converted to log relative power in 60 bins from 0.5 to 30 Hz. The scaler is fitted inside each training fold. The CNN applies two convolutional blocks along frequency, dropout and a linear output. Training uses 30 fixed epochs with AdamW. The baseline uses L2 logistic regression with C=0.1. The training script checks both exported predictors against their original libraries on every window.

## Data credit

[PhysioNet EEG During Mental Arithmetic Tasks v1.0.0](https://doi.org/10.13026/C2JQ1P), [Open Data Commons Attribution License v1.0](https://opendatacommons.org/licenses/by/1-0/). Cite Zyma et al., [Electroencephalograms during Mental Arithmetic Task Performance](https://doi.org/10.3390/data4010014), Data, 2019, and Pollard et al., [PhysioNet as a global platform for biomedical research](https://doi.org/10.1038/s44360-026-00096-z), Nature Health, 2026.
