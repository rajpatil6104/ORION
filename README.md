# ORION — Organizational Intelligence Platform for Memory, Analysis, Prediction & Decision Support

**Remember. Analyze. Predict. Decide.**

ORION is a final-year project. Organisations generate projects, tasks and
decisions every day, but that knowledge is scattered across Excel, email,
Jira, Trello and Teams. After a few months nobody remembers why a decision
was taken, who approved it, or whether it worked — and the same mistakes
repeat. ORION puts that knowledge in one platform that remembers decisions,
analyses why things happen, predicts outcomes, and recommends actions.

**Golden rule:** never add a feature that cannot be demonstrated with real
data.

## What is built so far — all 6 phases complete ✅, plus NEXUS

- **NEXUS — Clients, Milestones and Teams (MongoDB build):** the
  operational core from PDFs 01–03, cherry-picked onto the MongoDB
  stack (the Supabase rebuild on branch `supabase-rebuild` is parked
  and untouched).
  - **Clients (`/clients`, `/clients/:id`)** — full CRUD with search
    (`?q=`), status filter and pagination; portfolio view per client
    (project count, active projects, total tasks) and a detail page
    with stat cards, SLA notes and the linked projects with task
    counts. Deleting a client with linked projects is refused.
  - **Milestones** — full CRUD, `GET /api/milestones/project/:id`
    plus a tracker summary (total / completed / in-progress /
    planned / overdue / upcoming-due-in-14-days / % complete).
    "Overdue" is derived from the target date, never stored. Project
    detail has a **Milestones tab** (create/edit, mark complete,
    tracker progress bar); **Milestones (`/milestones`)** is the
    cross-project table + chronological timeline view.
  - **Teams (`/teams`, `/teams/:id`)** — full CRUD, members add/remove
    endpoints, detail page with member workload (open tasks per
    person) and basic capacity: member count, available members,
    open tasks and average open tasks per member — counts from live
    data, no invented utilisation formula.
  - **Links:** Project → `clientId` (optional; null = internal
    initiative), Task → `milestoneId` (optional; set from the Tasks
    page or the project detail task form) and Task → `dependsOn`
    (NX-021 blockers, shown on the Tasks page). Employee keeps its
    plain `team` string and gains `teamId` — the Team members array
    is the source of truth and the API keeps `teamId` in sync.
  - **Seed:** 5 demo clients (9 of the 12 detailed projects linked,
    3 internal), 3 milestones per detailed project (36 total, one
    deliberately overdue), all 67 tasks linked to a milestone, 4
    teams grouping all 12 employees. The old counts are unchanged:
    60 projects, 67 tasks, 24 decisions.
  - **New API:** `GET/POST /api/clients`, `GET/PUT/DELETE
    /api/clients/:id`, `GET/POST /api/milestones`,
    `GET /api/milestones/project/:projectId` (+ `/tracker`),
    `GET/PUT/DELETE /api/milestones/:id`, `GET/POST /api/teams`,
    `GET/PUT/DELETE /api/teams/:id`,
    `POST/DELETE /api/teams/:id/members[/:employeeId]`. All list
    endpoints accept `?limit=` (default 100, max 100) and `?skip=`
    and return a `pagination` object; `data` stays an array.
  - Postman has a new "NEXUS (Clients, Milestones, Teams)" folder.
  - **Deferred, with reasons:** Epics/Sprints (NX-006) — no sprint
    model; milestones already group work, and a sprint cycle would
    be a new module, not a trivial add. Full resource allocations
    (NX-012/013) — only the basic open-task capacity above; % allocation
    over a time period needs time entries, which do not exist yet.
    Task-dependency UI picker — dependencies are in the API and shown
    on the Tasks page; setting them from the UI is a follow-up.
- **Phase 1 — Backend + Database:** see below (Express API, six Mongoose
  collections, JWT auth, seed data, Postman collection).

- **Phase 1 — Backend + Database:** see below (Express API, six Mongoose
  collections, JWT auth, seed data, Postman collection).
