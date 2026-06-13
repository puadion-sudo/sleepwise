#!/usr/bin/env python3
"""SleepWise Web — FastAPI backend with SQLite + Claude AI analysis."""
from __future__ import annotations

import os, sqlite3, json
from datetime import datetime, date, timedelta, timezone
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv()

CLAUDE_API_KEY = os.getenv("CLAUDE_API_KEY", "")
DB_PATH = Path(__file__).parent / "sleep.db"

# ── Database ──────────────────────────────────────────────────────────────────
def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    with get_db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS sleep_logs (
                id        INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id   TEXT    NOT NULL,
                log_date  TEXT    NOT NULL,
                bed_time  TEXT    NOT NULL,
                wake_time TEXT    NOT NULL,
                notes     TEXT    DEFAULT '',
                created   TEXT    DEFAULT (datetime('now')),
                UNIQUE(user_id, log_date)
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS goals (
                user_id       TEXT PRIMARY KEY,
                target_bed    TEXT DEFAULT '23:00',
                target_wake   TEXT DEFAULT '07:00',
                target_hours  REAL DEFAULT 8.0
            )
        """)

init_db()

# ── Models ────────────────────────────────────────────────────────────────────
class SleepLog(BaseModel):
    user_id:   str
    log_date:  str          # YYYY-MM-DD
    bed_time:  str          # HH:MM (can be next-day, e.g. 01:30)
    wake_time: str          # HH:MM
    notes:     Optional[str] = ""

class Goal(BaseModel):
    user_id:      str
    target_bed:   str = "23:00"
    target_wake:  str = "07:00"
    target_hours: float = 8.0

# ── Helpers ───────────────────────────────────────────────────────────────────
def sleep_duration_hours(bed: str, wake: str) -> float:
    """Calculate sleep duration, handling midnight crossover."""
    bh, bm = map(int, bed.split(":"))
    wh, wm = map(int, wake.split(":"))
    bed_mins  = bh * 60 + bm
    wake_mins = wh * 60 + wm
    diff = (wake_mins - bed_mins) % (24 * 60)
    return round(diff / 60, 2)

# ── App ───────────────────────────────────────────────────────────────────────
app = FastAPI(title="SleepWise API")

@app.post("/api/log")
def log_sleep(entry: SleepLog):
    hours = sleep_duration_hours(entry.bed_time, entry.wake_time)
    if hours < 1 or hours > 16:
        raise HTTPException(400, "Sleep duration looks wrong. Check your times.")
    with get_db() as conn:
        conn.execute("""
            INSERT INTO sleep_logs (user_id, log_date, bed_time, wake_time, notes)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id, log_date) DO UPDATE SET
                bed_time=excluded.bed_time,
                wake_time=excluded.wake_time,
                notes=excluded.notes
        """, (entry.user_id, entry.log_date, entry.bed_time, entry.wake_time, entry.notes or ""))
    return {"ok": True, "hours": hours}

@app.get("/api/history/{user_id}")
def get_history(user_id: str, days: int = 30):
    with get_db() as conn:
        rows = conn.execute("""
            SELECT log_date, bed_time, wake_time, notes
            FROM sleep_logs
            WHERE user_id = ?
            ORDER BY log_date DESC
            LIMIT ?
        """, (user_id, days)).fetchall()
    result = []
    for r in rows:
        result.append({
            "date":      r["log_date"],
            "bed_time":  r["bed_time"],
            "wake_time": r["wake_time"],
            "notes":     r["notes"],
            "hours":     sleep_duration_hours(r["bed_time"], r["wake_time"]),
        })
    return result

@app.get("/api/goal/{user_id}")
def get_goal(user_id: str):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM goals WHERE user_id=?", (user_id,)).fetchone()
    if not row:
        return {"target_bed": "23:00", "target_wake": "07:00", "target_hours": 8.0}
    return dict(row)

@app.post("/api/goal")
def set_goal(goal: Goal):
    with get_db() as conn:
        conn.execute("""
            INSERT INTO goals (user_id, target_bed, target_wake, target_hours)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                target_bed=excluded.target_bed,
                target_wake=excluded.target_wake,
                target_hours=excluded.target_hours
        """, (goal.user_id, goal.target_bed, goal.target_wake, goal.target_hours))
    return {"ok": True}

@app.post("/api/analyze/{user_id}")
async def analyze(user_id: str):
    with get_db() as conn:
        rows = conn.execute("""
            SELECT log_date, bed_time, wake_time
            FROM sleep_logs WHERE user_id=?
            ORDER BY log_date DESC LIMIT 14
        """, (user_id,)).fetchall()
        goal_row = conn.execute("SELECT * FROM goals WHERE user_id=?", (user_id,)).fetchone()

    if not rows:
        raise HTTPException(400, "No sleep data yet. Log a few nights first!")

    entries = [{"date": r["log_date"], "bed": r["bed_time"],
                "wake": r["wake_time"],
                "hours": sleep_duration_hours(r["bed_time"], r["wake_time"])}
               for r in rows]

    goal_txt = ""
    if goal_row:
        goal_txt = f"Target: sleep by {goal_row['target_bed']}, wake at {goal_row['target_wake']} ({goal_row['target_hours']}h)."

    data_str = "\n".join(
        f"  {e['date']}: slept {e['bed']}→{e['wake']} ({e['hours']}h)"
        for e in entries
    )
    avg_hours = round(sum(e["hours"] for e in entries) / len(entries), 1)

    if not CLAUDE_API_KEY:
        return {"analysis": f"Average sleep: {avg_hours}h over {len(entries)} nights. Add your CLAUDE_API_KEY for AI analysis."}

    import anthropic
    client = anthropic.Anthropic(api_key=CLAUDE_API_KEY)
    prompt = (
        f"Here is my sleep log for the past {len(entries)} nights:\n{data_str}\n\n"
        f"{goal_txt}\n"
        f"Average: {avg_hours}h/night.\n\n"
        "Give me a friendly, specific 3-4 sentence sleep analysis and 2 concrete tips to improve. "
        "Be encouraging, not preachy. No markdown, plain text."
    )
    msg = client.messages.create(
        model="claude-haiku-4-5-20251001",
        max_tokens=300,
        messages=[{"role": "user", "content": prompt}],
    )
    return {"analysis": msg.content[0].text, "avg_hours": avg_hours, "nights": len(entries)}

# ── Serve static files ────────────────────────────────────────────────────────
static_dir = Path(__file__).parent / "static"
app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")

@app.get("/")
def index():
    return FileResponse(str(static_dir / "index.html"))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
