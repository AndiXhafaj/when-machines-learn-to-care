import unittest

from coordinator import characterize, find_events, summarize


class TimeTests(unittest.TestCase):
    def test_no_gap_bridging_or_isolated_spikes(self):
        rows = [dict(start=i*5, **({} if n is None else {"heart": n}))
                for i,n in enumerate([70,90,None,90,70,70,92,91,70])]
        stats = {"heart": {"comparable":True,"source":"reference","center":70,"threshold":8}}
        events = find_events(rows, stats)
        self.assertEqual([(e["start"],e["end"]) for e in events], [(30,40)])

    def test_abrupt_change_without_training(self):
        rows = [dict(start=i*5,heart=n) for i,n in enumerate([65]*5+[95]*5)]
        stat = characterize(rows, "heart", [], 2)
        self.assertEqual(stat["source"], "session")
        self.assertEqual([e["start"] for e in find_events(rows, {"heart":stat})],[0,25])

    def test_overlaps_count_time_once_per_agent(self):
        rows = [dict(start=i*5,heart=(95 if 4<=i<8 else 65),
                     alpha=(10 if 2<=i<6 else 45), beta=(60 if 2<=i<6 else 15))
                for i in range(12)]
        r = dict(_windows=rows, analysis=dict(ecg={},eeg={}), is_baseline=False,
                 quality_assessment={"channels":{}}, eeg_result=dict(message="No references"))
        result=summarize(r,[],[])
        self.assertEqual(result["overlap_seconds"],10)
        self.assertIsNone(result["brain_vote"])
        self.assertIsNone(result["body_vote"])
        self.assertEqual(len(result["events"]),3)