- **Phase 2 — React frontend + Dashboard:** React 18 + Vite, Bootstrap
  layout, Chart.js charts, React Router with protected routes.
  - **Login / Register** pages wired to the real JWT API; token stored in
    `localStorage` and sent on every API call; role-aware navigation
    (admin / manager / employee).
  - **Dashboard (`/`)** — stat cards (active projects, tasks due in 7 days,
    at-risk projects, decisions recorded), projects-by-status doughnut and
    tasks-by-status bar charts from real data, at-risk project list, recent
    decisions, upcoming deadlines. Data comes from one new endpoint,
    `GET /api/dashboard/summary` — nothing on the page is hard-coded.
  - **Projects (`/projects`)** — table with status badge, progress bar,
    dates and manager; status filter; create / edit form (manager/admin);
    delete (admin only). **Project detail** — tasks, decisions and
    predictions tabs; add a task and move it through statuses in one click,
    which recomputes the project's progress %.
  - **My Tasks (`/tasks`)** — task list by status/project, "only tasks
    assigned to me" filter, one-click status update.
  - **Employees (`/employees`)** — grouped by team, with the open-task
    workload count per person from the API; create / edit (manager/admin).
- **Phase 3 — CONTINUUM (Memory Engine):** decisions are now a searchable
  memory, not just a list.
  - **CONTINUUM page (`/continuum`)** — decision timeline with keyword
    search (title / reason / description), filters by project, category
    and outcome, and a "still waiting for an outcome" shortcut. Click a
    decision title to open its detail page.
  - **Search upgrade — real text search:** `GET /api/decisions/search`
    now uses the MongoDB text index (`$text` + `$meta: 'textScore'`),
    so results are ranked by relevance and each carries a `textScore`
    (`meta.searchMode` is `'text'`; the old regex path runs only if the
    text index is unavailable, reported as `'regex-fallback'`). The
    dedicated search page (`/continuum/search`) adds filters for author
    and date range, shows result counts and relevance scores, and
    debounces the query at 250ms.
  - **Decision detail page (`/continuum/:id`)** — full decision, its
    immutable reason, outcome flow, linked tasks, and similar past
    cases with citations.
  - **Citations through Studio:** similar past decisions now carry a
    citation (`id`, `title`, `projectId`, `projectName`) from
    `GET /api/decisions/similar/:projectId` and from
    `POST /api/studio/ask` (`citations` array). Decision Studio renders
    them as a linked "Sources" list, labelled "AI Synthesis" for LLM
    answers and "Templated synthesis" otherwise. The citation gate was
    strengthened: a cited number must actually appear in the supplied
    project data. When CONTINUUM holds no similar past decision, Studio
    abstains instead of answering (`abstained: true`, recommendation
    `null`) — "I don't have a past decision to base this on".
  - **Decision create form** (manager/admin) — title, project, category,
    reason (required), description, alternatives, approver picker. The
    same form is on the project detail Decisions tab, pre-filled with
    that project.
  - **Similar past cases** — for any decision, the panel shows past
    decisions from other projects matched by category, the project's
    delay reason and shared keywords, each with a score and the reason
    it matched. Plain keyword/category retrieval — no GraphRAG, no
    vector database.
  - **Outcome flow ("Did it work?")** — managers record an outcome
    (worked / partly / failed / pending) plus outcome notes on any
    decision. The original reason can never be edited, so the memory
    stays honest. A completed or cancelled project with decisions still
    pending shows a closure prompt on its Decisions tab until every
    outcome is filled in.
  - **New API:** `GET /api/decisions/search?q=&projectId=&category=&outcome=&author=&dateFrom=&dateTo=`
    (relevance-ranked, `meta: { count, searchMode }`),
    `GET /api/decisions/similar/:projectId` (each result now carries a
    `citation`), `GET /api/decisions/:id` (now includes `linkedTasks`
    and `similarDecisions`), `GET /api/decisions/closure/:projectId`,
    `GET /api/auth/users` (approver picker), and `?outcome=` filtering on
    `GET /api/decisions`. Postman has a new "CONTINUUM (Phase 3)" folder.
