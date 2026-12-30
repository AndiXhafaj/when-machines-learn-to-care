"""Tests for the participant split and calibration, using synthetic data only."""
import unittest
from unittest.mock import patch
import numpy as np
import train


class CalibrationTest(unittest.TestCase):
    def test_overconfident_scores_are_softened(self):
        y = np.array([1, 1, 1, 0, 0, 0, 0, 1])
        raw = np.array([5.] * 4 + [-5.] * 4)
        scales = train.temperatures(np.column_stack((raw, raw / 5)), y)
        self.assertGreater(scales[0], 1.)
        self.assertLess(scales[1], 1.)
        np.testing.assert_allclose(train.expit(raw[:4] / scales[0]), .75, atol=.001)

    def test_test_labels_cannot_influence_their_own_calibration(self):
        folds = np.repeat(np.arange(6), 4)
        features = np.arange(24, dtype=float)[:, None]
        y = np.tile([0, 0, 1, 1], 6)

        def fake_fit(x, labels, **kwargs):
            return float(x[:, 0] @ labels)

        def fake_logits(model, x):
            return np.column_stack((x[:, 0], -x[:, 0])) * .05 + model / 100

        with patch.object(train, "fit", fake_fit), patch.object(train, "logits", fake_logits):
            before = train.crossfit(features, y, folds)
            y[folds == 1] = 1 - y[folds == 1]
            after = train.crossfit(features, y, folds)
        for i in (0, 1, 2):
            np.testing.assert_array_equal(before[i][folds == 1], after[i][folds == 1])
        np.testing.assert_array_equal(before[-1][1], after[-1][1])


if __name__ == "__main__":
    unittest.main()
