# Store the derived dashboard with the same SQLite row and retention as its metrics.
def library_snapshot(report):
    import zlib
    item = serialize_report(report)
    item["analysis"] = {
        name: {k:v for k,v in values.items() if not k.startswith("waveform") and k!="peak_indices"}
        for name,values in item["analysis"].items()
    }
    return zlib.compress(json.dumps(item,allow_nan=False,default=lambda v:v.item()).encode(), 3)


def library():
    import zlib
    from contextlib import closing
    uid = int(session["user_id"])
    with closing(sqlite3.connect(DB_PATH)) as db:
        db.row_factory = sqlite3.Row
        if request.args.get("id"):
            row = db.execute("SELECT dashboard_blob FROM analysis_result WHERE id=? AND user_id=?",
                             (request.args.get("id"), uid)).fetchone()
            if not row or not row[0]:
                return jsonify({"ok":False,"error":"This dashboard is unavailable."}),404
            return jsonify({"ok":True,"report":json.loads(zlib.decompress(row[0]))})
        rows=db.execute("""SELECT r.id, r.session_id, r.person, r.file_name, s.timestamp, r.activity, r.sport,
            r.recording_duration_seconds AS duration, r.heart_rate, r.mean_eda, r.rmssd,
            r.scr_per_min, r.status, r.interpretation, r.library_channels AS channels,
            r.dashboard_blob IS NOT NULL AS available
            FROM analysis_result r JOIN analysis_session s ON r.session_id=s.session_id
            WHERE r.user_id=? AND s.user_id=? ORDER BY r.id DESC""",(uid,uid))
        return jsonify({"ok":True,"items":[dict(row) for row in rows]})