- **Phase 4 — INSIGHT (Analytics):** the Python analysis service is live.
  - **ml-service (Python + FastAPI + Pandas):** `GET /analyse/delay-causes`
    (delay % split by delayReason), `GET /analyse/performance` (delayed vs
    on-time by team / manager, average delay days, scope changes vs delay),
    `GET /analyse/resources` (tasks completed per employee, open-task load,
    overloaded = 5+ open tasks), `GET /analyse/project/:id` (delay days,
    progress vs time elapsed, task and decision counts). Every analysis
    returns one generated `insight` sentence computed from the numbers.
  - **Node proxy:** `GET /api/insight/delay-causes`, `/performance`,
    `/resources`, `/project/:id` (JWT protected) forward to the Python
    service via `server/services/pythonService.js` (`ML_SERVICE_URL`,
    default `http://127.0.0.1:8000`). If the Python service is not running,
    the API returns a clear 503 instead of silently wrong numbers.
  - **INSIGHT page (`/insight`):** delay-cause pie chart, performance-by-team
    stacked bar chart, resource-load horizontal bar chart + employee load
    table, and a per-project analyser — each chart with its generated
    insight sentence underneath. Nothing on the page is hard-coded.
  - Postman has a new "INSIGHT (Phase 4)" folder.
- **Phase 5 — FORECAST (Prediction):** predictions are real, saved, and explainable.
  - **Rule-based baseline first** (`ml-service/features.py`): a transparent
    scorer — behind schedule, overloaded team, scope changes, priority,
    past on-time rates, blocked tasks — that always works and is the demo
    fallback if the ML model misbehaves.
  - **Trained ML models** (`ml-service/train.py`): Logistic Regression,
    Decision Tree, Random Forest (main classifier) and XGBoost (comparison),
    plus a Random Forest Regressor for predicted days — trained on the
    seeded finished-project history (60 projects). Run `python train.py`
    in ml-service to train; it saves the best model and writes
    `ml-service/models/metrics.json` (per-model accuracy, F1 and PR-AUC,
    confusion matrix, model signal strengths — importances for tree
    models, |coefficients| for logistic regression — on a TEMPORAL
    split: train on the earliest projects, test on the latest).
    Scores are a seed-data pipeline check only, not proof of a strong
    model. The saved `.pkl` files are regenerated
    locally and are not committed; without them `/predict` uses the
    baseline and says so honestly.
  - **Python endpoints:** `POST /predict/project/:id` (with optional
    `overrides` for simulation), `GET /predict/models`,
    `GET /predict/accuracy` (training metrics + live predicted-vs-actual).
  - **Node routes:** `POST /api/forecast/predict/:projectId` (saves every
    prediction to the Predictions collection),
    `GET /api/forecast/history/:projectId`,
    `GET /api/forecast/accuracy`, `GET /api/forecast/models`.
  - **FORECAST page (`/forecast`):** pick a project, predict — success %,
    risk level, predicted days / delay days, baseline vs ML side by side,
    top factors in plain words, prediction history (predicted vs actual)
    and the accuracy panel. Demo checkpoint 5: a troubled project
    (e.g. HR Portal Revamp) shows visibly higher risk than a healthy one
    (e.g. Internal Wiki & Docs), and the factors say why.
  - Postman has a new "FORECAST (Phase 5)" folder.
- **Phase 6 — DECISION STUDIO (AI Assistant + Simulation):** the full loop.
  - **One AI assistant** (`server/services/llmService.js`): the manager
    asks a question and the system assembles context first — the
    project's data, its FORECAST result, the INSIGHT summary and similar
    past decisions from CONTINUUM — then calls one LLM API. The answer
    must follow the fixed structure: Action / Why / Expected improvement /
    Risk if ignored, and must cite at least one real number and one past
    decision, or it is rejected in favour of the fallback.
  - **Templated fallback (built, not a TODO):** with no `LLM_API_KEY`
    set, or if the LLM is down, Decision Studio still recommends — from
    the FORECAST factors and similar past decisions, with the expected
    improvement measured by simulating +2 developers through the same
    prediction model. Set `LLM_API_KEY` in the backend `.env` (plus
    optional `LLM_API_URL` / `LLM_MODEL`) to enable live AI answers.
    Never commit a real key.
  - **Scenario Simulator:** team size (+/− developers), deadline change
    and scope change sliders re-run the FORECAST calculation
    (`POST /api/studio/simulate`) — e.g. adding 2 developers moves
    completion from 45 to 30 days. Simulated predictions are not saved.
    This is arithmetic through the prediction model, not a Digital Twin.
  - **Decision Studio page (`/studio`):** question box, recommendation
    card (with an "AI answer" / "Templated fallback" badge), the FORECAST
    and INSIGHT it is based on, the past decisions cited, and the
    simulator. Demo checkpoint 6: ask "How can I reduce delay?" on a
    troubled project, get a data-backed recommendation, then add 2
    developers in the simulator and show the completion estimate improving.
  - Postman has a new "DECISION STUDIO (Phase 6)" folder.

