"""Fuse within-file observations without treating unavailable channels as normal."""
from hashlib import sha256
from itertools import groupby

import numpy as np
from eeg_agent import BANDS, WINDOW_SECONDS, MIN_REFERENCES

# Minimum display changes, in percentage points, bpm, and device counts.
# These exploratory floors keep tiny changes in quiet channels from dominating.
METRICS = {
    "alpha": ("eeg", "Alpha share", "points", 8),
    "beta": ("eeg", "Beta share", "points", 8),
    "heart": ("ecg", "Heart rate", "bpm", 8),
    "skin": ("eda", "Skin conductance", "counts", 12),
}


def capture_windows(report, detected, samples, fs):
    """Use original sample positions even where a five-second window failed."""
    a = report["analysis"]
    width = fs * WINDOW_SECONDS
    count = samples // width
    rows = [dict(start=i * WINDOW_SECONDS) for i in range(count)]
    report["_windows"] = rows
    report["_ids"] = {k: sha256(detected[k.upper()].raw.tobytes()).digest() for k in a}
    if "eeg" in a:
        for i, values in zip(a["eeg"].pop("window_indices"), report["_eeg"][1]):
            rows[i].update(zip(BANDS, (values * 100).round(2).tolist()))
    for channel in ("ecg", "eda"):
        if channel not in a:
            continue
        raw = detected[channel.upper()].raw
        upper_limit = (2**(detected[channel.upper()].bits or 10)-1)*.995
        peaks = a[channel].pop("_samples")
        bounds = np.searchsorted(peaks, np.arange(count + 1) * width)
        for i, row in enumerate(rows):
            segment = raw[i*width:(i+1)*width]
            if np.ptp(segment) == 0 or np.mean((segment <= 0) | (segment >= upper_limit)) >= .1:
                continue
            local = peaks[bounds[i]:bounds[i+1]]
            if channel == "ecg":
                rr = np.diff(local) / fs
                rr = rr[(rr > .3) & (rr < 2)]
                if len(rr) >= 2:
                    row["heart"] = round(float(60 / rr.mean()), 1)
            else:
                row["skin"] = round(float(np.median(segment)), 1)
                row["responses"] = len(local)


def references(reports, target, channels):
    """Match user-marked recordings within this request and deduplicate by signal."""
    selected = {}
    for r in reports:
        if (not r["is_baseline"] or not target["person"] or r["person"] != target["person"]
                or r["sampling_rate_hz"] != target["sampling_rate_hz"]
                or not set(channels).issubset(r["_ids"])):
            continue
        if "eeg" not in channels and set(channels) != set(r["_ids"]) - {"eeg"}:
            continue
        key = tuple(r["_ids"][ch] for ch in channels)
        selected.setdefault(key, r)
    return selected


def characterize(rows, metric, refs, minimum):
    """Use balanced samples per reference, otherwise use this recording's median."""
    def samples(series):
        return [row[metric] for row in series if metric in row]
    current = samples(rows)
    if not current:
        return None
    pools = [samples(f["_windows"]) for f in refs]
    pools = [pool for pool in pools if pool]
    external = len(pools) >= minimum
    if external:
        n = min(120, min(map(len, pools)))
        base = np.concatenate([np.asarray(x)[np.linspace(0,len(x)-1,n,dtype=int)] for x in pools])
    else:
        base = np.array(current)
    center = float(np.median(base))
    mad = float(np.median(abs(base-center)))
    if not external:
        # A step halfway through a recording can inflate the overall spread.
        # Estimate the background variability from adjacent usable intervals too.
        steps = [abs(x[metric]-y[metric]) for x,y in zip(rows, rows[1:])
                 if metric in x and metric in y]
        if len(steps) >= 3:
            mad = min(mad, float(np.median(steps)) / np.sqrt(2))
    threshold = max(METRICS[metric][3], 3 * 1.4826 * mad)
    return dict(center=round(center, 2), threshold=round(threshold, 2),
                source="reference" if external else "session",
                comparable=external or len(current) >= 4,
                median=round(float(np.median(current)), 2))


