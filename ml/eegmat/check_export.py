"""Smoke-test both exported models without importing torch or loading private data."""
import unittest
import tempfile
from pathlib import Path
from scipy.special import logit
import numpy as np
from model import predict, WEIGHTS


class ExportTest(unittest.TestCase):
    def test_batch_and_single_match(self):
        x = np.random.default_rng(42).normal(size=(3, 5000, 3))
        for model in ("cnn", "linear"):
            scores = predict(x, model=model)
            self.assertEqual(scores.shape, (3,))
            self.assertTrue(((scores >= 0) & (scores <= 1)).all())
            np.testing.assert_allclose(scores[1], predict(x[1:2], model=model)[0], atol=2e-6)

    def test_temperature_application_and_invalid_exports(self):
        x = np.random.default_rng(8).normal(size=(4, 5000, 3))
        with np.load(WEIGHTS, allow_pickle=False) as w:
            params = dict(w)
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "uncalibrated.npz"
            temps = params.pop("temperatures")
            np.savez(file, **params, temperatures=np.ones(2))
            for model, t in zip(("cnn", "linear"), temps):
                raw = predict(x, file, model=model)
                np.testing.assert_allclose(logit(predict(x, model=model)), logit(raw) / t, atol=1e-5)
            np.savez(file, **params)
            with self.assertRaises(ValueError):
                predict(x, file)
            np.savez(file, **params, temperatures=[1., 0.])
            with self.assertRaises(ValueError):
                predict(x, file)

    def test_reject_bad_windows(self):
        for bad in (np.zeros((1, 5000, 3)), np.zeros((1, 5000, 2)),
                    np.full((1, 5000, 3), np.nan)):
            with self.assertRaises(ValueError):
                predict(bad)


if __name__ == "__main__":
    unittest.main()