## What is deliberately NOT built (per the plan)

ORION is complete — all 5 modules and all 6 phases are built. The
following were decided against in the plan and stay out:

## Project structure

```
orion/
├── README.md
├── render.yaml           # Render Blueprint — orion-api + orion-ml-service (see Deployment)
├── package.json            # backend (Express) — npm install at the root
├── .env.example            # copy to .env — never commit .env
├── ORION.postman_collection.json
├── server/
│   ├── server.js           # entry point — Express app + /api/health
│   ├── config/db.js        # MongoDB connection
│   ├── middleware/auth.js  # protect (JWT) + authorize (roles)
│   ├── models/             # User, Employee, Project, Task, Decision, Prediction,
│   │                       #   Client, Milestone, Team (NEXUS)
│   ├── services/           # pythonService.js (Phase 4 — proxy to ml-service), llmService.js (Phase 6)
│   └── routes/             # auth, employees, projects, tasks, decisions, dashboard, insight (Phase 4), forecast + studio (Phases 5–6),
│                           #   clients, milestones, teams (NEXUS)
├── ml-service/             # Phases 4–6 — Python service (FastAPI + Pandas + Scikit-Learn/XGBoost)
│   ├── app.py              # /analyse/* (Phase 4), /predict/* (Phase 5)
│   ├── runtime.txt         # Python 3.12 (Render)
│   ├── features.py         # feature extraction + rule-based baseline (Phase 5)
│   ├── train.py            # model training — run to create models/ (Phase 5)
│   ├── models/             # metrics.json (committed); *.pkl models (regenerated, not committed)
│   ├── requirements.txt    # fastapi, uvicorn, pymongo, pandas, scikit-learn, joblib — LIGHT runtime set (no xgboost)
│   ├── requirements-train.txt  # runtime set + xgboost, for train.py only
│   └── .env.example        # copy to .env — same MONGODB_URI as the backend
├── client/                 # Phase 2 — React frontend (Vite)
│   ├── package.json        # npm install inside client/
│   ├── vercel.json         # Vercel config — Vite build, dist, SPA rewrite (Root Directory: client)
│   ├── vite.config.js      # dev server :5173, proxies /api to :5000
│   ├── index.html
│   └── src/
│       ├── main.jsx        # entry — Bootstrap CSS + App
│       ├── App.jsx         # routes (protected except login/register)
│       ├── context/AuthContext.jsx   # login state, token, role checks
│       ├── services/api.js         # all backend calls in one place
│       ├── components/     # Navbar, ProtectedRoute, DecisionForm (Phase 3)
│       └── pages/          # Login, Register, Dashboard, Projects,
│                           #   ProjectDetail, Tasks, Employees, Continuum (Phase 3),
│                           #   Insight (Phase 4), Forecast + DecisionStudio (Phases 5–6),
│                           #   Clients, ClientDetail, Teams, TeamDetail, Milestones (NEXUS)
└── seed/
    └── seed.js             # demo data generator (npm run seed)
```

## Setup — run it locally

### Backend (Phase 1)

**1. Requirements:** Node.js 18+ and a MongoDB database. A MongoDB Atlas
free cluster is enough; a local MongoDB works too.

**2. Install dependencies:**

```bash
npm install
```

**3. Configure environment:**

```bash
cp .env.example .env
# then edit .env and set MONGODB_URI and JWT_SECRET
```

