-- ORION Supabase rebuild — Phase A (Foundation), FND-02.
-- Migration 0008: MIRA & LEO copilots (PDF 02 §6.24–6.26, PDF 05 §9 group 8).
-- Tables are created in Phase A so the schema is complete; the copilot
-- implementation is Phase G work gated by PDF 05 DEC-03 / PDF 04 OD-01.
-- NO LLM provider, prompts or tool definitions are included here.
--
-- Implementation refinements:
--   * ai_conversations.assistant_type: mira, leo (PDF 02 §10.1).
--   * ai_messages.role: user, assistant, system, tool (PDF 05 §9 group 8).
--   * ai_messages are immutable: no UPDATE policy (PDF 05 §10.2).
--   * ai_retrieval_refs.relevance_score is numeric 0–1.
--   * Conversations are visible only to their owner (plus org owner/admin
--     for audit views, per PDF 05 §10.2).

create table public.ai_conversations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  assistant_type  text not null check (assistant_type in ('mira', 'leo')),
  title           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index ai_conversations_organization_user_idx
  on public.ai_conversations (organization_id, user_id);
create trigger ai_conversations_set_updated_at
  before update on public.ai_conversations
  for each row execute function public.set_updated_at();

create table public.ai_messages (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  role            text not null check (role in ('user', 'assistant', 'system', 'tool')),
  content         text not null,
  created_at      timestamptz not null default now()
);
create index ai_messages_conversation_created_idx
  on public.ai_messages (conversation_id, created_at);

create table public.ai_retrieval_refs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  message_id      uuid not null references public.ai_messages (id) on delete cascade,
  record_type     text not null,
  record_id       uuid not null,
  relevance_score numeric(5, 4) check (relevance_score is null or (relevance_score >= 0 and relevance_score <= 1)),
  created_at      timestamptz not null default now()
);
create index ai_retrieval_refs_organization_id_idx
  on public.ai_retrieval_refs (organization_id);
create index ai_retrieval_refs_message_id_idx
  on public.ai_retrieval_refs (message_id);

-- ---------------------------------------------------------------------------
-- Row Level Security (PDF 05 §10.2 matrix, copilots group)
-- ---------------------------------------------------------------------------
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_retrieval_refs enable row level security;

create policy ai_conversations_select on public.ai_conversations
  for select using (
    user_id = auth.uid()
    or public.has_org_role(organization_id, array['owner', 'admin'])
  );
create policy ai_conversations_insert on public.ai_conversations
  for insert with check (user_id = auth.uid());
create policy ai_conversations_update on public.ai_conversations
  for update using (user_id = auth.uid());
create policy ai_conversations_delete on public.ai_conversations
  for delete using (
    user_id = auth.uid()
    or public.has_org_role(organization_id, array['owner', 'admin'])
  );

-- Messages: the conversation owner inserts their own user messages;
-- assistant/tool rows are written server-side (service role bypasses RLS).
-- No UPDATE policy: messages are immutable after creation.
create policy ai_messages_select on public.ai_messages
  for select using (
    exists (
      select 1 from public.ai_conversations c
      where c.id = public.ai_messages.conversation_id
        and (c.user_id = auth.uid()
             or public.has_org_role(c.organization_id, array['owner', 'admin']))
    )
  );
create policy ai_messages_insert on public.ai_messages
  for insert with check (
    role = 'user'
    and exists (
      select 1 from public.ai_conversations c
      where c.id = public.ai_messages.conversation_id
        and c.user_id = auth.uid()
    )
  );
create policy ai_messages_delete on public.ai_messages
  for delete using (
    exists (
      select 1 from public.ai_conversations c
      where c.id = public.ai_messages.conversation_id
        and (c.user_id = auth.uid()
             or public.has_org_role(c.organization_id, array['owner', 'admin']))
    )
  );

create policy ai_retrieval_refs_select on public.ai_retrieval_refs
  for select using (
    exists (
      select 1
      from public.ai_messages m
      join public.ai_conversations c on c.id = m.conversation_id
      where m.id = public.ai_retrieval_refs.message_id
        and (c.user_id = auth.uid()
             or public.has_org_role(c.organization_id, array['owner', 'admin']))
    )
  );
-- Retrieval refs are written server-side only (Edge Function); no client
-- INSERT/UPDATE/DELETE policy.
