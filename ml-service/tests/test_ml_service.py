"""
P0 tests for ml-service (first Python tests in the repo).

Covers:
  1. Internal-token auth: /health is open; /analyse/* and /predict/*
     return 401 without the token (or with a wrong one) and pass the
     gate with the right token. MongoDB is pointed at a dead port, so a
     request that passes the gate gets a clean 503 (Mongo unavailable)
     instead of data — that is the point: the gate runs before the DB.
  2. FORECAST baseline determinism: same features in -> same prediction
     out, risk clamped to 5–95, and the documented risk bands.
  3. Temporal train/test split: the test set is the LATEST projects,
     never a random sample.
  4. model_scores reports F1 and PR-AUC alongside accuracy, in [0, 1].

Run from ml-service/:  pip install -r requirements.txt -r requirements-test.txt
                       python -m pytest tests/ -v
"""
import os

# Set BEFORE importing app: the token is read at import time.
os.environ["ML_SERVICE_TOKEN"] = "p0-test-token"
os.environ["MONGODB_URI"] = "mongodb://127.0.0.1:27099/orion"
os.environ["MONGODB_DB"] = "orion"

import pandas as pd
import pytest
from fastapi.testclient import TestClient

import app as ml_app
from features import FEATURES, baseline_predict
from train import model_scores, temporal_train_test_split

TOKEN = "p0-test-token"
HEADERS = {"X-Internal-Token": TOKEN}

client = TestClient(ml_app.app)


# --- 1. Internal-token auth -------------------------------------------------

def test_health_is_open_without_a_token():
    assert client.get("/health").status_code == 200


def test_analyse_rejects_missing_token():
    assert client.get("/analyse/delay-causes").status_code == 401


def test_analyse_rejects_wrong_token():
    res = client.get("/analyse/delay-causes", headers={"X-Internal-Token": "nope"})
    assert res.status_code == 401


def test_analyse_passes_gate_with_token_then_503s_on_dead_mongo():
    # 503 (not 401) proves the token gate passed and the request reached
    # the MongoDB check, which fails cleanly because no MongoDB runs here.
    res = client.get("/analyse/delay-causes", headers=HEADERS)
    assert res.status_code == 503


def test_predict_models_rejects_missing_token():
    assert client.get("/predict/models").status_code == 401


def test_predict_models_ok_with_token():
    res = client.get("/predict/models", headers=HEADERS)
    assert res.status_code == 200
    # The renamed field: signal strengths, never "featureImportances".
    assert "featureSignalStrengths" in res.json()["data"]
    assert "featureImportances" not in res.json()["data"]


# --- 2. Baseline determinism ------------------------------------------------

def _features(**overrides):
    base = {
        "plannedDurationDays": 60,
        "teamSize": 5,
        "taskCount": 10,
        "managerOnTimePct": 80.0,
        "teamOnTimePct": 75.0,
        "avgOpenTasksPerMember": 2.0,
        "scopeChanges": 1,
        "priorityLevel": 1,
        "progressPct": 50.0,
        "elapsedPct": 50.0,
        "behindPct": 0.0,
        "blockedTasks": 0,
        "doneTasksPct": 50.0,
        "decisionsCount": 2,
        "pendingDecisions": 0,
    }
    base.update(overrides)
    return base


def test_baseline_is_deterministic():
    first = baseline_predict(_features(behindPct=20.0, scopeChanges=4))
    second = baseline_predict(_features(behindPct=20.0, scopeChanges=4))
    assert first == second
    # behind 20 -> +16, scope 4 -> +8, total risk 24 -> low band (<35)
    assert first["riskLevel"] == "low"
    assert first["riskScore"] == 24.0
    assert first["successProbability"] == 76.0


def test_baseline_risk_bands_and_clamp():
    low = baseline_predict(_features())
    assert low["riskLevel"] == "low"
    high = baseline_predict(_features(
        behindPct=80.0, avgOpenTasksPerMember=6.0, scopeChanges=6,
        priorityLevel=2, managerOnTimePct=10.0, teamOnTimePct=10.0,
        blockedTasks=3, pendingDecisions=2,
    ))
    assert high["riskLevel"] == "high"
    assert 5.0 <= high["riskScore"] <= 95.0  # clamped, never 0 or 100
    assert 5.0 <= low["riskScore"] <= 95.0


# --- 3. Temporal split -------------------------------------------------------

def test_temporal_split_uses_the_latest_projects_as_test():
    rows = pd.DataFrame([
        {**{f: 0 for f in FEATURES}, "delayed": False, "actualDays": 10,
         "startDate": pd.Timestamp(f"2026-01-{day:02d}")}
        for day in range(1, 9)
    ])
    _, X_test, _, y_test, rows_sorted = temporal_train_test_split(rows, test_fraction=0.25)
    assert len(X_test) == 2
    # The test rows are the two LATEST start dates, in order.
    assert list(rows_sorted["startDate"].iloc[-2:]) == [
        pd.Timestamp("2026-01-07"), pd.Timestamp("2026-01-08"),
    ]
    assert len(y_test) == 2


# --- 5. Render 502 fix: service must run without xgboost -------------------
# (requirements.txt no longer installs it; train.py skips it. If app.py
# ever imported xgboost at module level, the Render service would fail
# to start on the light install — this test guards that.)

def test_app_imports_without_xgboost():
    import sys
    assert "xgboost" not in sys.modules
    assert ml_app.XGBOOST_AVAILABLE is False  # this VM's venv has no xgboost


def test_health_reports_xgboost_flag():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["data"]["xgboostAvailable"] is False


class _FakeCollection:
    """Minimal stand-in for a pymongo collection: records the projection
    it was asked for and returns canned documents."""
    def __init__(self, docs):
        self.docs = docs
        self.seen_projection = "not-called"

    def find(self, *args, **kwargs):
        self.seen_projection = args[1] if len(args) > 1 else kwargs.get("projection")
        return list(self.docs)


def test_load_frame_uses_a_projection_and_fills_missing_columns():
    from app import LOAD_PROJECTIONS, load_frame
    # Document deliberately lacks managerId and scopeChanges.
    coll = _FakeCollection([{"_id": "p1", "name": "Demo", "status": "active"}])
    frame = load_frame({"projects": coll}, "projects")
    assert coll.seen_projection == LOAD_PROJECTIONS["projects"]
    assert "managerId" in frame.columns and "scopeChanges" in frame.columns
    assert frame.iloc[0]["name"] == "Demo"


def test_load_frame_projection_covers_every_collection():
    from app import LOAD_PROJECTIONS
    for name in ("projects", "tasks", "employees", "decisions", "users", "predictions"):
        assert name in LOAD_PROJECTIONS and LOAD_PROJECTIONS[name]

def test_model_scores_reports_f1_and_pr_auc():
    from sklearn.linear_model import LogisticRegression

    X = pd.DataFrame({"a": [0, 0, 0, 1, 1, 1, 0, 1], "b": [1, 0, 1, 0, 1, 0, 1, 0]})
    y = pd.Series([0, 0, 0, 1, 1, 1, 0, 1])
    model = LogisticRegression(max_iter=1000).fit(X, y)
    scores = model_scores(model, X, y)
    assert set(scores) == {"accuracy", "f1", "prAuc"}
    for value in scores.values():
        assert value is None or 0.0 <= value <= 1.0
    # On its own training data this separable toy set scores perfectly.
    assert scores["accuracy"] == 1.0
    assert scores["f1"] == 1.0
