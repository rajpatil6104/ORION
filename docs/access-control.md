# ORION access control — what is enforced, and what is not (P0)

Written 2026-11-30 for the viva. This is the honest state of the
MongoDB build; do not claim more than this in the report.

## What IS enforced

- **Authentication:** every `/api/*` route except `/api/health` requires
  a valid JWT (`protect` middleware). No token → 401.
- **Self-registration cannot escalate:** `POST /api/auth/register`
  always creates an `employee` account; the `role` field in the request
  body is ignored. Roles change only through
  `PUT /api/auth/users/:id/role`, which is admin-only, and the last
  remaining admin cannot be demoted.
- **Writes are role-checked:** creating/updating projects, decisions,
  clients, milestones and teams requires admin or manager; deleting
  projects/decisions requires admin. Task deletion requires admin or
  manager.
- **Task updates (P0 fix):** admin/manager may update any task field.
  An employee may update **only the `status` field, and only on a task
  assigned to them** (their linked `employeeId` must match
  `task.assignedTo`). Any other task update from an employee is a 403.
- **Decision history is honest:** a decision's `reason` can never be
  edited after creation (only `outcome`, `outcomeNotes` and
  `linkedTaskIds` are updatable).
- **Internal service:** the Python ml-service only accepts
  `/analyse/*` and `/predict/*` calls carrying the shared
  `ML_SERVICE_TOKEN` (header `X-Internal-Token`) when a token is
  configured. `/health` stays open.
- **Server errors do not leak internals:** 500 responses return a
  generic message; database/driver error text is logged server-side
  only. 400 validation errors keep their specific message.

## What is NOT enforced — the known gap

**Record-level scoping does not exist.** Any signed-in user can read
every project, task, decision, employee, client, milestone and team in
the system — there is no per-project membership check on reads, no
organisation/tenant isolation, and no per-record access list. This is
a deliberate single-tenant demo limitation, not an oversight that was
missed: the MongoDB build has no `organization_id` and no membership
table, and adding real multi-tenancy is a rebuild-level change (it was
specified for the parked Supabase branch, `supabase-rebuild`, with RLS).

Consequences to state plainly in the viva:

- Do not demo ORION as a multi-tenant or multi-organisation product.
- Do not claim that a user "only sees their own projects" — they see
  all of them; the Dashboard "My Tasks" filter is a *view* filter, not
  an access control.
- The task-update rule above is the one place where assignment is an
  access boundary; everywhere else, assignment is organisational
  information, not a permission.

## What was deliberately NOT attempted here

Full multi-tenancy / RLS-equivalent scoping on MongoDB was not built
in this P0 pass: it would mean adding membership to every model and
every query, re-seeding, and re-testing the whole API — a P1
architecture change, not a security patch. The minimum viable step
taken here is this document plus the task-update rule, so the gap is
visible and examinable rather than hidden.
