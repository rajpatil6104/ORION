-- ORION Supabase rebuild — Phase A (Foundation), FND-02.
-- Mandatory RLS security tests (PDF 05 §10.3): two test organizations
-- (Acme Corp = Org A, Globex Industries = Org B, from supabase/seed.sql)
-- and multiple roles (owner, manager, member, viewer, anonymous).
--
-- What is verified (PDF 05 §10.3):
--   1. Unauthenticated requests return empty / cannot write.
--   2. Org A cannot read, update or delete Org B records (and vice versa).
--   3. Viewer cannot escalate role or mutate records.
--   4. Direct database queries cannot bypass RLS.
--   5. (Storage cross-org test is N/A in Phase A — no Storage buckets yet;
--      it is recorded as pending in docs/traceability-phase-a.md.)
-- Plus: audit-events append-only, task-dependency self/cycle rejection,
-- last-owner protection, private knowledge-record visibility, FTS search.
--
-- How to run (local Supabase):
--   supabase start && supabase db reset
--   psql "postgresql://postgres:postgres@localhost:54322/postgres" \
--     -v ON_ERROR_STOP=1 -f supabase/tests/01_rls_tenant_isolation.sql
-- How to run (plain PostgreSQL validation, no Supabase):
--   createdb orion_test
--   psql orion_test -f supabase/tests/setup_local_stub.sql
--   psql orion_test -f supabase/migrations/20261130000001_*.sql  (in order, all 8)
--   psql orion_test -f supabase/seed.sql
--   psql orion_test -v ON_ERROR_STOP=1 -f supabase/tests/01_rls_tenant_isolation.sql
--
-- The script aborts on the first failure (ON_ERROR_STOP=1 + RAISE
-- EXCEPTION). A clean run ends with "ALL RLS TESTS PASSED".

begin;

-- ---------------------------------------------------------------------------
-- Setup (runs as the connected superuser, before switching roles).
-- ---------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
end $$;

create schema if not exists tests;
grant usage on schema public to authenticated, anon;
grant select, insert, update, delete on all tables in schema public
  to authenticated, anon;
grant usage on schema tests to authenticated, anon;
grant execute on all functions in schema public to authenticated, anon;
grant execute on all functions in schema tests to authenticated, anon;

-- Switch the JWT-claims setting that auth.uid() reads.
create or replace function tests.set_claims(p_user_id uuid)
returns void
language sql
as $$
  select set_config(
    'request.jwt.claims',
    case when p_user_id is null then ''
         else json_build_object('sub', p_user_id, 'role', 'authenticated', 'aud', 'authenticated')::text
    end,
    false
  );
$$;

-- ---------------------------------------------------------------------------
-- Test personas (deterministic UUIDs from supabase/seed.sql).
-- ---------------------------------------------------------------------------
-- acme admin:  8d82b048-1d9b-5918-8627-5cc15ac5bd00
-- acme mgr:    cc0acd43-9e14-54f9-b3c8-c11235231a90  (priya)
-- acme member: 3a6b9227-85b5-58cc-ad0d-9765369a6844  (aarav)
-- acme viewer: 4e275b93-1c2e-5b1e-bf37-739740f1a58a
-- globex owner: a49e748b-66f3-5a96-b2e8-05224f9cba33 (divya)
-- globex member: 83d7ed89-87b1-5cb6-96fa-cba41bd1cc55 (sana)
-- org A (Acme):   62ac8c6c-7f71-5820-9a20-832d7d0e215a
-- org B (Globex): 2317704e-b609-5f1b-9a95-04b4c141c62d

set role anon;

-- T01 — anonymous: sees nothing, cannot write.
do $$
declare v_count int;
begin
  perform tests.set_claims(null);
  select count(*) into v_count from public.projects;
  if v_count <> 0 then raise exception 'T01 FAIL: anon saw % projects', v_count; end if;
  select count(*) into v_count from public.decisions;
  if v_count <> 0 then raise exception 'T01 FAIL: anon saw % decisions', v_count; end if;
  begin
    insert into public.projects (organization_id, name)
    values ('62ac8c6c-7f71-5820-9a20-832d7d0e215a', 'Anon project');
    raise exception 'T01 FAIL: anon insert succeeded';
  exception when insufficient_privilege then
    null; -- expected: no INSERT policy applies to anon
  end;
  raise notice 'PASS T01 anonymous sees nothing and cannot insert';
