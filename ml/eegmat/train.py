"""Fixed training recipe, participant-held-out evaluation and full-data refit."""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
import torch
from torch import nn
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, confusion_matrix, roc_auc_score
from model import CHANNELS, spectra, predict

SEED = 42
EPOCHS = 30


def fit(features, labels):
    torch.manual_seed(SEED)
    mean = features.mean(axis=0)
    scale = np.maximum(features.std(axis=0), 1e-5)
    x = torch.from_numpy((features - mean) / scale)
    y = torch.tensor(labels, dtype=torch.float32)
    net = nn.Sequential(
        nn.Conv1d(2, 8, 5, padding=2), nn.ReLU(), nn.AvgPool1d(2),
        nn.Conv1d(8, 12, 5, padding=2), nn.ReLU(), nn.AvgPool1d(2),
        nn.Flatten(), nn.Dropout(0.35), nn.Linear(12 * 15, 1),
    )
    optimizer = torch.optim.AdamW(net.parameters(), lr=0.002)
    for _ in range(EPOCHS):
        for batch in torch.randperm(len(x)).split(32):
            optimizer.zero_grad()
            loss = nn.functional.binary_cross_entropy_with_logits(net(x[batch])[:, 0], y[batch])
            loss.backward()
            optimizer.step()
    return net.eval(), mean, scale


def metrics(y, scores, groups, fold):
    pred = (scores >= .5).astype(int)
    def accuracy(mask):
        return round(float(balanced_accuracy_score(y[mask], pred[mask])), 5)
    return {
        "balanced_accuracy": accuracy(np.ones(len(y), dtype=bool)),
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
    cnn, baseline = np.zeros(len(x)), np.zeros(len(x))
    for i in range(6):
        test = fold == i
        train_mask = ~test
        net, mean, scale = fit(features[train_mask], y[train_mask])
        z = (features - mean) / scale
        with torch.no_grad():
            cnn[test] = net(torch.from_numpy(z[test])).sigmoid().numpy().ravel()
        flat = z.reshape(len(z), -1)
        lr = LogisticRegression(C=.1, max_iter=1000).fit(flat[train_mask], y[train_mask])
        baseline[test] = lr.predict_proba(flat[test])[:, 1]
    results = {
        "dataset_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "seed": SEED, "epochs": EPOCHS, "participants": len(set(groups)), "windows": len(y),
        "cnn": metrics(y, cnn, groups, fold),
        "logistic_regression": metrics(y, baseline, groups, fold),
    }
    net, mean, scale = fit(features, y)
    out.mkdir(parents=True, exist_ok=True)
    params = {k: v.numpy() for k, v in net.state_dict().items()}
    results["parameters"] = sum(v.size for v in params.values())
    weights = out / "weights.npz"
    flat = ((features - mean) / scale).reshape(len(y), -1)
    lr = LogisticRegression(C=.1, max_iter=1000).fit(flat, y)
    np.savez_compressed(weights, mean=mean, scale=scale, linear_coef=lr.coef_,
                        linear_intercept=lr.intercept_, **params)
    np.testing.assert_allclose(predict(x, weights, model="linear"),
                               lr.predict_proba(flat)[:, 1], atol=2e-6)
    with torch.no_grad():
        expected = net(torch.from_numpy((features - mean) / scale)).sigmoid().numpy().ravel()
    np.testing.assert_allclose(predict(x, weights), expected, atol=2e-6)
    (out / "metrics.json").write_text(json.dumps(results, indent=2) + "\n")
    print("CNN", results["cnn"]["balanced_accuracy"], "LR", results["logistic_regression"]["balanced_accuracy"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    parser.add_argument("--out", type=Path, default=Path(__file__).parent)
    args = parser.parse_args()
    train(args.data, args.out)
