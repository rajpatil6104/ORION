"""
ORION ml-service — Phase 4: INSIGHT (Analytics).

One small FastAPI service that reads the same MongoDB as the Node backend
and aggregates real project / task / decision history with Pandas.

Endpoints (all read-only, all computed from the database — nothing is
hard-coded; change the seed data and the percentages move):
  GET /health                     — service is up (does not need MongoDB)
  GET /analyse/delay-causes       — why projects are delayed (% by delayReason)
  GET /analyse/performance        — delayed vs on-time by team / manager,
                                    average delay days, scope changes vs delay
  GET /analyse/resources          — tasks completed per employee, open-task load
  GET /analyse/project/{id}       — delay / progress analysis for one project

Every analysis returns a generated `insight` sentence computed from the
numbers, so the INSIGHT page can show one written sentence under each chart.

Run (from the repo root):
  cd ml-service
  python -m venv .venv && .venv\\Scripts\\activate   # Windows
  pip install -r requirements.txt
  copy .env.example .env   # set MONGODB_URI (Atlas, same as the backend)
  uvicorn app:app --host 127.0.0.1 --port 8000
"""

import os
from datetime import datetime, timezone

import pandas as pd
from fastapi import FastAPI, HTTPException
from pymongo import MongoClient

MONGODB_URI = os.environ.get("MONGODB_URI", "mongodb://127.0.0.1:27017/orion")
DB_NAME = os.environ.get("MONGODB_DB", "orion")

app = FastAPI(title="ORION ml-service — INSIGHT")

_client = None


def get_db():
    """One shared MongoDB client for the service lifetime."""
    global _client
    if _client is None:
        _client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
    return _client[DB_NAME]


def load_frame(db, name):
    """Read a whole collection into a Pandas DataFrame (dates parsed)."""
    rows = list(db[name].find())
    frame = pd.DataFrame(rows)
    if frame.empty:
        return frame
    for col in ("startDate", "plannedEndDate", "actualEndDate", "dueDate",
                "completedAt", "date", "createdAt", "updatedAt"):
        if col in frame.columns:
            frame[col] = pd.to_datetime(frame[col], errors="coerce")
    if "_id" in frame.columns:
        frame["_id"] = frame["_id"].astype(str)
    return frame


def load_all():
    """Load the collections INSIGHT needs; 503 if MongoDB is unreachable."""
    try:
        db = get_db()
        db.command("ping")
    except Exception as exc:  # noqa: BLE001 — surfaced as a clean 503
        raise HTTPException(
            status_code=503,
            detail=f"MongoDB unavailable: {exc}. Check MONGODB_URI in ml-service/.env.",
        ) from exc
    return {
        "projects": load_frame(db, "projects"),
        "tasks": load_frame(db, "tasks"),
        "employees": load_frame(db, "employees"),
        "decisions": load_frame(db, "decisions"),
        "users": load_frame(db, "users"),
    }


def delay_days(row, today):
    """Days a project finished late (or is running late); 0 when on time."""
    planned = row.get("plannedEndDate")
    if pd.isna(planned):
        return 0
    actual = row.get("actualEndDate")
    if pd.notna(actual):
        return max(0, (actual - planned).days)
    if row.get("status") == "delayed":
        return max(0, (today - planned).days)
    return 0


def is_delayed(row, today):
    """Delayed = status 'delayed', or finished after its planned end date."""
    if row.get("status") == "delayed":
        return True
    planned, actual = row.get("plannedEndDate"), row.get("actualEndDate")
    return pd.notna(planned) and pd.notna(actual) and actual > planned


REASON_LABELS = {
    "resource": "resource issues",
    "scope": "scope changes",
    "availability": "team availability",
    "other": "other causes",
}


def pct(part, whole):
    return round(100.0 * part / whole, 1) if whole else 0.0


@app.get("/health")
def health():
    return {"success": True, "data": {"status": "ok", "service": "orion-ml-service", "phase": 4}}


