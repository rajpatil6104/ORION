-- ORION Supabase rebuild — Phase A (Foundation), FND-02.
-- Migration 0001: identity & tenancy + audit trail.
--
-- Source: PDF 02 §6 (organizations, profiles, organization_members,
-- audit_events), PDF 02 §8 (multi-tenant RLS), PDF 05 §9 group 1 & 9,
-- PDF 05 §10 (roles, helpers is_org_member / has_org_role).
--
-- Notes / implementation refinements (PDF 02 §6: "exact optional fields,
-- enums and constraints should be refined during implementation"):
--   * Role enum is the PDF 05 §10.1 five-role set
--     (owner, admin, manager, member, viewer). PDF 02 §8.2 lists six role
--     *concepts* (incl. executive / team lead / read-only auditor); the
--     mapping is recorded in docs/adr/ADR-01-supabase-stack.md.
--   * A user MAY belong to more than one organization (PDF 02 ADR-07):
--     organization_members is a many-to-many junction with a
--     UNIQUE (organization_id, user_id) constraint. The demo seed gives
--     each user one primary organization.
--   * audit_events.organization_id is nullable: platform-level events
--     with no tenant may be logged by trusted code; tenant events always
--     carry an organization_id. Audit rows are append-only (no UPDATE /
--     DELETE policy and a trigger that rejects UPDATE/DELETE).
--   * Organizations are created ONLY through the create_organization()
--     RPC (PDF 05 "controlled onboarding RPC"): there is deliberately no
--     direct INSERT policy on organizations, so a client cannot create
--     an organization it is not a member of.

-- NOTE: no extensions are required. gen_random_uuid() is built into
-- PostgreSQL 13+. (An earlier draft created the pgcrypto extension here;
-- it was removed so the migrations also run on minimal PostgreSQL
-- installs, e.g. plain-postgres validation. The seed hashes demo
-- passwords with a precomputed bcrypt hash instead of crypt().)

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.membership_role as enum
  ('owner', 'admin', 'manager', 'member', 'viewer');

create type public.membership_status as enum
  ('active', 'invited', 'suspended', 'removed');

-- ---------------------------------------------------------------------------
-- Shared trigger: maintain updated_at
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- organizations — tenant boundary (PDF 02 §6.1)
-- ---------------------------------------------------------------------------
create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) > 0),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  timezone    text not null default 'Asia/Kolkata',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger organizations_set_updated_at
  before update on public.organizations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- profiles — application profile linked to Supabase Auth (PDF 02 §6.2, §8.1)
-- Never stores passwords; id IS the auth.users UUID.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  email        text,
  avatar_url   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Keep profiles in sync with sign-ups (PDF 05 §9 group 1).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)),
    new.email
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- organization_members — membership + organization-scoped role (PDF 02 §6.3)
-- Roles are NEVER self-assigned (PDF 05 §10): only owner/admin may
-- insert/update memberships, and only via the policies below.
-- ---------------------------------------------------------------------------
create table public.organization_members (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  role            public.membership_role not null default 'member',
  status          public.membership_status not null default 'active',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint organization_members_unique_member unique (organization_id, user_id)
);
create index organization_members_organization_id_idx
  on public.organization_members (organization_id);
create index organization_members_user_id_idx
  on public.organization_members (user_id);
create trigger organization_members_set_updated_at
  before update on public.organization_members
  for each row execute function public.set_updated_at();

-- Never leave an organization without an active owner (PDF 05 §10.2).
create or replace function public.prevent_last_owner_removal()
returns trigger
language plpgsql
as $$
declare
  remaining_owners int;
begin
  if tg_op = 'DELETE' then
    if old.role = 'owner' and old.status = 'active' then
      select count(*) into remaining_owners
      from public.organization_members
      where organization_id = old.organization_id
        and role = 'owner' and status = 'active'
        and id <> old.id;
      if remaining_owners = 0 then
        raise exception 'cannot remove the last active owner of an organization';
      end if;
    end if;
    return old;
  end if;
  -- UPDATE: role demoted from owner, or status moved away from active.
  if old.role = 'owner' and old.status = 'active'
     and (new.role <> 'owner' or new.status <> 'active') then
    select count(*) into remaining_owners
    from public.organization_members
    where organization_id = old.organization_id
      and role = 'owner' and status = 'active'
      and id <> old.id;
    if remaining_owners = 0 then
      raise exception 'cannot remove the last active owner of an organization';
    end if;
  end if;
  return new;
end;
$$;

create trigger organization_members_protect_last_owner
  before update or delete on public.organization_members
  for each row execute function public.prevent_last_owner_removal();

