"""
ORION ml-service — model training (Phase 5: FORECAST).

Trains the plan's models on the seeded project history and saves the best
classifier + the days regressor under ml-service/models/.

  cd ml-service
  python train.py            # uses MONGODB_URI from .env, else localhost

  # Install training deps first: pip install -r requirements-train.txt
  # (requirements.txt, the runtime set, does NOT include xgboost —
  # it is too heavy for Render's free plan, see requirements.txt.
  # Without xgboost the XGBoost comparison is skipped, 3 models.)

Models (plan section 7, step 2): Logistic Regression, Decision Tree,
Random Forest (main classifier), XGBoost (comparison, skipped with a clear
note if xgboost is not installed), Random Forest Regressor for days.

Outputs (ml-service/models/metrics.json — committed, it is plain JSON):
  per-model accuracy, F1 and PR-AUC, the best model's confusion matrix,
  model signal strengths (importances for tree models, |coefficients|
  for logistic regression — never called "importances"), train/test
  sizes, and the training date. The split is TEMPORAL (train on the
  earliest projects, test on the latest). With seeded + limited data
  the scores will be modest — this script reports the pipeline honestly
  instead of inflating a number.

The saved .pkl model files are NOT committed (binary files, and they can
be regenerated any time with this script). Without them, /predict falls
back to the rule-based baseline, which always works.
"""

import json
import os
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from dotenv import load_dotenv
from pymongo import MongoClient

from features import FEATURES, build_training_rows

load_dotenv(Path(__file__).parent / ".env")

MONGODB_URI = os.environ.get("MONGODB_URI", "mongodb://127.0.0.1:27017/orion")
DB_NAME = os.environ.get("MONGODB_DB", "orion")
MODELS_DIR = Path(__file__).parent / "models"


def load_data():
    client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
    db = client[DB_NAME]
    data = {}
    for name in ("projects", "tasks", "employees", "decisions", "users"):
        frame = pd.DataFrame(list(db[name].find()))
        if not frame.empty:
            for col in ("startDate", "plannedEndDate", "actualEndDate", "dueDate",
                        "completedAt", "date", "createdAt", "updatedAt"):
                if col in frame.columns:
                    frame[col] = pd.to_datetime(frame[col], errors="coerce")
            if "_id" in frame.columns:
                frame["_id"] = frame["_id"].astype(str)
        data[name] = frame
    return data


def temporal_train_test_split(rows, test_fraction=0.25):
    """TEMPORAL split: rows ordered by project start date; the LAST
    `test_fraction` (the most recent projects) are the test set. No
    shuffling, no stratification — a model must be tested on projects
    from *after* the ones it trained on, or it looks better than it is.
    Returns (X_train, X_test, y_train, y_test, rows_sorted)."""
    rows_sorted = rows.sort_values("startDate", na_position="last").reset_index(drop=True)
    X = rows_sorted[FEATURES]
    y = rows_sorted["delayed"].astype(int)
    n_test = max(1, int(round(len(rows_sorted) * test_fraction)))
    return (X.iloc[:-n_test], X.iloc[-n_test:], y.iloc[:-n_test], y.iloc[-n_test:],
            rows_sorted)


def model_scores(model, X_test, y_test):
    """accuracy + F1 + PR-AUC for one fitted model on the test set.
    F1/PR-AUC are computed on the delayed class (accuracy alone on a
    mostly-on-time test set hides a model that never predicts a delay).
    PR-AUC is None when the test set has only one class."""
    from sklearn.metrics import accuracy_score, average_precision_score, f1_score
    y_pred = model.predict(X_test)
    acc = round(float(accuracy_score(y_test, y_pred)), 3)
    f1 = round(float(f1_score(y_test, y_pred, zero_division=0)), 3)
    pr_auc = None
    if len(set(y_test.tolist())) >= 2:
        try:
            pr_auc = round(float(average_precision_score(y_test, model.predict_proba(X_test)[:, 1])), 3)
        except Exception:
            pr_auc = None
    return {"accuracy": acc, "f1": f1, "prAuc": pr_auc}


