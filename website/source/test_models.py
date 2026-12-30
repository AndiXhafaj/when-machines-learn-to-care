"""Run from the site root with the scientific Python dependencies."""
import gzip
import json
import sys
import tempfile
from pathlib import Path
import numpy as np

static = Path(__file__).resolve().parent/'static'
sys.path.insert(0,str(static))
import eegmat

with tempfile.TemporaryDirectory() as folder:
    root=Path(folder)
    (root/'signals.py').write_text((static/'signals.py').read_text().replace('/home/pyodide/history.db',str(root/'test.db')))
    sys.path.insert(0,folder)
    import signals
    files=[]
    for name,content in json.load(gzip.open(static/'training.gz')).items():
        path=root/name
        path.write_text(content)
        files.append(dict(path=str(path),name=name))
    data=json.loads(signals.analyze_request(json.dumps(dict(method='POST',path='/upload',form={'person':'synthetic'},files=files))))
    assert data['status']==200
    results={r['file']:r['task_models'] for r in data['value']['reports']}
    for item in results.values():
        for key in ("cnn","linear"):
            assert abs(sum(item["attribution"][key].values())-item[key])<1e-5
    print("Both model explanations reconstruct all four scores")
    decisions={r['file']:r.get('body_result') or r['result'] for r in data['value']['reports']}
    assert any(r.get("sensitivity") for r in decisions.values())
    if '--refresh' in sys.argv:
        demo=json.loads((static/'session-demo.json').read_text())
        for r in demo:
            fresh=decisions[r['file']]
            prior=r.get('body_result') or r['result']
            if fresh.get('sensitivity') and fresh['decision_score']==prior['decision_score']:
                prior.update(sensitivity=fresh['sensitivity'],comparison_method=fresh['comparison_method'])
        (static/'session-demo.json').write_text(json.dumps(demo,sort_keys=True))
    assert len(results)==4 and all(r.get('used',0)>0 for r in results.values())
    if '--refresh' in sys.argv:
        (static/'task-demo.json').write_text(json.dumps(results,indent=2)+'\n')
    assert results==json.loads((static/'task-demo.json').read_text())
    assert 'reason' in eegmat.compare_task({}, {}, 1000)
    assert 'reason' in eegmat.compare_task({'_continuous':False}, {'EEG':1,'ECG':1}, 500)
    for fs in (100,500,1000):
        x=np.zeros(10*fs)
        x[1]=1
        assert not eegmat.usable(x,fs)
        assert not eegmat.usable(10*np.cos(2*np.pi*50*np.arange(10*fs)/fs),fs)
        assert not eegmat.usable(np.zeros(10*fs),fs)
    def catalog(args):
        return json.loads(signals.analyze_request(json.dumps(dict(method='GET',path='/library',args=args))))
    rows=catalog({})['value']['items']
    assert len(rows)==4
    for row in rows:
        report=catalog({'id':str(row['id'])})['value']['report']
        assert report['file']==row['file_name'] and report['task_models']==results[row['file_name']]
        assert report['dashboard'] and 'waveform' not in report['analysis']['ecg']
    assert catalog({'id':'-1'})['status']==404
    import sqlite3
    with sqlite3.connect(signals.DB_PATH) as db:
        db.execute('UPDATE analysis_result SET dashboard_blob=NULL WHERE id=?',(rows[0]['id'],))
    assert not catalog({})['value']['items'][0]['available']
    print('Library records, reopen, legacy summaries and invalid IDs verified')
