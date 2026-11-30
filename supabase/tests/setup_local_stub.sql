-- ORION Supabase rebuild — Phase A (Foundation).
-- Plain-PostgreSQL validation stub. ONLY for running the migrations +
-- RLS tests against a local PostgreSQL that is NOT Supabase (e.g. a
-- plain `postgres` install used for CI syntax/execution checks).
--
-- A real Supabase project (local `supabase start` or hosted) already
-- provides the auth schema, auth.users and auth.uid(). DO NOT apply
-- this file to a Supabase database.
--
-- Usage (plain postgres only):
--   createdb orion_test
--   psql orion_test -f supabase/tests/setup_local_stub.sql
--   psql orion_test -f supabase/migrations/20261130000001_....sql  (in order)
--   psql orion_test -f supabase/seed.sql
--   psql orion_test -v ON_ERROR_STOP=1 -f supabase/tests/01_rls_tenant_isolation.sql

create schema if not exists auth;

-- Minimal auth.users stand-in with the columns the migrations and seed use.
create table if not exists auth.users (
  id                 uuid primary key,
  instance_id        uuid,
  aud                text,
  role               text,
  email              text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  raw_app_meta_data  jsonb,
  raw_user_meta_data jsonb,
  created_at         timestamptz,
  updated_at         timestamptz
);

-- Minimal auth.uid(): reads the JWT claims that PostgREST would set.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid;
$$;