def main():
    from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import confusion_matrix, f1_score
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import StandardScaler
    from sklearn.tree import DecisionTreeClassifier
    import joblib

    try:
        from xgboost import XGBClassifier
        has_xgb = True
    except ImportError:
        has_xgb = False
        print("NOTE: xgboost is not installed — XGBoost comparison is skipped. "
              "pip install -r requirements-train.txt to include it.")

    data = load_data()
    today = pd.Timestamp(datetime.now(timezone.utc).date())
    rows = build_training_rows(data, today)
    print(f"Training rows (finished projects): {len(rows)} "
          f"({int(rows['delayed'].sum()) if len(rows) else 0} delayed)")
    if len(rows) < 10:
        raise SystemExit(
            "Too little training data: need at least 10 finished projects. "
            "Run the seed script first (it creates 60 projects)."
        )

    X = rows[FEATURES]
    y = rows["delayed"].astype(int)
    X_train, X_test, y_train, y_test, rows_sorted = temporal_train_test_split(rows)
    print(f"  Temporal split: train {len(X_train)} (earliest projects), "
          f"test {len(X_test)} (latest projects)")

    models = {
        "logistic-regression": Pipeline([
            ("scaler", StandardScaler()),
            ("clf", LogisticRegression(max_iter=1000)),
        ]),
        "decision-tree": DecisionTreeClassifier(max_depth=4, random_state=42),
        "random-forest": RandomForestClassifier(n_estimators=100, random_state=42),
    }
    if has_xgb:
        models["xgboost"] = XGBClassifier(
            n_estimators=100, max_depth=3, eval_metric="logloss", random_state=42)

    def _pr_auc(model, X_, y_):
        return model_scores(model, X_, y_)["prAuc"]

    results = {}
    best_name, best_acc, best_model = None, -1.0, None
    for name, model in models.items():
        model.fit(X_train, y_train)
        scores = model_scores(model, X_test, y_test)
        acc = scores["accuracy"]
        results[name] = scores
        print(f"  {name}: accuracy {acc:.3f}, F1 {scores['f1']:.3f}, PR-AUC {scores['prAuc']}")
        if acc > best_acc:
            best_name, best_acc, best_model = name, acc, model

    # Days regression on finished projects with a known actual duration
    # (temporal split too: train on the earliest, test on the latest).
    reg_rows = rows_sorted.dropna(subset=["actualDays"])
    reg_acc = None
    regressor = RandomForestRegressor(n_estimators=100, random_state=42)
    if len(reg_rows) >= 10:
        n_reg_test = max(1, int(round(len(reg_rows) * 0.25)))
        Xr_train, Xr_test = reg_rows[FEATURES].iloc[:-n_reg_test], reg_rows[FEATURES].iloc[-n_reg_test:]
        yr_train, yr_test = reg_rows["actualDays"].iloc[:-n_reg_test], reg_rows["actualDays"].iloc[-n_reg_test:]
        regressor.fit(Xr_train, yr_train)
        from sklearn.metrics import mean_absolute_error
        reg_acc = round(float(mean_absolute_error(yr_test, regressor.predict(Xr_test))), 1)
        print(f"  random-forest-regressor: MAE {reg_acc} days on {len(yr_test)} test projects")
    else:
        regressor.fit(rows_sorted[FEATURES], rows_sorted["actualDays"].fillna(rows_sorted[FEATURES[0]]))
        print("  regressor trained on all rows (too few finished projects for a test split)")

    # Model signal strengths (P0 fix — this used to be called
    # "featureImportances", which is wrong for the best model when it is
    # logistic regression: those numbers are |coefficients| of the
    # standardised features, they are unbounded and can exceed 1
    # (progressPct and behindPct were 1.259 in the old metrics.json).
    # For tree models the values ARE importances (they sum to ~1); for
    # logistic regression they are |coefficients|. The field name and
    # `featureSignalType` say which one it is — never call either one
    # "importances" in the UI.
    signal_strengths = {}
    signal_type = None
    if hasattr(best_model, "feature_importances_"):
        signal_strengths = {f: round(float(v), 3) for f, v in
                            zip(FEATURES, best_model.feature_importances_)}
        signal_type = "importances"
    elif hasattr(best_model, "named_steps"):
        clf = best_model.named_steps.get("clf")
        if hasattr(clf, "coef_"):
            signal_strengths = {f: round(float(abs(v)), 3) for f, v in zip(FEATURES, clf.coef_[0])}
            signal_type = "abs-coefficients"

    y_pred = best_model.predict(X_test)
    best_f1 = round(float(f1_score(y_test, y_pred, zero_division=0)), 3)
    best_pr_auc = _pr_auc(best_model, X_test, y_test)
    cm = confusion_matrix(y_test, y_pred, labels=[0, 1]).tolist()

    MODELS_DIR.mkdir(exist_ok=True)
    joblib.dump(best_model, MODELS_DIR / "best_classifier.pkl")
    joblib.dump(regressor, MODELS_DIR / "days_regressor.pkl")
    metrics = {
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "trainSize": int(len(X_train)),
        "testSize": int(len(X_test)),
        "split": "temporal — train on the earliest projects, test on the latest 25%",
        "finishedProjects": int(len(rows)),
        "delayedProjects": int(rows["delayed"].sum()),
        "models": results,
        "bestModel": best_name,
        "bestAccuracy": round(float(best_acc), 3),
        "bestF1": best_f1,
        "bestPRAuc": best_pr_auc,
        "confusionMatrix": {"labels": ["on-time", "delayed"], "matrix": cm},
        "daysRegressorMAE": reg_acc,
        "featureSignalStrengths": signal_strengths,
        "featureSignalType": signal_type,
        "features": FEATURES,
        "note": "Seed-data pipeline check only: accuracy/F1/PR-AUC are "
                "measured on a small test set of seeded demo projects "
                "(n=testSize) and are NOT proof of a strong model. "
                "Signal strengths are importances for tree models and "
                "|coefficients| for logistic regression — see "
                "featureSignalType; never present them as importances.",
    }
    (MODELS_DIR / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(f"Best model: {best_name} (accuracy {best_acc:.3f}) — saved to {MODELS_DIR}")
    print(f"Metrics written to {MODELS_DIR / 'metrics.json'}")


if __name__ == "__main__":
    main()