@app.get("/analyse/delay-causes")
def delay_causes():
    data = load_all()
    projects = data["projects"]
    today = pd.Timestamp(datetime.now(timezone.utc).date())
    if projects.empty:
        return {"success": True, "data": {
            "totalProjects": 0, "delayedProjects": 0, "delayedWithKnownReason": 0,
            "causes": [],
            "insight": "No projects in the database yet — seed the demo data first.",
        }}

    projects = projects.copy()
    projects["delayed"] = projects.apply(lambda r: is_delayed(r, today), axis=1)
    delayed = projects[projects["delayed"]]
    known = delayed[delayed["delayReason"].notna() & (delayed["delayReason"] != "")]
    causes = []
    if not known.empty:
        counts = known["delayReason"].value_counts()
        for reason, count in counts.items():
            causes.append({
                "reason": reason,
                "label": REASON_LABELS.get(reason, reason),
                "count": int(count),
                "percent": pct(count, len(known)),
            })
        causes.sort(key=lambda c: -c["count"])
    if causes:
        top = causes[0]
        insight = (
            f"{top['percent']}% of delays are {top['label']}, the largest single cause "
            f"({top['count']} of {len(known)} delayed projects with a recorded reason)."
        )
    elif len(delayed):
        insight = (
            f"{len(delayed)} project(s) are delayed, but none has a delay reason recorded, "
            "so no cause split can be computed — record a delay reason on delayed projects."
        )
    else:
        insight = "No project is delayed in the current data, so there is no delay-cause split to show."
    return {"success": True, "data": {
        "totalProjects": int(len(projects)),
        "delayedProjects": int(len(delayed)),
        "delayedWithKnownReason": int(len(known)),
        "causes": causes,
        "insight": insight,
    }}


