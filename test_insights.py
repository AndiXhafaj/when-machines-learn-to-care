"""Regression checks for the timing and personal profile panels."""
import os
import runpy
import tempfile
import unittest
from unittest.mock import patch
import numpy as np
from coordinator import lag_curve, synchronization
from fingerprint import grouped, profile
from test_eeg import recording


class Timing(unittest.TestCase):
    def test_direction_and_sign(self):
        a = np.random.default_rng(42).normal(size=60).cumsum()
        rows = [dict(alpha=x,heart=y) for x,y in zip(a,-np.roll(a,2))]
        for (left,right,seconds) in [('alpha','heart',10),('heart','alpha',-10)]:
            best = max(lag_curve(rows,left,right),key=lambda p:abs(p['r']))
            self.assertEqual(best,dict(lag=seconds,r=-1,n=57))

    def test_no_interpolation(self):
        for rows in ([{'alpha':1,'heart':i} for i in range(20)],
                     [{'alpha':i*i,'heart':i*i} for i in range(8)],
                     [{'alpha':i*i,'heart':i*i} if i%4 else {} for i in range(40)]):
            self.assertTrue(all(p['r'] is None for p in lag_curve(rows,'alpha','heart')))

    def test_timeline(self):
        rows = [dict(start=i*5,alpha=i,heart=i) for i in range(8)]
        del rows[0]['alpha']
        stats = {k:dict(comparable=True) for k in ('alpha','heart')}
        events = [dict(metric='alpha',start=5,end=20),dict(metric='heart',start=10,end=25)]
        result = synchronization(rows,stats,events)
        self.assertEqual(result['states'],['gap','brain','both','both','body','return','steady','steady'])
        self.assertEqual(result['overlap_seconds'],10)
        self.assertEqual(result['paired_seconds'],35)
        self.assertIn('reason',synchronization(rows,stats,events,False))
        self.assertIn('reason',synchronization(rows,{'alpha':stats['alpha']},[]))


class Fingerprint(unittest.TestCase):
    def test_forest_and_holdout(self):
        def sample(i,hz=100):
            return dict(hz=hz,context='rest',channels=dict(ecg=dict(id=str(i),values=dict(heart=62+i,rmssd=25+i))))
        group = grouped([sample(i) for i in range(9)]+[sample(9,200),sample(8)])[('rest',100)]
        ch = profile(group,sample(8))['ecg']
        self.assertEqual(ch['n'],8)
        self.assertEqual(ch['metrics']['heart']['median'],65.5)
        self.assertIsInstance(ch['flag'],bool)
        self.assertTrue(profile(group,sample(100))['ecg']['metrics']['heart']['outside'])
        self.assertEqual(profile(group,{'channels':{'eda':{'id':'x','values':{'skin':1}}}}).keys(),{'eda'})
        self.assertEqual(profile(grouped([sample(i) for i in range(40)])[('rest',100)])['ecg']['n'],30)

    def test_saved_profile(self):
        with tempfile.TemporaryDirectory() as td, patch.dict(os.environ, DB_PATH=td+'/db', DATABASE_URL=''):
            app = runpy.run_path('app (1).py')['app']
            c = app.test_client()
            path = '/fingerprint?person=alex'
            def send(name,seed,activity='rest'):
                r = c.post('/upload', data={'files':[recording(name,seed=seed)],'activity':activity})
                self.assertEqual(r.status_code,200,r.data[:100])
                report = r.json['reports'][0]
                self.assertNotIn('_profile',report)
                adaptive = report['dashboard']['adaptive']['alpha']
                if name == 'alex_fourth':
                    self.assertEqual(adaptive['n'],3)
                    self.assertIn('typical',adaptive)
                if name in ('alex_duplicate','alex_run'):
                    self.assertEqual(adaptive['n'],0)
                return report['dashboard']['fingerprint']['channels']['eeg']
            self.assertEqual(send('alex_first',1)['n'],0)
            self.assertEqual(send('alex_duplicate',1)['n'],0)
            self.assertEqual(send('alex_second',2)['n'],1)
            self.assertEqual(send('alex_third',3)['n'],2)
            self.assertIn('low',send('alex_fourth',4)['metrics']['alpha'])
            self.assertEqual(send('alex_run',5,'running')['n'],0)
            profiles = c.get(path).json['profiles']
            self.assertEqual(sorted(p['channels']['eeg']['n'] for p in profiles),[1,4])
            self.assertNotIn(b'"id"',c.get(path).data)
            self.assertEqual(c.get('/fingerprint?person=sam').json['profiles'],[])
            self.assertEqual(app.test_client().get(path).json['profiles'],[])
            self.assertTrue(c.post('/clear-history').json['ok'])
            self.assertEqual(c.get(path).json['profiles'],[])
