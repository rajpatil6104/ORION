"""
ORION ml-service — feature extraction + rule-based baseline (Phases 5-6).

Shared by app.py (live prediction) and train.py (model training), so the
features a model is trained on are exactly the features it predicts with.

Features (plan section 7 — all derivable from the six collections):
  plannedDurationDays, teamSize, taskCount, managerOnTimePct,
  teamOnTimePct, avgOpenTasksPerMember, scopeChanges, priorityLevel,
  progressPct, elapsedPct, behindPct, blockedTasks, doneTasksPct,
  decisionsCount, pendingDecisions.

Target (finished projects only): delayed (bool) and actualDays.
"""

import pandas as pd

FEATURES = [
    "plannedDurationDays",
    "teamSize",
    "taskCount",
    "managerOnTimePct",
    "teamOnTimePct",
    "avgOpenTasksPerMember",
    "scopeChanges",
    "priorityLevel",
    "progressPct",
    "elapsedPct",
    "behindPct",
    "blockedTasks",
    "doneTasksPct",
    "decisionsCount",
    "pendingDecisions",
]

PRIORITY_LEVEL = {"low": 0, "medium": 1, "high": 2}


def _is_delayed(row, today):
    if row.get("status") == "delayed":
        return True
    planned, actual = row.get("plannedEndDate"), row.get("actualEndDate")
    return pd.notna(planned) and pd.notna(actual) and actual > planned


def _delay_days(row, today):
    planned = row.get("plannedEndDate")
    if pd.isna(planned):
        return 0
    actual = row.get("actualEndDate")
    if pd.notna(actual):
        return max(0, (actual - planned).days)
    if row.get("status") == "delayed":
        return max(0, (today - planned).days)
    return 0


def _dominant_team(row, emp_team):
    teams = [emp_team.get(str(m), "Unassigned") for m in (row.get("team") or [])]
    if not teams:
        return "Unassigned"
    return pd.Series(teams).mode().iloc[0]


def _on_time_pct(frame):
    """% of finished projects in `frame` that were on time; None if empty."""
    if frame is None or frame.empty:
        return None
    finished = frame[frame["status"].isin(["completed", "delayed"])]
    if finished.empty:
        return None
    on_time = finished[~finished["delayed"]]
    return round(100.0 * len(on_time) / len(finished), 1)


