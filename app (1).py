from __future__ import annotations

import io
import json
import os
import shutil
import sqlite3
import tempfile
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from flask import Flask, jsonify, render_template, request, send_file
from scipy.signal import butter, filtfilt, find_peaks, medfilt
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler
try:
    from reportlab.graphics.charts.barcharts import VerticalBarChart
    from reportlab.graphics.shapes import Drawing
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table
except ImportError:  # pragma: no cover - defensive fallback for environments without ReportLab
    VerticalBarChart = None
    Drawing = None
    colors = None
    letter = None
    getSampleStyleSheet = None
    Paragraph = None
    SimpleDocTemplate = None
    Spacer = None
    Table = None


if Drawing is None:
    def _safe_draw_chart(*args, **kwargs):
        return None
else:
    def _safe_draw_chart(chart, width, height):
        drawing = Drawing(width, height)
        drawing.add(chart)
        return drawing

app = Flask(__name__)

# ============================================================
# DATABASE CONFIGURATION
# ============================================================

DB_PATH = os.environ.get("DB_PATH", os.path.join(os.path.dirname(__file__), "physio_history.db"))


def init_database():
    """Initialize SQLite database for storing analysis history."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS analysis_session (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT UNIQUE NOT NULL,
            timestamp TEXT NOT NULL,
            folder_path TEXT,
            total_files INTEGER,
            analyzed_files INTEGER,
            active_count INTEGER,
            calm_count INTEGER,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS analysis_result (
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
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (session_id) REFERENCES analysis_session(session_id)
        )
    """)
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS chat_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            person TEXT NOT NULL,
            user_message TEXT NOT NULL,
            bot_response TEXT NOT NULL,
            context_data TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS daily_goals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            person TEXT NOT NULL,
            goal TEXT NOT NULL,
            completed INTEGER DEFAULT 0,
            goal_date TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)

    conn.commit()
    conn.close()


# Initialize the database automatically when the app module is imported.
init_database()


def get_today_date() -> str:
    """Return the current date in YYYY-MM-DD format."""
    return datetime.now().date().isoformat()


def get_daily_goals(person: str, goal_date: Optional[str] = None) -> List[Dict[str, Any]]:
    """Retrieve daily goals for a person for a given date."""
    if not person:
        return []

    date_value = goal_date or get_today_date()
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("""
        SELECT id, person, goal, completed, goal_date, created_at, updated_at
        FROM daily_goals
        WHERE person = ? AND goal_date = ?
        ORDER BY completed ASC, created_at ASC
    """, (person, date_value))
    rows = cursor.fetchall()
    conn.close()

    return [
        {
            "id": row[0],
            "person": row[1],
            "goal": row[2],
            "completed": bool(row[3]),
            "goal_date": row[4],
            "created_at": row[5],
            "updated_at": row[6],
        }
        for row in rows
    ]


def create_daily_goal(person: str, goal: str, goal_date: Optional[str] = None) -> Dict[str, Any]:
    """Create a new daily goal for a person."""
    cleaned_person = (person or "").strip()
    cleaned_goal = (goal or "").strip()
    if not cleaned_person or not cleaned_goal:
        raise ValueError("Both person and goal are required.")

    date_value = goal_date or get_today_date()
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO daily_goals (person, goal, completed, goal_date, created_at, updated_at)
        VALUES (?, ?, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    """, (cleaned_person, cleaned_goal, date_value))
    goal_id = cursor.lastrowid
    conn.commit()
    conn.close()

    return {
        "id": goal_id,
        "person": cleaned_person,
        "goal": cleaned_goal,
        "completed": False,
        "goal_date": date_value,
    }


def update_daily_goal(goal_id: int, completed: Optional[bool] = None, goal: Optional[str] = None) -> Dict[str, Any]:
    """Update an existing daily goal."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    if goal is not None:
        cursor.execute("UPDATE daily_goals SET goal = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", (goal.strip(), goal_id))
    if completed is not None:
        cursor.execute("UPDATE daily_goals SET completed = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", (1 if completed else 0, goal_id))

    conn.commit()
    cursor.execute("""
        SELECT id, person, goal, completed, goal_date, created_at, updated_at
        FROM daily_goals
        WHERE id = ?
    """, (goal_id,))
    row = cursor.fetchone()
    conn.close()

    if not row:
        raise ValueError("Goal not found.")

    return {
        "id": row[0],
        "person": row[1],
        "goal": row[2],
        "completed": bool(row[3]),
        "goal_date": row[4],
        "created_at": row[5],
        "updated_at": row[6],
    }


def save_analysis_session(session_id: str, summary: Dict[str, Any]) -> None:
    """Save analysis session summary to database."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    timestamp = datetime.now().isoformat()
    cursor.execute("""
        INSERT INTO analysis_session 
        (session_id, timestamp, folder_path, total_files, analyzed_files, active_count, calm_count)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, (
        session_id,
        timestamp,
        summary.get("folder", "uploaded files"),
        summary.get("total_txt_files", 0),
        summary.get("analyzed_files", 0),
        summary.get("active_count", 0),
        summary.get("calm_count", 0),
    ))
    
    conn.commit()
    conn.close()


def save_analysis_results(session_id: str, reports: List[Dict[str, Any]]) -> None:
    """Save individual analysis results to database."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    for r in reports:
        ecg_data = r.get("analysis", {}).get("ecg", {})
        eda_data = r.get("analysis", {}).get("eda", {})
        sub_scores = r.get("sub_scores", {})
        
        cursor.execute("""
            INSERT INTO analysis_result
            (session_id, person, file_name, tag, status, confidence, decision_score,
             heart_rate, rmssd, scr_per_min, ecg_score, eda_score, interpretation)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            session_id,
            r.get("person", "unknown"),
            r.get("file", ""),
            r.get("tag", ""),
            r.get("result", {}).get("status", "UNKNOWN"),
            r.get("result", {}).get("confidence", 0.0),
            r.get("result", {}).get("decision_score", 0.0),
            ecg_data.get("heart_rate_bpm"),
            ecg_data.get("rmssd_ms"),
            eda_data.get("scr_per_min"),
            sub_scores.get("ecg_score", 0.0),
            sub_scores.get("eda_score", 0.0),
            r.get("interpretation", ""),
        ))
    
    conn.commit()
    conn.close()


def get_history(limit: int = 50, person: Optional[str] = None) -> List[Dict[str, Any]]:
    """Retrieve analysis history from database."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    if person:
        cursor.execute("""
            SELECT ar.session_id, s.timestamp, ar.person, ar.file_name, ar.status, ar.confidence,
                   ar.heart_rate, ar.ecg_score, ar.eda_score, ar.interpretation, ar.tag, ar.decision_score
            FROM analysis_result AS ar
            JOIN analysis_session AS s ON ar.session_id = s.session_id
            WHERE ar.person = ?
            ORDER BY ar.created_at DESC
            LIMIT ?
        """, (person, limit))
    else:
        cursor.execute("""
            SELECT ar.session_id, s.timestamp, ar.person, ar.file_name, ar.status, ar.confidence,
                   ar.heart_rate, ar.ecg_score, ar.eda_score, ar.interpretation, ar.tag, ar.decision_score
            FROM analysis_result AS ar
            JOIN analysis_session AS s ON ar.session_id = s.session_id
            ORDER BY ar.created_at DESC
            LIMIT ?
        """, (limit,))
    
    rows = cursor.fetchall()
    conn.close()
    
    results = []
    for row in rows:
        results.append({
            "session_id": row[0],
            "timestamp": row[1],
            "person": row[2],
            "file_name": row[3],
            "status": row[4],
            "confidence": row[5],
            "heart_rate": row[6],
            "ecg_score": row[7],
            "eda_score": row[8],
            "interpretation": row[9],
            "tag": row[10],
            "decision_score": row[11],
        })
    
    return results


def get_person_stats(person: str) -> Dict[str, Any]:
    """Get aggregated statistics for a person from history."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    cursor.execute("""
        SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) as active_count,
            SUM(CASE WHEN status = 'CALM' THEN 1 ELSE 0 END) as calm_count,
            AVG(heart_rate) as avg_heart_rate,
            AVG(ecg_score) as avg_ecg_score,
            AVG(eda_score) as avg_eda_score,
            AVG(confidence) as avg_confidence
        FROM analysis_result
        WHERE person = ?
    """, (person,))
    
    row = cursor.fetchone()
    conn.close()
    
    if not row or row[0] == 0:
        return {"error": f"No history found for {person}"}
    
    return {
        "person": person,
        "total_analyses": row[0],
        "active_count": row[1] or 0,
        "calm_count": row[2] or 0,
        "avg_heart_rate": round(row[3], 1) if row[3] else None,
        "avg_ecg_score": round(row[4], 1) if row[4] else None,
        "avg_eda_score": round(row[5], 1) if row[5] else None,
        "avg_confidence": round(row[6], 1) if row[6] else None,
        "active_percentage": round((row[1] or 0) / row[0] * 100, 1) if row[0] > 0 else 0.0,
    }


def get_person_history_context(person: str, limit: int = 8) -> Dict[str, Any]:
    """Build a lightweight history profile to personalize generated messages."""
    if not person:
        return {
            "has_history": False,
            "history_note": "This is an initial read with limited history, so the system is using the current session context.",
            "profile": "new_user",
            "dominant_status": "MIXED",
            "trend": "stable",
        }

    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("""
        SELECT ar.status, ar.confidence, ar.decision_score, ar.ecg_score, ar.eda_score, ar.heart_rate
        FROM analysis_result AS ar
        WHERE ar.person = ?
        ORDER BY ar.created_at DESC
        LIMIT ?
    """, (person, limit))
    rows = cursor.fetchall()
    conn.close()

    if not rows:
        return {
            "has_history": False,
            "history_note": "This is an initial read with limited history, so the system is using the current session context.",
            "profile": "new_user",
            "dominant_status": "MIXED",
            "trend": "stable",
        }

    recent = list(reversed(rows))
    statuses = [row[0] for row in recent]
    confident_vals = [float(row[1]) for row in recent if row[1] is not None]
    decision_vals = [float(row[2]) for row in recent if row[2] is not None]
    ecg_vals = [float(row[3]) for row in recent if row[3] is not None]
    eda_vals = [float(row[4]) for row in recent if row[4] is not None]
    heart_vals = [float(row[5]) for row in recent if row[5] is not None]

    recovery_like = sum(1 for s in statuses if s in {"Recovery", "Normal", "Focused"})
    stress_like = sum(1 for s in statuses if s in {"Fatigued", "High Stress", "Overtrained", "Possible Risk"})
    recovery_ratio = recovery_like / len(statuses)
    stress_ratio = stress_like / len(statuses)
    avg_confidence = float(np.mean(confident_vals)) if confident_vals else 0.0
    avg_decision = float(np.mean(decision_vals)) if decision_vals else 0.0
    avg_ecg = float(np.mean(ecg_vals)) if ecg_vals else 0.0
    avg_eda = float(np.mean(eda_vals)) if eda_vals else 0.0
    avg_hr = float(np.mean(heart_vals)) if heart_vals else 0.0

    trend = "stable"
    if len(recent) >= 2:
        delta = (recent[-1][2] or 0.0) - (recent[0][2] or 0.0)
        if delta > 0.06:
            trend = "worsening"
        elif delta < -0.06:
            trend = "improving"

    if recovery_ratio >= 0.6:
        dominant_status = "Recovery"
        profile = "calm"
    elif stress_ratio >= 0.6:
        dominant_status = "High Stress"
        profile = "active"
    else:
        dominant_status = "Mixed"
        profile = "mixed"

    if profile == "calm":
        history_note = (
            f"You have mostly stayed in a steady recovery pattern across {len(recent)} recent sessions, so any new strain stands out more."
        )
    elif profile == "active":
        history_note = (
            f"Your recent history has leaned toward strain, so the system is treating this session as part of an ongoing workload pattern."
        )
    else:
        history_note = (
            f"Your recent history is mixed, so the system is treating this session as part of a changing pattern rather than a single event."
        )

    if trend == "worsening":
        history_note += " The latest trend is moving upward."
    elif trend == "improving":
        history_note += " The latest trend is improving."

    return {
        "has_history": True,
        "history_note": history_note,
        "profile": profile,
        "dominant_status": dominant_status,
        "trend": trend,
        "session_count": len(recent),
        "avg_confidence": round(avg_confidence, 2),
        "avg_decision": round(avg_decision, 3),
        "avg_ecg": round(avg_ecg, 2),
        "avg_eda": round(avg_eda, 2),
        "avg_heart_rate": round(avg_hr, 1),
    }


def save_chat_message(person: str, user_message: str, bot_response: str, context_data: Optional[Dict[str, Any]] = None) -> None:
    """Save a chat exchange to the database."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    context_json = json.dumps(context_data or {})
    cursor.execute("""
        INSERT INTO chat_history (person, user_message, bot_response, context_data)
        VALUES (?, ?, ?, ?)
    """, (person, user_message, bot_response, context_json))
    conn.commit()
    conn.close()


def get_recent_chat_history(person: str, limit: int = 5) -> List[Dict[str, Any]]:
    """Retrieve recent chat history for a person."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("""
        SELECT user_message, bot_response, created_at
        FROM chat_history
        WHERE person = ?
        ORDER BY created_at DESC
        LIMIT ?
    """, (person, limit))
    rows = cursor.fetchall()
    conn.close()
    return [{
        "user": row[0],
        "bot": row[1],
        "timestamp": row[2]
    } for row in reversed(rows)]


def get_person_signal_timeline(person: str, limit: int = 12) -> Dict[str, Any]:
    """Return local, chronological signal facts for chatbot reasoning."""
    rows = get_history(limit=limit, person=person)
    if not rows:
        return {"has_data": False, "records": []}

    records = list(reversed(rows))

    def nums(key: str) -> List[float]:
        return [float(r[key]) for r in records if r.get(key) is not None]

    hr_vals = nums("heart_rate")
    ecg_vals = nums("ecg_score")
    eda_vals = nums("eda_score")
    decision_vals = nums("decision_score")
    latest = records[-1]

    def delta(values: List[float]) -> float:
        return float(values[-1] - values[0]) if len(values) >= 2 else 0.0

    active_count = sum(1 for r in records if r.get("status") in {"Fatigued", "High Stress", "Overtrained", "Possible Risk"})
    calm_count = sum(1 for r in records if r.get("status") in {"Recovery", "Normal", "Focused"})

    drivers = []
    latest_hr = latest.get("heart_rate")
    latest_ecg = latest.get("ecg_score")
    latest_eda = latest.get("eda_score")
    if latest_hr is not None and float(latest_hr) >= 100:
        drivers.append(f"heart rate is elevated at {float(latest_hr):.0f} bpm")
    if latest_ecg is not None and float(latest_ecg) >= 45:
        drivers.append(f"ECG deviation is high ({float(latest_ecg):.0f}/100)")
    if latest_eda is not None and float(latest_eda) >= 45:
        drivers.append(f"EDA activation is high ({float(latest_eda):.0f}/100)")
    if latest.get("status") in {"Fatigued", "High Stress", "Overtrained", "Possible Risk"} and not drivers:
        drivers.append(f"the model classified the latest session as {latest.get('status')}")

    return {
        "has_data": True,
        "records": records,
        "latest": latest,
        "count": len(records),
        "active_count": active_count,
        "calm_count": calm_count,
        "active_ratio": active_count / max(len(records), 1),
        "avg_hr": round(float(np.mean(hr_vals)), 1) if hr_vals else None,
        "avg_ecg": round(float(np.mean(ecg_vals)), 1) if ecg_vals else None,
        "avg_eda": round(float(np.mean(eda_vals)), 1) if eda_vals else None,
        "hr_delta": round(delta(hr_vals), 1),
        "ecg_delta": round(delta(ecg_vals), 1),
        "eda_delta": round(delta(eda_vals), 1),
        "decision_delta": round(delta(decision_vals), 3),
        "drivers": drivers,
    }


def build_chatbot_context(person: str, age: int = 0, gender: str = "", sport: str = "", activity: str = "") -> Dict[str, Any]:
    """Build a rich context for the chatbot from user's physiological data and history."""
    stats = get_person_stats(person)
    history = get_person_history_context(person, limit=10)
    recent_chat = get_recent_chat_history(person, limit=3)
    signal_timeline = get_person_signal_timeline(person, limit=12)
    recovery_info = get_recovery_recommendation(sport or activity or "training", age or 0) if (sport or activity) else None
    
    context = {
        "person": person,
        "age": age or None,
        "gender": gender or None,
        "sport": sport or None,
        "activity": activity or None,
        "stats": stats if "error" not in stats else None,
        "profile": history.get("profile", "new_user"),
        "trend": history.get("trend", "stable"),
        "has_history": history.get("has_history", False),
        "history": history,
        "signals": signal_timeline,
        "recovery_info": recovery_info,
        "recent_chat": recent_chat,
    }
    
    if context["stats"]:
        total = context["stats"].get("total_analyses", 0)
        avg_hr = context["stats"].get("avg_heart_rate", 0)
        dominant_state = history.get("dominant_status", "Mixed")
        context["summary"] = (
            f"{person} has {total} analyses on file. "
            f"Recent trend points to {dominant_state.lower()} with avg HR {avg_hr:.0f} bpm."
        )
    else:
        context["summary"] = f"This is {person}'s first interaction."
    
    return context


