# Medaur EEG and ECG experiment

This offline experiment predicts whether a ten-second window came from the pre-task recording (0) or the mental arithmetic recording (1). Both models use the same simultaneous EEG and ECG. The production Isolation Forest and demo labels are unchanged.

## Results on unseen participants

| Model | Mean training accuracy | Held-out balanced accuracy | Gap (points) | Brier score | Log loss | Calibration error |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Previous CNN | 83.01% | 62.50% | 20.51 | 0.2499 | 0.7351 | 13.77% |
| Regularized CNN | 71.25% | 61.81% | 9.44 | 0.2357 | 0.6662 | 7.39% |
| Regularized CNN with temperature scaling | 71.25% | 61.81% | 9.44 | 0.2377 | 0.6683 | 6.83% |
| Previous logistic regression | 87.64% | 67.82% | 19.82 | 0.2314 | 0.7299 | 11.85% |
| Regularized logistic regression | 78.19% | 67.13% | 11.06 | 0.2194 | 0.6322 | 6.88% |
| Regularized logistic regression with temperature scaling | 78.19% | 67.13% | 11.06 | 0.2223 | 0.6447 | 8.22% |

Each of six outer folds held out six people and trained on 30. The table compares mean training accuracy within those folds against pooled predictions for unseen people. Each person contributed equal numbers of both labels. Lower Brier score, log loss and expected calibration error (10 equal-width bins) are better. These estimates are noisy because only 36 people contributed data and windows within a recording are correlated.

Stronger regularization narrowed the gaps primarily by reducing training accuracy. Both models lost three correct held-out classifications out of 432 compared with the original versions. The exported temperature-scaled models improved probability metrics over the original versions. Regularization alone had slightly lower Brier score and log loss than adding temperature scaling. Treat calibration as experimental and confirm on independent recordings before selecting a production model.

## Calibration protocol

The training settings are fixed. For each outer fold, five inner splits generate predictions for the 30 training participants, each from a model fitted on the other 24. Each classifier gets its own temperature fitted by minimizing binary log loss on these inner predictions. The outer six people contribute neither labels nor fitted statistics to this process. The resulting positive temperature divides the classifier logit before the sigmoid, preserving the 0.5 decision boundary. Temperatures are bounded between 0.25 and 10. The final all-person refit uses temperatures estimated from the six outer folds’ unscaled held-out logits, exclusively for export. All reported evaluation results use the nested protocol.

The simpler model performed better here. Before using either model with BITalino, collect separate evaluation recordings with equivalent placement and tasks, check signal quality, match units and sampling rates, and counterbalance task order. The study recorded background first, so time and task may be confounded. These outputs cannot establish stress, overthinking or health risk.

## Use the trained weights

Extract eeg_ecg.npz from the Medaur training pack outside the repository. From this directory with Python 3.12, NumPy and SciPy installed, run

```sh
python check_export.py
python model.py /path/to/eeg_ecg.npz --index 0 --model cnn
python model.py /path/to/eeg_ecg.npz --index 0 --model linear
```

The distributed weights.npz contains both final models fitted on all 432 windows after cross-validation. Predictions on those original windows are in-sample. Use the held-out metrics above to assess performance. Scores estimate task probability for a balanced EEGMAT-like population. Earlier weight files lack temperatures and are rejected. Corrupted signals can still yield misleading scores. Input X must have shape (windows, 5000, 3) at 500 Hz in channel order Fp1 and Fp2 in microvolts, then ECG in millivolts. The code computes Fp1 minus Fp2. A raw BITalino TXT file cannot be supplied directly.

## Reproduce

The training pack includes prepare.py and PhysioNet checksums. Use that script with the original 72 EDFs to recreate the dataset. It takes the first 60 seconds per condition per person in six non-overlapping windows. Fold assignment uses participant number modulo six. No personal recordings are included in this repository change.

In a separate Python 3.12 environment, run

```sh
python -m pip install torch==2.6.0 --index-url https://download.pytorch.org/whl/cpu
python -m pip install -r requirements.txt
python check_training.py
OPENBLAS_NUM_THREADS=1 python train.py /path/to/eeg_ecg.npz --out /tmp/medaur-results
```

Welch spectra use a two-second Hann window with 50% overlap. Each signal is converted to log relative power in 60 bins from 0.5 to 30 Hz. The scaler is fitted inside each training fold. The CNN applies two convolutional blocks along frequency, dropout and a linear output. The CNN uses 12 epochs with AdamW and 50% dropout. Logistic regression uses stronger L2 regularization with C=0.005. The script also reruns the previous 30-epoch, 35% dropout CNN and C=0.1 baseline for comparison. The training script checks both exported predictors against their original libraries on every window.

## Data credit

[PhysioNet EEG During Mental Arithmetic Tasks v1.0.0](https://doi.org/10.13026/C2JQ1P), [Open Data Commons Attribution License v1.0](https://opendatacommons.org/licenses/by/1-0/). Cite Zyma et al., [Electroencephalograms during Mental Arithmetic Task Performance](https://doi.org/10.3390/data4010014), Data, 2019, and Pollard et al., [PhysioNet as a global platform for biomedical research](https://doi.org/10.1038/s44360-026-00096-z), Nature Health, 2026.
