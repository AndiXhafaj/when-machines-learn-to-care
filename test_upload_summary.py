import io
import json
import os
import runpy
import tempfile
import unittest
from unittest.mock import patch
from test_eeg import recording


def fixture(rows, sensors, name='subject_test.txt'):
    labels = ['A'+str(i+1) for i in range(len(sensors))]
    meta = {'column': ['nSeq'] + labels, 'sampling rate': 100, 'label':labels,
            'sensor':sensors,'resolution':[4]+[10]*len(labels)}
    body = '# '+json.dumps({'board':meta})+'\n# EndOfHeader\n'
    body += ''.join(str(i%16)+' '+row+'\n' for i,row in enumerate(rows))
    return io.BytesIO(body.encode()),name


class UploadSummary(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder=tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        env=patch.dict(os.environ,DB_PATH=folder.name+'/test.db',DATABASE_URL='')
        env.start()
        cls.addClassCleanup(env.stop)
        cls.client=runpy.run_path('app (1).py')['app'].test_client()

    def upload(self, file, **fields):
        res=self.client.post('/upload',data={'files':[file],**fields})
        self.assertEqual(res.status_code,200,res.data[:200])
        return res.json['reports'][0]

    def test_named_session(self):
        result=self.upload(recording('other_calm'),person='  Ardi   Çela ')
        self.assertEqual(result['person'],'ardi çela')
        self.assertEqual(result['tag'],'calm')
        for invalid in ('   ', '<script>', 'a'*49):
            self.assertEqual(self.client.post('/upload',data={'person':invalid,'files':[recording('anon_test')]}).status_code,400)

    def test_standalone_measured_without_context(self):
        result=self.upload(recording('anon_test',('ECGBIT','EDABIT','EEGBIT')))
        channels=result['recording_summary']['channels']
        self.assertEqual(set(channels),{'EEG','ECG','EDA'})
        self.assertTrue(all(v['usable'] for v in channels.values()))
        self.assertIn('Alpha',channels['EEG']['title'])
        self.assertIn('bpm',channels['ECG']['title'])
        self.assertIsNone(result['result']['decision_score'])
        self.assertIsNone(result['dashboard']['brain_vote'])

    def test_flat_and_clipped_still_have_data(self):
        result=self.upload(fixture(['0 400 0','1 400 1022']*600,['ECGBIT','EDABITREV','EEGBITREV']))
        channels=result['recording_summary']['channels']
        self.assertEqual(channels['EEG']['near_limit_percent'],100)
        self.assertEqual(channels['EEG']['title'],'Possible clipping')
        self.assertEqual(channels['EDA']['title'],'Flat signal')
        self.assertEqual(channels['EDA']['median'],400)
        self.assertEqual(result['analysis'],{})
        self.assertFalse(result['quality_assessment']['suitable'])
        self.assertEqual(result['dashboard']['fingerprint']['channels'],{})
        self.assertNotIn('calm',str(channels).lower())

    def test_profile_selection(self):
        r=self.upload(fixture(['1 2 401','2 3 501'],['RAW']*3),layout='eeg3')
        self.assertEqual(set(r['recording_summary']['channels']),{'EEG'})
        item=r['recording_summary']['channels']['EEG']
        self.assertEqual((item['label'],item['low'],item['high'],item['median']),('A3',401,501,451))
        self.assertEqual(r['analysis'],{})

    def test_unlabeled_inputs(self):
        r=self.upload(fixture(['0 1 2','1 2 3'],['RAW']*3))
        self.assertEqual(set(r['recording_summary']['channels']),{'A1','A2','A3'})
        self.assertEqual(r['analysis'],{})
        r=self.upload(fixture(['0 1 2','1 2 3'],['RAW']*3),layout='a123')
        self.assertEqual(set(r['recording_summary']['channels']),{'ECG','EDA','EEG'})

    def test_partial_mixed_signals(self):
        data=self.upload(recording('anon_part',('ECGBIT','EDABIT','EEGBIT'),hz=0))
        self.assertEqual(set(data['analysis']),{'ecg','eda'})
        self.assertEqual(data['recording_summary']['channels']['EEG']['title'],'Flat signal')
        self.assertIn('EEG raw only',data['recording_summary']['headline'])

    def test_missing_samples_and_malformed_files(self):
        r=self.upload(fixture(['nan','2','nan'],['EEGBIT']))
        self.assertEqual(r['recording_summary']['channels']['EEG']['finite'],1)
        res=self.client.post('/upload',data={'files':[(io.BytesIO(b'junk'),'invalid.txt')]})
        self.assertEqual(res.status_code,400)
        self.assertTrue(res.json['skipped'])

    def test_bitalino_revolution_export(self):
        meta={'device':'bitalino_rev','sampling rate':100,
              'column':'nSeq I1 I2 O1 O2 A1 A2 A3 A4 A5 A6'.split(),
              'label':['Chest','Hand','Head','A4','A5','A6'],
              'channels':[1,2,3,4,5,6],'sensor':['ECGBIT','EDABITREV','EEGBITREV','RAW','RAW','RAW'],
              'resolution':[4,1,1,1,1,10,10,10,10,6,6]}
        header='\ufeff# OpenSignals Text File Format. Version 1\r\n# '+json.dumps({'board':meta})+'\r\n# EndOfHeader\r\n'
        rows='15\t0 0 1 1 400 500 600 0 63 63\t\r\n0 0 1 0 0 402 502 602 0 0 0\r\n'
        result=self.upload((io.BytesIO((header+rows).encode()),'recording.txt'),raw_rate='1000')
        self.assertEqual(result['sampling_rate_hz'],100)
        summary=result['recording_summary']
        self.assertEqual(summary['format'],'BITalino Revolution')
        self.assertTrue(summary['continuous'])
        self.assertEqual({k:(v['label'],v['bits'],v['median']) for k,v in summary['channels'].items()},
                         {'ECG':('A1',10,401),'EDA':('A2',10,501),'EEG':('A3',10,601)})

    def test_bitalino_rows(self):
        for i,row in enumerate(['100 200 300','0 1 0 1 0 100 200 300','0 1 0 1 0 100 200 300 500 63 63','300']):
            with self.subTest(row=row):
                layout='eeg3' if i==3 else 'auto'
                result=self.upload((io.BytesIO(((row+'\n')*2).encode()),f'board{i}.txt'),raw_rate='100',layout=layout)
                summary=result['recording_summary']
                self.assertEqual(summary['format'],'BITalino raw rows')
                self.assertEqual(summary['channels']['EEG']['median'],300)
                self.assertEqual(set(summary['channels']),{'EEG'} if i==3 else {'ECG','EDA','EEG'})

    def test_bitalino_invalid_rows(self):
        for row,rate in [('1 2 3',''),('1 2 3','250'),('300','100'),('1 2 3\n4 5','100'),
                         ('16 0 0 0 0 1 2 3','100'),('0 2 0 0 0 1 2 3','100'),
                         ('0 0 0 0 0 1 2 3 4 64 0','100'),('12.25 2 3','100'),
                         ('# {"board":{"device":"other","sampling rate":100,"column":["A1"]}}\n# EndOfHeader\n4','100')]:
            with self.subTest(row=row,rate=rate):
                res=self.client.post('/upload',data={'files':[(io.BytesIO(row.encode()),'bad.txt')],'raw_rate':rate})
                self.assertEqual(res.status_code,400)
                self.assertTrue(res.json['skipped'])
