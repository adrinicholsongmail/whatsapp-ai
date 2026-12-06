-- Only the signed WAIA observer writes event rows. Scheduling is atomic with that insert.
create or replace function public.revive_place_staff_confirmation(candidate public.revive_silent_events)
returns void language plpgsql security invoker set search_path = pg_catalog, public as $$
begin
  if candidate.direction <> 'staff' or candidate.kind <> 'confirmation_candidate'
     or candidate.visit_date is null or candidate.visit_time is null then return; end if;
  -- Serialize confirmations for the same customer and slot, including concurrent resends.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'revive:' || candidate.client_ref || ':' || candidate.visit_date::text || ':' || candidate.visit_time::text, 0));
  if exists (
    select 1 from public.revive_silent_schedule s
    join public.revive_silent_events e on e.event_key=s.event_key
    where e.client_ref=candidate.client_ref and
      (s.event_key=candidate.event_key or (s.visit_date=candidate.visit_date and s.visit_time=candidate.visit_time))
  ) then return; end if;
  insert into public.revive_silent_schedule(event_key, visit_date, visit_time, therapist, status, quoted_sar, payment_state, booking_details)
  values (candidate.event_key,candidate.visit_date,candidate.visit_time,
    case candidate.booking_details->>'therapist'
      when 'James' then 'James' when 'Daisy' then 'Daisy' when 'Jenalyn' then 'Jenalyn'
      when 'Sandra' then 'Sandra' else 'Unassigned' end,
    'confirmed',candidate.quoted_sar,'pending',coalesce(candidate.booking_details,'{}'::jsonb))
  on conflict (event_key) do nothing;
end $$;
revoke all on function public.revive_place_staff_confirmation(public.revive_silent_events) from public, anon, authenticated;
grant execute on function public.revive_place_staff_confirmation(public.revive_silent_events) to service_role;

create or replace function public.revive_schedule_staff_confirmation()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public as $$
begin
  perform public.revive_place_staff_confirmation(new);
  return new;
end $$;
revoke all on function public.revive_schedule_staff_confirmation() from public, anon, authenticated;
grant execute on function public.revive_schedule_staff_confirmation() to service_role;
drop trigger if exists revive_schedule_staff_confirmation on public.revive_silent_events;
create trigger revive_schedule_staff_confirmation after insert on public.revive_silent_events
for each row when (new.direction='staff' and new.kind='confirmation_candidate')
execute function public.revive_schedule_staff_confirmation();

-- Seed only dated confirmations already collected in the authorized pilot for current or future slots.
-- A later ambiguous cancellation/change/confirmation blocks backfill, rather than reviving stale work.
do $$
declare candidate public.revive_silent_events;
begin
  for candidate in
    select e.* from public.revive_silent_events e
    where e.direction='staff' and e.kind='confirmation_candidate'
      and e.visit_date >= (now() at time zone 'Asia/Riyadh')::date
      and not exists (
        select 1 from public.revive_silent_events newer
        where newer.client_ref=e.client_ref and newer.direction='staff' and newer.kind='schedule_review'
          and newer.occurred_at>e.occurred_at
      )
    order by e.occurred_at asc
  loop
    perform public.revive_place_staff_confirmation(candidate);
  end loop;
end $$;