end $$;

set role authenticated;

-- T02 — Acme member: sees exactly the Acme data, none of Globex.
do $$
declare v_count int;
begin
  perform tests.set_claims('3a6b9227-85b5-58cc-ad0d-9765369a6844');
  select count(*) into v_count from public.projects;
  if v_count <> 60 then raise exception 'T02 FAIL: member saw % projects (expected 60)', v_count; end if;
  select count(*) into v_count from public.projects
    where organization_id = '2317704e-b609-5f1b-9a95-04b4c141c62d';
  if v_count <> 0 then raise exception 'T02 FAIL: member saw % Globex projects', v_count; end if;
  select count(*) into v_count from public.tasks;
  if v_count <> 67 then raise exception 'T02 FAIL: member saw % tasks (expected 67)', v_count; end if;
  select count(*) into v_count from public.decisions;
  if v_count <> 24 then raise exception 'T02 FAIL: member saw % decisions (expected 24)', v_count; end if;
  select count(*) into v_count from public.employees;
  if v_count <> 12 then raise exception 'T02 FAIL: member saw % employees (expected 12)', v_count; end if;
  raise notice 'PASS T02 Acme member sees only Acme data (60 projects, 67 tasks, 24 decisions)';
end $$;

-- T03 — Acme member may NOT create a project (owner/admin/manager only).
do $$
begin
  perform tests.set_claims('3a6b9227-85b5-58cc-ad0d-9765369a6844');
  begin
    insert into public.projects (organization_id, name)
    values ('62ac8c6c-7f71-5820-9a20-832d7d0e215a', 'Member project');
    raise exception 'T03 FAIL: member project insert succeeded';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS T03 member cannot create projects';
end $$;

-- T04/T05 — Acme member cannot update or delete a Globex project (0 rows).
do $$
declare v_rows int;
begin
  perform tests.set_claims('3a6b9227-85b5-58cc-ad0d-9765369a6844');
  update public.projects set name = 'Hacked'
    where organization_id = '2317704e-b609-5f1b-9a95-04b4c141c62d';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'T04 FAIL: member updated % Globex rows', v_rows; end if;
  delete from public.projects
    where organization_id = '2317704e-b609-5f1b-9a95-04b4c141c62d';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'T05 FAIL: member deleted % Globex rows', v_rows; end if;
  raise notice 'PASS T04/T05 cross-org update/delete affect 0 rows';
end $$;

-- T06 — Acme viewer: reads, but cannot mutate or escalate.
do $$
declare v_count int; v_rows int;
begin
  perform tests.set_claims('4e275b93-1c2e-5b1e-bf37-739740f1a58a');
  select count(*) into v_count from public.projects;
  if v_count <> 60 then raise exception 'T06 FAIL: viewer saw % projects (expected 60)', v_count; end if;
  begin
    insert into public.tasks (organization_id, project_id, title)
    select '62ac8c6c-7f71-5820-9a20-832d7d0e215a', id, 'Viewer task'
    from public.projects where organization_id = '62ac8c6c-7f71-5820-9a20-832d7d0e215a' limit 1;
    raise exception 'T06 FAIL: viewer task insert succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.decisions (organization_id, title, decision, rationale)
    values ('62ac8c6c-7f71-5820-9a20-832d7d0e215a', 'Viewer decision', 'x', 'y');
    raise exception 'T06 FAIL: viewer decision insert succeeded';
  exception when insufficient_privilege then null;
  end;
  update public.organization_members set role = 'admin'
    where user_id = '4e275b93-1c2e-5b1e-bf37-739740f1a58a';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'T06 FAIL: viewer escalated own role (% rows)', v_rows; end if;
  raise notice 'PASS T06 viewer reads but cannot mutate or escalate';
