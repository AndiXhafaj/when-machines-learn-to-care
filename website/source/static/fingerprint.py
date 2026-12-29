"""Personal reference profiles from quality-checked recording summaries."""
from collections import defaultdict
import numpy as np
from sklearn.ensemble import IsolationForest
from eeg_agent import BANDS, WINDOW_SECONDS
from coordinator import characterize, find_events

# Minimum display half-widths in percentage points, bpm, ms, seconds or ADC units.
FIELDS = {'eeg': {k: 4 for k in BANDS}, 'ecg': {'heart': 5, 'rmssd': 5, 'return_s': 5},
          'eda': {'skin': 12, 'responses': 1}}
REFERENCE_MIN = 3
FOREST_MIN = 8
LIMIT = 30


def pulse_return(rows):
    """Duration of sustained pulse rises that return inside the session band."""
    stat = characterize(rows, 'heart', [], 1)
    if not stat or not stat['comparable']:
        return None
    spans = []
    for e in find_events(rows, {'heart': stat}):
        if e['delta'] <= 0:
            continue
        index = e['end'] // WINDOW_SECONDS
        after = rows[index:index+2]
        if len(after) == 2 and all('heart' in r and abs(r['heart']-stat['center']) < stat['threshold'] for r in after):
            spans.append(e['end'] - e['start'])
    return float(np.median(spans)) if spans else None


def snapshot(report, context):
    """Persist just a feature vector and duplicate key for each usable sensor."""
    if not report.get('person') or not report.get('_continuous', True):
        return None
    channels = {}
    for kind, digest in report.get('_ids', {}).items():
        data = report['analysis'].get(kind)
        if not data or not report['quality_assessment']['channels'][kind.upper()]['usable']:
            continue
        if kind == 'eeg':
            values = data['relative_power_percent']
        elif kind == 'ecg':
            values = dict(heart=data.get('heart_rate_bpm'), rmssd=data.get('rmssd_ms'),
                          return_s=pulse_return(report['_windows']))
        elif kind == 'eda':
            values = dict(skin=data.get('eda_mean_raw'), responses=data.get('scr_per_min'))
        else:
            continue
        features = {k:round(float(v),3) for k,v in values.items()
                    if k in FIELDS[kind] and v is not None and np.isfinite(v)}
        if features:
            channels[kind] = dict(id=digest.hex(), values=features)
    if channels:
        return dict(hz=report['sampling_rate_hz'], context=context, channels=channels)


def grouped(entries):
    """Newest first, one observation per distinct channel in each context."""
    groups = defaultdict(lambda: defaultdict(dict))
    for entry in entries:
        if not entry:
            continue
        group = groups[(entry['context'],entry['hz'])]
        for kind,ch in entry['channels'].items():
            if len(group[kind]) < LIMIT+1:
                group[kind].setdefault(ch['id'], ch['values'])
    return groups


def profile(group, target=None, cache=None):
    """Leave the current recording out, even if it was previously imported."""
    if cache is None:
        cache = {}
    result = {}
    for kind,floors in FIELDS.items():
        current = (target or {}).get('channels',{}).get(kind,{})
        if target is not None and not current:
            continue
        pool = [(i,x) for i,x in group.get(kind,{}).items() if i!=current.get('id')][:LIMIT]
        values = current.get('values',{})
        if not pool and not values:
            continue
        metrics = {}
        for field,minimum in floors.items():
            v = values.get(field)
            samples = [row[field] for _,row in pool if field in row]
            if not samples and v is None:
                continue
            info = dict(now=v,n=len(samples))
            if samples:
                center = float(np.median(samples))
                info['median'] = round(center,2)
                if len(samples) >= REFERENCE_MIN:
                    width = max(minimum, 3*1.4826*float(np.median(np.abs(np.array(samples)-center))))
                    info.update(low=round(max(0,center-width),2), high=round(min(100,center+width) if kind=='eeg' else center+width,2))
                    if v is not None:
                        info['outside'] = not info['low'] <= v <= info['high']
            metrics[field] = info
        # Return duration is conditional on having a completed rise and does
        # not belong in the always-present features used by the forest.
        keys = [k for k in floors if k!='return_s']
        inputs = [(i,[v[k] for k in keys]) for i,v in pool if all(k in v for k in keys)]
        flag = None
        if len(inputs)>=FOREST_MIN and all(k in values for k in keys):
            signature = (kind,tuple(i for i,_ in inputs))
            if signature not in cache:
                matrix = np.array([v for _,v in inputs])
                cache[signature] = (IsolationForest(n_estimators=64,random_state=42,
                    contamination='auto', n_jobs=1).fit(matrix) if np.any(np.ptp(matrix,axis=0)>0) else None)
            forest = cache[signature]
            if forest is not None:
                flag = bool(forest.predict([[values[k] for k in keys]])[0] == -1)
        result[kind] = dict(n=len(pool),metrics=metrics,flag=flag,training=len(inputs))
    return result


def compare_batch(reports, history_by_person, context):
    """Compare each file to prior uploads and other calm files in its batch."""
    current = defaultdict(list)
    for r in reports:
        r['_profile'] = snapshot(r,context)
        if r['is_baseline'] and r['_profile']:
            current[r['person']].append(r['_profile'])
    cache, groups, saved = {}, {}, {}
    for r in reports:
        person = r['person']
        if person not in groups:
            saved[person] = grouped(history_by_person.get(person, []))
            groups[person] = grouped(current[person]+history_by_person.get(person,[]))
        rate = r['sampling_rate_hz']
        channels = profile(groups[person].get((context,rate),{}),r['_profile'],cache) if r['_profile'] else {}
        if r['_profile']:
            history = saved[person].get((context, rate), {})
            r['dashboard']['adaptive'] = adaptive_baseline(history, r['_profile'])
        r['dashboard']['fingerprint'] = dict(context=context,hz=rate,channels=channels)


def adaptive_baseline(history, target):
    """Compare with previous uploads only. History is in reverse save order."""
    metrics = {}
    for kind, channel in target['channels'].items():
        prior = [v for key, v in history.get(kind, {}).items()
                 if key != channel['id']][:LIMIT]
        for key, now in channel['values'].items():
            if key == 'return_s':
                continue
            values = np.array([v[key] for v in prior if key in v])
            item = metrics[key] = dict(now=now, n=len(values))
            if len(values) < REFERENCE_MIN:
                continue
            # Weighted median resists isolated extremes. Weight halves every five observations.
            weights = np.exp2(-np.arange(len(values)) / 5)
            order = np.argsort(values)
            middle = np.searchsorted(np.cumsum(weights[order]), weights.sum()/2)
            typical = float(values[order[middle]])
            item.update(typical=typical, delta=round(now-typical, 3))
            if len(values) >= 6:
                item['trend'] = round(float(np.median(values[:3])-np.median(values[3:6])), 3)
    return metrics
