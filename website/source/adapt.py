"""Extract the signal engine and selected routes. The browser has no admin or provider code."""
from pathlib import Path
import ast, re
root=Path(__file__).parent
project=Path(__file__).resolve().parents[2]
static=root/'static'
for f in ['coordinator.py','eeg_agent.py','fingerprint.py']:
 (static/f).write_bytes((project/f).read_bytes())
s=(project/'app (1).py').read_text()
def between(start,end):return s[s.index(start):s.index(end,s.index(start))]
code=between('from __future__','from flask')+between('from scipy.signal','from werkzeug')
code=code.replace('import smtplib','').replace('import urllib.request','')
code+="""
DB_PATH="/home/pyodide/history.db"
DATABASE_URL=""
session={"user_id":1}
"""
code+=between('class CompatibleCursor','def get_db_connection')
code+='def get_db_connection():\n    return CompatibleConnection(sqlite3.connect(DB_PATH),False)\n'
code+=between('def init_database()', 'if not SECRET_KEY:')
code+="""
with sqlite3.connect(DB_PATH) as db:
    db.execute("INSERT OR IGNORE INTO users(id,email,password_hash,display_name,username) VALUES(1,'local@browser.invalid','!','Local visitor','local')")
db.close()
"""
code+=between('def get_today_date','def build_chatbot_context')
code+=between('def build_adaptive_feedback','def build_pdf_report')
code+=between('@app.post("/experiment")','@app.route("/report/pdf"')
code+=between('@app.route("/stats/', 'if __name__ == "__main__"')
code=re.sub('^@app.*$','',code,flags=re.M)
code=code.replace('app.logger.exception(', 'discard_error(')
code+="\n"+(root/'bridge.py').read_text()
assert 'OPENAI' not in code and 'API_KEY' not in code
code=code.replace('    capture_windows(result, detected, len(parsed.matrix), parsed.sampling_rate)', """    capture_windows(result, detected, len(parsed.matrix), parsed.sampling_rate)
    if experiment_offset is None:
        try:
            from eegmat import compare_task
            result["task_models"] = compare_task(result, detected, parsed.sampling_rate)
        except Exception:
            result["task_models"] = {"reason":"Model analysis unavailable. Reload to retry. Other signal results are unaffected."}""")
code=code.replace('"recording_summary": report.get("recording_summary"),', '"task_models": report.get("task_models"),\n        "recording_summary": report.get("recording_summary"),')
code=code.replace('("fingerprint_json", "TEXT"),','("fingerprint_json", "TEXT"), ("dashboard_blob", "BLOB"), ("library_channels", "TEXT"),')
code=code.replace('interpretation, user_id, fingerprint_json)','interpretation, user_id, fingerprint_json, dashboard_blob, library_channels)')
code=code.replace('VALUES ('+', '.join(['?']*22)+')','VALUES ('+', '.join(['?']*24)+')')
code=code.replace('json.dumps(r["_profile"]) if r.get("_profile") else None,','''json.dumps(r["_profile"]) if r.get("_profile") else None,
            library_snapshot(r),
            " ".join(k for k in ("ECG","EDA","EEG") if r.get("detected_channels",{}).get(k)),''')
code=code.replace("routes={'/upload':upload", "routes={'/library':library,'/upload':upload")
code+='\n'+(root/'library.py').read_text()

code=code.replace('        "ml_active":       ml_active,','''        "ml_active":       ml_active,
        "sensitivity": feature_sensitivity(model, Xs, sub_scores["radar_data"], decision_score, pair),''')
code+='\n'+(root/'explain_body.py').read_text()
ast.parse(code)
(static/'signals.py').write_text(code)