def extract_features(data, project_id, today, overrides=None):
    """Features for one project, plus human-readable context for the UI.

    `overrides` (simulation, Phase 6) may change teamSize, scopeChanges
    and plannedEndDate (via deadlineDaysDelta) before features are computed.
    Returns (features dict, context dict) or (None, error string).
    """
    overrides = overrides or {}
    projects, tasks = data["projects"], data["tasks"]
    employees, decisions = data["employees"], data["decisions"]
    if projects.empty or project_id not in projects["_id"].astype(str).values:
        return None, "Project not found"
    row = projects[projects["_id"].astype(str) == project_id].iloc[0].copy()

    # Simulation overrides: change the inputs, re-run the same arithmetic.
    team_size_delta = int(overrides.get("teamSizeDelta") or 0)
    deadline_delta = int(overrides.get("deadlineDaysDelta") or 0)
    scope_delta = int(overrides.get("scopeChangesDelta") or 0)
    if pd.notna(row.get("plannedEndDate")) and deadline_delta:
        row["plannedEndDate"] = row["plannedEndDate"] + pd.Timedelta(days=deadline_delta)
    if "teamSize" in overrides and overrides["teamSize"] is not None:
        team_size = int(overrides["teamSize"])
    else:
        team_size = len(row.get("team") or []) + team_size_delta
    scope_changes = int(row.get("scopeChanges") or 0) + scope_delta

    start, planned = row.get("startDate"), row.get("plannedEndDate")
    planned_days = None
    elapsed_pct = None
    if pd.notna(start) and pd.notna(planned) and planned > start:
        planned_days = (planned - start).days
        elapsed_pct = round(max(0.0, min(100.0, 100.0 * (today - start).days / planned_days)), 1)
    if planned_days is None or planned_days <= 0:
        planned_days = 30
        elapsed_pct = float(row.get("progress") or 0)

    mine_tasks = tasks[tasks["projectId"].astype(str) == project_id] if not tasks.empty else pd.DataFrame()
    task_count = int(len(mine_tasks))
    done_tasks = int((mine_tasks["status"] == "done").sum()) if task_count else 0
    blocked = int((mine_tasks["status"] == "blocked").sum()) if task_count else 0
    open_statuses = ["todo", "in-progress", "blocked"]
    open_tasks = int((mine_tasks["status"].isin(open_statuses)).sum()) if task_count else 0

    emp_team = {}
    if not employees.empty and "_id" in employees.columns:
        emp_team = dict(zip(
            employees["_id"].astype(str),
            employees.get("team", pd.Series(dtype=str)).fillna("Unassigned"),
        ))
    team_name = _dominant_team(row, emp_team)

    # Past on-time rates, excluding this project itself (no leakage).
    others = projects[projects["_id"].astype(str) != project_id].copy()
    others["delayed"] = others.apply(lambda r: _is_delayed(r, today), axis=1)
    others["teamName"] = others.apply(lambda r: _dominant_team(r, emp_team), axis=1)
    mgr_hist = others[others["managerId"].astype(str) == str(row.get("managerId"))]
    team_hist = others[others["teamName"] == team_name]
    manager_on_time = _on_time_pct(mgr_hist)
    team_on_time = _on_time_pct(team_hist)

    mine_decisions = decisions[decisions["projectId"].astype(str) == project_id] if not decisions.empty else pd.DataFrame()
    pending_decisions = int((mine_decisions["outcome"] == "pending").sum()) if not mine_decisions.empty else 0

    progress = float(row.get("progress") or 0)
    behind = round(max(0.0, elapsed_pct - progress), 1)
    avg_open = round(open_tasks / team_size, 1) if team_size else float(open_tasks)

    features = {
        "plannedDurationDays": int(planned_days),
        "teamSize": int(max(1, team_size)),
        "taskCount": task_count,
        "managerOnTimePct": manager_on_time if manager_on_time is not None else 50.0,
        "teamOnTimePct": team_on_time if team_on_time is not None else 50.0,
        "avgOpenTasksPerMember": float(avg_open),
        "scopeChanges": int(max(0, scope_changes)),
        "priorityLevel": PRIORITY_LEVEL.get(str(row.get("priority") or "medium"), 1),
        "progressPct": progress,
        "elapsedPct": float(elapsed_pct),
        "behindPct": behind,
        "blockedTasks": blocked,
        "doneTasksPct": round(100.0 * done_tasks / task_count, 1) if task_count else 0.0,
        "decisionsCount": int(len(mine_decisions)),
        "pendingDecisions": pending_decisions,
    }
    context = {
        "project": {
            "id": str(row["_id"]),
            "name": row.get("name"),
            "status": row.get("status"),
            "priority": row.get("priority"),
            "teamName": team_name,
            "delayReason": None if pd.isna(row.get("delayReason")) else row.get("delayReason"),
        },
        "plannedDays": int(planned_days),
        "taskCount": task_count,
        "doneTasks": done_tasks,
        "openTasks": open_tasks,
        "blockedTasks": blocked,
        "delayDaysSoFar": int(_delay_days(row, today)),
        "managerOnTimePct": manager_on_time,
        "teamOnTimePct": team_on_time,
        "overridesApplied": {
            "teamSizeDelta": team_size_delta,
            "deadlineDaysDelta": deadline_delta,
            "scopeChangesDelta": scope_delta,
        },
    }
    return features, context


