import unittest
from coordinator import change_points
from fingerprint import adaptive_baseline, compare_batch


class Changes(unittest.TestCase):
    def test_joint_step_and_reversal(self):
        rows = [dict(start=i*5, heart=v, skin=500-v) for i,v in enumerate([70]*4+[95]*4+[70]*4)]
        result = change_points(rows, ['heart','skin'])
        self.assertEqual([p['start'] for p in result['points']], [20,40])
        self.assertEqual(result['points'][0]['changes'], [
            dict(metric='heart',before=70,after=95),dict(metric='skin',before=430,after=405)])
        self.assertFalse(change_points(rows,['heart'],False)['points'])

    def test_flat_spike_gap_and_short(self):
        for series in ([70]*9, [70]*5+[110]+[70]*4, [70]*4+[None]+[90]*4, [70]*2+[90]*3):
            rows=[dict(start=i*5,heart=v) if v else dict(start=i*5) for i,v in enumerate(series)]
            self.assertFalse(change_points(rows,['heart'])['points'])

    def test_one_band_only(self):
        rows=[dict(start=i*5,alpha=v) for i,v in enumerate([20,21,20,41,40,42])]
        self.assertEqual(change_points(rows,['alpha'])['points'][0]['start'],15)


class Learning(unittest.TestCase):
    def test_weighted_prior_and_trend(self):
        target=dict(channels=dict(ecg=dict(id='self',values=dict(heart=80))))
        prior=dict(self=dict(heart=80))
        for i,v in enumerate([90,91,89,70,70,70]):
            prior[str(i)]=dict(heart=v)
        result=adaptive_baseline(dict(ecg=prior),target)['heart']
        self.assertEqual(result, dict(n=6, now=80, typical=89, delta=-9, trend=20))

    def test_excludes_batch_and_bad_channels(self):
        def report(i,usable=True):
            return dict(person='andi',is_baseline=True, sampling_rate_hz=100, dashboard={},
                        _ids=dict(eda=bytes([i])),analysis=dict(eda=dict(eda_mean_raw=400+i)),
                        quality_assessment=dict(channels=dict(EDA=dict(usable=usable))))
        reports=[report(i) for i in range(4)]+[report(5,False)]
        compare_batch(reports,{},'rest')
        self.assertNotIn('adaptive',reports[-1]['dashboard'])
        self.assertEqual(reports[0]['dashboard']['adaptive']['skin']['n'],0)
        history={'andi':[r['_profile'] for r in reports]}
        for name,hz,context,n in [('andi',100,'rest',3),('adi',100,'rest',0),
                                  ('andi',100,'run',0),('andi',200,'rest',0)]:
            r=report(0)
            r.update(person=name,sampling_rate_hz=hz)
            compare_batch([r],history,context)
            self.assertEqual(r['dashboard']['adaptive']['skin']['n'],n)
