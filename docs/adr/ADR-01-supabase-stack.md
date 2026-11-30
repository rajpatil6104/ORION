# ADR-01 — Rebuild ORION on Supabase (replacing MongoDB + Express)

- **Status:** Accepted (owner decision, 2026-11-30 — Raj chose "Rebuild on Supabase as PDFs 02–05 say")
- **Date:** 2026-11-30
- **Deciders:** Raj Patil (project owner)
- **Supersedes:** the original ChatGPT vision stack (MongoDB + Node.js/Express + Python FastAPI) for all new work
- **Related:** PDF 02 ADR-01, ADR-02–ADR-08; PDF 05 §2 (change control), §28 (FND-01…FND-04)

## Context

ORION was built in six phases (2026-11-29) on the stack from the original
ChatGPT project vision: React + Bootstrap + Chart.js frontend, Node.js/Express
REST API, MongoDB (six Mongoose collections), JWT auth, and a Python FastAPI
service for INSIGHT/FORECAST. That system works and is deployed.

Raj then supplied five specification PDFs (ORION-PRD-01 and PDFs 02–05).
PDFs 02–05 are all written for a **Supabase-centred platform** — PostgreSQL
as system of record, Supabase Auth, Row Level Security (RLS), Storage, Edge
Functions, TypeScript — and PDF 02 §6 defines a 27-table relational schema
with organization-scoped multi-tenancy. The audit of PDFs 02–05 (2026-11-30)
found the MongoDB code scores 0/27 tables done against PDF 02, with no RLS,
no audit trail, no tests and no CI. Adopting PDFs 02–05 literally on the
MongoDB stack is not possible; it requires a re-platform.

## Decision

**Rebuild ORION on Supabase, as PDFs 02–05 specify**, on a new branch
`supabase-rebuild`, in phases, starting with Phase A — Foundation
(FND-02: core identity & audit migrations + RLS framework). The rebuild
follows PDF 05's phase order (A Foundation → B NEXUS → C CONTINUUM →
D INSIGHT → E FORECAST → F CATALYST → G MIRA & LEO → H Ecosystem & Release).

## What happens to the MongoDB code

- The MongoDB version on `main` (last commit `167d7f6`, single-command
  startup) **stays intact, deployable and untouched** by the rebuild.
- The rebuild happens only on branch `supabase-rebuild` and is **not
  merged to `main`** until it reaches feature parity with the MongoDB
  version (all six original phases working against Supabase) and passes
  the PDF 05 §30 Definition of Done for the rebuilt scope.
- Until then, `main` remains the version Raj demos and deploys.
- The Python `ml-service/` is **not** deleted. PDF 02 ADR-06 and PDF 05
  DEC-04 both say to defer a Python service until validated model
  requirements justify it; the existing service stays on `main` and its
  future in the rebuild is decided at Phase E (FORECAST).

## Consequences

- **Positive:** multi-tenant data model with RLS from day one; 27-table
  schema covering Clients, Teams, Milestones, Risks, Scenarios and AI
  conversations, which the MongoDB version lacks; audit trail;
  PostgreSQL full-text search for CONTINUUM; a testable, typed backend
  surface (PostgREST + RPC + Edge Functions) instead of a hand-rolled
  Express API.
- **Negative:** the six built phases must be re-implemented against
  Supabase (new data layer, Auth, RLS policies, frontend data hooks);
  the rebuild is a multi-phase effort, not a weekend task; the MongoDB
  version and the rebuild will diverge until the rebuild reaches parity.
- **Risks:** Supabase local development needs Docker (Supabase CLI);
  RLS policy mistakes are security bugs, so the two-org negative tests
  in `supabase/tests/` must stay green; the PDF specs leave many details
  open (see "Open points" below) and those must be decided explicitly,
  not silently.

## Decisions recorded alongside this ADR

These are the PDF 02 ADR-01–ADR-08 baselines as adopted for Phase A.
Anything marked **Open** is a decision Raj/supervisor must still make;
it is recorded here rather than silently decided in code.

