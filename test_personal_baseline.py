import importlib.util
import os
import sys
import tempfile
import unittest
from pathlib import Path


class PersonalBaselineTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.previous_db_path = os.environ.get("DB_PATH")
        cls.previous_database_url = os.environ.pop("DATABASE_URL", None)
        os.environ["DB_PATH"] = str(Path(cls.temp_dir.name) / "baseline.db")
        module_path = Path(__file__).with_name("app (1).py")
        spec = importlib.util.spec_from_file_location("personal_baseline_test_app", module_path)
        cls.app_module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = cls.app_module
        spec.loader.exec_module(cls.app_module)

    @classmethod
    def tearDownClass(cls):
        sys.modules.pop("personal_baseline_test_app", None)
        if cls.previous_db_path is None:
            os.environ.pop("DB_PATH", None)
        else:
            os.environ["DB_PATH"] = cls.previous_db_path
        if cls.previous_database_url is not None:
            os.environ["DATABASE_URL"] = cls.previous_database_url
        cls.temp_dir.cleanup()

    def setUp(self):
        conn = self.app_module.get_db_connection()
        cursor = conn.cursor()
        for table in (
            "personal_baseline",
            "analysis_result",
            "analysis_session",
            "chat_history",
            "daily_goals",
            "password_reset_codes",
            "users",
        ):
            cursor.execute(f"DELETE FROM {table}")
        conn.commit()
        conn.close()
        self.user_one = self._create_user("one@example.com", "user-one")
        self.user_two = self._create_user("two@example.com", "user-two")

    def _create_user(self, email, username):
        conn = self.app_module.get_db_connection()
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO users (email, password_hash, display_name, username) VALUES (?, ?, ?, ?)",
            (email, "hash", username, username),
        )
        user_id = cursor.lastrowid
        conn.commit()
        conn.close()
        return user_id

    def _add_session(
        self,
        user_id,
        session_id,
        *,
        person="andi",
        timestamp="2026-01-01T10:00:00",
        activity="rest",
        sport="",
        heart_rate=70.0,
        rmssd=40.0,
        sdnn=50.0,
        mean_eda=3.0,
        scr_per_min=2.0,
        quality_valid=True,
    ):
        conn = self.app_module.get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO analysis_session
            (session_id, timestamp, folder_path, total_files, analyzed_files, user_id)
            VALUES (?, ?, ?, 1, 1, ?)
        """, (session_id, timestamp, "test", user_id))
        cursor.execute("""
            INSERT INTO analysis_result
            (session_id, person, file_name, status, heart_rate, rmssd, sdnn,
             mean_eda, scr_per_min, recording_timestamp, recording_duration_seconds,
             activity, sport, quality_valid, user_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            session_id,
            person,
            f"{session_id}.txt",
            "No notable difference from the comparison baseline",
            heart_rate,
            rmssd,
            sdnn,
            mean_eda,
            scr_per_min,
            timestamp,
            60.0,
            activity or None,
            sport or None,
            quality_valid,
            user_id,
        ))
        conn.commit()
        conn.close()

    def _add_three_rest_sessions(self, user_id=None):
        target = user_id or self.user_one
        for index, heart_rate in enumerate((70.0, 80.0, 100.0), start=1):
            self._add_session(
                target,
                f"rest-{target}-{index}",
                timestamp=f"2026-01-0{index}T10:00:00",
                heart_rate=heart_rate,
                rmssd=(30.0, 50.0, 40.0)[index - 1],
                sdnn=(55.0, 45.0, 65.0)[index - 1],
                mean_eda=(2.0, 4.0, 3.0)[index - 1],
                scr_per_min=(1.0, 3.0, 2.0)[index - 1],
            )

    def test_baseline_creation_requires_three_sessions_and_uses_medians(self):
        self._add_three_rest_sessions()
        baseline = self.app_module.create_or_recalibrate_personal_baseline(
            self.user_one, "andi", activity="rest"
        )
        self.assertEqual(baseline["sample_count"], 3)
        self.assertEqual(baseline["values"], {
            "heart_rate": 80.0,
            "rmssd": 40.0,
            "sdnn": 55.0,
            "mean_eda": 3.0,
            "scr_per_min": 2.0,
        })
        self.assertEqual(len(baseline["source_session_ids"]), 3)

        for index in range(2):
            self._add_session(
                self.user_two,
                f"too-few-{index}",
                timestamp=f"2026-02-0{index + 1}T10:00:00",
            )
        with self.assertRaises(self.app_module.InsufficientPersonalBaselineError) as error:
            self.app_module.create_or_recalibrate_personal_baseline(
                self.user_two, "andi", activity="rest"
            )
        self.assertEqual(str(error.exception), self.app_module.PERSONAL_BASELINE_INSUFFICIENT_MESSAGE)

    def test_missing_features_remain_unavailable(self):
        self._add_session(self.user_one, "missing-1", heart_rate=60, rmssd=30, sdnn=40, mean_eda=None, scr_per_min=None)
        self._add_session(self.user_one, "missing-2", timestamp="2026-01-02T10:00:00", heart_rate=70, rmssd=40, sdnn=50, mean_eda=3, scr_per_min=2)
        self._add_session(self.user_one, "missing-3", timestamp="2026-01-03T10:00:00", heart_rate=80, rmssd=50, sdnn=60, mean_eda=4, scr_per_min=None)
        baseline = self.app_module.create_or_recalibrate_personal_baseline(
            self.user_one, "andi", activity="rest"
        )
        self.assertEqual(baseline["values"]["heart_rate"], 70.0)
        self.assertIsNone(baseline["values"]["mean_eda"])
        self.assertIsNone(baseline["values"]["scr_per_min"])
        self.assertEqual(baseline["feature_counts"]["mean_eda"], 2)

    def test_users_and_activity_contexts_are_never_mixed(self):
        for index in range(2):
            self._add_session(self.user_one, f"u1-{index}", timestamp=f"2026-01-0{index + 1}T10:00:00", heart_rate=70 + index * 10)
        self._add_session(self.user_two, "u2-outlier", heart_rate=999)
        with self.assertRaises(self.app_module.InsufficientPersonalBaselineError):
            self.app_module.create_or_recalibrate_personal_baseline(
                self.user_one, "andi", activity="rest"
            )
        self._add_session(self.user_one, "u1-2", timestamp="2026-01-03T10:00:00", heart_rate=90)
        for index, heart_rate in enumerate((130, 140, 150), start=1):
            self._add_session(
                self.user_one,
                f"run-{index}",
                timestamp=f"2026-02-0{index}T10:00:00",
                activity="running",
                heart_rate=heart_rate,
            )
        rest_baseline = self.app_module.create_or_recalibrate_personal_baseline(
            self.user_one, "andi", activity="rest"
        )
        running_baseline = self.app_module.create_or_recalibrate_personal_baseline(
            self.user_one, "andi", activity="running"
        )
        self.assertEqual(rest_baseline["values"]["heart_rate"], 80.0)
        self.assertEqual(running_baseline["values"]["heart_rate"], 140.0)
        self.assertTrue(all(session_id.startswith("u1-") for session_id in rest_baseline["source_session_ids"]))
        self.assertTrue(all(session_id.startswith("run-") for session_id in running_baseline["source_session_ids"]))
        self.assertNotEqual(
            self.app_module.personal_baseline_context_key("rest", "soccer"),
            self.app_module.personal_baseline_context_key("training", "soccer"),
        )

    def test_excluded_session_never_enters_baseline(self):
        for index, heart_rate in enumerate((60, 70, 80, 200), start=1):
            self._add_session(
                self.user_one,
                f"exclude-{index}",
                timestamp=f"2026-03-0{index}T10:00:00",
                heart_rate=heart_rate,
            )
        baseline = self.app_module.create_or_recalibrate_personal_baseline(
            self.user_one,
            "andi",
            activity="rest",
            exclude_session_id="exclude-4",
        )
        self.assertEqual(baseline["values"]["heart_rate"], 70.0)
        self.assertNotIn("exclude-4", baseline["source_session_ids"])

    def test_recalibration_requires_explicit_action(self):
        for index, heart_rate in enumerate((60, 70, 80), start=1):
            self._add_session(self.user_one, f"recal-{index}", timestamp=f"2026-04-0{index}T10:00:00", heart_rate=heart_rate)
        original = self.app_module.create_or_recalibrate_personal_baseline(
            self.user_one, "andi", activity="rest"
        )
        self._add_session(self.user_one, "recal-4", timestamp="2026-04-04T10:00:00", heart_rate=200)
        with self.assertRaises(self.app_module.PersonalBaselineExistsError):
            self.app_module.create_or_recalibrate_personal_baseline(
                self.user_one, "andi", activity="rest"
            )
        unchanged = self.app_module.get_personal_baseline(
            self.user_one, "andi", activity="rest"
        )
        self.assertEqual(unchanged["values"]["heart_rate"], original["values"]["heart_rate"])
        recalibrated = self.app_module.create_or_recalibrate_personal_baseline(
            self.user_one, "andi", activity="rest", recalibrate=True
        )
        self.assertEqual(recalibrated["values"]["heart_rate"], 75.0)

    def test_history_is_chronological_and_missing_values_are_not_zero(self):
        self._add_session(self.user_one, "chron-3", timestamp="2026-06-03T10:00:00", heart_rate=90, mean_eda=None)
        self._add_session(self.user_one, "chron-1", timestamp="2026-06-01T10:00:00", heart_rate=None, mean_eda=2)
        self._add_session(self.user_one, "chron-2", timestamp="2026-06-02T10:00:00", heart_rate=80, mean_eda=3)
        trends = self.app_module.get_longitudinal_measurements(
            self.user_one, "andi", range_key="all", activity="rest"
        )
        self.assertEqual(
            [record["recording_timestamp"] for record in trends["records"]],
            ["2026-06-01T10:00:00", "2026-06-02T10:00:00", "2026-06-03T10:00:00"],
        )
        self.assertIsNone(trends["records"][0]["heart_rate"])
        self.assertIsNone(trends["records"][2]["mean_eda"])
        empty = self.app_module.get_longitudinal_measurements(
            self.user_one, "nobody", range_key="all", activity="rest"
        )
        self.assertEqual(empty["records"], [])
        self.assertIn("No valid timestamped", empty["message"])

    def test_account_scoped_endpoints_and_existing_auth_guards(self):
        self._add_three_rest_sessions(self.user_one)
        with self.app_module.app.test_client() as client:
            guest = client.get("/auth/status").get_json()
            self.assertTrue(guest["browser_guest"])
            self.assertEqual(client.get("/auth/status").get_json()["user"]["id"], guest["user"]["id"])
            self.assertEqual(client.get("/physiological-trends?person=andi").get_json()["records"], [])
            self._add_session(guest["user"]["id"], "guest-recording", person="browser-person")
            self.assertEqual(client.get("/history?person=browser-person").get_json()["count"], 1)
            with self.app_module.app.test_client() as separate_browser:
                self.assertEqual(separate_browser.get("/history?person=browser-person").get_json()["count"], 0)
            self.assertEqual(client.post("/analyze", json={}).status_code, 403)
            self.assertEqual(client.post("/auth/login", json={}).status_code, 404)
            with client.session_transaction() as flask_session:
                flask_session.clear()
                flask_session["user_id"] = self.user_one
            created = client.post("/personal-baseline", json={
                "person": "andi",
                "activity": "rest",
                "recalibrate": False,
            })
            self.assertEqual(created.status_code, 200)
            analysis_smoke = client.post("/analyze", json={
                "folder_path": self.temp_dir.name,
            })
            self.assertEqual(analysis_smoke.status_code, 400)
            self.assertIn("No .txt files", analysis_smoke.get_json()["error"])
            trends = client.get("/physiological-trends", query_string={
                "person": "andi", "activity": "rest", "range": "all"
            })
            self.assertEqual(trends.status_code, 200)
            trend_data = trends.get_json()
            self.assertEqual(len(trend_data["records"]), 3)
            self.assertTrue(all(record["baseline_comparison"]["available"] for record in trend_data["records"]))
            history = client.get("/history?person=andi")
            self.assertEqual(history.status_code, 200)

        with self.app_module.app.test_client() as other_client:
            with other_client.session_transaction() as flask_session:
                flask_session["user_id"] = self.user_two
            status = other_client.get("/personal-baseline", query_string={
                "person": "andi", "activity": "rest"
            }).get_json()
            self.assertFalse(status["available"])
            self.assertEqual(status["eligible_session_count"], 0)


if __name__ == "__main__":
    unittest.main()