def find_events(rows, stats):
    """Require two adjacent windows in the same direction. Gaps break a run."""
    events = []
    for key, stat in stats.items():
        if not stat["comparable"]:
            continue
        def direction(row):
            if key not in row:
                return 0
            delta = row[key] - stat["center"]
            return (1 if delta > 0 else -1) if abs(delta) >= stat["threshold"] else 0
        for sign, group in groupby(rows, key=direction):
            span = list(group)
            if not sign or len(span) < 2:
                continue
            delta = round(float(np.median([r[key] for r in span])) - stat["center"], 1)
            _, label, unit, _ = METRICS[key]
            text = f"{label} was {abs(delta):g} {unit} {'above' if sign > 0 else 'below'} the {stat['source']} median."
            events.append(dict(start=span[0]["start"], end=span[-1]["start"]+WINDOW_SECONDS,
                               metric=key, description=text, delta=delta))
    return sorted(events, key=lambda e: e["start"])


def summarize(report, brain_refs, body_refs):
    rows = report["_windows"]
    a = report["analysis"]
    eeg = report.get("eeg_result") or {}
    body = report.get("body_result") or {}
    brain_vote = eeg.get("flagged")
    body_vote = body["is_active"] if body.get("decision_score") is not None else None
    stats = {}
    for metric, (channel, *_) in METRICS.items():
        if channel not in a:
            continue
        brain = channel == "eeg"
        refs = brain_refs if brain else body_refs
        if (brain_vote if brain else body_vote) is None:
            refs = []
        stat = characterize(rows, metric, refs, MIN_REFERENCES if brain else 2)
        if stat:
            stats[metric] = stat
    events = find_events(rows, stats)
    excluded = [k for k,v in report["quality_assessment"]["channels"].items() if not v["usable"]]
    notes = []
    if not a:
        title = "Raw signal summary"
    elif report["is_baseline"]:
        title = "Reference recording"
        notes.append("This file is marked for comparison with other recordings.")
    elif brain_vote is not None and body_vote is not None:
        title = { (True,True):"Both models flagged a change", (False,False):"Neither model flagged a broad change",
                  (True,False):"Only EEG was flagged at the recording level",
                  (False,True):"Only the body model flagged the recording"}[brain_vote,body_vote]
    elif brain_vote is not None or body_vote is not None:
        title = ("EEG" if brain_vote is not None else "Body") + (" change flagged" if brain_vote or body_vote else " comparison • no broad change")
    else:
        title = "Within this recording"

    if body.get("comparison_method") == "two_reference_range":
        title = title.replace("models", "comparisons").replace("model", "comparison")
        notes.append("Body signals use an exploratory range from two matching recordings. "
                     "Three or more matching files enable Isolation Forest.")
    if excluded:
        notes.append("Raw measurements only for " + ", ".join(excluded) + ".")
    if brain_vote is not None:
        notes.append(f"The EEG model flagged {eeg['flagged_windows']} of {a['eeg']['usable_windows']} usable intervals.")
    if not report["is_baseline"]:
        if "eeg" in a and brain_vote is None:
            notes.append(eeg["message"])
        if ("ecg" in a or "eda" in a) and body_vote is None:
            notes.append("Body scoring needs two distinct calm files from this person with matching channels and rate, separate from the test.")
    # Only count overlapping evidence, never infer a causal sequence.
    active = {"brain":set(), "body":set()}
    for event in events:
        side = "brain" if METRICS[event["metric"]][0] == "eeg" else "body"
        active[side].update(range(event["start"],event["end"], WINDOW_SECONDS))
    overlap = active["brain"] & active["body"]
    if events:
        first = {}
        for e in events:
            name = {"alpha":"EEG", "beta":"EEG", "heart":"heart rate", "skin":"skin conductance"}[e["metric"]]
            first.setdefault(name, e["start"])
        times = [f"{name} at {start}s" for name, start in first.items()]
        if len(times)>1:
            notes.append("The timeline shows sustained changes in " + ", ".join(times[:-1]) + " and " + times[-1] + ".")
        else:
            notes.append(f'From {events[0]["start"]}s to {events[0]["end"]}s, '+events[0]["description"][0].lower()+events[0]["description"][1:])
    if not report.get("_continuous", True):
        overlap.clear()
        notes.append("Sample gaps make the time axis approximate.")
    elif overlap:
        notes.append(f"EEG and body shifts overlapped for {len(overlap)*WINDOW_SECONDS} seconds in total.")
    elif active["brain"] and active["body"]:
        notes.append("EEG and body shifts occurred at different times.")

    if not a:
        notes.append("Check the signal layout and electrode contact before trying a model comparison.")
    sync = synchronization(rows, stats, events, report.get("_continuous", True))
    valid = [k for k in stats if METRICS[k][0].upper() not in excluded]
    changes = change_points(rows, valid, report.get("_continuous", True))
    return dict(change_points=changes, synchronization=sync, title=title, explanation=" ".join(notes), windows=rows, metrics=stats,
                events=events, overlap_seconds=len(overlap)*WINDOW_SECONDS,
                brain_vote=brain_vote, body_vote=body_vote,
                brain_count=len(brain_refs), body_count=len(body_refs), excluded=excluded)


