alter table public.revive_silent_events add column if not exists booking_details jsonb not null default '{}'::jsonb;
alter table public.revive_silent_schedule add column if not exists booking_details jsonb not null default '{}'::jsonb;
