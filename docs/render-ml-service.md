# ORION ml-service on Render — troubleshooting

The ml-service (`orion-ml-service`) is the Python FastAPI service behind
INSIGHT and FORECAST. The Node backend (`orion-api`) proxies
`/api/insight/*` and `/api/forecast/*` to it. When it is down, those
pages show "INSIGHT service returned 502" / "Server error".

## What each failure mode means

| Symptom | Meaning | Fix |
|---|---|---|
| `GET /health` returns **502** (Render HTML error page, fast) | The service is **down / crash-looping** — Render cannot reach a running process at all. Not a MongoDB problem and not a token problem: `/health` touches neither. | See "Crash-loop" below. This was the live failure on 2026-11-29/30. |
| `GET /health` returns **200** but `/analyse/*` returns **503** "MongoDB unavailable" | Service is up, MongoDB is unreachable. | Check `MONGODB_URI` on `orion-ml-service` — it must be the **exact same Atlas string** as on `orion-api` (including `/orion` before the `?`). |
| `/analyse/*` or `/predict/*` returns **401** | Token mismatch. | `ML_SERVICE_TOKEN` must be the **same value** on `orion-api` AND `orion-ml-service`. Generate once (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`), paste the same value in both. |
| First request after a pause is **slow (~30–60 s)**, then works | Free-tier cold start — Render sleeps the service after inactivity. | Normal on the free plan. Wait and retry; it is not an error. |
| Render event email **"Exited with status 139"** | Segfault — the process was killed, almost always **out of memory** on the 512 MB free plan. | See "Crash-loop" below. |

## Crash-loop (502 on /health) — what was done, 2026-11-30

The service used to install `xgboost==2.1.3` at runtime. Its wheel
pulls a ~336 MB NVIDIA dependency, and together with pandas +
scikit-learn + uvicorn that does not fit Render's 512 MB free plan:
the service crash-looped (502 on `/health`, "Exited with status 139"
emails on 2026-11-29 at 18:11 and 18:42 IST, and a live check on
2026-11-30 showed `/health` answering 200 once and then 502 on every
endpoint — a process that starts, then dies).

Code-side fixes (commit on `main`, Render auto-redeploys on push):
- `ml-service/requirements.txt` no longer includes xgboost. The
  runtime set is fastapi, uvicorn, pymongo, pandas, scikit-learn,
  joblib, python-dotenv. `train.py` already skipped XGBoost gracefully
  when it is absent (3-model comparison).
- `ml-service/requirements-train.txt` is the training-only set
  (runtime set + xgboost) — use it in the Render Shell when training.
- `render.yaml`: the ml-service starts with `--workers 1` (one
  process, not one per CPU) and `PYTHONUNBUFFERED=1` so crash
  tracebacks actually reach the Render logs.
- `ml-service/app.py`: `/health` reports `xgboostAvailable` (checked
  with `find_spec`, never imported), and `load_all()` fetches only the
  columns INSIGHT/FORECAST use (MongoDB projection) instead of whole
  documents.

## Exact env vars each service needs (Render dashboard)

`orion-api`: `MONGODB_URI` (Atlas string), `JWT_SECRET`,
`JWT_EXPIRE=7d`, `ML_SERVICE_URL=https://orion-ml-service.onrender.com`,
`ML_SERVICE_TOKEN` (same value as below), `CLIENT_URL`
(https://orion-six-cyan.vercel.app), `LLM_API_KEY` / `LLM_API_URL` /
`LLM_MODEL` (optional).

`orion-ml-service`: `MONGODB_URI` (**identical** to `orion-api`'s),
`MONGODB_DB=orion`, `ML_SERVICE_TOKEN` (**identical** to `orion-api`'s).

## How to check it live (Raj's steps)

1. After a push to `main`, wait for Render to auto-redeploy both
   services (Render dashboard → `orion-ml-service` → Events shows the
   deploy finishing).
2. Open https://orion-ml-service.onrender.com/health — expect
   `{"success":true,"data":{"status":"ok",...}}`. If it is 502, go to
   step 4.
3. Open the live site → INSIGHT and FORECAST pages. They should load
   charts (first load after a pause can take ~30–60 s — free-tier
   cold start).
4. **If it still 502s:** Render → `orion-ml-service` → **Logs**,
   trigger `/health` once in the browser, then copy the last ~20
   lines of the log and paste them to the assistant. The log will
   show either a startup traceback (import/install problem), an
   OOM kill / status 139 (still too heavy — next step is a paid
   plan or a smaller dependency set), or nothing at all (deploy
   never finished — check Events).

## Node fallback — INSIGHT/FORECAST stay up when the ml-service is down

Added 2026-11-30 (live failure: the ml-service crash-loops on Render
when an `/analyse` or `/predict` endpoint runs, so INSIGHT and
FORECAST 502 even though `/health` answers 200). The Node backend now
falls back to computing the same result from the same MongoDB
(`server/services/nodeFallback.js`, covered by
`server/tests/fallback.test.js`) whenever the Python service fails for
any reason — 502/503/401/timeout/connection error. Fallback responses
carry `source: 'node-fallback'`; the Python service is still primary
and its numbers are used unchanged when it answers. **This keeps the
pages up — it does NOT fix the ml-service crash.** The crash itself
still needs its root cause, and that needs the Render Logs (step 4
above): trigger `/analyse/delay-causes` once, then paste the last
~20 lines of `orion-ml-service` → Logs.

## Training models on Render (after the service is healthy)

Render Shell on `orion-ml-service`:

```bash
pip install -r requirements-train.txt
python train.py
```

Then restart the service. FORECAST then uses the trained models
instead of the rule-based baseline (`/predict/models` shows
`trained: true`). The `.pkl` files live only on the Render disk —
they are not in the repo, so re-run this after every fresh deploy
that wipes the disk.
