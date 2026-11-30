-- ORION Supabase rebuild — Phase A (Foundation), FND-02.
-- Migration 0005: CONTINUUM memory (PDF 02 §6.17–6.18, PDF 05 §9 group 5).
-- Tables are created in Phase A so the schema is complete; the CONTINUUM
-- module (FTS search, linking UI) is Phase C work.
--
-- Implementation refinements:
--   * knowledge_records.processing_status: pending_index, indexed,
--     embedding_failed (PDF 05 §9 group 5). pgvector column is NOT added
--     (gated by PDF 05 DEC-02 / PDF 02 ADR-05 — FTS first).
--   * search_vector is a generated tsvector over title + content, with a
--     GIN index (PDF 05 §9 group 5: "PostgreSQL tsvector GIN index").
--   * visibility: organization (default), team, private. Private records
--     are visible only to their author (enforced in the SELECT policy).
--   * knowledge_links.from_record_id / to_record_id both reference
--     knowledge_records (PDF 05 §9 group 5). PDF 02 §6.18 leaves the
--     targets polymorphic; links to decisions/incidents are represented
--     by first creating the corresponding knowledge_record (Phase C).

create table public.knowledge_records (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete restrict,
  project_id        uuid references public.projects (id) on delete set null,
  title             text not null check (char_length(btrim(title)) > 0),
  content           text,
  source_type       text,
  source_id         uuid,
  visibility        text not null default 'organization'
    check (visibility in ('organization', 'team', 'private')),
  record_type       text,
  processing_status text not null default 'pending_index'
    check (processing_status in ('pending_index', 'indexed', 'embedding_failed')),
  author_id         uuid references public.profiles (id) on delete set null,
  search_vector     tsvector generated always as (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, ''))
  ) stored,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz
);
create index knowledge_records_organization_id_idx
  on public.knowledge_records (organization_id);
create index knowledge_records_search_vector_idx
  on public.knowledge_records using gin (search_vector);
create index knowledge_records_organization_created_idx
  on public.knowledge_records (organization_id, created_at desc);
create trigger knowledge_records_set_updated_at
  before update on public.knowledge_records
  for each row execute function public.set_updated_at();

create table public.knowledge_links (
  id             uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  from_record_id uuid not null references public.knowledge_records (id) on delete cascade,
  to_record_id   uuid not null references public.knowledge_records (id) on delete cascade,
  relationship_type text,
  created_at     timestamptz not null default now(),
  constraint knowledge_links_no_self check (from_record_id <> to_record_id),
  constraint knowledge_links_unique_pair unique (from_record_id, to_record_id, relationship_type)
);
create index knowledge_links_organization_id_idx
  on public.knowledge_links (organization_id);
create index knowledge_links_from_record_idx
  on public.knowledge_links (from_record_id);
create index knowledge_links_to_record_idx
  on public.knowledge_links (to_record_id);

-- ---------------------------------------------------------------------------
-- Row Level Security (PDF 05 §10.2 matrix, CONTINUUM group)
-- ---------------------------------------------------------------------------
alter table public.knowledge_records enable row level security;
alter table public.knowledge_links enable row level security;

create policy knowledge_records_select on public.knowledge_records
  for select using (
    public.is_org_member(organization_id)
    and (visibility <> 'private' or author_id = auth.uid())
  );
create policy knowledge_records_insert on public.knowledge_records
  for insert with check (
    public.has_org_role(organization_id, array['owner', 'admin', 'manager', 'member'])
  );
create policy knowledge_records_update on public.knowledge_records
  for update using (
    author_id = auth.uid()
    or public.has_org_role(organization_id, array['owner', 'admin', 'manager'])
  );
create policy knowledge_records_delete on public.knowledge_records
  for delete using (
    author_id = auth.uid()
    or public.has_org_role(organization_id, array['owner', 'admin'])
  );

create policy knowledge_links_select on public.knowledge_links
  for select using (public.is_org_member(organization_id));
create policy knowledge_links_insert on public.knowledge_links
  for insert with check (
    public.has_org_role(organization_id, array['owner', 'admin', 'manager', 'member'])
  );
create policy knowledge_links_update on public.knowledge_links
  for update using (
    public.has_org_role(organization_id, array['owner', 'admin', 'manager'])
  );
create policy knowledge_links_delete on public.knowledge_links
  for delete using (
    public.has_org_role(organization_id, array['owner', 'admin'])
  );
