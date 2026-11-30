# ORION — Supabase rebuild (branch `supabase-rebuild`)

Phase A — Foundation (PDF 05 FND-02). This directory holds the Supabase
side of the rebuild: versioned migrations for all 27 tables (PDF 02 §6),
RLS policies (PDF 05 §10.2), demo seed data (PDF 02 §15) and the mandatory
RLS security tests (PDF 05 §10.3).

The MongoDB version on `main` is untouched and remains the deployable
version until this rebuild reaches parity. Nothing here is merged to
`main` yet. See `docs/adr/ADR-01-supabase-stack.md` for the decision and
`docs/traceability-phase-a.md` for the table-by-table mapping.

## Contents

| Path | What it is |
|------|-----------|
| `supabase/config.toml` | Local Supabase CLI config (default ports; API 54321, DB 54322, Studio 54323). |
| `supabase/migrations/20261130000001_foundation_identity_audit.sql` | organizations, profiles, organization_members, audit_events; RLS helpers `is_org_member` / `has_org_role`; `create_organization()` RPC; `handle_new_user()` trigger. |
| `supabase/migrations/20261130000002_directory.sql` | clients, employees, teams, team_members. |
| `supabase/migrations/20261130000003_projects_work.sql` | projects, project_members, milestones, tasks, task_dependencies (incl. cycle-rejection trigger). |
| `supabase/migrations/20261130000004_operations_governance.sql` | time_entries, resource_allocations, decisions, incidents. |
| `supabase/migrations/20261130000005_continuum.sql` | knowledge_records (FTS `tsvector` + GIN index), knowledge_links. |
| `supabase/migrations/20261130000006_forecast.sql` | risk_assessments, risk_factors. No scoring formula (DEC-05 open). |
| `supabase/migrations/20261130000007_catalyst.sql` | scenarios, scenario_inputs, scenario_results. |
| `supabase/migrations/20261130000008_copilots.sql` | ai_conversations, ai_messages, ai_retrieval_refs. |
| `supabase/seed.sql` | Demo data: 2 organizations, 8 users (multiple roles), 15 employees, 62 projects (12 detailed + 48 historical + 2 Globex), 67 tasks, 24 decisions. |
| `supabase/tests/01_rls_tenant_isolation.sql` | Mandatory RLS tests (PDF 05 §10.3, tests 1–4). |
| `supabase/tests/setup_local_stub.sql` | Plain-PostgreSQL stub for `auth.users` / `auth.uid()` — validation only, never for Supabase. |

## Run it locally (Windows PowerShell — Raj's PC)

Prerequisites: Node.js LTS, Docker Desktop (running), Supabase CLI
(`npm install -g supabase` or `scoop install supabase`).

```powershell
cd C:\Users\rjp18\Desktop\Final Year\Project\ORION\ORION
git checkout supabase-rebuild
git pull
cd supabase
supabase start        # starts local Postgres/Auth/Studio in Docker
supabase db reset     # applies all migrations, then seed.sql
```

Supabase Studio (visual DB browser): http://localhost:54323
API URL for the future frontend: http://localhost:54321
Anon key: printed by `supabase start` (also in `supabase status`).

Run the RLS tests (needs `psql`, which comes with the Supabase CLI's
bundled Postgres, or any PostgreSQL client):

```powershell
psql "postgresql://postgres:postgres@localhost:54322/postgres" -v ON_ERROR_STOP=1 -f tests/01_rls_tenant_isolation.sql
```

A clean run ends with `ALL RLS TESTS PASSED`.

To stop the local stack: `supabase stop`. To wipe and re-seed:
`supabase db reset`.

## Demo logins (password: `orion123` for all)

| Email | Organization | Role |
|-------|--------------|------|
| admin@orion.demo | Acme Corp | owner |
| priya@orion.demo | Acme Corp | manager |
| arjun@orion.demo | Acme Corp | manager |
| aarav@orion.demo | Acme Corp | member |
| rohan@orion.demo | Acme Corp | member |
| viewer@orion.demo | Acme Corp | viewer (read-only) |
| divya@orion.demo | Globex Industries | owner |
| sana@orion.demo | Globex Industries | member |

Note: the `auth.users` rows in `seed.sql` are a **local-dev convenience**
(GoTrue local schema). In a hosted Supabase project, create users via
Supabase Auth (dashboard / invite) and then run the profile + membership
section of the seed. Never run `seed.sql` against a database with real data.

## Secrets

Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` may appear in a
frontend build (PDF 05 §6). The `service_role` key must never be committed
or put in a browser bundle. No secrets are committed in this branch.

## What is NOT in Phase A

- No frontend (`src/`), no Auth pages/guards (FND-01/FND-03), no app
  shell (FND-04 — blocked on DEC-01, the PDF 03 design-token freeze).
- No Edge Functions, no Python service changes, no module UI.
- No risk formula (DEC-05), no simulation formulas (DEC-06), no LLM
  provider (DEC-03), no pgvector (DEC-02), no integrations (DEC-07).
- No Storage buckets yet — the §10.3 test 5 (private Storage cross-org
  access) is pending until Phase C.

Next step: Phase B (NEXUS) — FND-01 frontend init, FND-03 auth guards,
then NEXUS CRUD on the tables created here.
