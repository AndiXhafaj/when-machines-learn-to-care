"""Fixed training recipe, participant-held-out evaluation and full-data refit."""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
import torch
from torch import nn
from scipy.optimize import minimize_scalar
from scipy.special import expit
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, confusion_matrix, roc_auc_score
from model import CHANNELS, spectra, predict

SEED = 42
EPOCHS = 12


def fit(features, labels, *, original=False):
    torch.manual_seed(SEED)
    mean = features.mean(axis=0)
    scale = np.maximum(features.std(axis=0), 1e-5)
    x = torch.from_numpy((features - mean) / scale)
    y = torch.tensor(labels, dtype=torch.float32)
    net = nn.Sequential(
        nn.Conv1d(2, 8, 5, padding=2), nn.ReLU(), nn.AvgPool1d(2),
        nn.Conv1d(8, 12, 5, padding=2), nn.ReLU(), nn.AvgPool1d(2),
        nn.Flatten(), nn.Dropout(.35 if original else .5), nn.Linear(12 * 15, 1),
    )
    optimizer = torch.optim.AdamW(net.parameters(), lr=0.002)
    for _ in range(30 if original else EPOCHS):
        for batch in torch.randperm(len(x)).split(32):
            optimizer.zero_grad()
            loss = nn.functional.binary_cross_entropy_with_logits(net(x[batch])[:, 0], y[batch])
            loss.backward()
            optimizer.step()
    lr = LogisticRegression(C=.1 if original else .005, max_iter=1000)
    lr.fit(x.numpy().reshape(len(x), -1), labels)
    return net.eval(), lr, mean, scale


def logits(models, features):
    net, lr, mean, scale = models
    z = (features - mean) / scale
    with torch.no_grad():
        cnn = net(torch.from_numpy(z)).numpy().ravel()
    return np.column_stack((cnn, lr.decision_function(z.reshape(len(z), -1))))


def temperatures(raw, y):
    """One positive temperature per classifier, fitted only on out-of-fold logits."""
    def solve(column):
        signed = (1. - 2. * y) * column
        def loss(log_t):
            return np.logaddexp(0., signed / np.exp(log_t)).mean()
        result = minimize_scalar(loss, bounds=(np.log(.25), np.log(10.)), method="bounded")
        if not result.success:
            raise ValueError("Temperature fitting failed")
        return np.exp(result.x)
    return np.array([solve(column) for column in raw.T])


def crossfit(features, y, folds):
    # Cache by exact training folds. Each inner training subset is reused twice.
    cache = {}
    def excluded(*ids):
        key = tuple(sorted(ids))
        if key not in cache:
            mask = ~np.isin(folds, key)
            cache[key] = logits(fit(features[mask], y[mask]), features)
        return cache[key]

    raw = np.empty((len(y), 2))
    prior = np.empty_like(raw)
    adjusted = np.empty_like(raw)
    training = []
    previous_training = []
    fold_temperatures = []
    for outer in np.unique(folds):
        test = folds == outer
        old = logits(fit(features[~test], y[~test], original=True), features)
        current = excluded(outer)
        prior[test] = old[test]
        raw[test] = current[test]
        for values, store in ((old, previous_training), (current, training)):
            store.append(((values[~test] >= 0) == y[~test, None]).mean(axis=0))
        inner = np.empty_like(raw)
        for held in np.unique(folds[~test]):
            mask = folds == held
            inner[mask] = excluded(outer, held)[mask]
        t = temperatures(inner[~test], y[~test])
        fold_temperatures.append(t)
        adjusted[test] = current[test] / t
        print("Completed fold", int(outer), flush=True)
    return prior, raw, adjusted, np.mean(previous_training, axis=0), np.mean(training, axis=0), np.array(fold_temperatures)



def metrics(y, scores, groups, fold):
    scores = np.clip(scores, 1e-12, 1 - 1e-12)
    pred = (scores >= .5).astype(int)
    bins = np.minimum((scores * 10).astype(int), 9)
    ece = sum(abs((scores[bins == k] - y[bins == k]).sum()) for k in range(10)) / len(y)
    def accuracy(mask):
        return round(float(balanced_accuracy_score(y[mask], pred[mask])), 5)
    return {
        "balanced_accuracy": accuracy(np.ones(len(y), dtype=bool)),
        "brier": round(float(np.mean((scores - y)**2)), 6),
        "log_loss": round(float(-np.mean(np.where(y, np.log(scores), np.log1p(-scores)))), 6),
        "ece_10_bins": round(float(ece), 6),
        "roc_auc": round(float(roc_auc_score(y, scores)), 5),
        "confusion_true_rows_predicted_columns": confusion_matrix(y, pred).tolist(),
        "by_fold": [accuracy(fold == f) for f in range(6)],
        "by_subject": {str(i): accuracy(groups == i) for i in np.unique(groups)},
    }


def train(path, out):
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    with np.load(path, allow_pickle=False) as d:
        if d["fs"] != 500 or d["channels"].tolist() != CHANNELS:
            raise ValueError("Expected 500 Hz EEGMAT training pack")
        x, y, groups, fold = (d[k] for k in ("X", "y", "subject", "fold"))
    if (x.shape != (432, 5000, 3) or any(a.shape != (432,) for a in (groups, y, fold))
            or set(fold) != set(range(6)) or len(set(groups)) != 36):
        raise ValueError("Unexpected EEGMAT data or fold count")
    for person in set(groups):
        mask = groups == person
        if len(set(fold[mask])) != 1 or not np.array_equal(np.sort(y[mask]), [0]*6 + [1]*6):
            raise ValueError("Participant split or label imbalance")
    features = spectra(x)
    old, raw, adjusted, old_train, new_train, fold_t = crossfit(features, y, fold)
    # Only the final export uses all subjects for calibration, via cross-fitted predictions.
    final_t = temperatures(raw, y)
    results = {
        "dataset_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "seed": SEED, "epochs": EPOCHS, "participants": len(set(groups)), "windows": len(y),
    }
    for j, name in enumerate(("cnn", "logistic_regression")):
        report = metrics(y, expit(adjusted[:, j]), groups, fold)
        report["previous"] = metrics(y, expit(old[:, j]), groups, fold)
        report["before_calibration"] = metrics(y, expit(raw[:, j]), groups, fold)
        report["mean_train_accuracy"] = round(float(new_train[j]), 5)
        report["previous"]["mean_train_accuracy"] = round(float(old_train[j]), 5)
        report["fold_temperatures"] = fold_t[:, j].tolist()
        report["export_temperature"] = float(final_t[j])
        results[name] = report
    models = fit(features, y)
    net, lr, mean, scale = models
    out.mkdir(parents=True, exist_ok=True)
    params = {k: v.numpy() for k, v in net.state_dict().items()}
    results["parameters"] = sum(v.size for v in params.values())
    weights = out / "weights.npz"
    np.savez_compressed(weights, mean=mean, scale=scale, linear_coef=lr.coef_,
                        linear_intercept=lr.intercept_, temperatures=final_t, **params)
    expected = expit(logits(models, features) / final_t)
    for j, name in enumerate(("cnn", "linear")):
        np.testing.assert_allclose(predict(x, weights, model=name), expected[:, j], atol=2e-6)
    (out / "metrics.json").write_text(json.dumps(results, indent=2) + "\n")
    print("CNN", results["cnn"]["balanced_accuracy"], "LR", results["logistic_regression"]["balanced_accuracy"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    parser.add_argument("--out", type=Path, default=Path(__file__).parent)
    args = parser.parse_args()
    train(args.data, args.out)
