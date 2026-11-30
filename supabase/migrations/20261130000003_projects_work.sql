-- ORION Supabase rebuild — Phase A (Foundation), FND-02.
-- Migration 0003: NEXUS projects & work (PDF 02 §6.8–6.12, PDF 05 §9 group 3).
-- Tables are created in Phase A so the schema is complete; the NEXUS
-- module UI/APIs are Phase B work and are NOT part of this migration.
--
-- Implementation refinements (PDF 02 §6 gives no enum values, no
-- "estimate" unit and no named task date columns):
--   * project status: planning, active, delayed, completed, cancelled
--     (matches the MongoDB seed's active/delayed/completed + planning).
--   * task status: todo, in_progress, blocked, done.
--   * tasks.estimate_minutes (integer minutes); dates are due_date,
--     started_at, completed_at. completed_at is only set when done.
--   * money: budget_amount numeric(14,2) + budget_currency char(3),
--     default 'INR' (PDF 02 §5: numeric + ISO currency, never float).
--   * scope_changes (integer ≥ 0, default 0) is added: PDF 02 §6 does not
--     name it, but delay-cause analysis (INSIGHT, PDF 02 §11.1) needs a
--     count of scope changes per project; the MongoDB seed tracks it too.
--   * milestones.progress is 0–100.
--   * task_dependencies.dependency_type: finish_to_start (default),
--     start_to_start, finish_to_finish.
--   * Dependency cycles are rejected by trigger (PDF 02 §7: "detect
--     dependency cycles where workflow rules require it").

create type public.project_status as enum
  ('planning', 'active', 'delayed', 'completed', 'cancelled');

create type public.project_priority as enum
  ('low', 'medium', 'high', 'critical');

create type public.milestone_status as enum
  ('planned', 'in_progress', 'completed', 'cancelled');

create type public.task_status as enum
  ('todo', 'in_progress', 'blocked', 'done');

-- ---------------------------------------------------------------------------
-- projects
-- ---------------------------------------------------------------------------
create table public.projects (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete restrict,
  client_id        uuid references public.clients (id) on delete set null,
  name             text not null check (char_length(btrim(name)) > 0),
  description      text,
  status           public.project_status not null default 'planning',
  priority         public.project_priority not null default 'medium',
  start_date       date,
  target_end_date  date,
  budget_amount    numeric(14, 2) check (budget_amount is null or budget_amount >= 0),
  budget_currency  char(3) not null default 'INR',
  scope_changes    integer not null default 0 check (scope_changes >= 0),
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  constraint projects_dates_valid
    check (target_end_date is null or start_date is null or target_end_date >= start_date)
);
create index projects_organization_id_idx on public.projects (organization_id);
create index projects_organization_status_idx
  on public.projects (organization_id, status);
create index projects_client_id_idx on public.projects (client_id);
create trigger projects_set_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- project_members
-- ---------------------------------------------------------------------------
create table public.project_members (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  project_id      uuid not null references public.projects (id) on delete cascade,
  employee_id     uuid not null references public.employees (id) on delete restrict,
  role            text not null default 'member',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint project_members_unique_member unique (project_id, employee_id)
);
create index project_members_organization_id_idx on public.project_members (organization_id);
create index project_members_project_id_idx on public.project_members (project_id);
create trigger project_members_set_updated_at
  before update on public.project_members
  for each row execute function public.set_updated_at();

-- Helper for project-scoped policies: is the caller a member of this project?
create or replace function public.is_project_member(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.project_members pm
    join public.employees e on e.id = pm.employee_id
    where pm.project_id = p_project_id
      and e.profile_id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------------------
-- milestones
-- ---------------------------------------------------------------------------
create table public.milestones (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  project_id      uuid not null references public.projects (id) on delete cascade,
  name            text not null check (char_length(btrim(name)) > 0),
  due_date        date,
  status          public.milestone_status not null default 'planned',
  progress        integer not null default 0 check (progress >= 0 and progress <= 100),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index milestones_organization_project_idx
  on public.milestones (organization_id, project_id);
create trigger milestones_set_updated_at
  before update on public.milestones
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- tasks
-- ---------------------------------------------------------------------------
create table public.tasks (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete restrict,
  project_id           uuid not null references public.projects (id) on delete cascade,
  milestone_id         uuid references public.milestones (id) on delete set null,
  assignee_employee_id uuid references public.employees (id) on delete set null,
  title                text not null check (char_length(btrim(title)) > 0),
  description          text,
  status               public.task_status not null default 'todo',
  priority             public.project_priority not null default 'medium',
  estimate_minutes     integer check (estimate_minutes is null or estimate_minutes >= 0),
  due_date             date,
  started_at           timestamptz,
  completed_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  deleted_at           timestamptz,
  constraint tasks_completed_only_when_done
    check (completed_at is null or status = 'done'),
  constraint tasks_dates_valid
    check (completed_at is null or started_at is null or completed_at >= started_at)
);
create index tasks_organization_project_status_idx
  on public.tasks (organization_id, project_id, status);
create index tasks_organization_project_due_idx
  on public.tasks (organization_id, project_id, due_date);
create index tasks_assignee_idx on public.tasks (assignee_employee_id);
create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- task_dependencies — self-dependencies rejected by CHECK; cycles
-- rejected by trigger (recursive reachability test).
-- ---------------------------------------------------------------------------
create table public.task_dependencies (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete restrict,
  predecessor_task_id  uuid not null references public.tasks (id) on delete cascade,
  successor_task_id    uuid not null references public.tasks (id) on delete cascade,
  dependency_type      text not null default 'finish_to_start'
    check (dependency_type in ('finish_to_start', 'start_to_start', 'finish_to_finish')),
  created_at           timestamptz not null default now(),
  constraint task_dependencies_unique_pair unique (predecessor_task_id, successor_task_id),
  constraint task_dependencies_no_self check (predecessor_task_id <> successor_task_id)
);
create index task_dependencies_organization_id_idx
  on public.task_dependencies (organization_id);
create index task_dependencies_predecessor_idx
  on public.task_dependencies (predecessor_task_id);
create index task_dependencies_successor_idx
  on public.task_dependencies (successor_task_id);

create or replace function public.reject_task_dependency_cycle()
returns trigger
language plpgsql
as $$
declare
  v_cycle boolean;
begin
  -- If the new successor can already reach the new predecessor through
  -- existing dependency edges, adding predecessor -> successor closes a loop.
  with recursive reachable (task_id) as (
    select new.successor_task_id
    union
    select td.successor_task_id
    from public.task_dependencies td
    join reachable r on td.predecessor_task_id = r.task_id
  )
  select exists (select 1 from reachable where task_id = new.predecessor_task_id)
  into v_cycle;

  if v_cycle then
    raise exception 'task dependency would create a cycle';
  end if;
  return new;
end;
$$;

create trigger task_dependencies_no_cycle
  before insert or update on public.task_dependencies
  for each row execute function public.reject_task_dependency_cycle();

-- ---------------------------------------------------------------------------
-- Row Level Security (PDF 05 §10.2 matrix, projects & work group)
-- ---------------------------------------------------------------------------
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.milestones enable row level security;
alter table public.tasks enable row level security;
alter table public.task_dependencies enable row level security;

create policy projects_select on public.projects
  for select using (public.is_org_member(organization_id));
create policy projects_insert on public.projects
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy projects_update on public.projects
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy projects_delete on public.projects
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy project_members_select on public.project_members
  for select using (public.is_org_member(organization_id));
create policy project_members_insert on public.project_members
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy project_members_update on public.project_members
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy project_members_delete on public.project_members
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy milestones_select on public.milestones
  for select using (public.is_org_member(organization_id));
create policy milestones_insert on public.milestones
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy milestones_update on public.milestones
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy milestones_delete on public.milestones
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

-- Tasks: members read; owner/admin/manager or an assigned project member
-- may create; owner/admin/manager or the assignee may update; only
-- owner/admin/manager may delete.
create policy tasks_select on public.tasks
  for select using (public.is_org_member(organization_id));
create policy tasks_insert on public.tasks
  for insert with check (
    public.has_org_role(organization_id, array['owner', 'admin', 'manager'])
    or public.is_project_member(project_id)
  );
create policy tasks_update on public.tasks
  for update using (
    public.has_org_role(organization_id, array['owner', 'admin', 'manager'])
    or exists (
      select 1 from public.employees e
      where e.id = public.tasks.assignee_employee_id
        and e.profile_id = auth.uid()
    )
  );
create policy tasks_delete on public.tasks
  for delete using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));

create policy task_dependencies_select on public.task_dependencies
  for select using (public.is_org_member(organization_id));
create policy task_dependencies_insert on public.task_dependencies
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy task_dependencies_update on public.task_dependencies
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy task_dependencies_delete on public.task_dependencies
  for delete using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
