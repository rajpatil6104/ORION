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

## What is built so far — Phase 1: Backend + Database ✅

- Node.js + Express REST API with a consistent response shape:
  `{ success, data }` on success, `{ success: false, message }` on error.
- MongoDB (only database) with all six Mongoose collections:
  **Users, Projects, Tasks, Employees, Decisions, Predictions** —
  validation and enums at the model layer, indexes on the fields INSIGHT
  will aggregate.
- Auth: register, login, JWT middleware (`protect`) and role checks
  (`authorize`) for the three roles — **admin / manager / employee**.
- CRUD routes for employees, projects, tasks and decisions.
  - Task status changes recompute the project's progress %.
  - A decision's original `reason` can never be edited — only its
    `outcome` / `outcomeNotes` can be updated later, so Memory stays honest.
- Seed script with believable history: 6 demo users, 12 employees,
  **12 detailed projects** (tasks + decisions, past ~10 months) and
  **48 historical projects** for ML training — 60 projects in total.
- Postman collection (`ORION.postman_collection.json`) covering every
  Phase 1 route.

## What is NOT built yet (later phases — do not expect it here)

| Phase | What it adds |
|---|---|
| Phase 2 | React frontend + Dashboard |
| Phase 3 | CONTINUUM — decision search, similar past cases, outcome flow |
| Phase 4 | INSIGHT — Python/Pandas analysis service |
| Phase 5 | FORECAST — ML prediction (the `Predictions` model exists now, but no prediction routes yet) |
| Phase 6 | DECISION STUDIO — LLM assistant + Scenario Simulator |

Also deliberately **not** built, per the plan: Neo4j, GraphRAG, CAUSA /
NOTEARS / PCMCI, multi-agent systems, Kubernetes, MLOps, Digital Twin.

## Project structure

```
orion/
├── README.md
├── package.json
├── .env.example            # copy to .env — never commit .env
├── ORION.postman_collection.json
├── server/
│   ├── server.js           # entry point — Express app + /api/health
│   ├── config/db.js        # MongoDB connection
│   ├── middleware/auth.js  # protect (JWT) + authorize (roles)
│   ├── models/             # User, Employee, Project, Task, Decision, Prediction
│   └── routes/             # auth, employees, projects, tasks, decisions
└── seed/
    └── seed.js             # demo data generator (npm run seed)
```

## Setup — run it locally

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

## API — Phase 1 routes

All routes except register/login sit behind JWT auth:
`Authorization: Bearer <token>`.

| Group | Endpoints |
|---|---|
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` |
| Employees | `GET / POST /api/employees`, `GET / PUT / DELETE /api/employees/:id` |
| Projects | `GET / POST /api/projects`, `GET / PUT / DELETE /api/projects/:id`, `GET /api/projects/:id/timeline` |
| Tasks | `GET / POST /api/tasks` (filter `?projectId=` / `?assignedTo=` / `?status=`), `GET / PUT / DELETE /api/tasks/:id` |
| Decisions | `GET / POST /api/decisions` (filter `?projectId=` / `?category=`), `GET / PUT / DELETE /api/decisions/:id` |

Import `ORION.postman_collection.json` into Postman to try them all —
set the `baseUrl` and `token` collection variables first.

## Demo checkpoint 1 (Phase 1 done when this passes)

From Postman: register, log in, create a project with tasks, and show
the seeded history in MongoDB. No frontend needed yet.

## License

MIT — final-year project.
