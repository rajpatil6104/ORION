-- ORION Supabase rebuild — Phase A (Foundation), FND-02.
-- Migration 0007: CATALYST simulation (PDF 02 §6.21–6.23, PDF 05 §9 group 7).
-- Tables are created in Phase A so the schema is complete; the CATALYST
-- simulation engine is Phase F work gated by PDF 05 DEC-06 / PDF 04 OD-08.
-- NO simulation variables or formulas are defined here.
--
-- Implementation refinements:
--   * scenarios.status lifecycle: draft, ready, running, completed,
--     failed (PDF 03 §9 lifecycle states; PDF 02 §6.21 names the column
--     but no values).
--   * scenario_results has NO client INSERT policy: results are written
--     only by the trusted server-side execution path (service role /
--     Edge Function), per PDF 05 §10.2.

create type public.scenario_status as enum
  ('draft', 'ready', 'running', 'completed', 'failed');

create table public.scenarios (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  project_id      uuid not null references public.projects (id) on delete cascade,
  name            text not null check (char_length(btrim(name)) > 0),
  description     text,
  created_by      uuid references public.profiles (id) on delete set null,
  status          public.scenario_status not null default 'draft',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index scenarios_organization_project_idx
  on public.scenarios (organization_id, project_id);
create trigger scenarios_set_updated_at
  before update on public.scenarios
  for each row execute function public.set_updated_at();

create table public.scenario_inputs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  scenario_id     uuid not null references public.scenarios (id) on delete cascade,
  input_type      text not null,
  entity_id       uuid,
  input_json      jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);
create index scenario_inputs_organization_id_idx on public.scenario_inputs (organization_id);
create index scenario_inputs_scenario_id_idx on public.scenario_inputs (scenario_id);

create table public.scenario_results (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete restrict,
  scenario_id         uuid not null references public.scenarios (id) on delete cascade,
  calculated_at       timestamptz not null default now(),
  result_json         jsonb not null default '{}'::jsonb,
  assumptions_version text,
  created_at          timestamptz not null default now()
);
create index scenario_results_organization_id_idx on public.scenario_results (organization_id);
create index scenario_results_scenario_id_idx on public.scenario_results (scenario_id);

-- ---------------------------------------------------------------------------
-- Row Level Security (PDF 05 §10.2 matrix, CATALYST group)
-- ---------------------------------------------------------------------------
alter table public.scenarios enable row level security;
alter table public.scenario_inputs enable row level security;
alter table public.scenario_results enable row level security;

create policy scenarios_select on public.scenarios
  for select using (public.is_org_member(organization_id));
create policy scenarios_insert on public.scenarios
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy scenarios_update on public.scenarios
  for update using (
    created_by = auth.uid()
    or public.has_org_role(organization_id, array['owner', 'admin', 'manager'])
  );
create policy scenarios_delete on public.scenarios
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy scenario_inputs_select on public.scenario_inputs
  for select using (public.is_org_member(organization_id));
create policy scenario_inputs_insert on public.scenario_inputs
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy scenario_inputs_update on public.scenario_inputs
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy scenario_inputs_delete on public.scenario_inputs
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

-- scenario_results: members read; no client INSERT/UPDATE/DELETE policy —
-- results are written only by the verified server-side execution path.
create policy scenario_results_select on public.scenario_results
  for select using (public.is_org_member(organization_id));
