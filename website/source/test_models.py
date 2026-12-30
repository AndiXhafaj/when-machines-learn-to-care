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
    print(results)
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