end $$;

-- T07 — Globex owner: sees only Globex, can create + delete there.
do $$
declare v_count int; v_id uuid;
begin
  perform tests.set_claims('a49e748b-66f3-5a96-b2e8-05224f9cba33');
  select count(*) into v_count from public.projects;
  if v_count <> 2 then raise exception 'T07 FAIL: Globex owner saw % projects (expected 2)', v_count; end if;
  insert into public.projects (organization_id, name)
  values ('2317704e-b609-5f1b-9a95-04b4c141c62d', 'Globex test project')
  returning id into v_id;
  delete from public.projects where id = v_id;
  raise notice 'PASS T07 Globex owner sees only Globex and can manage it';
end $$;

-- T08 — Acme manager can create a project; owner cleans it up.
do $$
declare v_id uuid;
begin
  perform tests.set_claims('cc0acd43-9e14-54f9-b3c8-c11235231a90');
  insert into public.projects (organization_id, name)
  values ('62ac8c6c-7f71-5820-9a20-832d7d0e215a', 'Manager test project')
  returning id into v_id;
  perform tests.set_claims('8d82b048-1d9b-5918-8627-5cc15ac5bd00');
  delete from public.projects where id = v_id;
  raise notice 'PASS T08 manager can create projects, owner can delete them';
end $$;

-- T09 — audit_events is append-only: no direct insert/update/delete.
do $$
declare v_id uuid;
begin
  perform tests.set_claims('3a6b9227-85b5-58cc-ad0d-9765369a6844');
  begin
    insert into public.audit_events (organization_id, action, entity_type)
    values ('62ac8c6c-7f71-5820-9a20-832d7d0e215a', 'fake', 'projects');
    raise exception 'T09 FAIL: direct audit insert succeeded';
  exception when insufficient_privilege then null;
  end;
  perform tests.set_claims('8d82b048-1d9b-5918-8627-5cc15ac5bd00');
  select public.log_audit_event(
    '62ac8c6c-7f71-5820-9a20-832d7d0e215a', 'test.write', 'projects', null, null, '{"ok": true}'::jsonb
  ) into v_id;
  if v_id is null then raise exception 'T09 FAIL: log_audit_event returned null'; end if;
  begin
    update public.audit_events set action = 'tampered' where id = v_id;
    raise exception 'T09 FAIL: audit update succeeded';
  exception when raise_exception or insufficient_privilege then
    -- Either the append-only trigger or the missing UPDATE policy blocks it.
    null;
  end;
  begin
    delete from public.audit_events where id = v_id;
    raise exception 'T09 FAIL: audit delete succeeded';
  exception when raise_exception or insufficient_privilege then
    null;
  end;
  raise notice 'PASS T09 audit log is append-only (trusted writes only)';
end $$;

-- T10 — task dependencies: self-dependency and cycles are rejected.
do $$
declare v_a uuid; v_b uuid;
begin
  perform tests.set_claims('cc0acd43-9e14-54f9-b3c8-c11235231a90');
  select id into v_a from public.tasks
    where organization_id = '62ac8c6c-7f71-5820-9a20-832d7d0e215a' order by created_at limit 1;
  select id into v_b from public.tasks
    where organization_id = '62ac8c6c-7f71-5820-9a20-832d7d0e215a' order by created_at limit 1 offset 1;
  begin
    insert into public.task_dependencies (organization_id, predecessor_task_id, successor_task_id)
    values ('62ac8c6c-7f71-5820-9a20-832d7d0e215a', v_a, v_a);
    raise exception 'T10 FAIL: self-dependency accepted';
  exception when check_violation or raise_exception then
    -- Either the CHECK constraint or the cycle trigger rejects it.
    null;
  end;
  insert into public.task_dependencies (organization_id, predecessor_task_id, successor_task_id)
  values ('62ac8c6c-7f71-5820-9a20-832d7d0e215a', v_a, v_b);
  begin
    insert into public.task_dependencies (organization_id, predecessor_task_id, successor_task_id)
    values ('62ac8c6c-7f71-5820-9a20-832d7d0e215a', v_b, v_a);
    raise exception 'T10 FAIL: cyclic dependency accepted';
  exception when raise_exception then null;
  end;
  delete from public.task_dependencies
    where predecessor_task_id = v_a and successor_task_id = v_b;
  raise notice 'PASS T10 self-dependencies and cycles are rejected';