| ID | Decision | Adopted baseline | Status |
|----|----------|------------------|--------|
| ADR-01 | Replace MongoDB + Node/Express? | Yes — Supabase PostgreSQL/Auth/Storage/Edge Functions (this ADR). | Accepted |
| ADR-02 | Frontend framework | React 18 + Vite + **TypeScript** (PDF 02/05). TypeScript migration is Phase A FND-01 work, not done in the migrations-only step. | Accepted, pending FND-01 |
| ADR-03 | Role matrix | PDF 05 §10.1 five roles: **Owner, Admin, Manager, Member, Viewer**, stored in `organization_members.role`. PDF 02 §8.2's six role *concepts* map as: org owner/admin → Owner/Admin; executive/leadership → Viewer (read org-wide); project manager → Manager; team lead → Manager; engineer/member → Member; read-only/auditor → Viewer. Exact per-table permissions are the RLS matrix in PDF 05 §10.2, implemented in the migrations. | Accepted for Phase A |
| ADR-04 | AI provider | Provider-agnostic server-side adapter; provider/model selected later (PDF 05 DEC-03, PDF 04 OD-02). No provider chosen in Phase A. | Open |
| ADR-05 | Vector search | PostgreSQL full-text search first (`tsvector` + GIN index on `knowledge_records`); pgvector only after retrieval evaluation (PDF 05 DEC-02). | Accepted |
| ADR-06 | Predictive ML service | Deterministic metrics/rules first; Python service only when validated model requirements justify it (PDF 05 DEC-04). Existing `ml-service/` stays on `main` only. | Accepted |
| ADR-07 | Tenant model | Organization-scoped multi-tenancy with RLS. **A user MAY belong to more than one organization**: `organization_members` is a many-to-many junction (one row per user+org). The demo seed gives each user one primary organization; the "active organization" is a client-side context resolved from memberships (Phase A FND-03). | Accepted |
| ADR-08 | Production operations | Hosting, region, backup plan, retention, monitoring, budget confirmed before real customer data (PDF 05 DEC-08). | Open |

## Deliberate deviations from PDFs 02–05 in Phase A

Recorded here per PDF 05 §2 change control (no silent deviations):

1. **FND-01, FND-03, FND-04 are not in this step.** PDF 05 Phase A
   includes frontend init (FND-01), Auth pages/guards (FND-03) and the
   app shell (FND-04). This step delivers FND-02 only (migrations, RLS,
   seed, tests) plus this ADR and traceability. FND-01/03/04 are the
   next Phase A work; FND-04 is additionally gated on DEC-01 (PDF 03
   design-token freeze), which is still Open.
2. **Schema refinements.** PDF 02 §6 gives table names and "important
   columns" only — no column types, enum values or per-column
   constraints — and states these are "refined during implementation".
   The types, enums and check constraints in the migrations are those
   refinements; each migration file header lists them, and
   `docs/traceability-phase-a.md` maps every PDF 02 column to its
   implementation.
3. **Soft delete.** PDF 02 §5 says "use soft deletion only where
   recovery or audit needs justify it" but names no table. Phase A
   adds `deleted_at` to clients, employees, teams, projects, tasks,
   decisions and knowledge_records (recoverable operational records);
   audit events, risk assessments, scenarios and AI messages have no
   soft delete (audit/assessment history must stay intact).
4. **No file-metadata table.** PDF 02 §12 requires file metadata in
   PostgreSQL but names no table. No such table is created in Phase A;
   it belongs to Phase C (CONTINUUM + Storage, gated on Storage
   bucket design).
5. **No INSIGHT tables.** PDF 05 §9 confirms INSIGHT has no tables —
   it uses SQL views/RPCs over NEXUS data (Phase D).
6. **`knowledge_links` targets.** PDF 02 §6.18 leaves from/to record
   targets polymorphic; Phase A links knowledge_records to
   knowledge_records only (PDF 05 §9 group 5). Links from decisions /
   incidents go through their knowledge_record representation in
   Phase C.

## Open points (not decided by this ADR)

- DEC-01 design tokens / PDF 03 freeze (gates FND-04).
- DEC-02 FTS vs FTS+pgvector (Phase C).
- DEC-03 LLM vendor/model (Phase G).
- DEC-04 Python service justification (Phase E/F).
- DEC-05 risk scoring methodology (Phase E) — **no formula is defined
  in Phase A; the `risk_assessments` table stores scores but nothing
  computes them yet.**
- DEC-06 scenario variables/formulas (Phase F).
- DEC-07 integrations (Phase H — none in the initial release).
- DEC-08 hosting / PITR / RPO/RTO (Phase H).
- PDF 04 OD-06 (risk formula) and OD-07 (ML feasibility gate) — both
  still Open; the MongoDB version's invented baseline formula and its
  44-project ML training are **not** carried into the rebuild.
