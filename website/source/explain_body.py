def feature_sensitivity(model, scaled, details, observed, pair):
    """One-at-a-time substitution in the fitted model's standardized space."""
    if not details:
        return None
    trials = np.repeat(scaled, len(details), axis=0)
    for i, item in enumerate(details):
        trials[i, FEATURE_ORDER.index(item["feature"])] = 0.
    scores = model.decision_function(trials)
    changes = [
        dict(label=item["label"], value=item["value"], reference=item["baseline_value"],
             score=round(float(score), 5), change=round(float(score-observed), 5))
        for item, score in zip(details, scores) if np.isfinite(score)
    ]
    return dict(cutoff=0 if pair else CALM_THRESHOLD,
                changes=sorted(changes,key=lambda c:abs(c["change"]),reverse=True)[:3])