**4. Seed the demo data** (creates 60 projects, 12 employees, 6 users,
5 clients, 36 milestones, 4 teams — see the warning in `seed/seed.js`,
it clears these collections first):

```bash
npm run seed
```

Demo logins (password for all three: `orion123`):

| Role | Email |
|---|---|
| Admin | admin@orion.demo |
| Manager | priya@orion.demo |
| Manager | arjun@orion.demo |

**5. Start the server:**

```bash
npm run dev    # with auto-reload (nodemon)
# or
npm start
```

Check it is up: `GET http://localhost:5000/api/health`

### INSIGHT service (Phase 4) — Python + Pandas

In a **second terminal**, from the repo root:

```bash
cd ml-service
python -m venv .venv
.venv\Scripts\activate        # Windows PowerShell
# source .venv/bin/activate   # macOS / Linux
pip install -r requirements.txt
copy .env.example .env        # Windows — set MONGODB_URI (same Atlas cluster as the backend)
# cp .env.example .env        # macOS / Linux
uvicorn app:app --host 127.0.0.1 --port 8000
```

Set `ML_SERVICE_TOKEN` to the SAME long random value in `ml-service/.env`
and in the backend `.env` (repo root) — generate one with
`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
Without a matching token, INSIGHT/FORECAST return 401 from the Python
service. (If no token is set at all, the service still answers locally
and logs a warning — local-dev-only behaviour.)

Check it is up: `GET http://127.0.0.1:8000/health`. The Node backend
proxies `/api/insight/*` and `/api/forecast/*` to it (`ML_SERVICE_URL`
in the backend `.env`, default `http://127.0.0.1:8000`).

**Node fallback (2026-11-30):** if the Python service fails for any
reason (502 crash, 503, 401 token error, timeout, connection error),
INSIGHT, FORECAST and Decision Studio / CATALYST no longer fail — the
Node backend computes the same result from the same MongoDB
(`server/services/nodeFallback.js`) and marks it
`source: 'node-fallback'`. The Python service is still PRIMARY: when
it answers, its numbers are used unchanged. The fallback is a faithful
port of the Python analytics (`ml-service/app.py`) and the rule-based
baseline (`ml-service/features.py`) — same fields, same insight
sentences, same risk formula — and a fallback prediction is always
the rule-based baseline (`modelUsed: 'rule-based-baseline'`), because
Node cannot load the trained `.pkl` files. `GET /api/forecast/models`
and `/api/forecast/accuracy` fall back to the committed
`ml-service/models/metrics.json` plus the live Predictions collection.
The fallback keeps the pages up; it does NOT fix the Python service —
if the ml-service keeps crashing, read its Render Logs (see
`docs/render-ml-service.md`) and fix the underlying crash.

### Train the FORECAST models (Phase 5) — optional but recommended

The rule-based baseline works without this. To enable the ML predictions:

```bash
cd ml-service
pip install -r requirements-train.txt   # runtime set + xgboost (4-model comparison)
python train.py    # trains Logistic Regression, Decision Tree, Random Forest, XGBoost
                   # on the seeded history; prints each model's accuracy and the best one
```

Then restart the Python service so it loads the new models. Check
`GET /api/forecast/models` — it reports `trained: true` and the best
model's accuracy. The trained `.pkl` files live in `ml-service/models/`
and are not committed; re-run `train.py` any time the data changes.

### LLM key for Decision Studio (Phase 6) — optional

Without a key, Decision Studio uses the templated fallback recommendation
and says so on the page. To enable live AI answers, add to the backend
`.env` (never commit it):

```
LLM_API_KEY=<your key>
LLM_API_URL=https://api.openai.com/v1/chat/completions
LLM_MODEL=gpt-4o-mini
```

Any OpenAI-compatible chat-completions endpoint works.

### Frontend (Phase 2) — run it together with the backend

In a **third terminal**, from the repo root:

```bash
cd client
npm install
npm run dev    # http://localhost:5173 — /api is proxied to the backend on :5000
```

Log in with a demo account above. **Phase 2 demo checkpoint:** log in,
create a project in the UI, assign tasks to employees, and watch the
dashboard numbers (active projects, tasks due, at-risk) change — end to
end, no Postman.

