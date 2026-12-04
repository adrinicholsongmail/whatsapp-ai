create table if not exists public.revive_silent_events (
  event_key text primary key,
  client_ref text not null,
  occurred_at timestamptz not null,
  direction text not null check (direction in ('staff','customer')),
  kind text not null,
  media_type text not null,
  quoted_sar numeric(7,2),
  faq_intent text, faq_language text, faq_variant text, staff_example text,
  visit_date date,
  visit_time time
);
alter table public.revive_silent_events enable row level security;
revoke all on public.revive_silent_events from public, anon, authenticated;
grant select,insert,delete on public.revive_silent_events to service_role;
create index if not exists revive_silent_recent on public.revive_silent_events(occurred_at desc);
create table if not exists public.revive_silent_schedule (
  event_key text primary key references public.revive_silent_events(event_key) on delete restrict,
  visit_date date not null,
  visit_time time not null,
  therapist text not null check (length(therapist) between 1 and 60),
  status text not null check(status in ('confirmed','cancelled')),
  quoted_sar numeric(7,2) check(quoted_sar >= 0),
  payment_state text not null check(payment_state in ('pending','deposit_verified','paid_verified')),
  updated_at timestamptz not null default now()
);
alter table public.revive_silent_schedule enable row level security;
revoke all on public.revive_silent_schedule from public, anon, authenticated;
grant select,insert,update on public.revive_silent_schedule to service_role;
create index if not exists revive_silent_schedule_date on public.revive_silent_schedule (visit_date,visit_time);

create table if not exists public.revive_silent_faq_review (
  example_key text primary key references public.revive_silent_events(event_key) on delete restrict,
  decision text not null check (decision in ('approved','rejected')),
  reply text not null check (length(reply) <= 600),
  updated_at timestamptz not null default now()
);
alter table public.revive_silent_faq_review enable row level security;
revoke all on public.revive_silent_faq_review from public,anon,authenticated;
grant select,insert,update on public.revive_silent_faq_review to service_role;
