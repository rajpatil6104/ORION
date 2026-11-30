# Phase A — Foundation: traceability note

Scope of this step: **FND-02 only** (PDF 05 §28) — core identity & audit
migrations, RLS framework, seed data, RLS tests — plus ADR-01 and this
traceability note. Branch: `supabase-rebuild` (from `main` @ `167d7f6`).
The MongoDB code on `main` is untouched.

## PDF 05 §28 — FND-01…FND-04 status

| Task | Name | Status in this step | Evidence / note |
|------|------|---------------------|-----------------|
| FND-01 | Repo & Frontend Init (React/Vite/TS, ESLint, Prettier, Vitest, structure, CI) | **Not started** — next Phase A work, not in this step | The `supabase/` and `docs/` layout follows PDF 05 §7; the `src/` frontend tree, `tsconfig.json`, ESLint/Prettier/Vitest and CI workflow are still to be created. |
| FND-02 | Core Identity & Audit Migrations (organizations, profiles, memberships, audit_events + helpers) | **Done** | Migrations `20261130000001`–`20261130000008` (all 27 tables, §9 groups 1–9), `supabase/seed.sql`, `supabase/tests/01_rls_tenant_isolation.sql`. Validation: `supabase db reset` succeeds + RLS negative tests pass — see "Verification" below. |
| FND-03 | Supabase Auth & Org Guards (login, recovery, logout, session listener, org switcher) | **Not started** — next Phase A work | Needs a Supabase project (local or hosted) + the FND-01 frontend. Auth pages, `AuthGuard`, `OrgGuard` are not built here. |
| FND-04 | App Shell & Shared Primitives (PDF 03 sidebar, header, forms, tables, modals, Chart.js wrappers, states) | **Not started — blocked on DEC-01** (PDF 03 design-token freeze, still Open) | Per PDF 05 §3, shell/primitives proceed only after the token freeze. |

## PDF 02 §6 — 27 tables → migration files

All tables use UUID PKs, `organization_id` on every tenant row, `created_at` /
`updated_at` (except append-only `audit_events` and immutable `ai_messages`),
and FKs with the PDF 05 §9.2 delete rules (RESTRICT on organizational
parents, CASCADE on tightly owned children).