To build the production bundle: `cd client && npm run build` (output in
`client/dist/`). If the built app is served from a different origin than
the API, set `VITE_API_URL` in `client/.env` to the backend URL, e.g.
`VITE_API_URL=http://localhost:5000/api`, and rebuild.

## Deployment — Render + Vercel (production)

The app runs as three pieces. Deploy them in this order — each step
needs the previous one's URL. Everything below is free-tier.

### 0. MongoDB Atlas (free M0 cluster) — first

1. At mongodb.com, create a free M0 cluster.
2. Database Access → Add New Database User (save the username/password).
3. Network Access → Add IP Address → Allow Access from Anywhere
   (`0.0.0.0/0`) — required, because Render's IPs are not fixed.
4. Connect → Drivers → copy the connection string and put your
   username/password in it, e.g.
   `mongodb+srv://<username>:<password>@<cluster>.mongodb.net/orion?retryWrites=true&w=majority`
5. Seed the demo data once, from your PC, before or after deploying:
   put the same URI in the backend `.env` as `MONGODB_URI` and run
   `npm run seed` (it clears the collections first — see `seed/seed.js`).

### 1. Backend + Python service — Render (Blueprint)

In the Render dashboard: New → Blueprint → connect the
`rajpatil6104/ORION` repo. Render reads `render.yaml` at the repo root
and creates two free web services:

| Service | What it runs | Start command |
|---|---|---|
| `orion-api` | Node/Express backend (`server/server.js`) | `node server/server.js` |
| `orion-ml-service` | Python/FastAPI (`ml-service/app.py`) | `uvicorn app:app --host 0.0.0.0 --port $PORT` |

Set these environment variables in the Render dashboard (never commit
them — `render.yaml` marks them `sync: false`):

| Service | Variable | Value |
|---|---|---|
| `orion-api` | `MONGODB_URI` | Atlas connection string from step 0 |
| `orion-api` | `JWT_SECRET` | a long random string (generate a fresh one) |
| `orion-api` | `JWT_EXPIRE` | `7d` |
| `orion-api` | `ML_SERVICE_URL` | `https://orion-ml-service.onrender.com` (set after the ml-service exists) |
| `orion-api` | `ML_SERVICE_TOKEN` | same long random value as on `orion-ml-service` (see below) |
| `orion-api` | `CLIENT_URL` | the Vercel URL from step 2, e.g. `https://orion.vercel.app` |
| `orion-api` | `LLM_API_KEY` | optional — leave empty for the templated Decision Studio fallback |
| `orion-ml-service` | `MONGODB_URI` | same Atlas string as the backend |
| `orion-ml-service` | `MONGODB_DB` | `orion` |
| `orion-ml-service` | `ML_SERVICE_TOKEN` | same long random value as on `orion-api` — generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |

Notes: the backend listens on Render's `PORT` (no code change needed)
and `/api/health` is the health check. The ml-service now requires the
shared `ML_SERVICE_TOKEN` (sent as `X-Internal-Token`) on `/analyse`
and `/predict` — set the SAME value on both Render services, or
INSIGHT/FORECAST will return 401. `/health` stays open. Trained `.pkl` models
are not in the repo: after the first seed, open the ml-service's Shell
in Render and run `python train.py`, then restart the service, so
FORECAST uses the trained models instead of the rule-based baseline.
Render's free tier sleeps after inactivity — the first request after a
pause takes ~30–60 s to wake up. The ml-service runs WITHOUT xgboost on
Render (requirements.txt is deliberately light — xgboost's NVIDIA deps
crash-looped the 512 MB free service with 502s; see
docs/render-ml-service.md). To train with all 4 models, run
`pip install -r requirements-train.txt && python train.py` in the
ml-service Render Shell, then restart the service.

### 2. Frontend — Vercel

1. In the Vercel dashboard: Add New → Project → import
   `rajpatil6104/ORION`.