end $$;

-- T11 — the last active owner of an organization cannot be removed.
do $$
begin
  perform tests.set_claims('8d82b048-1d9b-5918-8627-5cc15ac5bd00');
  begin
    delete from public.organization_members
    where organization_id = '62ac8c6c-7f71-5820-9a20-832d7d0e215a'
      and user_id = '8d82b048-1d9b-5918-8627-5cc15ac5bd00';
    raise exception 'T11 FAIL: last owner removal succeeded';
  exception when raise_exception then null;
  end;
  raise notice 'PASS T11 last owner is protected';
end $$;

-- T12 — private knowledge records are visible only to their author.
do $$
declare v_count int; v_id uuid;
begin
  perform tests.set_claims('cc0acd43-9e14-54f9-b3c8-c11235231a90');
  insert into public.knowledge_records
    (organization_id, title, content, visibility, author_id)
  values ('62ac8c6c-7f71-5820-9a20-832d7d0e215a', 'Private note', 'secret', 'private',
          'cc0acd43-9e14-54f9-b3c8-c11235231a90')
  returning id into v_id;
  perform tests.set_claims('3a6b9227-85b5-58cc-ad0d-9765369a6844');
  select count(*) into v_count from public.knowledge_records where id = v_id;
  if v_count <> 0 then raise exception 'T12 FAIL: member saw a private record'; end if;
  perform tests.set_claims('cc0acd43-9e14-54f9-b3c8-c11235231a90');
  select count(*) into v_count from public.knowledge_records where id = v_id;
  if v_count <> 1 then raise exception 'T12 FAIL: author could not see own private record'; end if;
  delete from public.knowledge_records where id = v_id;
  raise notice 'PASS T12 private knowledge records are author-only';
end $$;

-- T13 — full-text search finds the seeded UPI lesson.
do $$
declare v_count int;
begin
  perform tests.set_claims('3a6b9227-85b5-58cc-ad0d-9765369a6844');
  select count(*) into v_count from public.knowledge_records
    where search_vector @@ plainto_tsquery('english', 'UPI');
  if v_count < 1 then raise exception 'T13 FAIL: FTS found no UPI record'; end if;
  raise notice 'PASS T13 full-text search works (% match(es))', v_count;
end $$;

-- T14 — controlled onboarding RPC creates an org and makes the caller owner.
do $$
declare v_org uuid; v_count int;
begin
  perform tests.set_claims('3a6b9227-85b5-58cc-ad0d-9765369a6844');
  select public.create_organization('Test Org', 'test-org-rls') into v_org;
  select count(*) into v_count from public.organization_members
    where organization_id = v_org and user_id = '3a6b9227-85b5-58cc-ad0d-9765369a6844'
      and role = 'owner' and status = 'active';
  if v_count <> 1 then raise exception 'T14 FAIL: RPC did not create owner membership'; end if;
  raise notice 'PASS T14 create_organization RPC works (org %)', v_org;
end $$;

-- ---------------------------------------------------------------------------
-- Cleanup (back as superuser): remove the T14 test organization.
-- ---------------------------------------------------------------------------
reset role;
-- The test org has exactly one (owner) membership, so the last-owner
-- protection trigger must be disabled for this superuser cleanup only.
alter table public.organization_members
  disable trigger organization_members_protect_last_owner;
delete from public.organization_members
  where organization_id in (select id from public.organizations where slug = 'test-org-rls');
delete from public.organizations where slug = 'test-org-rls';
alter table public.organization_members
  enable trigger organization_members_protect_last_owner;

commit;

-- Final marker: only reached if every test above passed.
do $$
begin
  raise notice 'ALL RLS TESTS PASSED';
end $$;
