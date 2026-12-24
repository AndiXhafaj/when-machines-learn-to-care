from types import SimpleNamespace
import logging
class Args(dict):
    def get(self,key,default=None,type=None):
        value=super().get(key,default)
        return type(value) if type and value is not None else value

class Recording:
    def __init__(self,item):
        self.filename=item['name']
        self.path=item['path']
    def save(self,dest):
        shutil.copyfile(self.path,dest)

class Uploads(list):
    def getlist(self,k):return self
    def get(self,k):return self[0] if self else None

def jsonify(value=None,**kwargs):return value if value is not None else kwargs
def discard_error(*_):pass

def analyze_request(data):
    global request
    d=json.loads(data)
    request=SimpleNamespace(args=Args(d.get('args',{})),form=d.get('form',{}),
        files=Uploads(map(Recording,d.get('files',[]))),get_json=lambda **kw:d.get('json',{}))
    routes={'/upload':upload,'/experiment':experiment,'/history':get_analysis_history,'/fingerprint':personal_fingerprint,
        '/personal-baseline':save_personal_baseline if d.get('method')=='POST' else personal_baseline_status,
        '/physiological-trends':physiological_trends,'/patterns/readiness':pattern_readiness,
        '/patterns':detect_patterns_for_person,'/hr-context':get_hr_context,
        '/goals':create_goal if d.get('method')=='POST' else list_goals}
    match=re.fullmatch(r'/goals/(\d+)',d['path'])
    result=update_goal(int(match[1])) if match else routes[d['path']]()
    value,status=result if isinstance(result,tuple) else (result,200)
    return json.dumps(dict(value=value,status=status),allow_nan=False,default=lambda v:v.item())

# Exact zero-padded rolling median. Avoid sorting the entire window per sample on WebAssembly.
def medfilt(x,kernel_size):
    from bisect import bisect_left, insort
    mid=kernel_size//2
    padded=[0.]*mid+x.tolist()+[0.]*mid
    window=sorted(padded[:kernel_size])
    result=[window[mid]]
    for i in range(len(x)-1):
        window.pop(bisect_left(window,padded[i]))
        insort(window,padded[i+kernel_size])
        result.append(window[mid])
    return np.asarray(result)
USER_DATA_DISCLAIMER['sections'][0]['text']='Signal processing and stored analysis history stay in this browser. Chat requires separate permission.'