def generate_chatbot_response(user_message: str, context: Dict[str, Any]) -> str:
    """Generate a personalized, intelligent chatbot response based on user input and context."""
    msg_lower = user_message.lower().strip()
    person = context.get("person", "")
    profile = context.get("profile", "mixed")
    trend = context.get("trend", "stable")
    has_history = context.get("has_history", False)
    stats = context.get("stats")
    sport = context.get("sport", "")
    activity = context.get("activity", "")
    age = context.get("age")
    
    # Greeting and intent detection
    if any(word in msg_lower for word in ["hello", "hi", "hey", "how are you"]):
        if has_history:
            if profile == "calm":
                return f"Hi {person}! I see you've been pretty calm lately. How are you feeling today? Anything new with your routine?"
            elif profile == "active":
                return f"Hi {person}! I notice you've been quite active recently. Ready to check how the last session went?"
            else:
                return f"Hi {person}! Nice to see you. What would you like to know about your recent patterns?"
        else:
            return f"Hi {person}! Welcome. I'm here to help you understand your physiological data. What questions do you have?"
    
    # Trend inquiries
    if any(word in msg_lower for word in ["trend", "improving", "getting worse", "pattern", "changing"]):
        if not has_history:
            return f"Not enough history yet. Once you have a few more sessions, I can show you trends and patterns."
        if trend == "improving":
            return f"Good news! Your recent trend is improving. {profile.capitalize()} baseline person like you trending upward is encouraging. Keep up whatever you're doing."
        elif trend == "worsening":
            return f"I'm noticing a slight upward drift in your signals. Since you usually stay {profile}, this is worth paying attention to. Are you experiencing more stress or changes in routine?"
        else:
            return f"Your pattern has been stable. That's reassuring and consistent with your typical {profile} profile."
    
    # Activity and recovery questions
    if any(word in msg_lower for word in ["recover", "recovery", "rest", "should i", "when can i"]):
        if sport:
            recovery_info = get_recovery_recommendation(sport, age or 0)
            hours = recovery_info.get("recovery_hours", 24)
            desc = recovery_info.get("recovery_description", "")
            return f"For {sport}, I recommend {hours} hours of recovery. {desc}"
        else:
            if profile == "active":
                return f"Based on your active profile, aim for 24-36 hours between intense sessions. Focus on sleep and hydration."
            else:
                return f"Standard recovery guidance: get good sleep, stay hydrated, and avoid stacking multiple high-stress events together."
    
    # Heart rate and metrics
    if any(word in msg_lower for word in ["heart rate", "hr", "bpm", "heart"]):
        if stats and "avg_heart_rate" in stats:
            avg_hr = stats.get("avg_heart_rate")
            if age and age < 18:
                return f"Your average HR is {avg_hr} bpm, which is normal for someone your age. At rest, aim for 60-100 bpm."
            elif age and age < 30:
                return f"Your baseline HR is {avg_hr} bpm. That's normal for an active young adult. During exercise, higher is expected."
            else:
                return f"Your average HR sits at {avg_hr} bpm. That's solid for your age and activity level."
        else:
            return "I don't have enough heart rate data yet. Upload a few sessions and I can give you better insights."
    
    # Stress and activation
    if any(word in msg_lower for word in ["stress", "anxious", "calm", "relaxed", "active"]):
        if profile == "calm":
            return f"You naturally tend toward a calm state. If you're seeing activation, that's a signal worth investigating — maybe new stress, activity, or sleep disruption?"
        elif profile == "active":
            return f"Your baseline is more on the active side, so some elevation is normal. Are you training, under pressure, or not getting enough rest?"
        else:
            return f"Your signals are mixed, which suggests your activation level depends a lot on what you're doing. Tell me about your schedule or activity."
    
    # Recommendations and next steps
    if any(word in msg_lower for word in ["what should i", "recommend", "suggest", "advice", "help"]):
        if trend == "worsening":
            return f"Focus on sleep, hydration, and stress management this week. Reduce high-intensity activities if possible. Check back in a couple days to see if things settle."
        elif profile == "calm":
            return f"Keep doing what you're doing. Your calm baseline is solid. Just maintain consistent sleep and activity patterns."
        elif sport:
            return f"Since you play {sport}, make sure you're getting adequate recovery between sessions. Monitor how you feel day-to-day and adjust intensity if needed."
        else:
            return f"Monitor your sessions regularly, track what affects your signals (sleep, stress, activity), and let me know if patterns shift."
    
    # Default intelligent response
    if has_history:
        return f"I understand. Based on your {profile} profile and {trend} trend, I think the key is consistency. What specifically are you curious about?"
    else:
        return f"That's a good question. Upload a few sessions first so I can learn your baseline, then I'll be able to give you more personalized insights."


