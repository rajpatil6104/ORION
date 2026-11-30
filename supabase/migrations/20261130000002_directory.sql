-- ORION Supabase rebuild — Phase A (Foundation), FND-02.
-- Migration 0002: organization directory (PDF 02 §6.4–6.7, PDF 05 §9 group 2).
--
-- Implementation refinements (PDF 02 §6: fields "refined during
-- implementation"; PDF 02 names only "contact details" and "SLA metadata"
-- for clients, and "allocation metadata" / "effective dates" for
-- team_members — no individual columns):
--   * clients: explicit contact_name / contact_email / contact_phone and
--     sla_response_hours plus sla_metadata jsonb.
--   * team_members: allocation_percent + start_date / end_date.
--   * employees.skills is a text[] array.
--   * Soft delete (deleted_at) on clients, employees, teams — recovery /
--     audit justification per PDF 02 §5; hard DELETE remains admin-only
--     via RLS and is restricted by ON DELETE RESTRICT on parents.

create type public.employment_status as enum
  ('active', 'on_leave', 'inactive');

-- ---------------------------------------------------------------------------
-- clients
-- ---------------------------------------------------------------------------
create table public.clients (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete restrict,
  name               text not null check (char_length(btrim(name)) > 0),
  contact_name       text,
  contact_email      text,
  contact_phone      text,
  sla_response_hours integer check (sla_response_hours is null or sla_response_hours >= 0),
  sla_metadata       jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz
);
create index clients_organization_id_idx on public.clients (organization_id);
create trigger clients_set_updated_at
  before update on public.clients
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- employees — a person record, distinct from a login account (PDF 02 §6.5).
-- profile_id is nullable: not every employee has an ORION login.
-- ---------------------------------------------------------------------------
create table public.employees (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete restrict,
  profile_id       uuid references public.profiles (id) on delete set null,
  name             text not null check (char_length(btrim(name)) > 0),
  title            text,
  skills           text[] not null default '{}',
  employment_status public.employment_status not null default 'active',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);
create index employees_organization_id_idx on public.employees (organization_id);
create index employees_profile_id_idx on public.employees (profile_id);
create trigger employees_set_updated_at
  before update on public.employees
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- teams
-- ---------------------------------------------------------------------------
create table public.teams (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete restrict,
  name             text not null check (char_length(btrim(name)) > 0),
  lead_employee_id uuid references public.employees (id) on delete set null,
  description      text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);
create index teams_organization_id_idx on public.teams (organization_id);
create trigger teams_set_updated_at
  before update on public.teams
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- team_members — many-to-many, tightly owned child rows (PDF 05 §9.2:
-- ON DELETE CASCADE for tightly owned children).
-- ---------------------------------------------------------------------------
create table public.team_members (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete restrict,
  team_id            uuid not null references public.teams (id) on delete cascade,
  employee_id        uuid not null references public.employees (id) on delete cascade,
  allocation_percent integer check (allocation_percent is null or (allocation_percent >= 0 and allocation_percent <= 100)),
  start_date         date,
  end_date           date check (end_date is null or start_date is null or end_date >= start_date),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint team_members_unique_member unique (team_id, employee_id)
);
create index team_members_organization_id_idx on public.team_members (organization_id);
create index team_members_team_id_idx on public.team_members (team_id);
create index team_members_employee_id_idx on public.team_members (employee_id);
create trigger team_members_set_updated_at
  before update on public.team_members
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security (PDF 05 §10.2 matrix, directory group)
-- SELECT: active members of the organization.
-- INSERT/UPDATE: owner, admin or manager. DELETE: owner/admin only.
-- ---------------------------------------------------------------------------
alter table public.clients enable row level security;
alter table public.employees enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;

create policy clients_select on public.clients
  for select using (public.is_org_member(organization_id));
create policy clients_insert on public.clients
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy clients_update on public.clients
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy clients_delete on public.clients
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy employees_select on public.employees
  for select using (public.is_org_member(organization_id));
create policy employees_insert on public.employees
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy employees_update on public.employees
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy employees_delete on public.employees
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy teams_select on public.teams
  for select using (public.is_org_member(organization_id));
create policy teams_insert on public.teams
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy teams_update on public.teams
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy teams_delete on public.teams
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy team_members_select on public.team_members
  for select using (public.is_org_member(organization_id));
create policy team_members_insert on public.team_members
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy team_members_update on public.team_members
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy team_members_delete on public.team_members
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));
