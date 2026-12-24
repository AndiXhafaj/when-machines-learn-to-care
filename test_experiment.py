"""Synthetic OpenSignals files for guided experiment comparisons."""
import io
import json
import os
import runpy
import tempfile
import unittest
from unittest.mock import patch

from test_eeg import recording


def session(sensors=("EEGBIT",), lead=0, gap=False):
    def samples(hz):
        data, _ = recording("session", sensors=sensors, hz=hz)
        return data.getvalue().splitlines()[2:]

    labels = [f"A{i+1}" for i in range(len(sensors))]
    meta = {"column": ["nSeq", *labels], "label": labels, "sensor": sensors, "sampling rate": 100}
    header = "# " + json.dumps({"device": meta}) + "\n# EndOfHeader\n"
    stream = io.BytesIO(header.encode())
    stream.seek(0, 2)
    a, b = samples(10), samples(21)
    for i, line in enumerate(b[:lead] + a + b):
        seq = (i + int(gap and i >= 1500)) % 16
        stream.write(str(seq).encode() + b" " + line + b"\n")
    stream.seek(0)
    return stream, "session.txt"


class ExperimentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        with patch.dict(os.environ, DB_PATH=folder.name + "/test.db", DATABASE_URL=""):
            cls.client = runpy.run_path("app (1).py")["app"].test_client()

    def post(self, file, offset="0"):
        return self.client.post("/experiment", data={"file": file, "offset": offset})

    def test_phase_alignment_after_delay(self):
        response = self.post(session(lead=510), "5.1")
        self.assertEqual(response.status_code, 200, response.data[:300])
        rows = response.get_json()["windows"]
        self.assertEqual([w["start"] for w in rows], list(range(0, 60, 5)))
        self.assertTrue(all(w["alpha"] > 90 for w in rows[:6]))
        self.assertTrue(all(w["beta"] > 90 for w in rows[6:]))
        self.assertNotIn("heart", rows[0])

    def test_combined_signals(self):
        data = self.post(session(("ECGBIT", "EDABIT", "EEGBIT"))).get_json()
        self.assertEqual(data["excluded"], [])
        self.assertTrue({"alpha", "heart", "skin", "responses"} <= data["windows"][0].keys())

    def test_body_only(self):
        row = self.post(session(("EDABIT",))).get_json()["windows"][0]
        self.assertIn("skin", row)
        self.assertNotIn("alpha", row)

    def test_duration_and_delay_checks(self):
        for offset in ("0.1", "nan", "-1", "invalid"):
            self.assertEqual(self.post(session(), offset).status_code, 400)
        self.assertIn("60 seconds", self.post(recording("short")).get_json()["error"])

    def test_gap(self):
        response = self.post(session(gap=True))
        self.assertEqual(response.status_code, 400)
        self.assertIn("gaps", response.get_json()["error"])
