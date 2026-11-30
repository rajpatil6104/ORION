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

import importlib.util
import os
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from pymongo import MongoClient

# Load ml-service/.env on local runs (Render injects env vars directly,
# so this is a no-op there). Without this, MONGODB_URI in .env was ignored
# and the service fell back to mongodb://127.0.0.1:27017 — the cause of the
# "MongoDB unavailable: 127.0.0.1:27017 [WinError 10061]" error on localhost.
load_dotenv(Path(__file__).parent / ".env")

from features import FEATURES, baseline_predict, build_training_rows, extract_features

MODELS_DIR = Path(__file__).parent / "models"

MONGODB_URI = os.environ.get("MONGODB_URI", "mongodb://127.0.0.1:27017/orion")
DB_NAME = os.environ.get("MONGODB_DB", "orion")

# P0 fix — internal-service authentication. The Node backend sends the
# shared token as X-Internal-Token (ML_SERVICE_TOKEN, same value in the
# backend .env and in ml-service/.env). /health stays open (load
# balancers / Render health checks need it); every /analyse/* and
# /predict/* request without the right token gets 401. If no token is
# configured at all, the service still answers but logs a warning —
# that is local-dev-only behaviour, never production.
ML_SERVICE_TOKEN = os.environ.get("ML_SERVICE_TOKEN", "")
if not ML_SERVICE_TOKEN:
    print("WARNING: ML_SERVICE_TOKEN is not set — /analyse and /predict "
          "are unauthenticated. Set the same token in the backend .env "
          "and ml-service/.env (see .env.example).")

# Render 502 fix (2026-11-30): xgboost is NOT a runtime dependency any
# more (see requirements.txt) — the service must start and serve without
# it. find_spec only checks for the package, it does not import it, so
# this line can never pull in the ~336 MB NVIDIA deps. The flag is
# reported in /health so a Render log / health check shows at a glance
# whether the heavy package is present.
XGBOOST_AVAILABLE = importlib.util.find_spec("xgboost") is not None
print(f"ml-service starting (xgboost available: {XGBOOST_AVAILABLE})")

app = FastAPI(title="ORION ml-service — INSIGHT + FORECAST")


@app.middleware("http")
async def _require_internal_token(request, call_next):
    if request.url.path.startswith(("/analyse/", "/predict/")) and ML_SERVICE_TOKEN:
        if request.headers.get("x-internal-token") != ML_SERVICE_TOKEN:
            from fastapi.responses import JSONResponse
            return JSONResponse(
                status_code=401,
                content={"success": False, "detail": "Missing or invalid internal token"},
            )
    return await call_next(request)

_client = None


def get_db():
    """One shared MongoDB client for the service lifetime."""
    global _client
    if _client is None:
        _client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
    return _client[DB_NAME]


def load_frame(db, name):
    """Read a collection into a Pandas DataFrame (dates parsed).

    Only the columns INSIGHT/FORECAST actually use are fetched
    (Render 502 fix, 2026-11-30): loading whole documents wastes
    memory on the 512 MB Render free plan, and the collections will
    only grow. The projection lists below were checked against every
    field app.py and features.py read — a missing column would surface
    immediately as a KeyError in the tests / smoke test, not silently.
    """
    rows = list(db[name].find({}, LOAD_PROJECTIONS.get(name)))
    frame = pd.DataFrame(rows)
    if frame.empty:
        return frame
    # A document may simply not have a projected field (e.g. a project
    # with no managerId yet) — MongoDB then omits the column entirely,
    # and code like projects["managerId"] would KeyError. Fill any
    # missing projected column with NA so the column always exists.
    for col in (LOAD_PROJECTIONS.get(name) or {}):
        if col not in frame.columns:
            frame[col] = pd.NA
    for col in ("startDate", "plannedEndDate", "actualEndDate", "dueDate",
                "completedAt", "date", "createdAt", "updatedAt"):
        if col in frame.columns:
            frame[col] = pd.to_datetime(frame[col], errors="coerce")
    if "_id" in frame.columns:
        frame["_id"] = frame["_id"].astype(str)
    return frame