@app.get("/analyse/performance")
def performance():
    data = load_all()
    projects, tasks = data["projects"], data["tasks"]
    today = pd.Timestamp(datetime.now(timezone.utc).date())
    if projects.empty:
        return {"success": True, "data": {
            "totalProjects": 0, "completedProjects": 0, "delayedProjects": 0,
            "onTimeProjects": 0, "onTimePct": 0.0, "avgDelayDays": None,
            "avgScopeChangesDelayed": None, "avgScopeChangesOnTime": None,
            "byTeam": [], "byManager": [],
            "tasks": {"total": 0, "done": 0, "completionPct": 0.0},
            "insight": "No projects in the database yet — seed the demo data first.",
        }}

    projects = projects.copy()
    projects["delayed"] = projects.apply(lambda r: is_delayed(r, today), axis=1)
    projects["delayDays"] = projects.apply(lambda r: delay_days(r, today), axis=1)
    finished = projects[projects["status"].isin(["completed", "delayed", "cancelled"])]
    delayed = projects[projects["delayed"]]
    on_time = finished[~finished["delayed"]]

    # Team of a project = the team most of its team members belong to.
    emp_team = {}
    if not data["employees"].empty and "_id" in data["employees"].columns:
        emp_team = dict(zip(
            data["employees"]["_id"].astype(str),
            data["employees"].get("team", pd.Series(dtype=str)).fillna("Unassigned"),
        ))
    manager_name = {}
    if not data["users"].empty and "_id" in data["users"].columns:
        manager_name = dict(zip(
            data["users"]["_id"].astype(str),
            data["users"].get("name", pd.Series(dtype=str)).fillna("Unknown"),
        ))

    def project_team(row):
        teams = [emp_team.get(str(m), "Unassigned") for m in (row.get("team") or [])]
        if not teams:
            return "Unassigned"
        return pd.Series(teams).mode().iloc[0]

    projects["teamName"] = projects.apply(project_team, axis=1)
    projects["managerName"] = projects["managerId"].astype(str).map(manager_name).fillna("Unknown")

    def group_summary(frame, key):
        out = []
        for name, group in frame.groupby(key):
            d = group[group["delayed"]]
            out.append({
                "name": str(name),
                "total": int(len(group)),
                "completed": int((group["status"] == "completed").sum()),
                "delayed": int(len(d)),
                "onTimePct": pct(len(group) - len(d), len(group)),
                "avgDelayDays": round(float(d["delayDays"].mean()), 1) if len(d) else None,
            })
        return sorted(out, key=lambda g: -g["total"])

    tasks_done = int((tasks["status"] == "done").sum()) if not tasks.empty else 0
    avg_delay = round(float(delayed["delayDays"].mean()), 1) if len(delayed) else None
    avg_scope_delayed = round(float(delayed["scopeChanges"].mean()), 1) if len(delayed) else None
    avg_scope_ontime = round(float(on_time["scopeChanges"].mean()), 1) if len(on_time) else None
    on_time_pct = pct(len(on_time), len(finished))
    if avg_scope_delayed is not None and avg_scope_ontime is not None:
        insight = (
            f"{len(on_time)} of {len(finished)} finished projects were on time ({on_time_pct}%). "
            f"Delayed projects averaged {avg_scope_delayed} scope changes vs "
            f"{avg_scope_ontime} for on-time projects, and were on average "
            f"{avg_delay} days late."
        )
    elif len(finished):
        insight = (
            f"{len(on_time)} of {len(finished)} finished projects were on time ({on_time_pct}%)."
        )
    else:
        insight = "No finished project in the data yet, so on-time performance cannot be measured."
    return {"success": True, "data": {
        "totalProjects": int(len(projects)),
        "completedProjects": int((projects["status"] == "completed").sum()),
        "delayedProjects": int(len(delayed)),
        "onTimeProjects": int(len(on_time)),
        "onTimePct": on_time_pct,
        "avgDelayDays": avg_delay,
        "avgScopeChangesDelayed": avg_scope_delayed,
        "avgScopeChangesOnTime": avg_scope_ontime,
        "byTeam": group_summary(projects, "teamName"),
        "byManager": group_summary(projects, "managerName"),
        "tasks": {
            "total": int(len(tasks)),
            "done": tasks_done,
            "completionPct": pct(tasks_done, len(tasks)),
        },
        "insight": insight,
    }}


@app.get("/analyse/resources")
def resources():
    data = load_all()
    employees, tasks = data["employees"], data["tasks"]
    if employees.empty:
        return {"success": True, "data": {
            "employees": [], "byTeam": [], "mostLoaded": None,
            "insight": "No employees in the database yet — seed the demo data first.",
        }}
    employees = employees.copy()
    employees["_id"] = employees["_id"].astype(str)
    open_statuses = ["todo", "in-progress", "blocked"]
    rows = []
    for _, emp in employees.iterrows():
        mine = tasks[tasks["assignedTo"].astype(str) == emp["_id"]] if not tasks.empty else pd.DataFrame()
        open_tasks = int((mine["status"].isin(open_statuses)).sum()) if not mine.empty else 0
        done_tasks = int((mine["status"] == "done").sum()) if not mine.empty else 0
        done = mine[mine["status"] == "done"] if not mine.empty else pd.DataFrame()
        rows.append({
            "name": emp.get("name", "Unknown"),
            "team": emp.get("team", "Unassigned"),
            "title": emp.get("title", ""),
            "openTasks": open_tasks,
            "doneTasks": done_tasks,
            "totalTasks": int(len(mine)),
            "estimatedHours": float(done["estimatedHours"].fillna(0).sum()) if not done.empty else 0.0,
            "actualHours": float(done["actualHours"].fillna(0).sum()) if not done.empty else 0.0,
            # Overloaded = 5 or more open tasks (documented threshold).
            "overloaded": open_tasks >= 5,
        })
    rows.sort(key=lambda r: -r["openTasks"])
    by_team = []
    for team, group in pd.DataFrame(rows).groupby("team"):
        by_team.append({
            "team": str(team),
            "members": int(len(group)),
            "openTasks": int(group["openTasks"].sum()),
            "avgOpenPerMember": round(float(group["openTasks"].mean()), 1),
        })
    by_team.sort(key=lambda t: -t["openTasks"])
    most = rows[0] if rows else None
    overloaded = [r for r in rows if r["overloaded"]]
    if most and most["openTasks"]:
        insight = (
            f"{most['name']} ({most['team']}) carries the heaviest load with "
            f"{most['openTasks']} open tasks. "
            f"{len(overloaded)} employee(s) are overloaded (5+ open tasks)."
        )
    else:
        insight = "No open tasks are assigned in the current data, so nobody is overloaded."
    return {"success": True, "data": {
        "employees": rows,
        "byTeam": by_team,
        "mostLoaded": {"name": most["name"], "team": most["team"], "openTasks": most["openTasks"]} if most else None,
        "insight": insight,
    }}