-- ---------------------------------------------------------------------------
-- audit_events — append-only traceability (PDF 02 §6.27, PDF 05 §9 group 9)
-- Deployed in Phase A so every later module can log from day one.
-- ---------------------------------------------------------------------------
create table public.audit_events (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete restrict,
  actor_user_id   uuid references public.profiles (id) on delete set null,
  action          text not null check (char_length(btrim(action)) > 0),
  entity_type     text not null check (char_length(btrim(entity_type)) > 0),
  entity_id       uuid,
  before_data     jsonb,
  after_data      jsonb,
  occurred_at     timestamptz not null default now()
);
create index audit_events_organization_created_idx
  on public.audit_events (organization_id, occurred_at desc);
create index audit_events_entity_idx
  on public.audit_events (entity_type, entity_id);

-- Append-only: reject UPDATE/DELETE even for privileged roles.
create or replace function public.reject_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'audit_events is append-only';
end;
$$;

create trigger audit_events_no_update
  before update on public.audit_events
  for each row execute function public.reject_audit_mutation();
create trigger audit_events_no_delete
  before delete on public.audit_events
  for each row execute function public.reject_audit_mutation();

-- Trusted-code helper for writing audit rows (clients have no INSERT
-- policy on audit_events, so only this SECURITY DEFINER function — called
-- from triggers / Edge Functions — can write them).
create or replace function public.log_audit_event(
  p_organization_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid default null,
  p_before_data jsonb default null,
  p_after_data jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.audit_events
    (organization_id, actor_user_id, action, entity_type, entity_id, before_data, after_data)
  values
    (p_organization_id, auth.uid(), p_action, p_entity_type, p_entity_id, p_before_data, p_after_data)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS helpers (PDF 05 §10.2). SECURITY DEFINER so they can read
-- organization_members without recursing into its own RLS policies.
-- ---------------------------------------------------------------------------
create or replace function public.is_org_member(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id
      and user_id = auth.uid()
      and status = 'active'
  );
$$;

create or replace function public.has_org_role(
  p_organization_id uuid,
  p_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.organization_members
    where organization_id = p_organization_id
      and user_id = auth.uid()
      and status = 'active'
      and role::text = any (p_roles)
  );
$$;

-- ---------------------------------------------------------------------------
-- Controlled onboarding RPC (PDF 05 §10.2): create an organization and
-- make the caller its owner, atomically.
-- ---------------------------------------------------------------------------
create or replace function public.create_organization(
  p_name text,
  p_slug text,
  p_timezone text default 'Asia/Kolkata'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;
  if char_length(btrim(p_name)) = 0 then
    raise exception 'organization name is required';
  end if;
  insert into public.organizations (name, slug, timezone)
  values (btrim(p_name), lower(btrim(p_slug)), p_timezone)
  returning id into v_org_id;

  insert into public.organization_members (organization_id, user_id, role, status)
  values (v_org_id, auth.uid(), 'owner', 'active');
  return v_org_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.organization_members enable row level security;
alter table public.audit_events enable row level security;

-- organizations: members read; settings updated by owner/admin only;
-- deletion by owner only. No INSERT policy: use create_organization().
create policy organizations_select on public.organizations
  for select using (public.is_org_member(id));
create policy organizations_update on public.organizations
  for update using (public.has_org_role(id, array['owner', 'admin']));
create policy organizations_delete on public.organizations
  for delete using (public.has_org_role(id, array['owner']));

-- profiles: a user reads/updates their own profile; members of a shared
-- organization can read each other's profiles (needed for team display).
-- Profiles are created by the handle_new_user trigger; direct client
-- INSERT is allowed only for one's own id.
create policy profiles_select on public.profiles
  for select using (
    id = auth.uid()
    or exists (
      select 1
      from public.organization_members m1
      join public.organization_members m2
        on m1.organization_id = m2.organization_id
      where m1.user_id = auth.uid()
        and m2.user_id = public.profiles.id
        and m1.status = 'active'
        and m2.status = 'active'
    )
  );
create policy profiles_insert on public.profiles
  for insert with check (id = auth.uid());
create policy profiles_update on public.profiles
  for update using (id = auth.uid());

-- organization_members: members read the roster; only owner/admin manage
-- memberships (roles are never self-assigned). No DELETE policy beyond
-- owner/admin; the last-owner trigger is the final guard.
create policy organization_members_select on public.organization_members
  for select using (public.is_org_member(organization_id));
create policy organization_members_insert on public.organization_members
  for insert with check (public.has_org_role(organization_id, array['owner', 'admin']));
create policy organization_members_update on public.organization_members
  for update using (public.has_org_role(organization_id, array['owner', 'admin']));
create policy organization_members_delete on public.organization_members
  for delete using (public.has_org_role(organization_id, array['owner', 'admin']));

-- audit_events: read by owner/admin (security-auditor role in PDF 05 maps
-- to owner/admin here — see ADR-01). No INSERT/UPDATE/DELETE policies:
-- writes happen only through log_audit_event() / triggers.
create policy audit_events_select on public.audit_events
  for select using (
    organization_id is not null
    and public.has_org_role(organization_id, array['owner', 'admin'])
  );
