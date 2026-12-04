create table if not exists public.whatsapp_webhook_events (
  event_id text primary key,
  event_type text not null,
  status text not null default 'processing'
    check (status in ('processing', 'processed', 'failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  last_error text
);

alter table public.whatsapp_webhook_events enable row level security;

create or replace function public.claim_whatsapp_webhook_event(
  p_event_id text,
  p_event_type text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claimed text;
begin
  insert into public.whatsapp_webhook_events (event_id, event_type, status, received_at)
  values (p_event_id, p_event_type, 'processing', now())
  on conflict (event_id) do update
    set event_type = excluded.event_type,
        status = 'processing',
        received_at = now(),
        processed_at = null,
        last_error = null
    where public.whatsapp_webhook_events.status = 'failed'
       or (public.whatsapp_webhook_events.status = 'processing'
           and public.whatsapp_webhook_events.received_at < now() - interval '5 minutes')
  returning event_id into v_claimed;

  return v_claimed is not null;
end;
$$;

create or replace function public.finish_whatsapp_webhook_event(
  p_event_id text,
  p_status text,
  p_error text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status not in ('processed', 'failed') then
    raise exception 'Invalid webhook event status';
  end if;

  update public.whatsapp_webhook_events
  set status = p_status,
      processed_at = case when p_status = 'processed' then now() else null end,
      last_error = case when p_status = 'failed' then left(p_error, 120) else null end
  where event_id = p_event_id and status = 'processing';

  if not found then
    raise exception 'Webhook event was not claimed';
  end if;
end;
$$;

revoke all on public.whatsapp_webhook_events from public, anon, authenticated;
revoke all on function public.claim_whatsapp_webhook_event(text, text) from public, anon, authenticated;
revoke all on function public.finish_whatsapp_webhook_event(text, text, text) from public, anon, authenticated;
grant select, insert, update on public.whatsapp_webhook_events to service_role;
grant execute on function public.claim_whatsapp_webhook_event(text, text) to service_role;
grant execute on function public.finish_whatsapp_webhook_event(text, text, text) to service_role;
