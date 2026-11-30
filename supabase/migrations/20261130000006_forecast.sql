-- ORION Supabase rebuild — Phase A (Foundation), FND-02.
-- Migration 0006: FORECAST risk engine (PDF 02 §6.19–6.20, PDF 05 §9 group 6).
-- Tables are created in Phase A so the schema is complete; FORECAST
-- scoring itself is Phase E work gated by PDF 05 DEC-05 / PDF 04 OD-06.
-- NO risk formula, weights or scoring logic is defined here.
--
-- Implementation refinements:
--   * risk_assessments.project_id is nullable (PDF 05 §9 group 6:
--     "optional projects.id").
--   * risk_assessments.model_version + input_snapshot are included
--     because PDF 02 §7 / §11.2 require every assessment to record the
--     data/model version and input snapshot used — even though PDF 02 §6
--     does not name those columns.
--   * risk_score / confidence are numeric 0–100 (not calibrated
--     probabilities — PDF 02 §11.2 forbids claiming calibration without
--     validation).

create type public.risk_status as enum
  ('open', 'acknowledged', 'mitigated', 'closed');

create table public.risk_assessments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  project_id      uuid references public.projects (id) on delete cascade,
  assessed_at     timestamptz not null default now(),
  risk_score      numeric(5, 2) check (risk_score is null or (risk_score >= 0 and risk_score <= 100)),
  confidence      numeric(5, 2) check (confidence is null or (confidence >= 0 and confidence <= 100)),
  status          public.risk_status not null default 'open',
  explanation     text,
  model_version   text,
  input_snapshot  jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index risk_assessments_organization_project_created_idx
  on public.risk_assessments (organization_id, project_id, created_at desc);
create trigger risk_assessments_set_updated_at
  before update on public.risk_assessments
  for each row execute function public.set_updated_at();

create table public.risk_factors (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  assessment_id   uuid not null references public.risk_assessments (id) on delete cascade,
  factor_code     text not null,
  value           numeric,
  contribution    numeric,
  explanation     text,
  created_at      timestamptz not null default now()
);
create index risk_factors_organization_id_idx on public.risk_factors (organization_id);
create index risk_factors_assessment_id_idx on public.risk_factors (assessment_id);

-- ---------------------------------------------------------------------------
-- Row Level Security (PDF 05 §10.2 matrix, FORECAST group)
-- ---------------------------------------------------------------------------
alter table public.risk_assessments enable row level security;
alter table public.risk_factors enable row level security;

create policy risk_assessments_select on public.risk_assessments
  for select using (public.is_org_member(organization_id));
create policy risk_assessments_insert on public.risk_assessments
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy risk_assessments_update on public.risk_assessments
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy risk_assessments_delete on public.risk_assessments
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

create policy risk_factors_select on public.risk_factors
  for select using (public.is_org_member(organization_id));
create policy risk_factors_insert on public.risk_factors
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy risk_factors_update on public.risk_factors
  for update using (public.has_org_role(organization_id, array['owner', 'admin', 'manager']));
create policy risk_factors_delete on public.risk_factors
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));
