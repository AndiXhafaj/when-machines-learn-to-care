import io
import json
import os
import runpy
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

from eeg_agent import extract


def recording(name, sensors=("EEGBIT",), seed=0, hz=10, fs=100):
    rng = np.random.default_rng(seed)
    t = np.arange(30 * fs) / fs
    channels = []
    for sensor in sensors:
        if sensor == "ECGBIT":
            x = 500 + 150 * np.exp(-((t % 1 - .5) / .025) ** 2)
        elif sensor == "EDABIT":
            x = 500 + 40 * np.sin(t + seed * .1)
        elif hz:
            x = 512 + 25 * np.sin(2 * np.pi * hz * t) + rng.normal(0, 3, t.size)
        else:
            x = np.full(t.size, 512)
        channels.append(x)
    labels = [f"A{i+1}" for i in range(len(sensors))]
    header = {"device": {"column": labels, "label": labels, "sensor": sensors, "sampling rate": fs}}
    data = io.BytesIO()
    data.write(("# " + json.dumps(header) + "\n# EndOfHeader\n").encode())
    np.savetxt(data, np.column_stack(channels), fmt="%.4f")
    data.seek(0)
    return data, name + ".txt"


class EEGTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        env = patch.dict(os.environ, DB_PATH=folder.name + "/test.db", DATABASE_URL="")
        env.start()
        cls.addClassCleanup(env.stop)
        cls.client = runpy.run_path("app (1).py")["app"].test_client()

    def upload(self, *files):
        response = self.client.post("/upload", data={"files": list(files)})
        self.assertEqual(response.status_code, 200, response.data[:500])
        data = response.get_json()
        self.assertEqual(data["skipped"], [])
        return {r["tag"]: r for r in data["reports"]}

    def test_eeg_only(self):
        r = self.upload(recording("alex_test"))["test"]
        self.assertEqual(list(r["analysis"]), ["eeg"])
        self.assertGreater(r["analysis"]["eeg"]["relative_power_percent"]["alpha"], 90)
        self.assertEqual(r["eeg_result"]["state"], "insufficient")
        self.assertIsNone(r["body_result"])

    def test_combined(self):
        sensors = ("EEGBIT", "EDABIT", "ECGBIT")
        refs = [recording(f"alex_calm_{i}", sensors, i) for i in range(3)]
        results = self.upload(*refs, recording("alex_test", sensors, 4, 21))
        self.assertEqual(results["calm_0"]["eeg_result"]["state"], "reference")
        r = results["test"]
        self.assertEqual(set(r["analysis"]), {"ecg", "eda", "eeg"})
        self.assertIsNotNone(r["body_result"]["decision_score"])
        self.assertTrue(r["eeg_result"]["flagged"])
        self.assertTrue(r["result"]["is_active"])

    def test_separate_and_bad_channels(self):
        results = self.upload(recording("alex_body", ("EDABIT",)), recording("alex_eeg"),
                              recording("alex_bad", ("EEGBIT", "EDABIT"), hz=0))
        self.assertIsNone(results["body"]["eeg_result"])
        self.assertIsNone(results["eeg"]["body_result"])
        self.assertEqual(results["bad"]["eeg_result"]["state"], "excluded")
        self.assertIn("eda", results["bad"]["analysis"])

    def test_exclude_copies_other_people_and_rates(self):
        results = self.upload(recording("alex_calm_a"), recording("alex_calm_copy"),
                              recording("sam_calm_b", seed=1), recording("alex_calm_c", fs=1000),
                              recording("alex_test", seed=9))
        self.assertEqual(results["test"]["eeg_result"]["reference_count"], 1)
        self.assertIsNone(results["test"]["eeg_result"]["flagged"])

    def test_trace_skips_rejected_window_and_preserves_frequency(self):
        for fs in (100, 1000):
            wave = 512 + 25 * np.sin(2 * np.pi * 10 * np.arange(fs * 15) / fs)
            wave[:5*fs] = 512
            _, eeg = extract(wave, fs)
            self.assertEqual(eeg["waveform_start_seconds"], 5)
            trace = eeg["waveform"]
            self.assertEqual(len(trace), 5 * min(200, fs))
            self.assertEqual(np.argmax(abs(np.fft.rfft(trace))) / 5, 10)

    def test_reject_invalid(self):
        for signal, fs in [(np.ones(2000), 100), (np.full(1200, np.nan), 100),
                           (np.ones(200), 100), (np.ones(2000), 50)]:
            with self.assertRaises(ValueError):
                extract(signal, fs)

    def test_body_only_no_self_comparison_or_renamed_copy(self):
        files = [recording("alex_calm_1", ("EDABIT",), 1),
                 recording("alex_calm_2", ("EDABIT",), 1),
                 recording("sam_calm_3", ("EDABIT",), 5),
                 recording("alex_test", ("EDABIT",), 7)]
        r = self.upload(*files)["test"]
        self.assertEqual(r["dashboard"]["body_count"], 1)
        self.assertIsNone(r["dashboard"]["body_vote"])
        self.assertIsNone(r["dashboard"]["brain_vote"])

    def test_rejected_window_keeps_time_alignment(self):
        file, name = recording("alex_gap", ("EEGBIT","EDABIT"))
        lines = file.getvalue().splitlines()
        for i in range(502,1002):
            lines[i] = b'512 ' + lines[i].split()[1]
        r = self.upload((io.BytesIO(b'\n'.join(lines)), name))["gap"]
        rows = r["dashboard"]["windows"]
        self.assertNotIn("alpha",rows[1])
        self.assertIn("skin",rows[1])
        self.assertIn("alpha",rows[2])
        self.assertEqual(rows[2]["start"],10)

    def test_rail_stuck_ecg_excluded(self):
        file,name=recording("alex_badlead",("ECGBIT",))
        lines=file.getvalue().splitlines()
        lines[2:]=[b'0',b'4',b'0']*1000
        r=self.upload((io.BytesIO(b'\n'.join(lines)),name))["badlead"]
        self.assertEqual(r["dashboard"]["excluded"],["ECG"])
        self.assertEqual(r["dashboard"]["metrics"],{})
