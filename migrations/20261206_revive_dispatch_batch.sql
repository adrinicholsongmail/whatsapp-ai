-- Match batched staff notices without retaining verbatim dispatch notes.
create or replace function public.revive_apply_dispatch_batch()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  entries jsonb;
  item jsonb;
  booked public.revive_silent_schedule;
  identity_ref text;
  target_key text;
  d date;
  t time;
  matches int;
  who text;
  details jsonb;
  mins int;
begin
  if new.direction<>'staff' then return new; end if;
  if new.kind='confirmation_candidate' then
    select coalesce(jsonb_agg(x.item),'[]'::jsonb) into entries
      from public.revive_silent_events e cross join lateral jsonb_array_elements(
        case when jsonb_typeof(e.booking_details->'dispatch_entries')='array' then e.booking_details->'dispatch_entries' else '[]'::jsonb end) x(item)
      where e.direction='staff' and e.occurred_at>=new.occurred_at-interval '2 hours'
      and x.item->>'date'=new.visit_date::text and x.item->>'time'=left(new.visit_time::text,5)
      and (x.item->>'client_ref'=new.client_ref or x.item->>'pin_ref'=new.booking_details->>'pin_ref');
  else
    entries:=new.booking_details->'dispatch_entries';
  end if;
  if jsonb_typeof(entries) is distinct from 'array' then return new; end if;
  for item in select value from jsonb_array_elements(entries) order by value->>'date',value->>'time',value->>'client_ref' loop
    if item->>'role' not in ('therapist','driver') or item->>'therapist' not in ('Daisy','James','Jenalyn','Sandra') then continue; end if;
    d:=(item->>'date')::date; t:=(item->>'time')::time; who:=item->>'therapist';
    select min(s.event_key) into target_key
      from public.revive_silent_schedule s join public.revive_silent_events e on e.event_key=s.event_key
      where s.status='confirmed' and s.visit_date=d and s.visit_time=t
        and ((item->>'role'='therapist' and e.client_ref=item->>'client_ref')
          or (item->>'role'='driver' and s.booking_details->>'pin_ref'=item->>'pin_ref'))
      having count(*)=1;
    if target_key is null then continue; end if;
    select e.client_ref into identity_ref from public.revive_silent_events e where e.event_key=target_key;
    perform pg_advisory_xact_lock(hashtextextended('revive:'||identity_ref||':'||d::text||':'||t::text,0));
    select s.* into booked from public.revive_silent_schedule s where s.event_key=target_key and s.status='confirmed' and s.visit_date=d and s.visit_time=t for update;
    if not found then continue; end if;
    details:=coalesce(booked.booking_details,'{}'::jsonb);
    if item->>'role'='driver' then
      if booked.therapist=who and details->>'driver_crosscheck' is distinct from 'true' then
        update public.revive_silent_schedule set booking_details=details||'{"driver_crosscheck":true}'::jsonb,updated_at=now() where event_key=target_key;
      end if;
      continue;
    end if;
    -- Multiple therapist notices for the same booking are contrary evidence, not a reassignment.
    select count(distinct x.item->>'therapist') into matches
      from public.revive_silent_events e cross join lateral jsonb_array_elements(
        case when jsonb_typeof(e.booking_details->'dispatch_entries')='array' then e.booking_details->'dispatch_entries' else '[]'::jsonb end) x(item)
      where e.direction='staff' and e.occurred_at>=new.occurred_at-interval '2 hours'
        and x.item->>'role'='therapist' and x.item->>'date'=d::text and x.item->>'time'=left(t::text,5)
        and x.item->>'client_ref'=identity_ref;
    if details->>'assignment_source'='manual' then continue; end if;
    if matches>1 or (booked.therapist<>'Unassigned' and booked.therapist<>who) then
      update public.revive_silent_schedule set booking_details=(details-'driver_crosscheck')||jsonb_build_object('assignment_note','Therapist dispatch and booking information disagree.'),updated_at=now() where event_key=target_key;
      continue;
    end if;
    if booked.therapist<>'Unassigned' or details ? 'assignment_note' then continue; end if;
    perform pg_advisory_xact_lock(hashtextextended('revive-therapist:'||who||':'||d::text,0));
    mins:=case when details->>'duration' ~ '^[0-9]{1,3}$' then (details->>'duration')::int else 0 end;
    if exists(select 1 from public.revive_silent_schedule s
      where s.status='confirmed' and s.therapist=who and s.visit_date=d and s.event_key<>target_key
      and (s.visit_time=t or (extract(epoch from s.visit_time)/60<extract(epoch from t)/60+mins
        and extract(epoch from t)/60<extract(epoch from s.visit_time)/60+
          (case when s.booking_details->>'duration' ~ '^[0-9]{1,3}$' then (s.booking_details->>'duration')::int else 0 end)))) then
      update public.revive_silent_schedule set booking_details=details||jsonb_build_object('assignment_note','The dispatched therapist has an overlapping booking.'),updated_at=now() where event_key=target_key;
      continue;
    end if;
    update public.revive_silent_schedule set therapist=who,booking_details=details||jsonb_build_object('assignment_source','therapist_dispatch'),updated_at=now() where event_key=target_key;
  end loop;
  return new;
end $$;
revoke all on function public.revive_apply_dispatch_batch() from public,anon,authenticated;
grant execute on function public.revive_apply_dispatch_batch() to service_role;
create trigger revive_zzz_match_dispatch_batch after insert on public.revive_silent_events
for each row when (new.direction='staff' and (new.kind='confirmation_candidate' or (new.booking_details ? 'dispatch_entries')))
execute function public.revive_apply_dispatch_batch();