@app.get("/analyse/project/{project_id}")
def project_analysis(project_id: str):
    data = load_all()
    projects, tasks, decisions = data["projects"], data["tasks"], data["decisions"]
    if projects.empty or project_id not in projects["_id"].astype(str).values:
        raise HTTPException(status_code=404, detail="Project not found")
    row = projects[projects["_id"].astype(str) == project_id].iloc[0]
    today = pd.Timestamp(datetime.now(timezone.utc).date())
    start, planned = row.get("startDate"), row.get("plannedEndDate")
    elapsed_pct = None
    if pd.notna(start) and pd.notna(planned) and planned > start:
        elapsed_pct = round(max(0.0, min(100.0, 100.0 * (today - start).days / (planned - start).days)), 1)
    mine = tasks[tasks["projectId"].astype(str) == project_id] if not tasks.empty else pd.DataFrame()
    total_tasks = int(len(mine))
    done_tasks = int((mine["status"] == "done").sum()) if total_tasks else 0
    blocked = int((mine["status"] == "blocked").sum()) if total_tasks else 0
    mine_decisions = decisions[decisions["projectId"].astype(str) == project_id] if not decisions.empty else pd.DataFrame()
    by_outcome = mine_decisions["outcome"].value_counts().to_dict() if not mine_decisions.empty else {}
    progress = float(row.get("progress") or 0)
    d_days = delay_days(row, today)
    if elapsed_pct is not None:
        behind = "behind schedule" if progress < elapsed_pct else "on track"
        insight = (
            f"{row.get('name')} is {progress:.0f}% complete with {elapsed_pct}% of its planned "
            f"time elapsed — {behind}. It has {done_tasks} of {total_tasks} tasks done, "
            f"{blocked} blocked, {int(row.get('scopeChanges') or 0)} scope change(s), "
            f"and is {d_days} day(s) late."
        )
    else:
        insight = f"{row.get('name')} is {progress:.0f}% complete with {done_tasks} of {total_tasks} tasks done."
    return {"success": True, "data": {
        "project": {
            "id": str(row["_id"]),
            "name": row.get("name"),
            "status": row.get("status"),
            "progress": progress,
            "scopeChanges": int(row.get("scopeChanges") or 0),
            "delayReason": row.get("delayReason"),
            "startDate": row.get("startDate").isoformat() if pd.notna(start) else None,
            "plannedEndDate": row.get("plannedEndDate").isoformat() if pd.notna(planned) else None,
            "actualEndDate": row.get("actualEndDate").isoformat() if pd.notna(row.get("actualEndDate")) else None,
        },
        "delayDays": int(d_days),
        "elapsedPct": elapsed_pct,
        "tasks": {"total": total_tasks, "done": done_tasks, "blocked": blocked,
                  "completionPct": pct(done_tasks, total_tasks)},
        "decisions": {"total": int(len(mine_decisions)),
                      "byOutcome": {str(k): int(v) for k, v in by_outcome.items()}},
        "insight": insight,
    }}