def build_adaptive_feedback(
    history_context: Dict[str, Any],
    label: str,
    trend: str,
    anomalies: int,
    activity: str = "",
    sport: str = "",
    metric_notes: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Create more natural, history-aware forecast and recommendations."""
    metric_notes = metric_notes or []
    history_context = history_context or {}
    has_history = bool(history_context.get("has_history"))

    if not has_history:
        default_forecast = (
            "This is an early read, so the system is using the current session pattern to guide the next step."
        )
        default_recommendations = [
            "Keep monitoring across a few sessions to build a more stable profile.",
            "Use the same routine and compare the next session to this one.",
        ]
        return {"forecast": default_forecast, "recommendations": default_recommendations, "personalized_note": default_forecast}

    profile = history_context.get("profile", "mixed")
    dominant_status = history_context.get("dominant_status", "MIXED")
    recent_trend = history_context.get("trend", "stable")
    base_note = history_context.get("history_note", "")

    if label == "Good":
        if recent_trend == "improving":
            forecast = (
                f"Your recent history is improving, so this good reading feels like a positive continuation rather than a one-off event."
            )
        elif profile == "calm":
            forecast = (
                f"Because your history has usually stayed calm, this good reading fits your usual pattern and looks reassuring."
            )
        elif profile == "active":
            forecast = (
                f"Your history suggests you are often active, so this reading looks more like a normal workload response than a warning."
            )
        else:
            forecast = (
                "Your recent pattern is mixed, but the current result still fits a generally steady overall profile."
            )
        recommendations = [
            "Keep the routine that has been working and stay consistent with recovery habits.",
            "Continue checking in regularly so the system can learn your normal rhythm over time.",
        ]
        if recent_trend == "worsening":
            recommendations.append("Pay attention to stressors and recovery this week, since your trend has started to drift.")
    elif label == "Caution":
        if profile == "calm":
            forecast = (
                "Your history has usually stayed calm, so this cautionary shift is meaningful and worth responding to early."
            )
        elif recent_trend == "worsening":
            forecast = (
                "Your recent history shows a rising pattern, so this cautionary read is consistent with a developing strain."
            )
        else:
            forecast = (
                "The current pattern is a bit more mixed than usual, so it is worth treating this as a signal to slow down and monitor closely."
            )
        recommendations = [
            "Reduce avoidable stressors and give the body more recovery time over the next few days.",
            "Track sleep, hydration, and activity so the next session can be compared more intelligently.",
            "If the pattern keeps showing up, consider a lower-load week.",
        ]
    else:
        if profile == "calm":
            forecast = (
                "Since your history has usually stayed calm, this stronger signal stands out more and should be treated seriously."
            )
        elif dominant_status == "ACTIVE":
            forecast = (
                "Your history already points to an active baseline, so this current shift looks like a meaningful escalation rather than a random fluctuation."
            )
        else:
            forecast = (
                "Your recent pattern is not following the same rhythm as before, so this deserves a more careful response."
            )
        recommendations = [
            "Prioritize rest and reduce pressure on the body for the next several days.",
            "Review recent triggers and avoid stacking high-stress or hard sessions back-to-back.",
            "Increase monitoring so the system can distinguish a temporary spike from a longer drift.",
        ]

    if activity:
        recommendations.append(f"Keep the activity context in mind, especially if {activity} is part of your normal routine.")
    if sport:
        recommendations.append(f"Use your sport context to pace recovery before the next {sport} session.")

    if metric_notes:
        forecast = forecast + " " + f"The signal change is most visible through {', '.join(metric_notes[:2])}."

    personalized_note = " ".join([base_note, forecast]).strip()
    return {
        "forecast": forecast,
        "recommendations": recommendations,
        "personalized_note": personalized_note,
    }

# ============================================================
# SETTINGS
# ============================================================

DEFAULT_FOLDER   = os.environ.get("DEFAULT_FOLDER", "")
BASELINE_KEYWORD = "calm"

N_ESTIMATORS = 200
RANDOM_STATE  = 42

MIN_POPULATION_BASELINE = 2
CALM_THRESHOLD = -0.15

CHANNEL_ECG: Optional[str] = "A1"
CHANNEL_EDA: Optional[str] = "A2"

CLINICAL = {
    "heart_rate_high":  110.0,   # default resting ceiling when no activity context
    "heart_rate_low":    45.0,
    "rmssd_low":         15.0,
    "scr_per_min_high":  5.0,
}

WELLNESS_STATE_ORDER = [
    "Recovery",
    "Normal",
    "Focused",
    "Fatigued",
    "High Stress",
    "Overtrained",
    "Possible Risk",
]

WELLNESS_STATE_META = {
    "Recovery": {"color": "green", "wellness_level": "recovery"},
    "Normal": {"color": "cyan", "wellness_level": "normal"},
    "Focused": {"color": "cyan", "wellness_level": "focused"},
    "Fatigued": {"color": "amber", "wellness_level": "fatigued"},
    "High Stress": {"color": "amber", "wellness_level": "high_stress"},
    "Overtrained": {"color": "red", "wellness_level": "overtrained"},
    "Possible Risk": {"color": "red", "wellness_level": "possible_risk"},
}


def classify_wellness_state(report: Dict[str, Any], activity: str = "", sport: str = "") -> Dict[str, Any]:
    """Translate the model and clinical signals into a fuller wellness assessment."""
    result = report.get("result", {}) or {}
    decision_score = result.get("decision_score", report.get("decision_score"))
    ml_active = bool(result.get("ml_active", report.get("is_active", False)))
    clinical_active = bool(result.get("clinical_active", False))
    clinical_flags = list(result.get("clinical_flags", report.get("clinical_flags", [])) or [])
    hr_intel = result.get("hr_intelligence") or report.get("hr_intelligence")

    analysis = report.get("analysis", {}) or {}
    ecg = analysis.get("ecg", {}) or {}
    eda = analysis.get("eda", {}) or {}
    hr = ecg.get("heart_rate_bpm")
    rmssd = ecg.get("rmssd_ms")
    scr = eda.get("scr_per_min")

    severe_flag = len(clinical_flags) >= 3 or (clinical_active and len(clinical_flags) >= 2)
    if severe_flag or (hr_intel and hr_intel.get("status") in ("too_high", "elevated") and len(clinical_flags) >= 2):
        status = "Possible Risk"
    elif clinical_active and len(clinical_flags) >= 2:
        status = "Overtrained"
    elif clinical_active or (hr_intel and hr_intel.get("status") in ("too_high", "elevated")):
        status = "High Stress"
    elif hr_intel and hr_intel.get("status") == "too_low":
        status = "Fatigued"
    elif decision_score is not None:
        if decision_score > 0.20:
            status = "Recovery"
        elif decision_score > 0.05:
            status = "Normal"
        elif decision_score > -0.06:
            status = "Focused"
        elif decision_score > -0.15:
            status = "High Stress"
        else:
            status = "Overtrained"
    elif hr is not None and hr >= 105:
        status = "High Stress"
    elif hr is not None and hr <= 50:
        status = "Fatigued"
    elif scr is not None and scr >= 5.0:
        status = "High Stress"
    elif rmssd is not None and rmssd < 15:
        status = "Fatigued"
    else:
        status = "Normal"

    meta = WELLNESS_STATE_META.get(status, WELLNESS_STATE_META["Normal"])
    return {
        "status": status,
        "color": meta["color"],
        "wellness_level": meta["wellness_level"],
    }

# Expected heart-rate ranges by what the person is doing.
# Same bpm can be normal during sport but alarming while sleeping.
ACTIVITY_HR_PROFILES: Dict[str, Dict[str, Any]] = {
    "sleep": {
        "label": "Sleeping",
        "hr_typical_min": 40, "hr_typical_max": 65,
        "hr_high_alert": 80, "hr_low_alert": 35,
    },
    "rest": {
        "label": "Resting / calm",
        "hr_typical_min": 50, "hr_typical_max": 85,
        "hr_high_alert": 100, "hr_low_alert": 40,
    },
    "sitting": {
        "label": "Sitting / light desk work",
        "hr_typical_min": 55, "hr_typical_max": 90,
        "hr_high_alert": 105, "hr_low_alert": 45,
    },
    "walking": {
        "label": "Walking",
        "hr_typical_min": 70, "hr_typical_max": 110,
        "hr_high_alert": 125, "hr_low_alert": 55,
    },
    "training": {
        "label": "Training / exercise",
        "hr_typical_min": 100, "hr_typical_max": 155,
        "hr_high_alert": 185, "hr_low_alert": 70,
    },
    "basketball": {
        "label": "Playing basketball",
        "hr_typical_min": 110, "hr_typical_max": 170,
        "hr_high_alert": 195, "hr_low_alert": 75,
    },
    "soccer": {
        "label": "Playing soccer",
        "hr_typical_min": 120, "hr_typical_max": 175,
        "hr_high_alert": 200, "hr_low_alert": 75,
    },
    "running": {
        "label": "Running",
        "hr_typical_min": 120, "hr_typical_max": 175,
        "hr_high_alert": 200, "hr_low_alert": 70,
    },
    "cycling": {
        "label": "Cycling",
        "hr_typical_min": 105, "hr_typical_max": 165,
        "hr_high_alert": 190, "hr_low_alert": 65,
    },
    "swimming": {
        "label": "Swimming",
        "hr_typical_min": 100, "hr_typical_max": 160,
        "hr_high_alert": 185, "hr_low_alert": 65,
    },
    "tennis": {
        "label": "Playing tennis",
        "hr_typical_min": 105, "hr_typical_max": 165,
        "hr_high_alert": 190, "hr_low_alert": 70,
    },
    "volleyball": {
        "label": "Playing volleyball",
        "hr_typical_min": 100, "hr_typical_max": 160,
        "hr_high_alert": 185, "hr_low_alert": 70,
    },
    "weightlifting": {
        "label": "Weightlifting",
        "hr_typical_min": 90, "hr_typical_max": 140,
        "hr_high_alert": 170, "hr_low_alert": 55,
    },
    "yoga": {
        "label": "Yoga",
        "hr_typical_min": 60, "hr_typical_max": 100,
        "hr_high_alert": 115, "hr_low_alert": 45,
    },
    "walking_sport": {
        "label": "Walking (active)",
        "hr_typical_min": 75, "hr_typical_max": 115,
        "hr_high_alert": 130, "hr_low_alert": 55,
    },
    "competition": {
        "label": "Competition / match",
        "hr_typical_min": 115, "hr_typical_max": 180,
        "hr_high_alert": 205, "hr_low_alert": 75,
    },
    "unknown": {
        "label": "Unknown activity (resting rules)",
        "hr_typical_min": 50, "hr_typical_max": 90,
        "hr_high_alert": 110, "hr_low_alert": 40,
    },
}

SPORT_ALIASES: Dict[str, str] = {
    "basketball": "basketball",
    "basket": "basketball",
    "bb": "basketball",
    "soccer": "soccer",
    "football": "soccer",
    "running": "running",
    "run": "running",
    "jog": "running",
    "cycling": "cycling",
    "bike": "cycling",
    "cycle": "cycling",
    "swimming": "swimming",
    "swim": "swimming",
    "tennis": "tennis",
    "volleyball": "volleyball",
    "volley": "volleyball",
    "weightlifting": "weightlifting",
    "weights": "weightlifting",
    "gym": "weightlifting",
    "yoga": "yoga",
    "walking": "walking_sport",
    "training": "training",
    "workout": "training",
    "exercise": "training",
    "competition": "competition",
    "match": "competition",
    "game": "competition",
}


def normalize_sport_key(sport: str) -> str:
    key = sport.strip().lower().replace("-", " ").replace("_", " ")
    if key in SPORT_ALIASES:
        return SPORT_ALIASES[key]
    for alias, canonical in SPORT_ALIASES.items():
        if alias in key.split():
            return canonical
    return key if key in ACTIVITY_HR_PROFILES else ""


def resolve_activity_context(
    activity: str = "",
    sport: str = "",
    tag: str = "",
) -> str:
    """Pick the best activity profile for contextual heart-rate intelligence."""
    activity_l = activity.strip().lower()
    sport_key = normalize_sport_key(sport)
    tag_l = tag.strip().lower()

    if sport_key and sport_key in ACTIVITY_HR_PROFILES:
        return sport_key

    activity_map = {
        "sleep": "sleep", "sleeping": "sleep", "nap": "sleep", "bed": "sleep",
        "rest": "rest", "resting": "rest", "relax": "rest", "calm": "rest",
        "sit": "sitting", "sitting": "sitting", "desk": "sitting", "work": "sitting", "study": "sitting",
        "walk": "walking", "walking": "walking",
        "train": "training", "training": "training", "workout": "training",
        "exercise": "training", "sport": "training", "play": "training", "playing": "training",
        "competition": "competition", "match": "competition", "game": "competition",
    }
    for term, ctx in activity_map.items():
        if term in activity_l:
            return ctx

    tag_map = {
        "sleep": "sleep", "calm": "rest", "rest": "rest",
        "stress": "rest", "active": "training",
        "train": "training", "training": "training", "sport": "training",
    }
    for term, ctx in tag_map.items():
        if term in tag_l:
            return ctx

    if sport.strip():
        return "training"

    return "unknown"


def evaluate_contextual_heart_rate(
    heart_rate_bpm: float,
    context_key: str,
) -> Dict[str, Any]:
    """Explain whether a heart rate is normal for the current activity context."""
    profile = ACTIVITY_HR_PROFILES.get(context_key, ACTIVITY_HR_PROFILES["unknown"])
    hr = float(heart_rate_bpm)
    t_min = profile["hr_typical_min"]
    t_max = profile["hr_typical_max"]
    high_alert = profile["hr_high_alert"]
    low_alert = profile["hr_low_alert"]
    label = profile["label"]

    if hr < low_alert:
        status = "too_low"
        is_concerning = True
        verdict = "unusually low"
        color = "amber"
    elif hr > high_alert:
        status = "too_high"
        is_concerning = True
        verdict = "unusually high"
        color = "red"
    elif hr > t_max:
        status = "elevated"
        is_concerning = context_key in ("sleep", "rest", "sitting", "unknown")
        verdict = "elevated but may be acceptable" if not is_concerning else "too high for this context"
        color = "amber" if is_concerning else "cyan"
    elif hr < t_min:
        status = "below_typical"
        is_concerning = context_key in ("training", "basketball", "soccer", "running", "competition")
        verdict = "lower than typical during activity" if is_concerning else "slightly low"
        color = "amber" if is_concerning else "green"
    else:
        status = "normal"
        is_concerning = False
        verdict = "normal for this context"
        color = "green"

    sleep_profile = ACTIVITY_HR_PROFILES["sleep"]
    sport_example = ACTIVITY_HR_PROFILES.get("basketball", ACTIVITY_HR_PROFILES["training"])

    if status == "normal":
        message = (
            f"{hr:.0f} bpm is {verdict} while {label.lower()} "
            f"(typical range {t_min}–{t_max} bpm)."
        )
    elif is_concerning:
        if context_key in ("sleep", "rest", "sitting", "unknown") and hr >= 100:
            message = (
                f"{hr:.0f} bpm is {verdict} while {label.lower()} "
                f"(expected about {t_min}–{t_max} bpm). "
                f"The same heart rate would be normal during basketball "
                f"(about {sport_example['hr_typical_min']}–{sport_example['hr_typical_max']} bpm)."
            )
        else:
            message = (
                f"{hr:.0f} bpm is {verdict} while {label.lower()} "
                f"(expected about {t_min}–{t_max} bpm)."
            )
    else:
        message = (
            f"{hr:.0f} bpm is slightly outside the typical range for {label.lower()} "
            f"({t_min}–{t_max} bpm), but still within an acceptable zone."
        )

    contrast = (
        f"While sleeping, ~{sleep_profile['hr_typical_max']} bpm is already high; "
        f"during basketball, ~{sport_example['hr_typical_min']}–{sport_example['hr_typical_max']} bpm is common."
    )

    return {
        "context_key": context_key,
        "context_label": label,
        "heart_rate_bpm": round(hr, 1),
        "typical_min": t_min,
        "typical_max": t_max,
        "high_alert": high_alert,
        "low_alert": low_alert,
        "status": status,
        "verdict": verdict,
        "is_concerning": is_concerning,
        "color": color,
        "message": message,
        "contrast_note": contrast,
    }

RISK_ZONE_THRESHOLDS = {
    "low": {
        "min": 0.0,
        "max": 30.0,
        "label": "Low",
    },
    "moderate": {
        "min": 30.0,
        "max": 60.0,
        "label": "Moderate",
    },
    "high": {
        "min": 60.0,
        "max": 100.0,
        "label": "High",
    },
}


def map_pattern_risk_zone(score: float) -> Tuple[str, str]:
    if score < RISK_ZONE_THRESHOLDS["moderate"]["min"]:
        return "Low", "low"
    if score < RISK_ZONE_THRESHOLDS["high"]["min"]:
        return "Moderate", "moderate"
    return "High", "high"


def calculate_pattern_confidence(
    avg_iso_score: float,
    final_risk_score: float,
    anomalies: int,
    trend: str,
) -> float:
    iso_strength = float(np.clip(abs(avg_iso_score) * 160.0, 0.0, 60.0))
    trend_bonus = 10.0 if trend == "worsening" else 5.0 if trend == "improving" else 0.0
    anomaly_bonus = float(np.clip(anomalies * 8.0, 0.0, 24.0))
    alignment_bonus = float(np.clip(final_risk_score * 0.1, 0.0, 10.0))
    confidence = 25.0 + iso_strength + trend_bonus + anomaly_bonus + alignment_bonus
    return round(float(np.clip(confidence, 0.0, 100.0)), 1)


def build_confidence_breakdown(
    avg_iso_score: float,
    trend: str,
    anomalies: int,
) -> Dict[str, Any]:
    model_score = float(np.clip(abs(avg_iso_score) * 1.2 * 40.0, 0.0, 70.0))
    trend_score = 18.0 if trend == "worsening" else 10.0 if trend == "improving" else 6.0
    anomaly_score = float(np.clip(anomalies * 10.0, 0.0, 24.0))
    total = model_score + trend_score + anomaly_score

    if total <= 0.0:
        return {
            "model_signal": 0.0,
            "trend_drift": 0.0,
            "anomaly_pattern": 0.0,
            "reason_summary": ["Model signal is stable", "Trend is stable"],
        }

    breakdown = {
        "model_signal": round(float(model_score / total * 100.0), 1),
        "trend_drift": round(float(trend_score / total * 100.0), 1),
        "anomaly_pattern": round(float(anomaly_score / total * 100.0), 1),
    }
    total_pct = breakdown["model_signal"] + breakdown["trend_drift"] + breakdown["anomaly_pattern"]
    diff = round(100.0 - total_pct, 1)
    if abs(diff) >= 0.1:
        breakdown["model_signal"] = round(breakdown["model_signal"] + diff, 1)

    parts = []
    if breakdown["model_signal"] > 0:
        parts.append(f"{breakdown['model_signal']}% from model signal")
    if breakdown["trend_drift"] > 0:
        parts.append(f"{breakdown['trend_drift']}% from trend drift")
    if breakdown["anomaly_pattern"] > 0:
        parts.append(f"{breakdown['anomaly_pattern']}% from anomaly pattern")

    if not parts:
        parts = ["Signals are stable across model and trend."]

    return {
        "model_signal": breakdown["model_signal"],
        "trend_drift": breakdown["trend_drift"],
        "anomaly_pattern": breakdown["anomaly_pattern"],
        "reason_summary": parts,
    }


INTENSITY_META: Dict[str, Dict[str, Any]] = {
    "low": {
        "label": "Low",
        "color": "cyan",
        "recovery_factor": 0.65,
        "description": "Light training load — body recovers quickly.",
    },
    "optimal": {
        "label": "Optimal",
        "color": "green",
        "recovery_factor": 1.0,
        "description": "Productive training zone — good fitness benefit with manageable fatigue.",
    },
    "hard": {
        "label": "Hard",
        "color": "amber",
        "recovery_factor": 1.3,
        "description": "High workload — schedule extra rest and hydration.",
    },
    "very_hard": {
        "label": "Very hard",
        "color": "red",
        "recovery_factor": 1.6,
        "description": "Very demanding session — prioritize recovery before the next intense workout.",
    },
}

# Calories per minute thresholds by sport (estimated from heart rate + duration).
SPORT_CALORIE_THRESHOLDS: Dict[str, Dict[str, float]] = {
    "default":       {"low_max": 3.5, "optimal_max": 6.0, "hard_max": 8.5},
    "basketball":    {"low_max": 4.0, "optimal_max": 7.0, "hard_max": 9.5},
    "soccer":        {"low_max": 4.5, "optimal_max": 7.5, "hard_max": 10.5},
    "running":       {"low_max": 5.0, "optimal_max": 8.0, "hard_max": 11.0},
    "cycling":       {"low_max": 3.5, "optimal_max": 6.5, "hard_max": 9.0},
    "swimming":      {"low_max": 4.0, "optimal_max": 7.0, "hard_max": 9.5},
    "tennis":        {"low_max": 3.5, "optimal_max": 6.5, "hard_max": 9.0},
    "volleyball":    {"low_max": 3.0, "optimal_max": 5.5, "hard_max": 8.0},
    "weightlifting": {"low_max": 2.5, "optimal_max": 5.0, "hard_max": 7.0},
    "yoga":          {"low_max": 1.5, "optimal_max": 3.0, "hard_max": 4.5},
    "walking_sport": {"low_max": 2.0, "optimal_max": 4.0, "hard_max": 6.0},
    "training":      {"low_max": 3.5, "optimal_max": 6.5, "hard_max": 9.0},
    "competition":   {"low_max": 4.5, "optimal_max": 8.0, "hard_max": 11.5},
}


def estimate_weight_kg(age: int = 16, gender: str = "") -> float:
    if age <= 0:
        age = 16
    if gender.strip().lower() == "female":
        return 52.0 if age < 18 else 62.0
    return 58.0 if age < 18 else 75.0


def estimate_calories_burned(
    heart_rate_bpm: float,
    duration_minutes: float,
    age: int = 16,
    weight_kg: Optional[float] = None,
    gender: str = "",
) -> Dict[str, float]:
    """Estimate session calories from average heart rate (Keytel-style formula)."""
    hr = float(heart_rate_bpm)
    if age <= 0:
        age = 16
    weight = float(weight_kg or estimate_weight_kg(age, gender))
    gender_l = gender.strip().lower()

    if gender_l == "female":
        calories_per_minute = (-20.4022 + (0.4472 * hr) - (0.1263 * weight) + (0.074 * age)) / 4.184
    else:
        calories_per_minute = (-55.0969 + (0.6309 * hr) + (0.1988 * weight) + (0.2017 * age)) / 4.184

    calories_per_minute = max(1.0, float(calories_per_minute))
    duration = max(float(duration_minutes), 0.5)
    return {
        "calories_per_minute": round(calories_per_minute, 1),
        "calories_total": round(calories_per_minute * duration, 1),
        "duration_minutes": round(duration, 1),
    }


def classify_training_intensity(
    calories_per_minute: float,
    sport: str = "",
) -> str:
    sport_key = normalize_sport_key(sport) or "default"
    thresholds = SPORT_CALORIE_THRESHOLDS.get(sport_key, SPORT_CALORIE_THRESHOLDS["default"])
    cpm = float(calories_per_minute)

    if cpm < thresholds["low_max"]:
        return "low"
    if cpm < thresholds["optimal_max"]:
        return "optimal"
    if cpm < thresholds["hard_max"]:
        return "hard"
    return "very_hard"


def build_training_load(
    heart_rate_bpm: float,
    duration_minutes: float,
    sport: str = "",
    activity: str = "",
    age: int = 0,
    gender: str = "",
) -> Dict[str, Any]:
    """Classify training as Low / Optimal / Hard / Very hard based on estimated calories."""
    context_key = resolve_activity_context(activity, sport, "")
    rest_like = context_key in ("sleep", "rest", "sitting", "unknown")
    active_like = not rest_like and (
        bool(sport.strip())
        or context_key in ("training", "walking", "competition")
        or any(term in activity.lower() for term in ["train", "exercise", "sport", "play", "competition"])
    )

    calorie_info = estimate_calories_burned(
        heart_rate_bpm,
        duration_minutes,
        age=age,
        gender=gender,
    )
    intensity_key = classify_training_intensity(calorie_info["calories_per_minute"], sport)
    intensity = INTENSITY_META[intensity_key]
    sport_key = normalize_sport_key(sport) or context_key if context_key not in ("unknown",) else "training"
    thresholds = SPORT_CALORIE_THRESHOLDS.get(sport_key, SPORT_CALORIE_THRESHOLDS["default"])

    recovery_base = get_recovery_recommendation(sport or context_key, age)
    adjusted_hours = int(round(recovery_base["recovery_hours"] * intensity["recovery_factor"]))

    gauge_pct = float(np.clip(
        (calorie_info["calories_per_minute"] / max(thresholds["hard_max"], 1.0)) * 100.0,
        8.0,
        100.0,
    ))

    message = (
        f"Estimated {calorie_info['calories_total']:.0f} kcal "
        f"({calorie_info['calories_per_minute']:.1f} kcal/min) — "
        f"{intensity['label']} intensity for {recovery_base.get('sport') or sport or activity or 'this session'}."
    )

    return {
        "is_training_session": active_like,
        "intensity_key": intensity_key,
        "intensity_label": intensity["label"],
        "intensity_color": intensity["color"],
        "intensity_description": intensity["description"],
        "calories_total": calorie_info["calories_total"],
        "calories_per_minute": calorie_info["calories_per_minute"],
        "duration_minutes": calorie_info["duration_minutes"],
        "heart_rate_bpm": round(float(heart_rate_bpm), 1),
        "thresholds": thresholds,
        "gauge_percent": round(gauge_pct, 1),
        "recovery_hours_base": recovery_base["recovery_hours"],
        "recovery_hours_adjusted": adjusted_hours,
        "message": message,
        "levels": [
            {"key": k, "label": v["label"], "active": k == intensity_key}
            for k, v in INTENSITY_META.items()
        ],
    }


def get_recovery_recommendation(
    sport: str,
    age: int = 0,
    training_load: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    sport = sport.strip().lower()
    
    recovery_map = {
        "basketball": {"hours": 48, "description": "Basketball is high-intensity with rapid direction changes. Recovery: 48 hours recommended."},
        "soccer": {"hours": 48, "description": "Soccer demands sustained high intensity and field coverage. Recovery: 48 hours recommended."},
        "running": {"hours": 36, "description": "Running impact requires muscle and joint recovery. Recovery: 36-48 hours recommended."},
        "cycling": {"hours": 36, "description": "Cycling builds leg fatigue; recovery helps prevent overuse. Recovery: 36 hours recommended."},
        "swimming": {"hours": 24, "description": "Swimming is low-impact but demands full-body endurance. Recovery: 24 hours recommended."},
        "tennis": {"hours": 36, "description": "Tennis combines sprints and rapid transitions. Recovery: 36 hours recommended."},
        "volleyball": {"hours": 24, "description": "Volleyball requires explosive movements but with breaks. Recovery: 24-36 hours recommended."},
        "weightlifting": {"hours": 48, "description": "Weightlifting causes muscle microtrauma. Recovery: 48-72 hours (especially if targeting same muscle groups)."},
        "yoga": {"hours": 12, "description": "Yoga is typically low-intensity. Recovery: 12-24 hours or same-day follow-up acceptable."},
        "walking": {"hours": 6, "description": "Walking is low-impact. Recovery: Minimal (6-12 hours) or can repeat daily."},
        "training": {"hours": 36, "description": "General training recovery: 36-48 hours recommended between high-intensity sessions."},
        "competition": {"hours": 48, "description": "Competition typically involves peak effort. Recovery: 48 hours + full rest recommended."},
    }
    
    recovery_info = recovery_map.get(sport, {
        "hours": 24,
        "description": f"Sport \"{sport}\" recovery: typically 24-36 hours recommended. Adjust based on intensity."
    })
    
    age_adjustment = ""
    if age > 50:
        age_adjustment = f" For age {age}, extend recovery time by 25-50% and prioritize sleep and hydration."
    elif age < 18:
        age_adjustment = f" At age {age}, younger athletes typically recover faster, but proper rest is still essential."
    
    recovery_text = recovery_info["description"] + age_adjustment
    recovery_hours = recovery_info["hours"]

    if training_load and training_load.get("is_training_session"):
        recovery_hours = int(training_load.get("recovery_hours_adjusted", recovery_hours))
        recovery_text += (
            f" Training intensity: {training_load.get('intensity_label', 'Unknown')} "
            f"({training_load.get('calories_total', 0):.0f} kcal estimated)."
        )
    
    return {
        "sport": sport or None,
        "recovery_hours": recovery_hours,
        "recovery_description": recovery_text,
        "training_load": training_load,
    }


def attach_training_loads_to_reports(
    reports: List[Dict[str, Any]],
    age: int = 0,
    gender: str = "",
    sport: str = "",
    activity: str = "",
) -> Optional[Dict[str, Any]]:
    """Compute calorie-based training intensity for each report; return session aggregate."""
    loads: List[Dict[str, Any]] = []
    for report in reports:
        hr = report.get("analysis", {}).get("ecg", {}).get("heart_rate_bpm")
        if hr is None:
            continue
        duration = float(report.get("duration_minutes") or 1.0)
        load = build_training_load(hr, duration, sport=sport, activity=activity, age=age, gender=gender)
        report["training_load"] = load
        if load.get("is_training_session"):
            loads.append(load)

    if not loads:
        return None

    dominant = max(loads, key=lambda x: x["calories_total"])
    return {
        "intensity_key": dominant["intensity_key"],
        "intensity_label": dominant["intensity_label"],
        "intensity_color": dominant["intensity_color"],
        "intensity_description": dominant["intensity_description"],
        "calories_total": round(float(np.mean([l["calories_total"] for l in loads])), 1),
        "calories_per_minute": round(float(np.mean([l["calories_per_minute"] for l in loads])), 1),
        "duration_minutes": round(float(np.mean([l["duration_minutes"] for l in loads])), 1),
        "recovery_hours_adjusted": dominant["recovery_hours_adjusted"],
        "message": dominant["message"],
        "levels": dominant["levels"],
        "gauge_percent": dominant["gauge_percent"],
        "is_training_session": True,
        "sessions_count": len(loads),
    }


def build_personalized_context(
    age: int = 0,
    gender: str = "",
    sport: str = "",
    activity: str = "",
    label: str = "Good",
    trend: str = "stable",
    anomalies: int = 0,
    training_load: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    gender = gender.strip().lower()
    sport = sport.strip().title()
    activity = activity.strip().lower()

    notes = []
    if age > 0:
        if age < 18:
            notes.append(f"Age {age} suggests a youthful baseline, where resting anomalies can be more easily influenced by activity.")
        elif age < 30:
            notes.append(f"Age {age} fits a young-adult profile; occasional training spikes are expected, but persistent anomalies deserve attention.")
        elif age < 50:
            notes.append(f"Age {age} is typical for active adults, so contextualizing sessions with sport and workload helps separate normal load from anomaly.")
        elif age < 65:
            notes.append(f"Age {age} may be more sensitive to recovery needs, so repeated aberrant ECG/EDA responses should be watched closely.")
        else:
            notes.append(f"Age {age} is an older-adult profile; even moderate trends may require more cautious follow-up.")

    if gender:
        notes.append(f"Reported gender: {gender}. This helps the system contextualize general signal expectations.")

    recovery_info = get_recovery_recommendation(sport, age, training_load=training_load)
    if sport:
        notes.append(f"As someone who plays {sport}, elevated heart and skin activity can reflect athletic load rather than only clinical risk.")
        notes.append(recovery_info["recovery_description"])

    if training_load and training_load.get("is_training_session"):
        notes.append(
            f"Training load: {training_load['intensity_label']} "
            f"({training_load['calories_total']:.0f} kcal estimated from heart rate)."
        )
        notes.append(training_load.get("intensity_description", ""))

    if activity:
        if any(term in activity for term in ["rest", "sleep", "sit", "work"]):
            notes.append(f"Current activity: {activity}. Elevated signals during rest may be more meaningful than during exercise.")
        else:
            notes.append(f"Current activity: {activity}. Active movement or training can increase ECG/EDA values, so compare against an active baseline.")

    if anomalies >= 2:
        notes.append("The last sessions show repeated anomalies, so this pattern is likely meaningful rather than a one-time fluctuation.")
    elif anomalies == 1:
        notes.append("A single anomaly is present; if you were exercising or under stress, some of this may be activity-related.")
    else:
        notes.append("No strong anomalies were detected in the most recent sessions, suggesting this is more likely normal variation.")

    if trend == "worsening":
        notes.append("The trend is worsening, so use these demographic and activity cues to decide whether to rest or reduce load.")
    elif trend == "improving":
        notes.append("The trend is improving, which is encouraging; keep monitoring how activity and recovery affect the signal.")
    else:
        notes.append("The trend is stable, so this session should be interpreted together with your age, gender and activity context.")

    context_message = " ".join(notes)
    return {
        "age": age if age > 0 else None,
        "gender": gender or None,
        "sport": sport or None,
        "activity": activity or None,
        "context_message": context_message,
        "context_reasons": notes,
        "recovery_info": recovery_info,
        "training_load": training_load,
    }


def compute_context_adjustment(
    activity: str,
    sport: str,
    anomalies: int,
    trend: str,
) -> Tuple[float, str]:
    activity = activity.strip().lower()
    sport = sport.strip().lower()
    note_parts = []
    adjustment = 1.0

    active_terms = ["exercise", "training", "run", "bike", "cycle", "workout", "sport", "play"]
    rest_terms = ["rest", "sleep", "sit", "desk", "stationary", "relax"]

    if any(term in activity for term in active_terms) or any(term in sport for term in active_terms):
        adjustment = 0.92 if anomalies > 0 else 0.98
        note_parts.append("Activity context suggests this may be training-related, so the model interprets some elevation as workload rather than only risk.")
    elif any(term in activity for term in rest_terms):
        adjustment = 1.08 if anomalies > 0 else 1.02
        note_parts.append("Rest or low-activity context makes an anomaly more noteworthy for the model.")
    else:
        if activity or sport:
            note_parts.append("No strong activity tag was found, so the model relies mainly on the session pattern and trend.")

    if sport:
        note_parts.append(f"The sport context ({sport}) is used to make the model's signal interpretation more conservative when appropriate.")

    if trend == "worsening" and anomalies > 0:
        note_parts.append("Because the pattern is worsening with anomalies, the model is more sensitive to signal drift.")
    elif trend == "improving" and anomalies == 0:
        note_parts.append("A positive trend reduces the chance that a single session anomaly is a concerning signal.")

    return adjustment, " ".join(note_parts)


PATTERN_ARCHETYPES: Dict[str, Dict[str, Any]] = {
    "stable_baseline": {
        "label": "Stable baseline",
        "color": "green",
        "icon": "✅",
    },
    "positive_trajectory": {
        "label": "Improving trajectory",
        "color": "green",
        "icon": "📈",
    },
    "athletic_load": {
        "label": "Athletic load pattern",
        "color": "cyan",
        "icon": "🏃",
    },
    "early_warning": {
        "label": "Early warning",
        "color": "amber",
        "icon": "⚠️",
    },
    "stress_drift": {
        "label": "Stress drift",
        "color": "amber",
        "icon": "🌊",
    },
    "recovery_deficit": {
        "label": "Recovery deficit",
        "color": "red",
        "icon": "🔋",
    },
    "concerning_drift": {
        "label": "Concerning drift",
        "color": "red",
        "icon": "🚨",
    },
    "mixed_anomaly": {
        "label": "Mixed anomaly pattern",
        "color": "amber",
        "icon": "🔀",
    },
}


def _signal_alignment(
    heart_delta: float,
    ecg_delta: float,
    eda_delta: float,
) -> Tuple[str, str]:
    """Check whether physiological metrics are moving together or diverging."""
    rising = sum(1 for d in (heart_delta, ecg_delta, eda_delta) if d > 0.5)
    falling = sum(1 for d in (heart_delta, ecg_delta, eda_delta) if d < -0.5)
    if rising >= 2 and falling == 0:
        return "aligned_rising", "Heart, ECG, and EDA signals are rising together — a coherent stress or load pattern."
    if falling >= 2 and rising == 0:
        return "aligned_falling", "Multiple signals are declining together — a coherent recovery or calming pattern."
    if rising >= 1 and falling >= 1:
        return "divergent", "Signals are moving in different directions, which can mean mixed activity context or noise."
    return "stable", "Signal levels are relatively stable across recent sessions."


def classify_pattern_archetype(
    *,
    anomalies: int,
    trend: str,
    sport: str,
    activity: str,
    heart_delta: float,
    ecg_delta: float,
    eda_delta: float,
    avg_hr: float,
    context_key: str,
    hr_intel: Optional[Dict[str, Any]],
    is_sports_mode: bool,
) -> str:
    rest_like = context_key in ("sleep", "rest", "sitting", "unknown")
    hr_concerning = bool(hr_intel and hr_intel.get("is_concerning"))

    if anomalies == 0 and trend == "improving":
        return "positive_trajectory"
    if anomalies == 0 and trend == "stable":
        return "stable_baseline"

    if is_sports_mode and sport and not hr_concerning and anomalies <= 1 and trend != "worsening":
        return "athletic_load"

    if is_sports_mode and sport and (anomalies >= 1 or heart_delta > 5) and trend == "worsening":
        return "recovery_deficit"

    if rest_like and (anomalies >= 2 or (anomalies >= 1 and trend == "worsening")):
        return "concerning_drift"

    if rest_like and (eda_delta > 0.15 or ecg_delta > 0.8) and trend == "worsening":
        return "stress_drift"

    if anomalies == 1 and trend == "worsening":
        return "early_warning"

    if anomalies >= 2:
        return "mixed_anomaly"

    if trend == "worsening":
        return "early_warning"

    return "stable_baseline"


def build_pattern_intelligence(
    *,
    last_n: List[Dict[str, Any]],
    anomalies: int,
    trend: str,
    label: str,
    heart_delta: float,
    ecg_delta: float,
    eda_delta: float,
    avg_hearts: List[float],
    avg_decisions: List[float],
    activity: str,
    sport: str,
    age: int,
    gender: str,
    adjusted_risk_score: float,
    avg_iso_score: float,
    model_intelligence_note: str,
    is_sports_mode: bool,
) -> Dict[str, Any]:
    """Synthesize an intelligent pattern read from multi-session trends."""
    context_key = resolve_activity_context(activity, sport, "")
    avg_hr = float(np.mean(avg_hearts)) if avg_hearts else 0.0
    latest_hr = float(avg_hearts[-1]) if avg_hearts else avg_hr
    hr_intel_latest = evaluate_contextual_heart_rate(latest_hr, context_key) if latest_hr > 0 else None
    hr_intel_avg = evaluate_contextual_heart_rate(avg_hr, context_key) if avg_hr > 0 else None

    archetype_key = classify_pattern_archetype(
        anomalies=anomalies,
        trend=trend,
        sport=sport,
        activity=activity,
        heart_delta=heart_delta,
        ecg_delta=ecg_delta,
        eda_delta=eda_delta,
        avg_hr=avg_hr,
        context_key=context_key,
        hr_intel=hr_intel_latest,
        is_sports_mode=is_sports_mode,
    )
    archetype = PATTERN_ARCHETYPES.get(archetype_key, PATTERN_ARCHETYPES["stable_baseline"])
    alignment_key, alignment_note = _signal_alignment(heart_delta, ecg_delta, eda_delta)

    insights: List[str] = []
    if hr_intel_latest:
        insights.append(hr_intel_latest["message"])
    if alignment_note:
        insights.append(alignment_note)
    if model_intelligence_note:
        insights.append(model_intelligence_note)

    active_ratio_trend = "stable"
    if len(last_n) >= 2:
        first_active = (last_n[0].get("active_count", 0) / max(last_n[0].get("files", 1), 1))
        last_active = (last_n[-1].get("active_count", 0) / max(last_n[-1].get("files", 1), 1))
        if last_active - first_active > 0.15:
            active_ratio_trend = "rising"
            insights.append(
                f"Active classifications rose from {first_active*100:.0f}% to {last_active*100:.0f}% of files across evaluated sessions."
            )
        elif first_active - last_active > 0.15:
            active_ratio_trend = "falling"
            insights.append(
                f"Active classifications fell from {first_active*100:.0f}% to {last_active*100:.0f}% — signals may be settling."
            )

    if avg_iso_score < -0.05:
        insights.append(
            f"IsolationForest scores the recent window as atypical (avg score {avg_iso_score:.3f})."
        )
    elif avg_iso_score > 0.05:
        insights.append(
            f"IsolationForest considers recent sessions within the person's historical norm (avg score {avg_iso_score:.3f})."
        )

    headlines = {
        "stable_baseline": "Recent sessions look consistent with this person's historical pattern.",
        "positive_trajectory": "Signals are improving — the current pattern supports recovery or reduced load.",
        "athletic_load": "Elevated metrics likely reflect training load rather than a health alarm.",
        "early_warning": "One or two signals are shifting — worth monitoring before the next session.",
        "stress_drift": "Resting signals are drifting upward, which may reflect accumulating stress or poor recovery.",
        "recovery_deficit": "Recent sessions suggest incomplete recovery from athletic load.",
        "concerning_drift": "Multiple anomalies during low activity — this pattern deserves closer attention.",
        "mixed_anomaly": "Repeated anomalies across sessions — the pattern is unlikely to be random noise.",
    }

    priority_actions = {
        "stable_baseline": "Keep the current routine and re-check after the next 2–3 sessions.",
        "positive_trajectory": "Maintain recovery habits; note what changed when signals improved.",
        "athletic_load": "Schedule rest per sport recovery guidance before the next hard session.",
        "early_warning": "Reduce intensity this week and compare the next session against today's baseline.",
        "stress_drift": "Prioritize sleep, hydration, and lower evening stimulation for 3–5 days.",
        "recovery_deficit": "Take a lighter training block and allow full recovery hours before competing again.",
        "concerning_drift": "Avoid high stressors, increase monitoring frequency, and seek professional guidance if this persists.",
        "mixed_anomaly": "Track triggers (sleep, workload, sport intensity) and avoid stacking hard sessions back-to-back.",
    }

    headline = headlines.get(archetype_key, headlines["stable_baseline"])
    priority_action = priority_actions.get(archetype_key, priority_actions["stable_baseline"])

    intel_confidence = float(np.clip(
        40.0
        + (abs(avg_iso_score) * 80.0)
        + (anomalies * 12.0)
        + (10.0 if trend != "stable" else 0.0)
        + (8.0 if alignment_key.startswith("aligned") else 0.0),
        35.0,
        95.0,
    ))

    session_intel = []
    for sess in last_n:
        hr = float(sess.get("avg_heart_rate") or 0.0)
        if hr <= 0:
            continue
        sess_hr = evaluate_contextual_heart_rate(hr, context_key)
        session_intel.append({
            "timestamp": sess.get("timestamp"),
            "heart_rate_bpm": round(hr, 1),
            "verdict": sess_hr.get("verdict"),
            "color": sess_hr.get("color"),
            "is_concerning": sess_hr.get("is_concerning"),
            "anomaly_flag": bool(sess.get("anomaly_flag")),
        })

    return {
        "archetype": archetype_key,
        "archetype_label": archetype["label"],
        "archetype_icon": archetype["icon"],
        "color": archetype["color"],
        "headline": headline,
        "summary": (
            f"{archetype['label']}: {label} outlook with {trend} trend, "
            f"{anomalies} anomal{'y' if anomalies == 1 else 'ies'} in the last {len(last_n)} sessions, "
            f"risk {adjusted_risk_score:.0f}/100."
        ),
        "insights": insights[:6],
        "priority_action": priority_action,
        "intelligence_confidence": round(intel_confidence, 1),
        "signal_alignment": alignment_key,
        "signal_alignment_note": alignment_note,
        "active_ratio_trend": active_ratio_trend,
        "context_key": context_key,
        "context_label": ACTIVITY_HR_PROFILES.get(context_key, ACTIVITY_HR_PROFILES["unknown"])["label"],
        "latest_hr_intelligence": hr_intel_latest,
        "average_hr_intelligence": hr_intel_avg,
        "session_hr_intelligence": session_intel,
    }


def generate_ai_insights(
    reports: List[Dict[str, Any]],
    summary: Dict[str, Any],
    age: int = 0,
    gender: str = "",
    sport: str = "",
    activity: str = "",
) -> Dict[str, Any]:
    """Create a concise AI insights summary from analysis results."""
    total = len(reports)
    active = sum(1 for r in reports if r.get("result", {}).get("is_active"))
    calm = total - active
    active_ratio = round((active / total) * 100.0, 1) if total else 0.0

    state_counts = summary.get("wellness_counts", {})
    top_states = sorted(
        ((state, count) for state, count in state_counts.items() if count),
        key=lambda item: item[1],
        reverse=True,
    )[:3]

    top_people = []
    for person in summary.get("people", []):
        files = person.get("files", 0)
        active_files = person.get("active", 0)
        if files:
            active_ratio_person = round((active_files / files) * 100.0, 1)
            top_people.append({
                "person": person.get("name"),
                "files": files,
                "active_ratio": active_ratio_person,
                "calm": person.get("calm", 0),
            })
    top_people.sort(key=lambda item: item["active_ratio"], reverse=True)

    driver_counts = {}
    for report in reports:
        for driver in report.get("sub_scores", {}).get("top_drivers", []):
            name = driver.get("label")
            if name:
                driver_counts[name] = driver_counts.get(name, 0) + 1
    top_drivers = sorted(driver_counts.items(), key=lambda item: item[1], reverse=True)[:3]

    messages: List[str] = []
    if total == 0:
        messages.append("No analysis results are available to generate AI insights.")
    else:
        if active_ratio >= 60.0:
            messages.append(
                f"{active_ratio}% of analyzed sessions are ACTIVE, which suggests a strong training or stress load pattern."
            )
        elif active_ratio <= 30.0:
            messages.append(
                f"Most sessions ({100.0 - active_ratio:.1f}%) are CALM, indicating a stable baseline for the current data set."
            )
        else:
            messages.append(
                f"The dataset is mixed: {active_ratio}% active and {100.0 - active_ratio:.1f}% calm states."
            )

        if top_states:
            state_summary = ", ".join(f"{name}={count}" for name, count in top_states)
            messages.append(f"Top wellness states in the analysis are {state_summary}.")

        if top_people:
            names = [f"{p['person']} ({p['active_ratio']}% active)" for p in top_people[:2]]
            messages.append(
                f"Most active individuals in this analysis are {', '.join(names)}."
            )

        if top_drivers:
            driver_summary = ", ".join(f"{name} ({count})" for name, count in top_drivers)
            messages.append(f"Top signal drivers are {driver_summary}.")

        if sport:
            messages.append(
                f"Sport context is set to '{sport}', so heart-rate and recovery guidance are interpreted with that activity in mind."
            )
        elif activity:
            messages.append(
                f"Activity context is set to '{activity}', which adjusts how the model evaluates heart-rate and recovery signals."
            )

        if age > 0:
            messages.append(
                f"Demographic context: age={age}{', gender=' + gender if gender else ''}."
            )

    recommendations: List[str] = []
    if total:
        if active_ratio >= 60.0:
            recommendations.append("Consider prioritizing recovery, hydration, and low-intensity days when possible.")
        elif active_ratio <= 30.0:
            recommendations.append("Continue the calm baseline and keep monitoring for any changes.")
        else:
            recommendations.append("Balance active sessions with recovery and review the top signal drivers for the strongest trends.")

        recommendations.append("Use the AI insights as a supplement to your existing coaching or wellbeing plan, not as a medical diagnosis.")

    return {
        "total_reports": total,
        "active_reports": active,
        "calm_reports": calm,
        "active_ratio_percent": active_ratio,
        "top_states": [{"state": name, "count": count} for name, count in top_states],
        "top_people": top_people[:3],
        "top_drivers": [{"driver": name, "occurrences": count} for name, count in top_drivers],
        "messages": messages,
        "recommendations": recommendations,
    }


# ============================================================
# DISCLAIMER
# ============================================================

USER_DATA_DISCLAIMER = {
    "title": "Disclaimer — User Data",
    "version": "1.0",
    "sections": [
        {
            "heading": "Local Data Processing",
            "text": (
                "This application processes physiological signals (ECG/EDA) directly on your device. "
                "No data is sent to any external server. "
                "The .txt files are uploaded only to the local server's temporary memory "
                "and are automatically deleted after analysis."
            ),
        },
        {
            "heading": "Research Purpose Only",
            "text": (
                "The analysis is for research and informational purposes only. "
                "The results (CALM / ACTIVE) are generated from statistical models and "
                "DO NOT constitute a medical diagnosis. "
                "Do not use this software for clinical decisions."
            ),
        },
        {
            "heading": "File Storage",
            "text": (
                "Uploaded files are NOT retained after analysis. "
                "After the processing is complete, all uploaded data "
                "is permanently deleted from the system (shutil.rmtree)."
            ),
        },
        {
            "heading": "Person Identification",
            "text": (
                "Person names are extracted automatically from the file name "
                "(e.g., andi_calm.txt → 'andi'). "
                "Ensure that files do not contain unnecessary identifying information "
                "in their names."
            ),
        },
        {
            "heading": "Not a Medical Device",
            "text": (
                "This software is not a certified medical device. "
                "Anthropic and the authors of this application bear no "
                "legal liability for the use of its results."
            ),
        },
    ],
}


# ============================================================
# FEATURES
# ============================================================

ECG_FEATURES = [
    "heart_rate_bpm", "sdnn_ms", "rmssd_ms",
    "ecg_range", "ecg_std", "rpeaks_per_min",
]

EDA_FEATURES = [
    "eda_mean_raw", "eda_std_raw", "tonic_mean", "tonic_std",
    "phasic_mean", "phasic_std", "scr_count", "scr_per_min",
    "scr_mean_amplitude", "eda_range",
]

FEATURE_ORDER = ["has_ecg", "has_eda"] + ECG_FEATURES + EDA_FEATURES

FEATURE_LABELS: Dict[str, str] = {
    "heart_rate_bpm":     "Heart Rate",
    "sdnn_ms":            "HRV (SDNN)",
    "rmssd_ms":           "HRV (RMSSD)",
    "ecg_range":          "ECG Range",
    "ecg_std":            "ECG Noise",
    "rpeaks_per_min":     "R-peaks/min",
    "eda_mean_raw":       "EDA Level",
    "eda_std_raw":        "EDA Variability",
    "tonic_mean":         "Tonic (SCL)",
    "tonic_std":          "Tonic Variation",
    "phasic_mean":        "Phasic (SCR)",
    "phasic_std":         "Phasic Variation",
    "scr_count":          "SCR Count",
    "scr_per_min":        "SCR Rate",
    "scr_mean_amplitude": "SCR Amplitude",
    "eda_range":          "EDA Range",
}


# ============================================================
# DATA STRUCTURES
# ============================================================

@dataclass
class SignalData:
    sensor_name: str
    label: str
    column_index: int
    raw: np.ndarray


@dataclass
class OpenSignalsData:
    file_path: str
    sampling_rate: int
    columns: List[str]
    labels: List[str]
    sensors: List[str]
    signal_map: Dict[str, SignalData]
    matrix: np.ndarray


# ============================================================
# FILE PARSING
# ============================================================

def parse_opensignals_file(file_path: str) -> OpenSignalsData:
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"File not found: {file_path}")

    header_json = None
    data_lines: List[str] = []

    with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
        in_data = False
        for line in f:
            stripped = line.strip()
            if stripped.startswith("# {") or stripped.startswith("#{"):
                try:
                    header_json = json.loads(stripped[2:].strip())
                except json.JSONDecodeError as exc:
                    raise ValueError(f"Could not parse OpenSignals JSON header: {exc}") from exc
            elif stripped == "# EndOfHeader":
                in_data = True
            elif in_data and stripped:
                data_lines.append(stripped)

    if header_json is None:
        raise ValueError("OpenSignals metadata header not found.")
    if not data_lines:
        raise ValueError("No signal data found after # EndOfHeader.")

    device_id = list(header_json.keys())[0]
    meta      = header_json[device_id]

    sampling_rate = int(meta["sampling rate"])
    columns       = list(meta["column"])
    labels        = list(meta["label"])
    sensors       = list(meta["sensor"])

    rows: List[List[float]] = []
    expected_len = len(columns)
    for line in data_lines:
        parts = line.split()
        if len(parts) < expected_len:
            continue
        try:
            rows.append([float(x) for x in parts[:expected_len]])
        except ValueError:
            continue

    if not rows:
        raise ValueError("No valid numeric rows found.")

    matrix = np.asarray(rows, dtype=np.float64)

    signal_map: Dict[str, SignalData] = {}
    for label, sensor_name in zip(labels, sensors):
        if label not in columns:
            continue
        col_idx = columns.index(label)
        signal_map[label] = SignalData(
            sensor_name=str(sensor_name),
            label=label,
            column_index=col_idx,
            raw=matrix[:, col_idx].copy(),
        )

    return OpenSignalsData(
        file_path=file_path,
        sampling_rate=sampling_rate,
        columns=columns,
        labels=labels,
        sensors=sensors,
        signal_map=signal_map,
        matrix=matrix,
    )


# ============================================================
# PERSON / TAG EXTRACTION
# ============================================================

def extract_person_and_tag(filename: str) -> Tuple[str, str]:
    stem = os.path.splitext(filename)[0].lower()
    if "_" in stem:
        parts  = stem.split("_", 1)
        person = parts[0].strip()
        tag    = parts[1].strip()
    else:
        person = stem
        tag    = "unknown"
    return person, tag


# ============================================================
# SENSOR DETECTION
# ============================================================

def normalize_sensor_name(name: str) -> str:
    return name.strip().upper().replace(" ", "").replace("-", "").replace("_", "")


def first_available_signal(parsed: OpenSignalsData, exclude: set) -> Optional[SignalData]:
    for label in ["A1", "A2", "A3", "A4", "A5", "A6"]:
        if label in exclude:
            continue
        if label in parsed.signal_map:
            return parsed.signal_map[label]
    return None


def detect_sensors(parsed: OpenSignalsData) -> Dict[str, SignalData]:
    detected: Dict[str, SignalData] = {}

    if CHANNEL_ECG and CHANNEL_ECG in parsed.signal_map:
        detected["ECG"] = parsed.signal_map[CHANNEL_ECG]
    if CHANNEL_EDA and CHANNEL_EDA in parsed.signal_map:
        detected["EDA"] = parsed.signal_map[CHANNEL_EDA]

    if "ECG" not in detected or "EDA" not in detected:
        for sig in parsed.signal_map.values():
            s = normalize_sensor_name(sig.sensor_name)
            if "ECG" not in detected and "ECG" in s:
                detected["ECG"] = sig
            elif "EDA" not in detected and ("EDA" in s or "GSR" in s):
                detected["EDA"] = sig

    fname = os.path.basename(parsed.file_path).lower()
    if "ECG" not in detected and "ecg" in fname:
        candidate = first_available_signal(parsed, exclude=set())
        if candidate is not None:
            detected["ECG"] = candidate
    if "EDA" not in detected and ("eda" in fname or "gsr" in fname):
        exclude = {detected["ECG"].label} if "ECG" in detected else set()
        candidate = first_available_signal(parsed, exclude=exclude)
        if candidate is not None:
            detected["EDA"] = candidate

    return detected


# ============================================================
# SIGNAL HELPERS
# ============================================================

def butter_filter(
    signal: np.ndarray,
    fs: float,
    lowcut: Optional[float] = None,
    highcut: Optional[float] = None,
    order: int = 4,
) -> np.ndarray:
    nyq = 0.5 * fs
    if lowcut is None and highcut is None:
        return signal.copy()
    if lowcut is not None and highcut is not None:
        low  = max(lowcut / nyq, 1e-6)
        high = min(highcut / nyq, 0.999999)
        if not (0 < low < high < 1):
            raise ValueError("Invalid bandpass settings.")
        b, a = butter(order, [low, high], btype="band")
    elif lowcut is not None:
        low = max(lowcut / nyq, 1e-6)
        if not (0 < low < 1):
            raise ValueError("Invalid highpass setting.")
        b, a = butter(order, low, btype="high")
    else:
        high = min(highcut / nyq, 0.999999)
        if not (0 < high < 1):
            raise ValueError("Invalid lowpass setting.")
        b, a = butter(order, high, btype="low")
    return filtfilt(b, a, signal)


def safe_zscore(x: np.ndarray) -> np.ndarray:
    std = np.std(x)
    if std < 1e-12:
        return np.zeros_like(x)
    return (x - np.mean(x)) / std


def robust_range(x: np.ndarray) -> float:
    return float(np.percentile(x, 95) - np.percentile(x, 5))


def downsample_signal(signal: np.ndarray, target_points: int = 400) -> List[float]:
    if len(signal) <= target_points:
        return [round(float(v), 4) for v in signal]
    indices = np.linspace(0, len(signal) - 1, target_points, dtype=int)
    return [round(float(signal[i]), 4) for i in indices]


# ============================================================
# ECG PROCESSING
# ============================================================

def estimate_ecg_quality(signal: np.ndarray, peaks: np.ndarray, fs: int) -> str:
    if peaks.size < max(3, int(signal.size / fs * 0.8)):
        return "low"
    amp = np.percentile(signal, 95) - np.percentile(signal, 5)
    if amp < 0.5:
        return "low"
    return "moderate" if amp < 2.0 else "good"


def process_ecg(raw: np.ndarray, fs: int) -> Dict[str, Any]:
    if raw.size < fs * 5:
        raise ValueError("ECG too short — need at least 5 seconds.")

    filtered = butter_filter(raw, fs, lowcut=0.5, highcut=40.0, order=4)
    norm     = safe_zscore(filtered)

    distance = max(1, int(0.3 * fs))
    peaks, _ = find_peaks(norm, distance=distance, prominence=0.5)
    if peaks.size < 3:
        peaks, _ = find_peaks(norm, distance=distance, prominence=0.2)
    if peaks.size < 3:
        raise ValueError("Not enough ECG peaks detected.")

    rr_sec = np.diff(peaks) / fs
    rr_sec = rr_sec[(rr_sec > 0.3) & (rr_sec < 2.0)]
    if rr_sec.size < 2:
        raise ValueError("Not enough valid RR intervals.")

    heart_rate      = 60.0 / np.mean(rr_sec)
    sdnn_ms         = float(np.std(rr_sec, ddof=1) * 1000.0) if rr_sec.size > 1 else 0.0
    rmssd_ms        = float(np.sqrt(np.mean(np.square(np.diff(rr_sec)))) * 1000.0) if rr_sec.size > 2 else 0.0
    amplitude_range = robust_range(filtered)
    signal_std      = float(np.std(filtered))
    peaks_per_min   = float(peaks.size / (raw.size / fs) * 60.0)

    return {
        "heart_rate_bpm":  round(float(heart_rate), 3),
        "sdnn_ms":         round(sdnn_ms, 3),
        "rmssd_ms":        round(rmssd_ms, 3),
        "ecg_range":       round(amplitude_range, 3),
        "ecg_std":         round(signal_std, 3),
        "rpeaks_per_min":  round(peaks_per_min, 3),
        "quality":         estimate_ecg_quality(norm, peaks, fs),
        "waveform":        downsample_signal(filtered, 500),
        "peak_indices":    [int(round(i / len(filtered) * 500)) for i in peaks.tolist()],
    }


# ============================================================
# EDA PROCESSING
# ============================================================

def estimate_eda_quality(raw: np.ndarray, phasic: np.ndarray) -> str:
    if float(np.std(raw)) < 0.1:
        return "low"
    if float(np.std(phasic)) < 0.05:
        return "moderate"
    return "good"


def process_eda(raw: np.ndarray, fs: int) -> Dict[str, Any]:
    if raw.size < fs * 10:
        raise ValueError("EDA too short — need at least 10 seconds.")

    low = butter_filter(raw, fs, highcut=5.0, order=4)

    k = int(fs * 0.25)
    if k % 2 == 0: k += 1
    k = max(k, 3)
    smooth = medfilt(low, kernel_size=k)

    tonic_k = int(fs * 2.0)
    if tonic_k % 2 == 0: tonic_k += 1
    tonic_k = max(tonic_k, 3)
    tonic   = medfilt(smooth, kernel_size=tonic_k)
    phasic  = smooth - tonic

    prominence   = max(np.std(phasic) * 0.5, 0.5)
    min_distance = max(1, int(1.0 * fs))
    peaks, _     = find_peaks(phasic, distance=min_distance, prominence=prominence)
    scr_amps     = phasic[peaks] if peaks.size > 0 else np.array([], dtype=float)
    duration_min = raw.size / fs / 60.0

    return {
        "eda_mean_raw":       round(float(np.mean(raw)), 3),
        "eda_std_raw":        round(float(np.std(raw)), 3),
        "tonic_mean":         round(float(np.mean(tonic)), 3),
        "tonic_std":          round(float(np.std(tonic)), 3),
        "phasic_mean":        round(float(np.mean(phasic)), 3),
        "phasic_std":         round(float(np.std(phasic)), 3),
        "scr_count":          int(peaks.size),
        "scr_per_min":        round(float(peaks.size / duration_min), 3) if duration_min > 0 else 0.0,
        "scr_mean_amplitude": round(float(np.mean(scr_amps)), 3) if scr_amps.size else 0.0,
        "eda_range":          round(robust_range(smooth), 3),
        "quality":            estimate_eda_quality(raw, phasic),
        "waveform_raw":       downsample_signal(smooth, 400),
        "waveform_tonic":     downsample_signal(tonic, 400),
        "waveform_phasic":    downsample_signal(phasic, 400),
    }


# ============================================================
# FEATURE VECTOR
# ============================================================

def build_feature_vector(
    ecg_features: Optional[Dict[str, Any]],
    eda_features: Optional[Dict[str, Any]],
) -> Tuple[np.ndarray, Dict[str, float]]:
    values: Dict[str, float] = {name: 0.0 for name in FEATURE_ORDER}

    if ecg_features is not None:
        values["has_ecg"] = 1.0
        for k in ECG_FEATURES:
            values[k] = float(ecg_features[k])

    if eda_features is not None:
        values["has_eda"] = 1.0
        for k in EDA_FEATURES:
            values[k] = float(eda_features[k])

    vec = np.array([values[name] for name in FEATURE_ORDER], dtype=np.float64)
    return vec, values


# ============================================================
# CORE FILE ANALYSIS
# ============================================================

def analyze_file(file_path: str) -> Dict[str, Any]:
    parsed   = parse_opensignals_file(file_path)
    detected = detect_sensors(parsed)

    if not detected:
        raise ValueError("No supported sensors detected.")

    fname          = os.path.basename(file_path)
    person, tag    = extract_person_and_tag(fname)
    is_baseline    = BASELINE_KEYWORD in tag

    result: Dict[str, Any] = {
        "file":              fname,
        "file_path":         file_path,
        "person":            person,
        "tag":               tag,
        "sampling_rate_hz":  parsed.sampling_rate,
        "detected_channels": {},
        "analysis":          {},
        "feature_vector":    None,
        "feature_dict":      None,
        "is_baseline":       is_baseline,
    }

    for key, sig in detected.items():
        result["detected_channels"][key] = {
            "label":        sig.label,
            "sensor_name":  sig.sensor_name,
            "column_index": sig.column_index,
        }

    ecg_features = None
    eda_features = None

    if "ECG" in detected:
        ecg_features = process_ecg(detected["ECG"].raw, parsed.sampling_rate)
        result["analysis"]["ecg"] = ecg_features

    if "EDA" in detected:
        eda_features = process_eda(detected["EDA"].raw, parsed.sampling_rate)
        result["analysis"]["eda"] = eda_features

    vector, feature_dict       = build_feature_vector(ecg_features, eda_features)
    result["feature_vector"]   = vector
    result["feature_dict"]     = feature_dict

    duration_seconds = float(parsed.matrix.shape[0]) / float(parsed.sampling_rate)
    result["duration_seconds"] = round(duration_seconds, 1)
    result["duration_minutes"] = round(duration_seconds / 60.0, 2)

    return result


def scan_folder(folder_path: str) -> List[str]:
    if not os.path.isdir(folder_path):
        raise NotADirectoryError(f"Folder not found: {folder_path}")
    txt_files = [
        os.path.join(folder_path, name)
        for name in os.listdir(folder_path)
        if os.path.isfile(os.path.join(folder_path, name)) and name.lower().endswith(".txt")
    ]
    txt_files.sort()
    return txt_files


# ============================================================
# DUAL-MODE BASELINE BUILDING
# ============================================================

def fit_model(
    X: np.ndarray,
    contamination: float = 0.08,
) -> Tuple[StandardScaler, IsolationForest, np.ndarray]:
    if X.ndim != 2 or X.shape[0] == 0:
        raise ValueError("Feature matrix must contain at least one sample.")

    scaler = StandardScaler()
    scaler.fit(X)
    baseline_mean = np.mean(X, axis=0)

    if X.shape[0] == 1:
        class DummyIsolationForest:
            def decision_function(self, X_input: np.ndarray) -> np.ndarray:
                return np.zeros((X_input.shape[0],), dtype=float)

            def predict(self, X_input: np.ndarray) -> np.ndarray:
                return np.ones((X_input.shape[0],), dtype=int)

        return scaler, DummyIsolationForest(), baseline_mean

    Xs = scaler.transform(X)
    model = IsolationForest(
        n_estimators=N_ESTIMATORS,
        contamination=contamination,
        random_state=RANDOM_STATE,
    )
    model.fit(Xs)
    return scaler, model, baseline_mean


def build_dual_baselines(reports: List[Dict[str, Any]]) -> Dict[str, Any]:
    calm_reports = [r for r in reports if r["is_baseline"]]

    # If insufficient calm files, use ALL files as baseline
    if len(calm_reports) < MIN_POPULATION_BASELINE:
        calm_reports = reports

    # If still no data, error
    if len(calm_reports) == 0:
        raise ValueError("No files available to build baseline.")

    X_pop = np.vstack([r["feature_vector"] for r in calm_reports])
    pop_scaler, pop_model, pop_mean = fit_model(X_pop)

    personal: Dict[str, Any] = {}
    calm_by_person: Dict[str, List] = {}
    for r in calm_reports:
        calm_by_person.setdefault(r["person"], []).append(r)

    for person, person_calm in calm_by_person.items():
        X_p = np.vstack([r["feature_vector"] for r in person_calm])
        contamination = 0.05 if X_p.shape[0] == 1 else 0.08
        try:
            p_scaler, p_model, p_mean = fit_model(X_p, contamination=contamination)
        except Exception:
            continue
        personal[person] = {
            "scaler": p_scaler,
            "model":  p_model,
            "mean":   p_mean,
            "n_calm": X_p.shape[0],
        }

    return {
        "population": {"scaler": pop_scaler, "model": pop_model, "mean": pop_mean},
        "personal":   personal,
    }


# ============================================================
# CLINICAL THRESHOLD CHECK
# ============================================================

def check_clinical_thresholds(
    report: Dict[str, Any],
    activity: str = "",
    sport: str = "",
) -> Dict[str, Any]:
    ecg   = report["analysis"].get("ecg", {})
    eda   = report["analysis"].get("eda", {})
    flags: List[str] = []
    hr_intel: Optional[Dict[str, Any]] = None

    hr = ecg.get("heart_rate_bpm")
    context_key = resolve_activity_context(activity, sport, report.get("tag", ""))

    if hr is not None:
        hr_intel = evaluate_contextual_heart_rate(hr, context_key)
        if hr_intel["is_concerning"]:
            if hr_intel["status"] in ("too_high", "elevated"):
                flags.append(
                    f"Heart rate high for {hr_intel['context_label'].lower()} "
                    f"({hr:.0f} bpm; typical {hr_intel['typical_min']}–{hr_intel['typical_max']} bpm)"
                )
            elif hr_intel["status"] == "too_low":
                flags.append(
                    f"Heart rate low for {hr_intel['context_label'].lower()} "
                    f"({hr:.0f} bpm; typical {hr_intel['typical_min']}–{hr_intel['typical_max']} bpm)"
                )
        elif hr > CLINICAL["heart_rate_high"] and context_key in ("unknown",):
            flags.append(f"High heart rate ({hr:.0f} bpm > {CLINICAL['heart_rate_high']:.0f})")
        if hr < CLINICAL["heart_rate_low"] and hr_intel and hr_intel["status"] == "too_low":
            pass  # already flagged with context
        elif hr < CLINICAL["heart_rate_low"] and context_key in ("unknown", "rest", "sleep"):
            flags.append(f"Low heart rate ({hr:.0f} bpm < {CLINICAL['heart_rate_low']:.0f})")

    rmssd = ecg.get("rmssd_ms")
    if rmssd is not None and rmssd < CLINICAL["rmssd_low"]:
        if context_key not in ("training", "basketball", "soccer", "running", "competition"):
            flags.append(f"Low HRV — RMSSD {rmssd:.1f} ms (threshold {CLINICAL['rmssd_low']:.0f} ms)")

    scr = eda.get("scr_per_min")
    if scr is not None and scr > CLINICAL["scr_per_min_high"]:
        if context_key in ("sleep", "rest", "sitting", "unknown"):
            flags.append(f"High skin response — {scr:.1f} SCR/min (threshold {CLINICAL['scr_per_min_high']:.0f})")
        elif scr > CLINICAL["scr_per_min_high"] * 1.35:
            flags.append(f"High skin response — {scr:.1f} SCR/min (elevated even for activity)")

    return {
        "flags": flags,
        "clinical_active": len(flags) > 0,
        "hr_intelligence": hr_intel,
        "activity_context": context_key,
    }


# ============================================================
# SCORING
# ============================================================

def compute_sub_scores(
    feature_dict: Dict[str, float],
    baseline_mean: np.ndarray,
    scaler: StandardScaler,
) -> Dict[str, Any]:
    feature_vec = np.array([feature_dict[n] for n in FEATURE_ORDER])
    std         = np.where(scaler.scale_ < 1e-9, 1.0, scaler.scale_)
    deviations  = np.abs(feature_vec - baseline_mean) / std

    def group_score(feature_list: List[str]) -> float:
        indices = [FEATURE_ORDER.index(f) for f in feature_list if f in FEATURE_ORDER]
        if not indices:
            return 0.0
        return round(float(np.clip(np.mean(deviations[indices]) / 3.0, 0, 1) * 100), 1)

    radar_data = []
    for feat in ECG_FEATURES + EDA_FEATURES:
        if feat not in FEATURE_ORDER:
            continue
        idx = FEATURE_ORDER.index(feat)
        radar_data.append({
            "feature":        feat,
            "label":          FEATURE_LABELS.get(feat, feat),
            "value":          round(feature_dict.get(feat, 0.0), 3),
            "deviation":      round(float(np.clip(deviations[idx] / 3.0, 0, 1)), 3),
            "baseline_value": round(float(baseline_mean[idx]), 3),
        })

    feat_devs = [
        (f, float(deviations[FEATURE_ORDER.index(f)]))
        for f in ECG_FEATURES + EDA_FEATURES
        if f in FEATURE_ORDER
    ]
    feat_devs.sort(key=lambda x: x[1], reverse=True)

    return {
        "ecg_score":   group_score(ECG_FEATURES),
        "eda_score":   group_score(EDA_FEATURES),
        "radar_data":  radar_data,
        "top_drivers": [
            {"feature": f, "label": FEATURE_LABELS.get(f, f), "deviation": round(d, 2)}
            for f, d in feat_devs[:3]
        ],
    }


def score_single(
    report: Dict[str, Any],
    scaler: StandardScaler,
    model: IsolationForest,
    baseline_mean: np.ndarray,
    baseline_mode: str,
    activity: str = "",
    sport: str = "",
) -> None:
    X  = report["feature_vector"].reshape(1, -1)
    Xs = scaler.transform(X)

    decision_score  = float(model.decision_function(Xs)[0])
    ml_active       = decision_score < CALM_THRESHOLD

    clinical        = check_clinical_thresholds(report, activity=activity, sport=sport)
    clinical_active = clinical["clinical_active"]
    hr_intel        = clinical.get("hr_intelligence")

    # Context-aware: alarming heart rate during sleep/rest should count as clinical signal
    if hr_intel and hr_intel["is_concerning"] and not clinical_active:
        clinical_active = True

    hr_normal_for_activity = bool(hr_intel and not hr_intel.get("is_concerning"))

    is_active = ml_active or clinical_active
    wellness = classify_wellness_state({
        "result": {
            "decision_score": decision_score,
            "ml_active": ml_active,
            "clinical_active": clinical_active,
            "clinical_flags": clinical["flags"],
            "hr_intelligence": hr_intel,
            "activity_context": clinical.get("activity_context"),
        },
        "analysis": report.get("analysis", {}),
    }, activity=activity, sport=sport)
    status = wellness["status"]
    color = wellness["color"]

    raw_conf = float(np.clip(abs(decision_score - CALM_THRESHOLD) / 0.25, 0, 1) * 100)
    if ml_active == clinical_active:
        confidence = min(100.0, round(raw_conf * 1.15, 1))
    else:
        confidence = max(30.0,  round(raw_conf * 0.75, 1))

    sub_scores = compute_sub_scores(report["feature_dict"], baseline_mean, scaler)

    report["result"] = {
        "status":          status,
        "color":           color,
        "is_active":       is_active,
        "confidence":      confidence,
        "decision_score":  round(decision_score, 5),
        "ml_active":       ml_active,
        "baseline_mode":   baseline_mode,
        "clinical_flags":  clinical["flags"],
        "clinical_active": clinical_active,
        "hr_intelligence": hr_intel,
        "activity_context": clinical.get("activity_context"),
        "hr_normal_for_activity": hr_normal_for_activity,
        "wellness_level": wellness["wellness_level"],
    }
    report["sub_scores"]     = sub_scores
    report["history_context"] = get_person_history_context(report.get("person", ""), limit=6)
    report["interpretation"] = build_interpretation(report)


def score_all(
    reports: List[Dict[str, Any]],
    baselines: Dict[str, Any],
    activity: str = "",
    sport: str = "",
) -> None:
    pop  = baselines["population"]
    pers = baselines["personal"]

    for r in reports:
        person = r["person"]
        if person in pers:
            b = pers[person]
            score_single(r, b["scaler"], b["model"], b["mean"], "personal", activity, sport)
        else:
            score_single(r, pop["scaler"], pop["model"], pop["mean"], "population", activity, sport)


# ============================================================
# INTERPRETATION
# ============================================================

def build_interpretation(report: Dict[str, Any]) -> str:
    result  = report["result"]
    sub     = report.get("sub_scores", {})
    has_ecg = "ecg" in report["analysis"]
    has_eda = "eda" in report["analysis"]
    status  = result["status"]
    mode    = result["baseline_mode"]
    drivers = sub.get("top_drivers", [])

    driver_str = ", ".join(d["label"] for d in drivers[:2]) if drivers else ""
    mode_str   = "personal baseline" if mode == "personal" else "population baseline"
    history_context = report.get("history_context") or {}
    history_note = history_context.get("history_note", "")

    if status in {"Recovery", "Normal"}:
        hr_intel = result.get("hr_intelligence")
        if hr_intel and hr_intel.get("message"):
            base = (
                f"Physiological signals are within a steady wellness range ({mode_str}). "
                + hr_intel["message"]
            )
            return base + (f" {history_note}" if history_note else "")
        base = (
            f"Physiological signals are within a steady wellness range ({mode_str}). "
            f"Heart and skin activity suggest a stable state."
        )
        return base + (f" {history_note}" if history_note else "")

    if status == "Focused":
        return (
            f"Physiological signals suggest a focused, active state rather than distress ({mode_str}). "
            f"The body is engaged but not yet in overload."
        ) + (f" {history_note}" if history_note else "")

    if status == "Fatigued":
        return (
            f"Physiological signals suggest fatigue or reduced recovery ({mode_str}). "
            f"The body may need more recovery time and less strain."
        ) + (f" {history_note}" if history_note else "")

    parts = []
    if has_ecg and has_eda:
        parts.append(f"Heart {sub.get('ecg_score', 0)}/100 · Skin {sub.get('eda_score', 0)}/100")
    elif has_ecg:
        parts.append(f"Heart score {sub.get('ecg_score', 0)}/100")
    elif has_eda:
        parts.append(f"Skin score {sub.get('eda_score', 0)}/100")

    if driver_str:
        parts.append(f"main signals: {driver_str}")

    if result["clinical_flags"]:
        parts.append("clinical threshold exceeded")

    hr_intel = result.get("hr_intelligence")
    if status == "High Stress":
        base = f"Physiological stress markers are elevated ({mode_str}). " + " · ".join(parts) + "."
    elif status == "Overtrained":
        base = f"The pattern looks like sustained overload or strain ({mode_str}). " + " · ".join(parts) + "."
    elif status == "Possible Risk":
        base = f"The signals suggest possible risk and should be treated seriously ({mode_str}). " + " · ".join(parts) + "."
    else:
        base = f"Physiological activation detected ({mode_str}). " + " · ".join(parts) + "."

    if hr_intel and hr_intel.get("message"):
        return base + " " + hr_intel["message"] + (f" {history_note}" if history_note else "")

    return base + (f" {history_note}" if history_note else "")


# ============================================================
# SERIALIZATION
# ============================================================

def serialize_report(report: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "file":              report["file"],
        "person":            report["person"],
        "tag":               report["tag"],
        "sampling_rate_hz":  report["sampling_rate_hz"],
        "is_baseline":       report["is_baseline"],
        "detected_channels": report["detected_channels"],
        "analysis":          report["analysis"],
        "result":            report["result"],
        "sub_scores":        report["sub_scores"],
        "interpretation":    report["interpretation"],
        "duration_minutes":  report.get("duration_minutes"),
        "training_load":     report.get("training_load"),
    }


def build_pdf_report(reports: List[Dict[str, Any]], summary: Dict[str, Any], person: str = "") -> bytes:
    """Create a simple medical-style PDF report from the serialized analysis results."""
    if any(value is None for value in (VerticalBarChart, Drawing, colors, letter, getSampleStyleSheet, Paragraph, SimpleDocTemplate, Spacer, Table)):
        raise RuntimeError("ReportLab is required for PDF export. Install the reportlab package and restart the app.")

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter, title="Medical Wellness Report")
    styles = getSampleStyleSheet()
    story = []

    story.append(Paragraph("Medical Wellness Report", styles["Title"]))
    story.append(Spacer(1, 12))
    story.append(Paragraph(f"Person: {person or 'Unknown'}", styles["Heading2"]))
    story.append(Paragraph(f"Analyzed files: {summary.get('analyzed_files', 0)}", styles["BodyText"]))
    story.append(Spacer(1, 8))

    wellness_states = [
        "Recovery",
        "Normal",
        "Focused",
        "Fatigued",
        "High Stress",
        "Overtrained",
        "Possible Risk",
    ]
    wellness_counts = summary.get("wellness_counts") or {}
    chart = build_wellness_chart(wellness_states, wellness_counts)
    story.append(chart)
    story.append(Spacer(1, 10))

    table_data = [["Wellness State", "Count"]]
    for state in wellness_states:
        table_data.append([state, str(wellness_counts.get(state, 0))])
    story.append(Table(table_data, repeatRows=1))
    story.append(Spacer(1, 12))

    for index, report in enumerate(reports, start=1):
        result = report.get("result", {})
        analysis = report.get("analysis", {})
        ecg = analysis.get("ecg", {})
        eda = analysis.get("eda", {})
        story.append(Paragraph(f"{index}. {report.get('file', 'Unknown')}", styles["Heading3"]))
        story.append(Paragraph(f"Status: {result.get('status', 'Unknown')}", styles["BodyText"]))
        story.append(Paragraph(f"Confidence: {result.get('confidence', 0)}%", styles["BodyText"]))
        story.append(Paragraph(f"Interpretation: {report.get('interpretation', '')}", styles["BodyText"]))
        story.append(Paragraph(
            f"Recommendation: {build_pdf_recommendation(result, ecg, eda)}",
            styles["BodyText"],
        ))
        story.append(Paragraph(
            f"Comparison: {build_pdf_comparison(report)}",
            styles["BodyText"],
        ))
        story.append(Spacer(1, 8))

    doc.build(story)
    return buffer.getvalue()


def build_wellness_chart(states, counts):
    values = [counts.get(state, 0) for state in states]
    max_value = max(values) if values else 1
    chart = VerticalBarChart()
    chart.height = 180
    chart.width = 320
    chart.x = 40
    chart.y = 20
    chart.data = [values]
    chart.strokeColor = colors.grey
    chart.valueAxis.valueMin = 0
    chart.valueAxis.valueMax = max(1, max_value + 1)
    chart.valueAxis.valueStep = 1 if max_value <= 3 else 2
    chart.categoryAxis.labels = [state[:10] for state in states]
    chart.bars[0].fillColor = colors.HexColor("#00d4ff")
    chart.categoryAxis.strokeColor = colors.HexColor("#3d6480")
    chart.valueAxis.strokeColor = colors.HexColor("#3d6480")
    return _safe_draw_chart(chart, 380, 220)


def build_pdf_recommendation(result: Dict[str, Any], ecg: Dict[str, Any], eda: Dict[str, Any]) -> str:
    status = result.get("status", "")
    if status in {"Possible Risk", "Overtrained", "High Stress"}:
        return "Prioritize rest, hydration, and recovery. Reduce load and monitor closely."
    if status == "Fatigued":
        return "Increase recovery time and avoid stacking high-stress activities."
    if status in {"Focused", "Normal", "Recovery"}:
        return "Maintain current balance and continue monitoring over time."
    return "Continue routine monitoring and review with a healthcare professional if concerns persist."


def build_pdf_comparison(report: Dict[str, Any]) -> str:
    result = report.get("result", {})
    status = result.get("status", "Unknown")
    confidence = result.get("confidence", 0)
    return f"Current state is {status} with {confidence:.1f}% confidence compared with the calm baseline and recent trend."


# ============================================================
# CHATBOT ROUTES
# ============================================================

@app.route("/chat", methods=["POST"])
def chat():
    """Intelligent chatbot endpoint for personalized conversations."""
    try:
        data = request.json or {}
        person = str(data.get("person") or "").strip()
        user_message = str(data.get("message") or "").strip()
        
        if not person:
            return jsonify({"ok": False, "error": "Missing 'person' parameter."}), 400
        if not user_message:
            return jsonify({"ok": False, "error": "Missing 'message' parameter."}), 400
        
        age = int(data.get("age", 0) or 0)
        gender = data.get("gender", "").strip()
        sport = data.get("sport", "").strip()
        activity = data.get("activity", "").strip()
        
        context = build_chatbot_context(person, age, gender, sport, activity)
        bot_response = generate_chatbot_response(user_message, context)
        
        save_chat_message(person, user_message, bot_response, context_data={"age": age, "sport": sport, "activity": activity})
        
        return jsonify({
            "ok": True,
            "person": person,
            "user_message": user_message,
            "bot_response": bot_response,
            "context": {
                "profile": context.get("profile"),
                "trend": context.get("trend"),
                "has_history": context.get("has_history"),
            },
        })
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/chat/history", methods=["GET"])
def get_chat_history():
    """Retrieve chat conversation history for a person."""
    try:
        person = request.args.get("person", "").strip()
        if not person:
            return jsonify({"ok": False, "error": "Missing 'person' parameter."}), 400
        
        limit = int(request.args.get("limit", 10))
        history = get_recent_chat_history(person, limit=limit)
        
        return jsonify({
            "ok": True,
            "person": person,
            "count": len(history),
            "history": history,
        })
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


# ============================================================
# ROUTES
# ============================================================

@app.route("/")
def index():
    return render_template(
        "index.html",
        default_folder=DEFAULT_FOLDER,
        baseline_keyword=BASELINE_KEYWORD,
    )


@app.route("/disclaimer")
def disclaimer():
    """Returns the user data disclaimer as JSON."""
    return jsonify(USER_DATA_DISCLAIMER)


@app.route("/ai-insights", methods=["POST"])
def ai_insights():
    """Generate AI insights from uploaded analysis reports and optional metadata."""
    try:
        data = request.get_json(silent=True) or {}
        reports = data.get("reports") or []
        summary = data.get("summary") or {}
        age = int(data.get("age", 0) or 0)
        gender = data.get("gender", "").strip()
        sport = data.get("sport", "").strip()
        activity = data.get("activity", "").strip()

        if not isinstance(reports, list):
            return jsonify({"ok": False, "error": "'reports' must be a list."}), 400
        if not isinstance(summary, dict):
            return jsonify({"ok": False, "error": "'summary' must be an object."}), 400

        insights = generate_ai_insights(reports, summary, age=age, gender=gender, sport=sport, activity=activity)
        return jsonify({"ok": True, "ai_insights": insights})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/analyze", methods=["POST"])
def analyze():
    try:
        folder_path = (request.json or {}).get("folder_path")
        folder_path = str(folder_path or DEFAULT_FOLDER or "").strip()
        if not folder_path:
            folder_path = DEFAULT_FOLDER

        txt_files = scan_folder(folder_path)
        if not txt_files:
            return jsonify({"ok": False, "error": "No .txt files found in the selected folder."}), 400

        reports: List[Dict[str, Any]] = []
        skipped: List[Dict[str, str]] = []

        for file_path in txt_files:
            try:
                reports.append(analyze_file(file_path))
            except Exception as exc:
                skipped.append({"file": os.path.basename(file_path), "error": str(exc)})

        if not reports:
            return jsonify({
                "ok": False,
                "error": "No valid OpenSignals files could be analyzed.",
                "skipped": skipped,
            }), 400

        baselines = build_dual_baselines(reports)
        score_all(reports, baselines)

        reports.sort(key=lambda r: (0 if r["result"]["is_active"] else 1, -r["result"]["confidence"]))

        serialized = [serialize_report(r) for r in reports]

        people: Dict[str, Dict] = {}
        for r in serialized:
            p = r["person"]
            if p not in people:
                people[p] = {
                    "name":                  p,
                    "files":                 0,
                    "active":                0,
                    "calm":                  0,
                    "has_personal_baseline": p in baselines["personal"],
                }
            people[p]["files"] += 1
            if r["result"]["is_active"]:
                people[p]["active"] += 1
            else:
                people[p]["calm"] += 1

        wellness_counts = {state: 0 for state in WELLNESS_STATE_ORDER}
        for r in serialized:
            wellness_counts[r["result"]["status"]] = wellness_counts.get(r["result"]["status"], 0) + 1

        summary = {
            "folder":          folder_path,
            "total_txt_files": len(txt_files),
            "analyzed_files":  len(serialized),
            "skipped_files":   len(skipped),
            "baseline_files":  sum(1 for r in serialized if r["is_baseline"]),
            "active_count":    sum(1 for r in serialized if r["result"]["is_active"]),
            "calm_count":      sum(1 for r in serialized if not r["result"]["is_active"]),
            "people":          list(people.values()),
            "wellness_counts": wellness_counts,
        }

        summary["ai_insights"] = generate_ai_insights(reports, summary)

        # Save to database
        session_id = f"session_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
        save_analysis_session(session_id, summary)
        save_analysis_results(session_id, reports)

        return jsonify({
            "ok":        True,
            "session_id": session_id,
            "summary":   summary,
            "reports":   serialized,
            "skipped":   skipped,
            "disclaimer": USER_DATA_DISCLAIMER,
        })

    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/upload", methods=["POST"])
def upload():
    """
    Accept multiple .txt files uploaded via drag-and-drop.
    Saves them to a temp folder, runs the same analysis pipeline,
    and returns the same JSON structure as /analyze.
    Optionally accepts age, gender, sport, activity metadata.
    """
    try:
        files = request.files.getlist("files")
        if not files:
            return jsonify({"ok": False, "error": "No files received."}), 400
        
        age = int(request.form.get("age", 0) or 0)
        gender = request.form.get("gender", "").strip()
        sport = request.form.get("sport", "").strip()
        activity = request.form.get("activity", "").strip()
        
        if age > 50:
            sport = ""

        tmp_dir = tempfile.mkdtemp(prefix="physioai_")
        try:
            saved: List[str] = []
            for f in files:
                if f.filename and f.filename.lower().endswith(".txt"):
                    dest = os.path.join(tmp_dir, os.path.basename(f.filename))
                    f.save(dest)
                    saved.append(dest)

            if not saved:
                return jsonify({"ok": False, "error": "No .txt files in the upload."}), 400

            reports: List[Dict[str, Any]] = []
            skipped: List[Dict[str, str]] = []

            for file_path in sorted(saved):
                try:
                    reports.append(analyze_file(file_path))
                except Exception as exc:
                    skipped.append({"file": os.path.basename(file_path), "error": str(exc)})

            if not reports:
                return jsonify({"ok": False, "error": "No valid OpenSignals files could be analyzed.", "skipped": skipped}), 400

            baselines = build_dual_baselines(reports)
            score_all(reports, baselines, activity=activity, sport=sport)
            reports.sort(key=lambda r: (0 if r["result"]["is_active"] else 1, -r["result"]["confidence"]))

            session_training_load = attach_training_loads_to_reports(
                reports, age=age, gender=gender, sport=sport, activity=activity,
            )
            serialized = [serialize_report(r) for r in reports]
            
            activity_context = build_personalized_context(
                age, gender, sport, activity, "Upload", "stable", 0,
                training_load=session_training_load,
            )
            context_adjustment, intelligence_note = compute_context_adjustment(activity, sport, 0, "stable")

            people: Dict[str, Dict] = {}
            for r in serialized:
                p = r["person"]
                if p not in people:
                    people[p] = {"name": p, "files": 0, "active": 0, "calm": 0,
                                 "has_personal_baseline": p in baselines["personal"]}
                people[p]["files"] += 1
                if r["result"]["is_active"]:
                    people[p]["active"] += 1
                else:
                    people[p]["calm"] += 1

            wellness_counts = {state: 0 for state in WELLNESS_STATE_ORDER}
            for r in serialized:
                wellness_counts[r["result"]["status"]] = wellness_counts.get(r["result"]["status"], 0) + 1

            summary = {
                "folder":          "uploaded files",
                "total_txt_files": len(saved),
                "analyzed_files":  len(serialized),
                "skipped_files":   len(skipped),
                "baseline_files":  sum(1 for r in serialized if r["is_baseline"]),
                "active_count":    sum(1 for r in serialized if r["result"]["is_active"]),
                "calm_count":      sum(1 for r in serialized if not r["result"]["is_active"]),
                "people":          list(people.values()),
                "demographic_context": activity_context,
                "context_message": activity_context.get("context_message", ""),
                "model_intelligence_note": intelligence_note,
                "training_load": session_training_load,
                "recovery_info": activity_context.get("recovery_info"),
                "wellness_counts": wellness_counts,
            }

            summary["ai_insights"] = generate_ai_insights(
                reports,
                summary,
                age=age,
                gender=gender,
                sport=sport,
                activity=activity,
            )

            # Save to database
            session_id = f"session_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
            save_analysis_session(session_id, summary)
            save_analysis_results(session_id, reports)

            return jsonify({
                "ok":        True,
                "session_id": session_id,
                "summary":   summary,
                "reports":   serialized,
                "skipped":   skipped,
                "disclaimer": USER_DATA_DISCLAIMER,
            })

        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)

    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


# ============================================================
# HISTORY ROUTES
# ============================================================

@app.route("/history", methods=["GET"])
def get_analysis_history():
    """Retrieve recent analysis history."""
    try:
        limit = request.args.get("limit", 50, type=int)
        person = request.args.get("person")
        
        history = get_history(limit=limit, person=person)
        
        return jsonify({
            "ok": True,
            "count": len(history),
            "history": history,
        })
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/goals", methods=["GET"])
def list_goals():
    """Return today's daily goals for a person."""
    try:
        person = (request.args.get("person") or "").strip()
        if not person:
            return jsonify({"ok": False, "error": "Missing 'person' parameter."}), 400

        date_value = (request.args.get("date") or "").strip() or None
        goals = get_daily_goals(person, goal_date=date_value)
        return jsonify({"ok": True, "person": person, "date": date_value or get_today_date(), "count": len(goals), "goals": goals})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/goals", methods=["POST"])
def create_goal():
    """Create a new daily goal."""
    try:
        data = request.get_json(silent=True) or {}
        person = str(data.get("person") or "").strip()
        goal = str(data.get("goal") or "").strip()
        if not person or not goal:
            return jsonify({"ok": False, "error": "Both 'person' and 'goal' are required."}), 400

        goal_date = str(data.get("date") or "").strip() or None
        created = create_daily_goal(person, goal, goal_date=goal_date)
        return jsonify({"ok": True, "goal": created})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/goals/<int:goal_id>", methods=["PATCH"])
def update_goal(goal_id: int):
    """Update a daily goal's text or completion status."""
    try:
        data = request.get_json(silent=True) or {}
        completed = data.get("completed")
        goal_text = data.get("goal")
        if completed is None and goal_text is None:
            return jsonify({"ok": False, "error": "No changes provided."}), 400

        updated = update_daily_goal(goal_id, completed=completed if completed is not None else None, goal=goal_text if goal_text is not None else None)
        return jsonify({"ok": True, "goal": updated})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/report/pdf", methods=["POST"])
def download_pdf_report():
    """Create and download a PDF wellness report from the latest analysis results."""
    try:
        data = request.json or {}
        reports = data.get("reports") or []
        summary = data.get("summary") or {}
        person = str(data.get("person") or "").strip()

        if not reports:
            return jsonify({"ok": False, "error": "No report data received."}), 400

        pdf_bytes = build_pdf_report(reports, summary, person=person)
        return send_file(
            io.BytesIO(pdf_bytes),
            mimetype="application/pdf",
            as_attachment=True,
            download_name=f"{person or 'medical'}_wellness_report.pdf",
        )
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/stats/<person>", methods=["GET"])
def get_person_statistics(person: str):
    """Get aggregated statistics for a specific person."""
    try:
        stats = get_person_stats(person)
        return jsonify({"ok": True, "stats": stats})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/hr-context", methods=["GET"])
def get_hr_context():
    """Explain whether a heart rate is normal for a given activity/sport."""
    try:
        hr = request.args.get("hr", type=float)
        if hr is None:
            return jsonify({"ok": False, "error": "Missing or invalid 'hr' parameter."}), 400

        activity = request.args.get("activity", "").strip()
        sport = request.args.get("sport", "").strip()
        tag = request.args.get("tag", "").strip()

        context_key = resolve_activity_context(activity, sport, tag)
        intel = evaluate_contextual_heart_rate(hr, context_key)
        profile = ACTIVITY_HR_PROFILES.get(context_key, ACTIVITY_HR_PROFILES["unknown"])

        return jsonify({
            "ok": True,
            "intelligence": intel,
            "available_contexts": [
                {"key": k, "label": v["label"]}
                for k, v in ACTIVITY_HR_PROFILES.items()
                if k != "unknown"
            ],
            "profile": profile,
        })
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/patterns/readiness", methods=["GET"])
def pattern_readiness():
    """Check whether enough session history exists for pattern intelligence."""
    try:
        person = request.args.get("person", "").strip()
        if not person:
            return jsonify({"ok": False, "error": "Missing 'person' parameter."}), 400

        n = int(request.args.get("n", 3))
        sessions = get_all_sessions_for_person(person, limit=1000)
        count = len(sessions)
        ready = count >= max(n, 2)

        return jsonify({
            "ok": True,
            "person": person,
            "session_count": count,
            "required_sessions": max(n, 2),
            "ready": ready,
            "message": (
                f"Ready — {count} sessions on file for pattern intelligence."
                if ready
                else f"Need at least {max(n, 2)} sessions; found {count}."
            ),
        })
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/risk-zones", methods=["GET"])
def get_risk_zones():
    """Return the configured risk zone thresholds."""
    try:
        return jsonify({"ok": True, "risk_zones": RISK_ZONE_THRESHOLDS})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


def get_all_sessions_for_person(person: str, limit: int = 1000) -> List[Dict[str, Any]]:
    """Return aggregated session-level features for a person (most recent first)."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    cursor.execute("""
        SELECT ar.session_id, s.timestamp,
               AVG(ar.decision_score) as avg_decision,
               AVG(ar.ecg_score) as avg_ecg,
               AVG(ar.eda_score) as avg_eda,
               AVG(ar.heart_rate) as avg_heart_rate,
               AVG(ar.confidence) as avg_confidence,
               SUM(CASE WHEN ar.status = 'ACTIVE' THEN 1 ELSE 0 END) as active_count,
               COUNT(*) as files
        FROM analysis_result ar
        JOIN analysis_session s ON ar.session_id = s.session_id
        WHERE ar.person = ?
        GROUP BY ar.session_id
        ORDER BY s.timestamp DESC
        LIMIT ?
    """, (person, limit))

    rows = cursor.fetchall()
    conn.close()

    sessions: List[Dict[str, Any]] = []
    for row in rows:
        sess = {
            "session_id": row[0],
            "timestamp": row[1],
            "avg_decision": float(row[2]) if row[2] is not None else 0.0,
            "avg_ecg": float(row[3]) if row[3] is not None else 0.0,
            "avg_eda": float(row[4]) if row[4] is not None else 0.0,
            "avg_heart_rate": float(row[5]) if row[5] is not None else 0.0,
            "avg_confidence": float(row[6]) if row[6] is not None else 0.0,
            "active_count": int(row[7]) if row[7] is not None else 0,
            "files": int(row[8]) if row[8] is not None else 0,
        }
        sessions.append(sess)

    # return chronological order (oldest first)
    return list(reversed(sessions))


@app.route("/patterns", methods=["GET"])
def detect_patterns_for_person():
    """Detect patterns/anomalies across recent sessions for a person using IsolationForest.

    Query params:
      - person: person name (required)
      - n: how many most recent sessions to evaluate (default 3)
      - contamination: IsolationForest contamination param (default 0.1)
    """
    try:
        person = request.args.get("person")
        if not person:
            return jsonify({"ok": False, "error": "Missing 'person' parameter."}), 400

        try:
            n = int(request.args.get("n", 3))
            contamination = float(request.args.get("contamination", 0.1))
            age = int(request.args.get("age", 0) or 0)
        except (TypeError, ValueError):
            return jsonify({"ok": False, "error": "Parameters 'n', 'age', and 'contamination' must be numeric."}), 400

        gender = request.args.get("gender", "").strip()
        sport = request.args.get("sport", "").strip()
        activity = request.args.get("activity", "").strip()

        if n < 2:
            return jsonify({"ok": False, "error": "Parameter 'n' must be at least 2."}), 400
        if age <= 0 or age > 120:
            return jsonify({"ok": False, "error": "Parameter 'age' must be a valid number between 1 and 120."}), 400
        if contamination <= 0.0 or contamination >= 0.5:
            return jsonify({"ok": False, "error": "Parameter 'contamination' must be greater than 0 and less than 0.5."}), 400
        if age > 50:
            sport = ""

        sessions = get_all_sessions_for_person(person, limit=1000)
        if not sessions:
            return jsonify({"ok": False, "error": "No history found for this person."}), 400
        if len(sessions) < n:
            return jsonify({"ok": False, "error": f"Not enough history for person to run pattern detection (need {n} sessions)."}), 400

        # Build feature matrix per session
        X = []
        for s in sessions:
            files = s.get("files", 1) or 1
            active_ratio = (s.get("active_count", 0) / files) if files > 0 else 0.0
            vec = [
                s.get("avg_decision", 0.0),
                s.get("avg_ecg", 0.0),
                s.get("avg_eda", 0.0),
                active_ratio,
                float(files),
            ]
            X.append(vec)

        X = np.asarray(X, dtype=float)

        # Standardize features
        scaler = StandardScaler()
        Xs = scaler.fit_transform(X)

        # Fit IsolationForest on historical sessions
        iso = IsolationForest(n_estimators=N_ESTIMATORS, random_state=RANDOM_STATE, contamination=contamination)
        iso.fit(Xs)

        # Score sessions (higher decision_function => more normal). We'll expose both decision and predict
        scores = iso.decision_function(Xs).tolist()
        preds = iso.predict(Xs).tolist()  # 1 => normal, -1 => anomaly

        # Attach scores back to sessions
        for i, s in enumerate(sessions):
            s["anomaly_score"] = float(scores[i])
            s["anomaly_flag"] = True if preds[i] == -1 else False

        # Focus on most recent n sessions
        last_n = sessions[-n:]

        anomalies = sum(1 for s in last_n if s.get("anomaly_flag"))
        avg_decisions = [s.get("avg_decision", 0.0) for s in last_n]
        avg_hearts = [s.get("avg_heart_rate", 0.0) for s in last_n]
        avg_ecgs = [s.get("avg_ecg", 0.0) for s in last_n]
        avg_edas = [s.get("avg_eda", 0.0) for s in last_n]
        trend = "stable"
        if len(avg_decisions) >= 2:
            delta = avg_decisions[-1] - avg_decisions[0]
            if delta > 0.05:
                trend = "worsening"
            elif delta < -0.05:
                trend = "improving"

        heart_delta = avg_hearts[-1] - avg_hearts[0] if len(avg_hearts) >= 2 else 0.0
        ecg_delta = avg_ecgs[-1] - avg_ecgs[0] if len(avg_ecgs) >= 2 else 0.0
        eda_delta = avg_edas[-1] - avg_edas[0] if len(avg_edas) >= 2 else 0.0

        # Determine label based on anomalies and trend
        if anomalies >= 2 or (anomalies >= 1 and trend == "worsening"):
            label = "Watch closely"
        elif anomalies == 1 or trend == "worsening":
            label = "Caution"
        else:
            label = "Good"

        risk_score = 0.0
        # Base risk from anomalies and trend
        risk_score += anomalies * 18
        if trend == "worsening":
            risk_score += 15
        elif trend == "improving":
            risk_score -= 5

        # Metric drift penalties
        risk_score += max(0.0, heart_delta) * 1.4
        risk_score += max(0.0, ecg_delta) * 3.5
        risk_score += max(0.0, eda_delta) * 4.2
        risk_score = min(max(risk_score, 0.0), 100.0)

        session_scores = [s.get("anomaly_score", 0.0) for s in last_n]
        avg_iso_score = float(np.mean(session_scores)) if session_scores else 0.0
        iso_risk_score = float(np.clip((0.6 - avg_iso_score) * 100.0, 0.0, 100.0))
        model_message = (
            "IsolationForest signals the recent pattern is anomalous." 
            if avg_iso_score < 0 else
            "IsolationForest considers the recent pattern within the normal range."
        )

        # Blend trend-based risk with ML anomaly risk
        final_risk_score = float(np.clip(risk_score * 0.45 + iso_risk_score * 0.55, 0.0, 100.0))

        if final_risk_score < 30:
            risk_level = "Low"
        elif final_risk_score < 60:
            risk_level = "Moderate"
        else:
            risk_level = "High"

        risk_adjustment, intelligence_note = compute_context_adjustment(activity, sport, anomalies, trend)
        adjusted_risk_score = float(np.clip(final_risk_score * risk_adjustment, 0.0, 100.0))

        risk_level, risk_zone_key = map_pattern_risk_zone(adjusted_risk_score)
        risk_confidence = calculate_pattern_confidence(avg_iso_score, adjusted_risk_score, anomalies, trend)
        confidence_breakdown = build_confidence_breakdown(avg_iso_score, trend, anomalies)
        avg_hr_for_load = float(np.mean(avg_hearts)) if avg_hearts else 0.0
        pattern_training_load = None
        if sport and avg_hr_for_load > 0:
            pattern_training_load = build_training_load(
                avg_hr_for_load,
                30.0,
                sport=sport,
                activity=activity,
                age=age,
                gender=gender,
            )

        personalized_context = build_personalized_context(
            age, gender, sport, activity, label, trend, anomalies,
            training_load=pattern_training_load,
        )

        # Calculate metric notes for personalized feedback
        metric_notes = []
        if heart_delta > 3:
            metric_notes.append(f"heart rate rose by {heart_delta:.1f} bpm")
        elif heart_delta < -3:
            metric_notes.append(f"heart rate dropped by {abs(heart_delta):.1f} bpm")
        if ecg_delta > 1.0:
            metric_notes.append(f"ECG score increased by {ecg_delta:.1f}")
        if eda_delta > 0.2:
            metric_notes.append(f"EDA activation increased by {eda_delta:.2f}")

        history_context = get_person_history_context(person, limit=8)
        adaptive_feedback = build_adaptive_feedback(
            history_context,
            label,
            trend,
            anomalies,
            activity=activity,
            sport=sport,
            metric_notes=metric_notes,
        )

        is_sports_mode = bool(sport.strip()) or bool(
            activity.strip() and any(
                term in activity.lower()
                for term in ("train", "exercise", "sport", "play", "competition")
            )
        )
        pattern_intelligence = build_pattern_intelligence(
            last_n=last_n,
            anomalies=anomalies,
            trend=trend,
            label=label,
            heart_delta=heart_delta,
            ecg_delta=ecg_delta,
            eda_delta=eda_delta,
            avg_hearts=avg_hearts,
            avg_decisions=avg_decisions,
            activity=activity,
            sport=sport,
            age=age,
            gender=gender,
            adjusted_risk_score=adjusted_risk_score,
            avg_iso_score=avg_iso_score,
            model_intelligence_note=intelligence_note,
            is_sports_mode=is_sports_mode,
        )

        # Use metric_notes for forecast text (already calculated above)
        metric_summary = ', '.join(metric_notes) if metric_notes else 'current signal levels'

        forecast = adaptive_feedback.get("forecast", "")
        recommendations = adaptive_feedback.get("recommendations", [])

        if not forecast:
            if label == "Good":
                if trend == "worsening":
                    forecast = (
                        "You are good now, but the last sessions show a mild decline. "
                        f"At this rate, in 2-3 months you may shift toward caution, especially if {metric_summary}."
                    )
                elif trend == "improving":
                    forecast = (
                        "You are good and the pattern is improving. "
                        "Keep the current routine and re-check in a few weeks."
                    )
                else:
                    forecast = (
                        "You are good today; if this trend holds, your condition should remain stable in the coming months."
                    )
            elif label == "Caution":
                forecast = (
                    "Your pattern is currently cautionary. "
                    f"If you continue with the present trend and {', '.join(metric_notes or ['current signal levels'])}, "
                    "the next 2-3 months may require closer attention."
                )
            else:
                forecast = (
                    "Your pattern is anomalous and should be watched closely. "
                    f"With repeated signals like {', '.join(metric_notes or ['elevated metrics'])}, "
                    "there is a greater chance you could worsen without action."
                )

        if not recommendations:
            if label == "Good":
                recommendations.append("Keep the healthy routine that is working, especially regular rest and hydration.")
                recommendations.append("Continue monitoring with periodic sessions to catch any subtle changes early.")
                if trend == "worsening":
                    recommendations.append("Pay attention to stress triggers and reduce high-arousal activities in the evenings.")
            elif label == "Caution":
                recommendations.append("Reduce known stressors and increase recovery time after active episodes.")
                recommendations.append("Track your sleep, hydration, and activity levels to spot small degradations sooner.")
                recommendations.append("Consider a short break from intense stimuli or demanding tasks this week.")
            else:
                recommendations.append("Prioritize rest and lower stress as much as possible over the next 1-2 weeks.")
                recommendations.append("Review recent triggers and avoid repeated exposure to the same high-risk conditions.")
                recommendations.append("Increase monitoring so you can respond quickly if the pattern worsens.")

        summary = {
            "person": person,
            "age": age,
            "gender": gender,
            "sport": sport,
            "activity": activity,
            "n_evaluated": n,
            "anomalies_in_last_n": anomalies,
            "trend": trend,
            "label": label,
            "risk_score": round(adjusted_risk_score, 1),
            "risk_level": risk_level,
            "risk_zone": risk_zone_key,
            "risk_confidence": risk_confidence,
            "model_intelligence_note": intelligence_note,
            "iso_risk_score": round(iso_risk_score, 1),
            "avg_iso_score": round(avg_iso_score, 4),
            "model_message": model_message,
            "forecast_message": forecast,
            "recommendations": recommendations,
            "avg_decision_last": round(float(np.mean(avg_decisions)), 3) if avg_decisions else None,
            "metric_trends": {
                "heart_rate_delta": round(heart_delta, 1),
                "ecg_delta": round(ecg_delta, 2),
                "eda_delta": round(eda_delta, 2),
            },
            "risk_zones": RISK_ZONE_THRESHOLDS,
            "confidence_breakdown": confidence_breakdown,
            "demographic_context": personalized_context,
            "context_message": personalized_context.get("context_message", "") + (f" {adaptive_feedback.get('personalized_note', '')}" if adaptive_feedback.get("personalized_note") else ""),
            "context_reasons": personalized_context.get("context_reasons", []),
            "reason_summary": confidence_breakdown.get("reason_summary", []),
            "training_load": pattern_training_load,
            "recovery_info": personalized_context.get("recovery_info"),
            "pattern_intelligence": pattern_intelligence,
            "adaptive_profile": history_context,
        }

        return jsonify({"ok": True, "person": person, "summary": summary, "sessions": sessions})

    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/clear-history", methods=["POST"])
def clear_history_route():
    """Clear all history from the database."""
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute("DELETE FROM analysis_result")
        cursor.execute("DELETE FROM analysis_session")
        conn.commit()
        conn.close()
        
        return jsonify({"ok": True, "message": "History cleared successfully."})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


if __name__ == "__main__":
    init_database()
    app.run(host="127.0.0.1", port=5000, debug=True)