def lag_curve(rows, brain, body):
    """Correlate changes, preserving gaps. Positive lag puts the body later."""
    def changes(key):
        x = np.array([r.get(key, np.nan) for r in rows], dtype=float)
        return np.diff(x)

    a, b = changes(brain), changes(body)
    curve = []
    # Require eight paired changes and at least 70% coverage at that lag.
    for lag in range(-2, 3):
        left, right = (a[:-lag], b[lag:]) if lag > 0 else (a[-lag:], b[:lag or None])
        valid = np.isfinite(left) & np.isfinite(right)
        n = int(valid.sum())
        r = None
        if n >= max(8, .7 * len(left)):
            x, y = left[valid], right[valid]
            if np.ptp(x) > 0 and np.ptp(y) > 0:
                r = round(float(np.corrcoef(x, y)[0, 1]), 3)
        curve.append(dict(lag=lag * WINDOW_SECONDS, n=n, r=r))
    return curve


def synchronization(rows, stats, events, continuous=True):
    """Only combine simultaneous, usable changes within one recording."""
    brain = [k for k in ('alpha', 'beta') if k in stats]
    body = [k for k in ('heart', 'skin') if k in stats]
    if not continuous:
        return dict(reason='Sample counter gaps prevent a timing comparison. Use a continuous recording.')
    if not brain or not body:
        return dict(reason='Record usable EEG together with ECG or EDA in one file to compare timing.')
    paired = [any(k in row for k in brain) and any(k in row for k in body) for row in rows]
    if sum(paired) < 4 or not any(stats[k]['comparable'] for k in brain) or not any(stats[k]['comparable'] for k in body):
        return dict(reason='At least four usable simultaneous five-second intervals are needed for timing.')
    shifts = {k: set() for k in brain + body}
    for e in events:
        shifts[e['metric']].update(range(e['start'], e['end'], WINDOW_SECONDS))
    left = set().union(*(shifts[k] for k in brain))
    right = set().union(*(shifts[k] for k in body))
    # Keep only available pairs for the shared timeline. Do not classify a
    # missing body reading as steady when it is the channel being compared.
    states = []
    for i, row in enumerate(rows):
        t = row['start']
        l, r = t in left, t in right
        full = all(k in row and stats[k]['comparable'] for k in brain + body)
        state = 'both' if l and r else 'brain' if l else 'body' if r else 'steady'
        if not paired[i] or (not full and state != 'both'):
            state = 'gap'
        states.append(state)
    if not any(s != 'gap' for s in states):
        return dict(reason='The usable channels have too few shared intervals for a comparison.')
    for i in range(1, len(states)-1):
        if states[i-1] in ('brain','body','both') and states[i:i+2] == ['steady','steady']:
            states[i] = 'return'
    slots = [r['start'] for r, s in zip(rows, states) if s != 'gap']
    first = {k:min(shifts[k].intersection(slots), default=None) for k in shifts}
    return dict(states=states, first=first, paired_seconds=len(slots)*WINDOW_SECONDS,
                overlap_seconds=states.count('both')*WINDOW_SECONDS,
                curves={f'{a}_{b}':lag_curve(rows, a, b) for a in brain for b in body})


