"""Smoke-test both exported models without importing torch or loading private data."""
import unittest
import numpy as np
from model import predict


class ExportTest(unittest.TestCase):
    def test_batch_and_single_match(self):
        x = np.random.default_rng(42).normal(size=(3, 5000, 3))
        for model in ("cnn", "linear"):
            scores = predict(x, model=model)
            self.assertEqual(scores.shape, (3,))
            self.assertTrue(((scores >= 0) & (scores <= 1)).all())
            np.testing.assert_allclose(scores[1], predict(x[1:2], model=model)[0], atol=2e-6)

    def test_reject_bad_windows(self):
        for bad in (np.zeros((1, 5000, 3)), np.zeros((1, 5000, 2)),
                    np.full((1, 5000, 3), np.nan)):
            with self.assertRaises(ValueError):
                predict(bad)


if __name__ == "__main__":
    unittest.main()
