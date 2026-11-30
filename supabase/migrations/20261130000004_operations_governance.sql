-- ORION Supabase rebuild — Phase A (Foundation), FND-02.
-- Migration 0004: NEXUS operations & governance (PDF 02 §6.13–6.16,
-- PDF 05 §9 group 4).
--
-- Implementation refinements:
--   * decisions.alternatives_considered (text[]) is added from PDF 01's
--     Decision model (PDF 02 §6.15 does not name it; PDF 01 requires
--     alternatives to be recorded). Flagged in docs/traceability-phase-a.md.
--   * decision status: draft, approved, rejected, superseded, archived.
--     PDF 02 §6.15 names the column but no values; PDF 01 requires a
--     verified-vs-draft distinction, which 'draft' vs 'approved' covers.
--   * incident severity: low, medium, high, critical.
--   * decisions/incidents keep deleted_at (soft delete) because they are
--     historical records; hard DELETE remains admin/manager-only via RLS.
--   * time_entries are owned by the employee who logged them; managers
--     and admins may edit any entry.

create type public.decision_status as enum
  ('draft', 'approved', 'rejected', 'superseded', 'archived');

create type public.incident_severity as enum
  ('low', 'medium', 'high', 'critical');

-- ---------------------------------------------------------------------------
-- time_entries — observed effort telemetry (PDF 02 §6.13)
-- ---------------------------------------------------------------------------
create table public.time_entries (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  task_id         uuid not null references public.tasks (id) on delete cascade,
  employee_id     uuid not null references public.employees (id) on delete restrict,
  work_date       date not null,
  minutes         integer not null check (minutes > 0 and minutes <= 1440),
  note            text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index time_entries_organization_employee_date_idx
  on public.time_entries (organization_id, employee_id, work_date);
create index time_entries_task_id_idx on public.time_entries (task_id);
create trigger time_entries_set_updated_at
  before update on public.time_entries
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- resource_allocations — capacity tracking (PDF 02 §6.14)
-- ---------------------------------------------------------------------------
create table public.resource_allocations (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete restrict,
  employee_id        uuid not null references public.employees (id) on delete restrict,
  project_id         uuid not null references public.projects (id) on delete cascade,
  allocation_percent integer not null check (allocation_percent >= 0 and allocation_percent <= 100),
  start_date         date,
  end_date           date check (end_date is null or start_date is null or end_date >= start_date),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index resource_allocations_organization_employee_idx
  on public.resource_allocations (organization_id, employee_id);
create index resource_allocations_project_id_idx
  on public.resource_allocations (project_id);
create trigger resource_allocations_set_updated_at
  before update on public.resource_allocations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- decisions — architecture / organizational decision records (PDF 02 §6.15)
-- ---------------------------------------------------------------------------
create table public.decisions (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid not null references public.organizations (id) on delete restrict,
  project_id              uuid references public.projects (id) on delete set null,
  title                   text not null check (char_length(btrim(title)) > 0),
  context                 text,
  decision                text not null,
  rationale               text not null,
  alternatives_considered text[] not null default '{}',
  status                  public.decision_status not null default 'draft',
  decided_at              timestamptz,
  owner_id                uuid references public.profiles (id) on delete set null,
  created_by              uuid references public.profiles (id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  deleted_at              timestamptz
);
create index decisions_organization_project_idx
  on public.decisions (organization_id, project_id);
create index decisions_organization_created_idx
  on public.decisions (organization_id, created_at desc);
create trigger decisions_set_updated_at
  before update on public.decisions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- incidents — incidents and post-mortem source records (PDF 02 §6.16)
-- ---------------------------------------------------------------------------
create table public.incidents (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  project_id      uuid references public.projects (id) on delete set null,
  title           text not null check (char_length(btrim(title)) > 0),
  severity        public.incident_severity not null default 'medium',
  root_cause      text,
  resolution      text,
  occurred_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index incidents_organization_project_idx
  on public.incidents (organization_id, project_id);
create trigger incidents_set_updated_at
  before update on public.incidents
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security (PDF 05 §10.2 matrix, operations group)
-- ---------------------------------------------------------------------------
alter table public.time_entries enable row level security;
alter table public.resource_allocations enable row level security;
alter table public.decisions enable row level security;
alter table public.incidents enable row level security;

-- time_entries: members read; a member creates/updates their own entries;
-- manager/admin may create/update any entry; delete is owner/admin or
-- the owner of an unsubmitted entry (no submission state exists yet, so
-- the owner may delete their own entry).
create policy time_entries_select on public.time_entries
  for select using (public.is_org_member(organization_id));
create policy time_entries_insert on public.time_entries
  for insert with check (
    public.has_org_role(organization_id, array['owner', 'admin', 'manager'])
    or exists (
      select 1 from public.employees e
      where e.id = time_entries.employee_id and e.profile_id = auth.uid()
    )
  );
create policy time_entries_update on public.time_entries
  for update using (
    public.has_org_role(organization_id, array['owner', 'admin', 'manager'])
    or exists (
      select 1 from public.employees e
      where e.id = public.time_entries.employee_id and e.profile_id = auth.uid()
    )
  );
create policy time_entries_delete on public.time_entries
  for delete using (
    public.has_org_role(organization_id, array['owner', 'admin'])
    or exists (
      select 1 from public.employees e
      where e.id = public.time_entries.employee_id and e.profile_id = auth.uid()
    )
  );

create policy resource_allocations_select on public.resource_allocations
  for select using (public.is_org_member(organization_id));
create policy resource_allocations_insert on public.resource_allocations
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy resource_allocations_update on public.resource_allocations
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy resource_allocations_delete on public.resource_allocations
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy decisions_select on public.decisions
  for select using (public.is_org_member(organization_id));
create policy decisions_insert on public.decisions
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager', 'member']));
create policy decisions_update on public.decisions
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy decisions_delete on public.decisions
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy incidents_select on public.incidents
  for select using (public.is_org_member(organization_id));
create policy incidents_insert on public.incidents
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager', 'member']));
create policy incidents_update on public.incidents
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy incidents_delete on public.incidents
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));
