import importlib.util
import os
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path


class PhysiologicalStorageTest(unittest.TestCase):
    def test_measurements_are_migrated_saved_and_retrieved(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            database_path = Path(temp_dir) / "history.db"
            with closing(sqlite3.connect(database_path)) as conn:
                conn.execute("""
                    CREATE TABLE analysis_result (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        session_id TEXT NOT NULL,
                        person TEXT NOT NULL,
                        file_name TEXT NOT NULL,
                        tag TEXT,
                        status TEXT,
                        confidence REAL,
                        decision_score REAL,
                        heart_rate REAL,
                        rmssd REAL,
                        scr_per_min REAL,
                        ecg_score REAL,
                        eda_score REAL,
                        interpretation TEXT,
                        created_at TEXT DEFAULT CURRENT_TIMESTAMP
                    )
                """)
                conn.execute(
                    "INSERT INTO analysis_result (session_id, person, file_name) VALUES (?, ?, ?)",
                    ("legacy-session", "legacy-person", "legacy.txt"),
                )
                conn.commit()

            previous_db_path = os.environ.get("DB_PATH")
            previous_database_url = os.environ.pop("DATABASE_URL", None)
            os.environ["DB_PATH"] = str(database_path)
            try:
                module_path = Path(__file__).with_name("app (1).py")
                spec = importlib.util.spec_from_file_location("physio_storage_test_app", module_path)
                app_module = importlib.util.module_from_spec(spec)
                sys.modules[spec.name] = app_module
                spec.loader.exec_module(app_module)

                def comparison(label, current, reference, unit=""):
                    return {
                        "label": label,
                        "current": current,
                        "reference": reference,
                        "difference": current - reference,
                        "unit": unit,
                        "reference_session_count": 2,
                    }

                state_cases = {
                    "insufficient": app_module.classify_descriptive_pattern_state(
                        {"active_count": 0}, [], 2
                    ),
                    "calm": app_module.classify_descriptive_pattern_state(
                        {"active_count": 0, "avg_heart_rate": 72, "activity": "rest"},
                        [comparison("Heart rate", 72, 70, "bpm")],
                        3,
                    ),
                    "active": app_module.classify_descriptive_pattern_state(
                        {"active_count": 1, "avg_heart_rate": 135, "sport": "running"},
                        [comparison("Heart rate", 135, 115, "bpm")],
                        3,
                    ),
                    "recovery": app_module.classify_descriptive_pattern_state(
                        {"active_count": 0, "avg_heart_rate": 70, "activity": "rest"},
                        [
                            comparison("Heart rate", 70, 80, "bpm"),
                            comparison("RMSSD", 50, 40, "ms"),
                        ],
                        3,
                    ),
                    "mixed": app_module.classify_descriptive_pattern_state(
                        {"active_count": 0, "avg_heart_rate": 80, "activity": "rest"},
                        [
                            comparison("Heart rate", 80, 70, "bpm"),
                            comparison("RMSSD", 50, 40, "ms"),
                        ],
                        3,
                    ),
                    "possible_risk": app_module.classify_descriptive_pattern_state(
                        {"active_count": 1, "avg_heart_rate": 105, "activity": "rest"},
                        [
                            comparison("Heart rate", 105, 80, "bpm"),
                            comparison("RMSSD", 35, 50, "ms"),
                        ],
                        3,
                    ),
                }
                self.assertEqual(
                    {key: value["key"] for key, value in state_cases.items()},
                    {key: key for key in state_cases},
                )

                recording_path = Path(temp_dir) / "recording.txt"
                recording_path.write_text(
                    '# OpenSignals Text File Format. Version 1\n'
                    '# {"device": {"sampling rate": 100, "column": ["nSeq", "A1"], '
                    '"label": ["A1"], "sensor": ["ECG"], "date": "2026-4-12", '
                    '"time": "17:44:41.99"}}\n'
                    '# EndOfHeader\n'
                    '0 1\n',
                    encoding="utf-8",
                )
                recording_timestamp = app_module.parse_opensignals_file(
                    str(recording_path)
                ).recording_timestamp

                conn = app_module.get_db_connection()
                cursor = conn.cursor()
                cursor.execute(
                    "INSERT INTO users (email, password_hash, display_name, username) VALUES (?, ?, ?, ?)",
                    ("test@example.com", "hash", "Test User", "test-user"),
                )
                conn.commit()
                cursor.execute("SELECT id FROM users WHERE email = ?", ("test@example.com",))
                user_id = cursor.fetchone()[0]
                conn.close()

                app_module.save_analysis_session(
                    "new-session",
                    {
                        "folder": "uploaded files",
                        "total_txt_files": 1,
                        "analyzed_files": 1,
                    },
                    user_id,
                )
                app_module.save_analysis_results(
                    "new-session",
                    [{
                        "person": "andi",
                        "file": "andi_training.txt",
                        "tag": "training",
                        "recording_timestamp": recording_timestamp,
                        "duration_seconds": 123.4,
                        "analysis": {
                            "ecg": {
                                "heart_rate_bpm": 72.5,
                                "rmssd_ms": 41.2,
                                "sdnn_ms": 55.7,
                            },
                            "eda": {
                                "eda_mean_raw": 3.25,
                                "scr_per_min": 4.5,
                            },
                        },
                        "result": {
                            "status": "No notable difference from the comparison baseline",
                            "confidence": 0.9,
                            "decision_score": 0.2,
                        },
                        "sub_scores": {"ecg_score": 0.1, "eda_score": 0.2},
                        "interpretation": "Test result",
                    }, {
                        "person": "andi",
                        "file": "andi_missing_channels.txt",
                        "analysis": {},
                        "result": {},
                        "sub_scores": {},
                    }],
                    user_id,
                    activity="training",
                    sport="cycling",
                )

                history = app_module.get_history(person="andi", user_id=user_id)
                saved_history = next(
                    item for item in history if item["file_name"] == "andi_training.txt"
                )
                self.assertEqual(saved_history["rmssd"], 41.2)
                self.assertEqual(saved_history["sdnn"], 55.7)
                self.assertEqual(saved_history["mean_eda"], 3.25)
                self.assertEqual(saved_history["scr_per_min"], 4.5)
                self.assertEqual(saved_history["recording_timestamp"], recording_timestamp)
                self.assertEqual(saved_history["recording_duration_seconds"], 123.4)
                self.assertEqual(saved_history["activity"], "training")
                self.assertEqual(saved_history["sport"], "cycling")

                sessions = app_module.get_all_sessions_for_person("andi", user_id)
                self.assertEqual(len(sessions), 1)
                self.assertEqual(sessions[0]["avg_rmssd"], 41.2)
                self.assertEqual(sessions[0]["avg_sdnn"], 55.7)
                self.assertEqual(sessions[0]["avg_mean_eda"], 3.25)
                self.assertEqual(sessions[0]["avg_scr_per_min"], 4.5)
                self.assertEqual(sessions[0]["activity"], "training")
                self.assertEqual(sessions[0]["sport"], "cycling")

                stats = app_module.get_person_stats("andi", user_id)
                self.assertEqual(stats["avg_rmssd"], 41.2)
                self.assertEqual(stats["avg_sdnn"], 55.7)
                self.assertEqual(stats["avg_mean_eda"], 3.25)
                self.assertEqual(stats["avg_scr_per_min"], 4.5)

                with app_module.app.test_client() as client:
                    with client.session_transaction() as flask_session:
                        flask_session["user_id"] = user_id
                    response = client.get("/history?person=andi")
                    self.assertEqual(response.status_code, 200)
                    response_history = response.get_json()["history"]
                    route_record = next(
                        item for item in response_history
                        if item["file_name"] == "andi_training.txt"
                    )
                    self.assertEqual(route_record["sdnn"], 55.7)
                    self.assertEqual(route_record["mean_eda"], 3.25)

                with closing(sqlite3.connect(database_path)) as conn:
                    saved = conn.execute("""
                        SELECT heart_rate, rmssd, sdnn, mean_eda, scr_per_min,
                               recording_timestamp, recording_duration_seconds,
                               activity, sport
                        FROM analysis_result
                        WHERE session_id = ?
                    """, ("new-session",)).fetchone()
                    legacy = conn.execute("""
                        SELECT sdnn, mean_eda, recording_timestamp,
                               recording_duration_seconds, activity, sport
                        FROM analysis_result
                        WHERE session_id = ?
                    """, ("legacy-session",)).fetchone()
                    unavailable = conn.execute("""
                        SELECT heart_rate, rmssd, sdnn, mean_eda, scr_per_min,
                               recording_timestamp, recording_duration_seconds
                        FROM analysis_result
                        WHERE session_id = ? AND file_name = ?
                    """, ("new-session", "andi_missing_channels.txt")).fetchone()

                self.assertEqual(saved, (
                    72.5,
                    41.2,
                    55.7,
                    3.25,
                    4.5,
                    "2026-04-12T17:44:41.990000",
                    123.4,
                    "training",
                    "cycling",
                ))
                self.assertEqual(legacy, (None, None, None, None, None, None))
                self.assertEqual(unavailable, (None, None, None, None, None, None, None))
            finally:
                sys.modules.pop("physio_storage_test_app", None)
                if previous_db_path is None:
                    os.environ.pop("DB_PATH", None)
                else:
                    os.environ["DB_PATH"] = previous_db_path
                if previous_database_url is not None:
                    os.environ["DATABASE_URL"] = previous_database_url


if __name__ == "__main__":
    unittest.main()
