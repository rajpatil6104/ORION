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

## What is built so far — Phase 3: Memory (CONTINUUM) ✅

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
    decision for its full history: reason, decided by, approved by,
    alternatives considered and outcome notes.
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
  - **New API:** `GET /api/decisions/search?q=&projectId=&category=&outcome=`,
    `GET /api/decisions/similar/:projectId`,
    `GET /api/decisions/closure/:projectId`, `GET /api/auth/users`
    (approver picker), and `?outcome=` filtering on
    `GET /api/decisions`. Postman has a new "CONTINUUM (Phase 3)" folder.

## What is NOT built yet (later phases — do not expect it here)

| Phase | What it adds |
|---|---|
| Phase 4 | INSIGHT — Python/Pandas analysis service |
| Phase 5 | FORECAST — ML prediction (the `Predictions` model exists now, but no prediction routes yet) |
| Phase 6 | DECISION STUDIO — LLM assistant + Scenario Simulator |

Also deliberately **not** built, per the plan: Neo4j, GraphRAG, CAUSA /
NOTEARS / PCMCI, multi-agent systems, Kubernetes, MLOps, Digital Twin.

## Project structure

```
orion/
├── README.md
├── package.json            # backend (Express) — npm install at the root
├── .env.example            # copy to .env — never commit .env
├── ORION.postman_collection.json
├── server/
│   ├── server.js           # entry point — Express app + /api/health
│   ├── config/db.js        # MongoDB connection
│   ├── middleware/auth.js  # protect (JWT) + authorize (roles)
│   ├── models/             # User, Employee, Project, Task, Decision, Prediction
│   └── routes/             # auth, employees, projects, tasks, decisions, dashboard
├── client/                 # Phase 2 — React frontend (Vite)
│   ├── package.json        # npm install inside client/
│   ├── vite.config.js      # dev server :5173, proxies /api to :5000
│   ├── index.html
│   └── src/
│       ├── main.jsx        # entry — Bootstrap CSS + App
│       ├── App.jsx         # routes (protected except login/register)
│       ├── context/AuthContext.jsx   # login state, token, role checks
│       ├── services/api.js         # all backend calls in one place
│       ├── components/     # Navbar, ProtectedRoute, DecisionForm (Phase 3)
│       └── pages/          # Login, Register, Dashboard, Projects,
│                           #   ProjectDetail, Tasks, Employees, Continuum (Phase 3)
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

**4. Seed the demo data** (creates 60 projects, 12 employees, 6 users —
see the warning in `seed/seed.js`, it clears these collections first):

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

### Frontend (Phase 2) — run it together with the backend

In a **second terminal**, from the repo root:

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

## API — Phase 1 + 2 routes

All routes except register/login sit behind JWT auth:
`Authorization: Bearer <token>`.

| Group | Endpoints |
|---|---|
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `GET /api/auth/users` (admin/manager — approver picker) |
| Dashboard | `GET /api/dashboard/summary` (counts, projects/tasks by status, at-risk projects, recent decisions, upcoming deadlines) |
| Employees | `GET / POST /api/employees`, `GET / PUT / DELETE /api/employees/:id` |
| Projects | `GET / POST /api/projects`, `GET / PUT / DELETE /api/projects/:id`, `GET /api/projects/:id/timeline` |
| Tasks | `GET / POST /api/tasks` (filter `?projectId=` / `?assignedTo=` / `?status=`), `GET / PUT / DELETE /api/tasks/:id` |
| Decisions | `GET / POST /api/decisions` (filter `?projectId=` / `?category=` / `?outcome=`), `GET / PUT / DELETE /api/decisions/:id`, `GET /api/decisions/search?q=` (keyword search), `GET /api/decisions/similar/:projectId` (similar past cases), `GET /api/decisions/closure/:projectId` (outcomes still pending on a project) |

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

## License

MIT — final-year project.
