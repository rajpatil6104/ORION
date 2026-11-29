"""
ORION ml-service — model training (Phase 5: FORECAST).

Trains the plan's models on the seeded project history and saves the best
classifier + the days regressor under ml-service/models/.

  cd ml-service
  python train.py            # uses MONGODB_URI from .env, else localhost

Models (plan section 7, step 2): Logistic Regression, Decision Tree,
Random Forest (main classifier), XGBoost (comparison, skipped with a clear
note if xgboost is not installed), Random Forest Regressor for days.

Outputs (ml-service/models/metrics.json — committed, it is plain JSON):
  per-model accuracy, the best model's confusion matrix, feature
  importances, train/test sizes, and the training date. With seeded +
  limited data the accuracy will be modest — this script reports the
  pipeline honestly instead of inflating a number.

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


def main():
    from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import accuracy_score, confusion_matrix
    from sklearn.model_selection import train_test_split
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
              "pip install xgboost to include it.")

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
    # Small data: a stratified split needs at least 2 of each class in test.
    can_stratify = y.value_counts().min() >= 4
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.25, random_state=42,
        stratify=y if can_stratify else None,
    )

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

    results = {}
    best_name, best_acc, best_model = None, -1.0, None
    for name, model in models.items():
        model.fit(X_train, y_train)
        acc = accuracy_score(y_test, model.predict(X_test))
        results[name] = {"accuracy": round(float(acc), 3)}
        print(f"  {name}: accuracy {acc:.3f}")
        if acc > best_acc:
            best_name, best_acc, best_model = name, acc, model

    # Days regression on finished projects with a known actual duration.
    reg_rows = rows.dropna(subset=["actualDays"])
    reg_acc = None
    regressor = RandomForestRegressor(n_estimators=100, random_state=42)
    if len(reg_rows) >= 10:
        Xr_train, Xr_test, yr_train, yr_test = train_test_split(
            reg_rows[FEATURES], reg_rows["actualDays"], test_size=0.25, random_state=42)
        regressor.fit(Xr_train, yr_train)
        from sklearn.metrics import mean_absolute_error
        reg_acc = round(float(mean_absolute_error(yr_test, regressor.predict(Xr_test))), 1)
        print(f"  random-forest-regressor: MAE {reg_acc} days on {len(yr_test)} test projects")
    else:
        regressor.fit(X[FEATURES], rows["actualDays"].fillna(rows[FEATURES[0]]))
        print("  regressor trained on all rows (too few finished projects for a test split)")

    importances = {}
    if hasattr(best_model, "feature_importances_"):
        importances = {f: round(float(v), 3) for f, v in
                       zip(FEATURES, best_model.feature_importances_)}
    elif hasattr(best_model, "named_steps"):
        clf = best_model.named_steps.get("clf")
        if hasattr(clf, "coef_"):
            importances = {f: round(float(abs(v)), 3) for f, v in zip(FEATURES, clf.coef_[0])}

    y_pred = best_model.predict(X_test)
    cm = confusion_matrix(y_test, y_pred, labels=[0, 1]).tolist()

    MODELS_DIR.mkdir(exist_ok=True)
    joblib.dump(best_model, MODELS_DIR / "best_classifier.pkl")
    joblib.dump(regressor, MODELS_DIR / "days_regressor.pkl")
    metrics = {
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "trainSize": int(len(X_train)),
        "testSize": int(len(X_test)),
        "finishedProjects": int(len(rows)),
        "delayedProjects": int(rows["delayed"].sum()),
        "models": results,
        "bestModel": best_name,
        "bestAccuracy": round(float(best_acc), 3),
        "confusionMatrix": {"labels": ["on-time", "delayed"], "matrix": cm},
        "daysRegressorMAE": reg_acc,
        "featureImportances": importances,
        "features": FEATURES,
        "note": "Accuracy is modest on seeded data — report the pipeline and "
                "feature importance, not an inflated number (plan section 7).",
    }
    (MODELS_DIR / "metrics.json").write_text(json.dumps(metrics, indent=2))
    print(f"Best model: {best_name} (accuracy {best_acc:.3f}) — saved to {MODELS_DIR}")
    print(f"Metrics written to {MODELS_DIR / 'metrics.json'}")


if __name__ == "__main__":
    main()