2. Set **Root Directory** to `client` (the frontend lives there, not at
   the repo root). Framework: Vite. Build Command: `npm run build`.
   Output Directory: `dist`. (`client/vercel.json` carries the same
   settings plus the SPA rewrite, so React Router routes work on
   refresh.)
3. Environment variable: `VITE_API_URL` =
   `https://orion-api.onrender.com/api` — the Render backend URL **with
   the `/api` suffix**. Vercel bakes this in at build time, so set it
   before the first deploy (or redeploy after changing it).
4. Deploy. The app is live at `https://<project>.vercel.app`.

Then set `CLIENT_URL` on `orion-api` to that Vercel URL (step 1 table)
and redeploy the backend, so CORS allows the frontend origin.

### Deploy checklist

- [ ] Atlas cluster + user + `0.0.0.0/0` network access; demo data seeded
- [ ] Render Blueprint applied; both services green (`/api/health`,
      ml-service `/health`)
- [ ] `ML_SERVICE_URL` set on `orion-api`; `CLIENT_URL` set to the Vercel URL
- [ ] Vercel project (Root Directory `client`) with `VITE_API_URL` set; site loads
- [ ] Log in at the Vercel URL with `admin@orion.demo` / `orion123`
      (after seeding) and open Dashboard → INSIGHT → FORECAST → Studio

## API — Phase 1–6 routes

All routes except register/login sit behind JWT auth:
`Authorization: Bearer <token>`.

| Group | Endpoints |
|---|---|
| Auth | `POST /api/auth/register` (always creates `employee` — the role in the request body is ignored), `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/users` (admin/manager — approver picker), `PUT /api/auth/users/:id/role` (admin only) |
| Dashboard | `GET /api/dashboard/summary` (counts, projects/tasks by status, at-risk projects, recent decisions, upcoming deadlines) |
| Employees | `GET / POST /api/employees`, `GET / PUT / DELETE /api/employees/:id` |
| Clients (NEXUS) | `GET / POST /api/clients` (filter `?q=` / `?status=`), `GET / PUT / DELETE /api/clients/:id` (portfolio included) |
| Milestones (NEXUS) | `GET / POST /api/milestones` (filter `?projectId=` / `?status=`), `GET /api/milestones/project/:projectId` (+ `/tracker`), `GET / PUT / DELETE /api/milestones/:id` |
| Teams (NEXUS) | `GET / POST /api/teams`, `GET / PUT / DELETE /api/teams/:id`, `POST / DELETE /api/teams/:id/members[/:employeeId]` |
| Projects | `GET / POST /api/projects`, `GET / PUT / DELETE /api/projects/:id`, `GET /api/projects/:id/timeline` |
| Tasks | `GET / POST /api/tasks` (filter `?projectId=` / `?assignedTo=` / `?status=` / `?milestoneId=`), `GET / PUT / DELETE /api/tasks/:id` |
| Decisions | `GET / POST /api/decisions` (filter `?projectId=` / `?category=` / `?outcome=`), `GET / PUT / DELETE /api/decisions/:id` (includes `linkedTasks` + `similarDecisions`), `GET /api/decisions/search?q=` (relevance-ranked text search, filters `?author=` / `?dateFrom=` / `?dateTo=`), `GET /api/decisions/similar/:projectId` (similar past cases, each with a `citation`), `GET /api/decisions/closure/:projectId` (outcomes still pending on a project) |
| INSIGHT | `GET /api/insight/delay-causes`, `GET /api/insight/performance`, `GET /api/insight/resources`, `GET /api/insight/project/:id` — all computed by the Python/Pandas service (ml-service) and proxied by Node; each returns a generated `insight` sentence |
| FORECAST | `POST /api/forecast/predict/:projectId` (runs the prediction and saves it), `GET /api/forecast/history/:projectId` (saved predictions, newest first), `GET /api/forecast/accuracy` (training metrics + live predicted-vs-actual), `GET /api/forecast/models` (which models are trained) |
| Decision Studio | `POST /api/studio/ask` (`{projectId, question}` — AI answer or templated fallback), `GET /api/studio/recommendations/:projectId`, `POST /api/studio/simulate` (`{projectId, teamSizeDelta, deadlineDaysDelta, scopeChangesDelta}` — admin/manager only; simulated predictions are not saved) |