def recording_summary(report, detected):
    """Describe this recording independently of reference or model eligibility."""
    channels = {}
    measured, raw_only = [], []
    for key, sig in detected.items():
        data = report['analysis'].get(key.lower())
        raw = sig.raw
        valid = np.isfinite(raw)
        x = raw[valid]
        detail = dict(label=sig.label, samples=len(raw), finite=len(x),
                      usable=bool(data), preview=[], near_limit_percent=None)
        channels[key] = detail
        (measured if data else raw_only).append(key)
        if not len(x):
            detail.update(title='No numeric samples', note='Check the exported column and sensor connection.')
            continue
        lo, hi = float(x.min()), float(x.max())
        detail.update(low=round(lo, 3), high=round(hi, 3), median=round(float(np.median(x)), 3))
        if sig.bits and lo>=0 and hi<2**sig.bits:
            top = 2**sig.bits-1
            detail['near_limit_percent'] = round(float(np.mean((x<=top*.005) | (x>=top*.995)))*100, 1)
        # Compact min/max envelope, not a resampled signal for feature extraction.
        edges = np.linspace(0,len(raw),min(100,len(raw))+1,dtype=int)
        for i,j in zip(edges,edges[1:]):
            part = raw[i:j][valid[i:j]]
            detail['preview'].append([round(float(part.min()),2), round(float(part.max()),2)] if len(part) else None)
        if data and key=='EEG':
            bands = data['relative_power_percent']
            top_band = max(bands, key=bands.get)
            title = f"{top_band.capitalize()} · {bands[top_band]:.1f}%"
            note = f"Largest share of measured power across {data['usable_windows']} of {data['total_windows']} five-second windows."
        elif data and key=='ECG':
            title = f"{data['heart_rate_bpm']:.1f} bpm"
            note = f"Estimated average from detected beats. Beat interval variation (RMSSD) was {data['rmssd_ms']:.1f} ms."
        elif data and key=='EDA':
            n = data['scr_count']
            title = f"{n} skin response"+('' if n==1 else 's')
            note = f"Mean skin signal of {data['eda_mean_raw']:.1f} ADC counts over the recording."
        elif len(x)==1:
            title, note = 'One sample', 'Record a longer trace to see how the signal changes.'
        elif lo==hi:
            title, note = 'Flat signal', f"All numeric readings stayed at {lo:g} ADC. Check whether this input was connected."
        elif (detail['near_limit_percent'] or 0)>=10:
            title, note = 'Possible clipping', f"{detail['near_limit_percent']:g}% of numeric samples were near the device limits. Check contact and the reference lead."
        elif key not in ('EEG','ECG','EDA'):
            title, note = 'Unlabeled input', 'Select your channel layout or label this input in OpenSignals for sensor-specific measurements.'
        else:
            title = 'Raw variation'
            note = ' '.join(report['quality_assessment']['channels'][key]['issues']) or 'Only the signal range and median are available.'
        detail.update(title=title, note=note)
    if not measured:
        headline = 'Raw signal summary'
    else:
        headline = ' + '.join(measured)+' measured'
    if measured and raw_only:
        headline += ' · '+' + '.join(raw_only)+' raw only'
    return dict(headline=headline, channels=channels, samples=len(next(iter(detected.values())).raw),
                continuous=report.get('_continuous',True))


def change_points(rows, metrics, continuous=True):
    """Detect local level steps, independently of the recording-wide event band."""
    if not continuous:
        return dict(points=[], reason="Recording gaps prevent reliable timing.")
    points = {}
    checked = []
    for key in metrics:
        values = np.array([row.get(key, np.nan) for row in rows], dtype=float)
        if len(values) < 6:
            continue
        blocks = np.lib.stride_tricks.sliding_window_view(values, 6)
        valid = np.flatnonzero(np.isfinite(blocks).all(axis=1))
        if not len(valid):
            continue
        checked.append(key)
        left, right = blocks[valid,:3], blocks[valid,3:]
        before, after = np.median(left, axis=1), np.median(right, axis=1)
        delta = after-before
        noise = np.maximum(np.median(abs(left-before[:,None]),axis=1),
                           np.median(abs(right-after[:,None]),axis=1))
        threshold = np.maximum(METRICS[key][3], 3*1.4826*noise)
        # Require a step at the boundary and support from the outer samples.
        direction = np.sign(delta)
        jump = (right[:,0]-left[:,-1])*direction
        sustained = (right[:,-1]-left[:,0])*direction
        candidates = np.flatnonzero((abs(delta)>=threshold) & (jump>=threshold/2)
                                    & (sustained>=threshold/2))
        blocked = set()
        for i in sorted(candidates, key=lambda i: -jump[i]):
            index = int(valid[i])+3
            if index in blocked:
                continue
            blocked.update(range(index-2, index+3))
            start = rows[index]['start']
            points.setdefault(start, []).append(dict(metric=key, before=float(before[i]),
                                                     after=float(after[i])))
    return dict(points=[dict(start=t, changes=points[t]) for t in sorted(points)],
                checked=checked, reason=None if checked else
                "Needs 30 consecutive seconds of usable readings.")