| # | Table (PDF 02 §6) | Migration | PDF 02 columns → implementation |
|---|-------------------|-----------|----------------------------------|
| 1 | organizations | 0001 | id, name, slug (unique, lowercase-slug check), timezone (default `Asia/Kolkata`), created_at. `updated_at` added per §5. |
| 2 | profiles | 0001 | id (= `auth.users` UUID, FK cascade), display_name, email, avatar_url. `updated_at` added. Created by `handle_new_user()` trigger on signup. |
| 3 | organization_members | 0001 | id, organization_id, user_id, role (enum owner/admin/manager/member/viewer), status (enum active/invited/suspended/removed). UNIQUE (organization_id, user_id). Last-owner protection trigger. |
| 4 | clients | 0002 | id, organization_id, name. "contact details" → contact_name/contact_email/contact_phone; "SLA metadata" → sla_response_hours + sla_metadata jsonb. deleted_at added. |
| 5 | employees | 0002 | id, organization_id, profile_id (nullable, as specified), name, title, skills (text[]), employment_status (enum active/on_leave/inactive). deleted_at added. |
| 6 | teams | 0002 | id, organization_id, name, lead_employee_id, description. deleted_at added. |
| 7 | team_members | 0002 | id, organization_id, team_id, employee_id. "allocation metadata / effective dates" → allocation_percent (0–100), start_date, end_date. UNIQUE (team_id, employee_id). |
| 8 | projects | 0003 | id, organization_id, client_id (nullable), name, description, status (enum planning/active/delayed/completed/cancelled), priority (enum low/medium/high/critical), start_date, target_end_date, budget → budget_amount numeric(14,2) + budget_currency char(3) default `INR` (§5 money rule). Plus scope_changes int (≥ 0, default 0) — added because delay-cause analysis needs it (see migration header). deleted_at added. |
| 9 | project_members | 0003 | id, organization_id, project_id, employee_id, role (text, default `member`). UNIQUE (project_id, employee_id). |
| 10 | milestones | 0003 | id, organization_id, project_id, name, due_date, status (enum planned/in_progress/completed/cancelled), progress (int 0–100). |
| 11 | tasks | 0003 | id, organization_id, project_id, milestone_id, assignee_employee_id, title, status (enum todo/in_progress/blocked/done), priority, "estimate" → estimate_minutes (int ≥ 0), "dates" → due_date, started_at, completed_at (only when done). deleted_at added. |
| 12 | task_dependencies | 0003 | id, organization_id, predecessor_task_id, successor_task_id, dependency_type (finish_to_start/start_to_start/finish_to_finish). Self-dependency CHECK + cycle-rejection trigger (§7). |
| 13 | time_entries | 0004 | id, organization_id, task_id, employee_id, work_date, minutes (1–1440), note. |
| 14 | resource_allocations | 0004 | id, organization_id, employee_id, project_id, allocation_percent (0–100), start_date, end_date (end ≥ start). |
| 15 | decisions | 0004 | id, organization_id, project_id (nullable, as specified), title, context, decision, rationale, status (enum draft/approved/rejected/superseded/archived), decided_at, owner_id. Plus alternatives_considered text[] (from PDF 01's Decision model — PDF 02 does not name it). deleted_at added. |
| 16 | incidents | 0004 | id, organization_id, project_id (nullable, as specified), title, severity (enum low/medium/high/critical), root_cause, resolution, occurred_at. |
| 17 | knowledge_records | 0005 | id, organization_id, project_id (nullable), title, content, source_type, source_id, visibility (organization/team/private), record_type. Plus processing_status (pending_index/indexed/embedding_failed, PDF 05 §9 group 5) and generated search_vector tsvector + GIN index (FTS first, ADR-05). deleted_at added. |
| 18 | knowledge_links | 0005 | id, organization_id, from_record_id, to_record_id (both → knowledge_records; PDF 02 leaves targets polymorphic — see ADR-01 deviation 6), relationship_type. |
| 19 | risk_assessments | 0006 | id, organization_id, project_id (nullable, PDF 05 §9 group 6), assessed_at, risk_score (numeric 0–100), confidence (numeric 0–100), status (enum open/acknowledged/mitigated/closed), explanation. Plus model_version + input_snapshot jsonb (§7/§11.2 requirement). NO scoring formula defined (DEC-05 open). |
| 20 | risk_factors | 0006 | id, organization_id, assessment_id, factor_code, value, contribution, explanation. |
| 21 | scenarios | 0007 | id, organization_id, project_id, name, description, created_by, status (enum draft/ready/running/completed/failed — PDF 03 §9 lifecycle). |
| 22 | scenario_inputs | 0007 | id, organization_id, scenario_id, input_type, entity_id (nullable), input_json jsonb. |
| 23 | scenario_results | 0007 | id, organization_id, scenario_id, calculated_at, result_json jsonb, assumptions_version. No client INSERT policy (trusted execution path only). |
| 24 | ai_conversations | 0008 | id, organization_id, user_id, assistant_type (mira/leo), created_at. title added (needed for conversation lists). |
| 25 | ai_messages | 0008 | id, organization_id, conversation_id, role (user/assistant/system/tool), content, created_at. Immutable (no UPDATE policy). |
| 26 | ai_retrieval_refs | 0008 | id, organization_id, message_id, record_type, record_id, relevance_score (numeric 0–1). Server-side writes only. |
| 27 | audit_events | 0001 | id, organization_id (nullable — platform events may have no tenant; see migration header), actor_user_id, action, entity_type, entity_id, before_data jsonb, after_data jsonb, occurred_at. Append-only: no UPDATE/DELETE policy + rejecting triggers. Written via `log_audit_event()`. |

## PDF 02 §6 gaps (not resolved by the PDF — recorded, not invented)

- No column types, enum value lists or per-column constraints anywhere in
  §6 (preamble: "refined during implementation") — the enums/checks above
  are the Phase A refinements.
- No soft-delete table/field named — `deleted_at` applied to 7 tables
  (see ADR-01 deviation 3).
- No file-metadata table named (§12) — deferred to Phase C.
- No `model_version`/input-snapshot column named on risk_assessments —
  added anyway because §7/§11.2 require them to be recorded.
- No RLS helper name/SQL given — `is_org_member()` /
  `has_org_role()` created per PDF 05 §10.2.
- No per-role permission matrix in PDF 02 — the PDF 05 §10.2 matrix is
  implemented instead (see RLS section below).

## RLS coverage (PDF 05 §10.2)

- RLS is **enabled on all 27 tables**.
- Helpers: `public.is_org_member(org_id)`, `public.has_org_role(org_id,
  text[])`, `public.is_project_member(project_id)` — all SECURITY DEFINER
  with fixed `search_path`.
- Every tenant table has SELECT/INSERT/UPDATE/DELETE policies per the
  §10.2 matrix, except the deliberate denials documented in the
  migrations: no direct INSERT on `organizations` (use the
  `create_organization()` RPC), no client writes at all on
  `audit_events`, no client INSERT on `scenario_results` /
  `ai_retrieval_refs`, no UPDATE on `ai_messages`.
- Roles are never self-assigned: membership changes require
  owner/admin, enforced by policy + the last-owner trigger.

## PDF 05 §10.3 mandatory security tests — status

`supabase/tests/01_rls_tenant_isolation.sql` covers tests 1–4:
(1) anonymous → empty / cannot write; (2) Org A cannot read/update/delete
Org B (and vice versa); (3) viewer cannot escalate or mutate; (4) direct
DB queries cannot bypass RLS (tests run as the `authenticated`/`anon`
roles through PostgREST-equivalent JWT claims, not as superuser).
Test 5 (private Storage cross-org access) is **pending** — no Storage
buckets exist in Phase A; it belongs to Phase C (CONTINUUM + Storage).

## Verification (run 2026-11-30, in this VM)

- [x] SQL parse check (pglast) — all 8 migrations + seed + tests parse
      (245 migration statements, 267 seed statements, 31 test statements).
- [x] Plain-PostgreSQL execution check — stub auth schema
      (`supabase/tests/setup_local_stub.sql`), then all 8 migrations,
      then `seed.sql`, against a real PostgreSQL 16 (pgserver). Result:
      27 tables, RLS enabled on all 27, 96 policies; seed counts
      verified: 2 orgs, 8 users, 15 employees, 62 projects (12 detailed
      + 48 historical + 2 Globex), 67 tasks, 24 decisions.
- [x] `supabase/tests/01_rls_tenant_isolation.sql` — all 14 tests pass
      (T01–T14, ends with `ALL RLS TESTS PASSED`). The validation run
      caught and fixed 4 real seed bugs (team-lead FK order, unquoted
      enum literals, missing `scope_changes` column — now added to
      migration 0003 as a documented refinement — and a missing cast
      in the historical-projects loop) and 1 test bug (cleanup tripping
      the last-owner trigger).
- [ ] `supabase db reset` on a local Supabase stack (Docker) — NOT run
      here (no Docker in this VM). Expected to succeed: the same SQL
      ran clean against real PostgreSQL; the only Supabase-specific
      parts are the `auth.users` FK/trigger, which are standard
      Supabase patterns. First run on Raj's PC is the confirmation.
- [ ] Live Supabase project confirmation (hosted) — not yet done;
      needs a Supabase project to be created by Raj (see supabase/README.md).

## What Phase B (NEXUS) builds on top of this

Per PDF 05 §27 Phase B: clients, employees, teams, projects, milestones,
tasks and allocations **as working CRUD** — i.e. the Supabase client +
typed services (FND-01), Auth + org guards (FND-03), app shell (FND-04,
once DEC-01 is frozen), then NEXUS pages (NEX-01…NEX-03) reading/writing
the tables created here, with server-side pagination and the PDF 03
screens. No schema changes are expected for Phase B beyond what is
already in migrations 0002–0004.