Import `ORION.postman_collection.json` into Postman to try them all —
set the `baseUrl` and `token` collection variables first.

## Demo checkpoint 1 (Phase 1 done when this passes)

From Postman: register, log in, create a project with tasks, and show
the seeded history in MongoDB. No frontend needed yet.

## Demo checkpoint 3 (Phase 3 done when this passes)

Log in as a manager. Record a decision on a live project from the
project detail Decisions tab. Open a completed project (e.g. Mobile
Banking App) — if it has decisions still pending, fill in their
outcomes from the closure prompt. Then open CONTINUUM, search for
"delay" and find both decisions with their reasons in under a minute,
and open one to see its similar past cases.

## Demo checkpoint 4 (Phase 4 done when this passes)

With the backend, the Python service and the frontend all running, log
in and open INSIGHT. Answer "Why are projects delayed?" from the page
alone: point at the delay-cause pie chart and read the sentence under
it. Then check the performance chart (delayed vs on-time by team) and
the resource chart (who is overloaded), and analyse one project from
the picker. **Verify the numbers are real:** change the seed data (e.g.
give one more project a `delayReason`), re-seed, and confirm the
percentages on the page move.

## Demo checkpoint 5 (Phase 5 done when this passes)

Open FORECAST and predict on one healthy project (e.g. Internal Wiki &
Docs) and one troubled project (e.g. HR Portal Revamp) side by side.
The risk, predicted days and top factors must clearly differ, and you
must be able to say why from the factors. Open the prediction history
and confirm each prediction was saved; open the accuracy panel and
quote the best model's accuracy and the days-regression MAE.

## Demo checkpoint 6 — the full story (Phase 6 done when this passes)

The 10-minute viva demo, end to end from a fresh login: create a
project, show its tasks, open CONTINUUM and show a past decision with
its reason and outcome; open INSIGHT and answer "Why are projects
delayed?"; open FORECAST and show success %, risk, predicted days and
top factors; open Decision Studio, ask "How can I reduce delay?" and
show the structured recommendation citing a real number and a past
decision; add 2 developers in the simulator and show the completion
estimate improving. Close with: "And when this project ends, its
outcome goes back into Memory."

## Tests (P0 — first automated tests in the repo)

```bash
npm test                          # server tests (Vitest, in-memory MongoDB)
cd ml-service
pip install -r requirements-test.txt
python -m pytest tests/ -v        # ml-service tests (pytest)
```

Server tests (`server/tests/p0.test.js`, 12 tests) cover the P0 fixes:
self-registration always creates `employee`, admin-only role changes,
last-admin protection, task PUT authorisation, decision reason
immutability, project completion backfilling `actualOutcome`, and the
generic 500 message. Python tests (`ml-service/tests/`, 10 tests)
cover the ml-service token gate, baseline determinism and risk bands,
the temporal train/test split, and F1/PR-AUC reporting.

## License

MIT — final-year project.

## Supabase rebuild (branch `supabase-rebuild`) — Phase A done

Raj chose to rebuild ORION on Supabase as PDFs 02–05 specify. The rebuild
lives on branch `supabase-rebuild` and is **not merged to `main`** until it
reaches parity with this MongoDB version. `main` stays the deployable
version.

Phase A (Foundation, FND-02) is complete on that branch:

- `supabase/migrations/` — versioned migrations for all 27 tables
  (PDF 02 §6), with RLS on every table (PDF 05 §10.2).
- `supabase/seed.sql` — 2 organizations, 8 demo users, 62 projects,
  67 tasks, 24 decisions (mirrors the MongoDB seed).
- `supabase/tests/01_rls_tenant_isolation.sql` — mandatory two-org RLS
  security tests (PDF 05 §10.3).
- `docs/adr/ADR-01-supabase-stack.md` — the stack decision and the
  open decisions (DEC-01…DEC-08).
- `docs/traceability-phase-a.md` — table-by-table traceability.

Runbook: `supabase/README.md`. Next step: Phase B (NEXUS) — frontend
init (FND-01), Auth guards (FND-03), then NEXUS CRUD on the new tables.