# Columns each endpoint actually reads, per collection. Keep in sync
# with app.py / features.py field usage (see load_frame).
LOAD_PROJECTIONS = {
    "projects": {"name": 1, "status": 1, "progress": 1, "delayReason": 1,
                 "scopeChanges": 1, "priority": 1, "startDate": 1,
                 "plannedEndDate": 1, "actualEndDate": 1, "managerId": 1,
                 "team": 1},
    "tasks": {"projectId": 1, "assignedTo": 1, "status": 1,
              "estimatedHours": 1, "actualHours": 1},
    "employees": {"name": 1, "team": 1, "title": 1},
    "decisions": {"projectId": 1, "outcome": 1, "date": 1},
    "users": {"name": 1},
    "predictions": {"projectId": 1, "successProbability": 1,
                    "actualOutcome": 1},
}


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
        "predictions": load_frame(db, "predictions"),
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
    return {"success": True, "data": {"status": "ok", "service": "orion-ml-service", "phase": 6,
                                       "xgboostAvailable": XGBOOST_AVAILABLE}}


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
    return {"success": True, "data": _clean({
        "project": {
            "id": str(row["_id"]),
            "name": row.get("name"),
            "status": row.get("status"),
            "progress": progress,
            "scopeChanges": int(row.get("scopeChanges") or 0),
            "delayReason": None if pd.isna(row.get("delayReason")) else row.get("delayReason"),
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
    })}


# ---------------------------------------------------------------------------
# FORECAST (Phase 5) — prediction.
#
# Step 1 (plan section 7): a transparent rule-based baseline that always
# works. Step 2: the trained models from train.py (Random Forest main,
# Logistic Regression / Decision Tree / XGBoost compared) when their .pkl
# files exist — run `python train.py` to create them. Without them, the
# baseline is used and modelUsed says so honestly; nothing is invented.
# ---------------------------------------------------------------------------

_models_cache = {}


def _load_models():
    """Load the trained models once (None when train.py has not been run)."""
    if _models_cache:
        return _models_cache
    import json as _json
    try:
        import joblib
        clf_path = MODELS_DIR / "best_classifier.pkl"
        reg_path = MODELS_DIR / "days_regressor.pkl"
        metrics_path = MODELS_DIR / "metrics.json"
        _models_cache["classifier"] = joblib.load(clf_path) if clf_path.exists() else None
        _models_cache["regressor"] = joblib.load(reg_path) if reg_path.exists() else None
        _models_cache["metrics"] = _json.loads(metrics_path.read_text()) if metrics_path.exists() else None
    except Exception:
        _models_cache["classifier"] = None
        _models_cache["regressor"] = None
        _models_cache["metrics"] = None
    return _models_cache


def _clean(obj):
    """Recursively replace NaN / infinite floats with None. Pandas turns
    a null MongoDB field (e.g. a project's delayReason) into float NaN,
    and JSON cannot serialise NaN — without this, one null field 500s
    the whole endpoint (found on the Internal Wiki project, Phase 5)."""
    import math
    if isinstance(obj, float) and (math.isnan(obj) or math.isinf(obj)):
        return None
    if isinstance(obj, dict):
        return {k: _clean(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_clean(v) for v in obj]
    return obj


class PredictBody(BaseModel):
    overrides: dict = {}


def _predict(data, project_id, today, overrides=None):
    features, context = extract_features(data, project_id, today, overrides)
    if features is None:
        raise HTTPException(status_code=404, detail=context)
    baseline = baseline_predict(features)
    models = _load_models()
    result = dict(baseline)
    result["features"] = features
    result["context"] = context
    result["baseline"] = {
        "successProbability": baseline["successProbability"],
        "riskLevel": baseline["riskLevel"],
        "predictedDays": baseline["predictedDays"],
        "predictedDelayDays": baseline["predictedDelayDays"],
    }
    classifier, regressor = models.get("classifier"), models.get("regressor")
    metrics = models.get("metrics") or {}
    if classifier is not None:
        try:
            import pandas as _pd
            row = _pd.DataFrame([features])[FEATURES]
            proba = classifier.predict_proba(row)[0]
            # predict_proba columns follow the classifier's classes_.
            delayed_idx = list(classifier.classes_).index(1) if 1 in list(classifier.classes_) else 1
            p_delayed = float(proba[delayed_idx])
            ml_success = round(100.0 * (1 - p_delayed), 1)
            days = baseline["predictedDays"]
            if regressor is not None:
                days = int(round(float(regressor.predict(row)[0])))
                days = max(int(features["plannedDurationDays"] * 0.5), min(days, int(features["plannedDurationDays"] * 3)))
            risk = 100.0 - ml_success
            result.update({
                "successProbability": ml_success,
                "riskLevel": "high" if risk >= 60 else "medium" if risk >= 35 else "low",
                "riskScore": round(risk, 1),
                "predictedDays": days,
                "predictedDelayDays": max(0, days - features["plannedDurationDays"]),
                "modelUsed": metrics.get("bestModel", "trained-classifier"),
            })
            # Keep the plain-word baseline factors, and add the model's
            # strongest signals so the prediction stays explainable.
            # (P0 fix: these are signal strengths — importances for tree
            # models, |coefficients| for logistic regression — never
            # presented as "feature importances".)
            signals = (metrics.get("featureSignalStrengths")
                       or metrics.get("featureImportances") or {})
            top_signals = sorted(signals.items(), key=lambda kv: -kv[1])[:3]
            if top_signals:
                result["topFactors"] = list(baseline["topFactors"]) + [
                    f"Model's strongest signals: {', '.join(name for name, _ in top_signals)} "
                    f"(trained on {metrics.get('finishedProjects', '?')} finished projects, "
                    f"accuracy {metrics.get('bestAccuracy', '?')})."
                ]
        except Exception:
            # A broken model must never break the demo — the baseline stands.
            result["modelUsed"] = "rule-based-baseline"
    return _clean(result)


@app.post("/predict/project/{project_id}")
def predict_project(project_id: str, body: PredictBody = PredictBody()):
    """Predict one project. `overrides` (teamSizeDelta / deadlineDaysDelta /
    scopeChangesDelta) re-runs the same calculation with changed inputs —
    that is the Scenario Simulator (Phase 6); Node does not save a simulated
    prediction."""
    data = load_all()
    today = pd.Timestamp(datetime.now(timezone.utc).date())
    result = _predict(data, project_id, today, body.overrides or {})
    return {"success": True, "data": result}


@app.get("/predict/models")
def predict_models():
    models = _load_models()
    metrics = models.get("metrics") or {}
    return {"success": True, "data": {
        "trained": models.get("classifier") is not None,
        "bestModel": metrics.get("bestModel"),
        "bestAccuracy": metrics.get("bestAccuracy"),
        "bestF1": metrics.get("bestF1"),
        "bestPRAuc": metrics.get("bestPRAuc"),
        "split": metrics.get("split"),
        "models": metrics.get("models", {}),
        "confusionMatrix": metrics.get("confusionMatrix"),
        "daysRegressorMAE": metrics.get("daysRegressorMAE"),
        "featureSignalStrengths": metrics.get(
            "featureSignalStrengths", metrics.get("featureImportances", {})),
        "featureSignalType": metrics.get("featureSignalType"),
        "trainedAt": metrics.get("trainedAt"),
        "note": metrics.get("note") if models.get("classifier") is not None else
                "No trained model found — run `python train.py` in ml-service. "
                "Predictions currently use the rule-based baseline.",
    }}


@app.get("/predict/accuracy")
def predict_accuracy():
    """Training metrics (from train.py) + live predicted-vs-actual agreement
    from the saved Predictions collection."""
    data = load_all()
    models = _load_models()
    metrics = models.get("metrics") or {}
    preds = data.get("predictions")
    total = with_actual = correct = 0
    if preds is not None and not preds.empty and "actualOutcome" in preds.columns:
        total = int(len(preds))
        done = preds[preds["actualOutcome"].notna() & (preds["actualOutcome"] != "")]
        with_actual = int(len(done))
        for _, p in done.iterrows():
            # Correct when a <50% success prediction lines up with a delay,
            # or a >=50% prediction lines up with on-time.
            if (float(p.get("successProbability") or 0) < 50) == (str(p.get("actualOutcome")) == "delayed"):
                correct += 1
    return {"success": True, "data": {
        "training": {
            "bestModel": metrics.get("bestModel"),
            "bestAccuracy": metrics.get("bestAccuracy"),
            "bestF1": metrics.get("bestF1"),
            "bestPRAuc": metrics.get("bestPRAuc"),
            "split": metrics.get("split"),
            "models": metrics.get("models", {}),
            "confusionMatrix": metrics.get("confusionMatrix"),
            "daysRegressorMAE": metrics.get("daysRegressorMAE"),
            "trainSize": metrics.get("trainSize"),
            "testSize": metrics.get("testSize"),
            "trainedAt": metrics.get("trainedAt"),
        },
        "live": {
            "predictionsSaved": total,
            "withActualOutcome": with_actual,
            "correct": correct,
            "liveAccuracy": round(100.0 * correct / with_actual, 1) if with_actual else None,
        },
    }}
