"""SQLite persistence for IssueLens."""
from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.getenv("ISSUELENS_DB_PATH", ROOT / "data" / "issuelens.db"))


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@contextmanager
def connection() -> Iterator[sqlite3.Connection]:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with connection() as conn:
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS issues (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            issue_key TEXT UNIQUE NOT NULL,
            title TEXT NOT NULL,
            description TEXT NOT NULL,
            issue_type TEXT NOT NULL,
            priority TEXT NOT NULL,
            assigned_team TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Open',
            triage_reason TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS activity (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
            action TEXT NOT NULL,
            details TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_issues_status ON issues(status);
        CREATE INDEX IF NOT EXISTS idx_issues_priority ON issues(priority);
        CREATE INDEX IF NOT EXISTS idx_activity_issue ON activity(issue_id);
        """)
        count = conn.execute("SELECT COUNT(*) FROM issues").fetchone()[0]
        if count == 0:
            seed = [
                ("Profile API returns HTTP 500 when saving changes", "Users receive an internal server error after updating their profile. The API request fails consistently for affected accounts.", "Bug", "High", "Backend", "Open", "API failure detected; backend investigation required."),
                ("Dashboard chart does not refresh after changing date range", "The analytics dashboard keeps showing the previous chart after a user selects a new date range in the filter.", "Bug", "Medium", "Frontend", "In Progress", "UI state appears stale after filter interaction."),
                ("Add CSV export for monthly reports", "Allow users to export the monthly report table as a CSV file for offline analysis.", "Feature", "Medium", "Product", "Open", "Feature request for report export."),
                ("Keyboard users cannot reach the submit button", "The form submit control cannot be reached using keyboard navigation, blocking users who do not use a mouse.", "Bug", "High", "Frontend", "Blocked", "Accessibility issue may block a group of users."),
                ("Document local development environment setup", "The setup guide is missing instructions for creating the environment and installing dependencies.", "Documentation", "Low", "Product", "Resolved", "Documentation improvement."),
            ]
            now = utc_now()
            for index, row in enumerate(seed, start=1):
                cursor = conn.execute("""INSERT INTO issues
                    (issue_key,title,description,issue_type,priority,assigned_team,status,triage_reason,created_at,updated_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?)""", (f"IL-{index:04d}", *row, now, now))
                conn.execute("INSERT INTO activity(issue_id,action,details,created_at) VALUES(?,?,?,?)", (cursor.lastrowid, "Created", "Sample issue added for dashboard demonstration.", now))


def next_issue_key(conn: sqlite3.Connection) -> str:
    last_id = conn.execute("SELECT COALESCE(MAX(id),0)+1 FROM issues").fetchone()[0]
    return f"IL-{last_id:04d}"


def row_to_dict(row: sqlite3.Row | None):
    return dict(row) if row else None
