alter table public.customers
  add column if not exists conversation_state jsonb not null default '{}'::jsonb;

update public.customers
set conversation_state = '{}'::jsonb
where conversation_state is null;