def build_training_rows(data, today):
    """One row per finished project (completed on time = success, delayed =
    failure). Cancelled / active / planned projects are not training labels.
    Returns a DataFrame with FEATURES + delayed + actualDays columns."""
    projects = data["projects"]
    if projects.empty:
        return pd.DataFrame(columns=FEATURES + ["delayed", "actualDays", "name"])
    rows = []
    for _, row in projects.iterrows():
        if row.get("status") not in ("completed", "delayed"):
            continue
        features, _ctx = extract_features(data, str(row["_id"]), today)
        if features is None:
            continue
        start, actual = row.get("startDate"), row.get("actualEndDate")
        actual_days = (actual - start).days if pd.notna(start) and pd.notna(actual) else None
        rows.append({
            **features,
            "delayed": bool(_is_delayed(row, today)),
            "actualDays": int(actual_days) if actual_days is not None else None,
            "name": row.get("name"),
            # Kept for the temporal train/test split in train.py: models
            # must be tested on LATER projects than they were trained on.
            "startDate": start if pd.notna(start) else None,
        })
    return pd.DataFrame(rows)


def baseline_predict(features):
    """Transparent rule-based scorer (plan §7, step 1). Works on Day 1 and
    is the demo fallback if the ML model misbehaves. Returns the same
    shape as the ML prediction: success %, risk, days, delay days, factors.

    This formula is formally adopted and documented in docs/risk-formula.md
    — weights, thresholds and bands live there; change both together.
    Limits: NOT a calibrated probability, weights not validated on real
    data, no guaranteed warning lead time (see the doc).
    """
    risk = 0.0
    factors = []
    behind = features["behindPct"]
    if behind > 0:
        add = min(40.0, behind * 0.8)
        risk += add
        factors.append(
            f"Behind schedule: {features['elapsedPct']:.0f}% of planned time elapsed "
            f"but only {features['progressPct']:.0f}% complete (+{add:.0f} risk)"
        )
    avg_open = features["avgOpenTasksPerMember"]
    if avg_open >= 5:
        risk += 20
        factors.append(f"Overloaded team: {avg_open:.1f} open tasks per team member (+20 risk)")
    elif avg_open >= 3:
        risk += 10
        factors.append(f"Heavy load: {avg_open:.1f} open tasks per team member (+10 risk)")
    if features["scopeChanges"] >= 5:
        risk += 15
        factors.append(f"Many scope changes: {features['scopeChanges']} so far (+15 risk)")
    elif features["scopeChanges"] >= 3:
        risk += 8
        factors.append(f"Scope changes: {features['scopeChanges']} so far (+8 risk)")
    if features["priorityLevel"] == 2:
        risk += 10
        factors.append("High priority project (+10 risk)")
    if features["managerOnTimePct"] < 50:
        risk += 10
        factors.append(
            f"Manager's past projects were on time only {features['managerOnTimePct']:.0f}% of the time (+10 risk)"
        )
    if features["teamOnTimePct"] < 50:
        risk += 5
        factors.append(
            f"Team's past projects were on time only {features['teamOnTimePct']:.0f}% of the time (+5 risk)"
        )
    if features["blockedTasks"] > 0:
        risk += 5
        factors.append(f"{features['blockedTasks']} blocked task(s) (+5 risk)")
    if features["pendingDecisions"] > 0:
        risk += 3
        factors.append(f"{features['pendingDecisions']} decision(s) still waiting for an outcome (+3 risk)")
    if not factors:
        factors.append("No strong risk signals in the current data — project looks on track.")
    risk = max(5.0, min(95.0, risk))
    success = round(100.0 - risk, 1)
    planned = features["plannedDurationDays"]
    predicted_days = int(round(planned * (1 + risk / 150.0)))
    return {
        "successProbability": success,
        "riskLevel": "high" if risk >= 60 else "medium" if risk >= 35 else "low",
        "riskScore": round(risk, 1),
        "predictedDays": predicted_days,
        "predictedDelayDays": max(0, predicted_days - planned),
        "modelUsed": "rule-based-baseline",
        "topFactors": factors,
    }
