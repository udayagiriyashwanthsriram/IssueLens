from __future__ import annotations

import json
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.requests import Request

from .database import connection, init_db, next_issue_key, row_to_dict, utc_now
from .schemas import ActivityCreate, IssueCreate, StatusUpdate
from .triage import find_similar_issues, triage_issue

ROOT = Path(__file__).resolve().parent.parent
app = FastAPI(title="IssueLens", version="1.0.0", description="Explainable issue triage and similarity analysis.")
app.mount("/static", StaticFiles(directory=ROOT / "frontend" / "static"), name="static")
templates = Jinja2Templates(directory=ROOT / "frontend" / "templates")

ALLOWED_STATUSES = {"Open", "In Progress", "Blocked", "Resolved"}
TRANSITIONS = {
    "Open": {"In Progress", "Blocked", "Resolved"},
    "In Progress": {"Open", "Blocked", "Resolved"},
    "Blocked": {"Open", "In Progress", "Resolved"},
    "Resolved": {"Open"},
}


@app.on_event("startup")
def startup() -> None:
    init_db()


@app.get("/", response_class=HTMLResponse)
def home(request: Request):
    return templates.TemplateResponse(request=request, name="index.html", context={"request": request})


@app.get("/health")
def health():
    return {"status": "ok", "service": "IssueLens", "version": app.version}


def get_all_issues() -> list[dict]:
    with connection() as conn:
        rows = conn.execute("SELECT * FROM issues ORDER BY id DESC").fetchall()
        return [dict(row) for row in rows]


@app.get("/api/dashboard")
def dashboard():
    with connection() as conn:
        rows = conn.execute("SELECT status, priority, COUNT(*) AS total FROM issues GROUP BY status, priority").fetchall()
        total = conn.execute("SELECT COUNT(*) FROM issues").fetchone()[0]
        recent = conn.execute("SELECT * FROM issues ORDER BY id DESC LIMIT 6").fetchall()
    counts = {"Open": 0, "In Progress": 0, "Blocked": 0, "Resolved": 0}
    high = 0
    for row in rows:
        counts[row["status"]] = counts.get(row["status"], 0) + row["total"]
        if row["priority"] == "High" and row["status"] != "Resolved":
            high += row["total"]
    return {"total": total, "open": counts["Open"], "in_progress": counts["In Progress"], "blocked": counts["Blocked"], "resolved": counts["Resolved"], "high_priority_active": high, "recent": [dict(row) for row in recent]}


@app.get("/api/issues")
def list_issues(q: str = Query(default="", max_length=140), status: str = "All", priority: str = "All", issue_type: str = "All"):
    issues = get_all_issues()
    query = q.casefold().strip()
    if query:
        issues = [i for i in issues if query in i["title"].casefold() or query in i["description"].casefold() or query in i["issue_key"].casefold()]
    if status != "All":
        issues = [i for i in issues if i["status"] == status]
    if priority != "All":
        issues = [i for i in issues if i["priority"] == priority]
    if issue_type != "All":
        issues = [i for i in issues if i["issue_type"] == issue_type]
    return {"items": issues, "count": len(issues)}


@app.get("/api/triage/preview")
def preview(title: str = Query(min_length=5, max_length=140), description: str = Query(min_length=15, max_length=5000)):
    suggestions = triage_issue(title, description)
    existing = get_all_issues()
    similar = find_similar_issues(title, description, existing)
    return {**suggestions, "similar_issues": similar}


@app.post("/api/issues", status_code=201)
def create_issue(payload: IssueCreate):
    suggestion = triage_issue(payload.title, payload.description)
    existing = get_all_issues()
    similar = find_similar_issues(payload.title, payload.description, existing)
    now = utc_now()
    with connection() as conn:
        key = next_issue_key(conn)
        cursor = conn.execute("""INSERT INTO issues
            (issue_key,title,description,issue_type,priority,assigned_team,status,triage_reason,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?)""", (
                key, payload.title.strip(), payload.description.strip(), suggestion["issue_type"], suggestion["priority"],
                suggestion["assigned_team"], "Open", " ".join(suggestion["reasons"]), now, now
            ))
        issue_id = cursor.lastrowid
        conn.execute("INSERT INTO activity(issue_id,action,details,created_at) VALUES(?,?,?,?)", (issue_id, "Created", "Issue submitted and triage suggestions generated.", now))
        saved = conn.execute("SELECT * FROM issues WHERE id=?", (issue_id,)).fetchone()
    return {"issue": dict(saved), "triage": suggestion, "similar_issues": similar}


@app.get("/api/issues/{issue_id}")
def issue_detail(issue_id: int):
    with connection() as conn:
        issue = conn.execute("SELECT * FROM issues WHERE id=?", (issue_id,)).fetchone()
        if not issue:
            raise HTTPException(status_code=404, detail="Issue not found")
        activity = conn.execute("SELECT * FROM activity WHERE issue_id=? ORDER BY id DESC", (issue_id,)).fetchall()
    return {"issue": dict(issue), "activity": [dict(row) for row in activity]}


@app.patch("/api/issues/{issue_id}/status")
def update_status(issue_id: int, payload: StatusUpdate):
    if payload.status not in ALLOWED_STATUSES:
        raise HTTPException(status_code=422, detail="Unsupported status")
    now = utc_now()
    with connection() as conn:
        issue = conn.execute("SELECT * FROM issues WHERE id=?", (issue_id,)).fetchone()
        if not issue:
            raise HTTPException(status_code=404, detail="Issue not found")
        old = issue["status"]
        if payload.status not in TRANSITIONS.get(old, set()):
            raise HTTPException(status_code=409, detail=f"Cannot change status from {old} to {payload.status}")
        conn.execute("UPDATE issues SET status=?, updated_at=? WHERE id=?", (payload.status, now, issue_id))
        details = f"Status changed from {old} to {payload.status}."
        if payload.note.strip():
            details += f" Note: {payload.note.strip()}"
        conn.execute("INSERT INTO activity(issue_id,action,details,created_at) VALUES(?,?,?,?)", (issue_id, "Status updated", details, now))
        updated = conn.execute("SELECT * FROM issues WHERE id=?", (issue_id,)).fetchone()
    return {"issue": dict(updated)}


@app.post("/api/issues/{issue_id}/activity", status_code=201)
def add_activity(issue_id: int, payload: ActivityCreate):
    now = utc_now()
    with connection() as conn:
        exists = conn.execute("SELECT id FROM issues WHERE id=?", (issue_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Issue not found")
        conn.execute("INSERT INTO activity(issue_id,action,details,created_at) VALUES(?,?,?,?)", (issue_id, "Comment", payload.note.strip(), now))
        rows = conn.execute("SELECT * FROM activity WHERE issue_id=? ORDER BY id DESC", (issue_id,)).fetchall()
    return {"activity": [dict(row) for row in rows]}
