-- A reschedule revises the existing booking; it never inserts a second appointment.
create or replace function public.revive_prepare_reschedule()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  request public.revive_silent_events;
  blocked boolean;
begin
  if new.direction<>'staff' or not (
    new.kind='confirmation_candidate' or coalesce(new.booking_details->>'reschedule_ack','false')='true'
  ) then return new; end if;

  if new.kind='confirmation_candidate' then
    select e.* into request from public.revive_silent_events e
     where e.client_ref=new.client_ref and e.direction='customer' and e.kind='reschedule_requested'
      and e.occurred_at<new.occurred_at and e.occurred_at>new.occurred_at-interval '30 minutes'
     order by e.occurred_at desc,e.event_key limit 1;
    if not found or request.booking_details #>> '{reschedule_clue,date}'<>new.visit_date::text
      or request.booking_details #>> '{reschedule_clue,time}'<>left(new.visit_time::text,5) then return new; end if;
    -- Don't take a request across a previous confirmation or an explicit refusal.
    select exists(select 1 from public.revive_silent_events e
      where e.client_ref=new.client_ref and e.direction='staff' and e.occurred_at>request.occurred_at
        and e.occurred_at<new.occurred_at and (e.kind in ('confirmation_candidate','schedule_review')
        or e.booking_details #>> '{assignment_clue,type}'='stop')) into blocked;
    if blocked or coalesce(new.booking_details->>'assignment_blocked','false')='true' then
      new.kind:='reschedule_review'; return new;
    end if;
  else
    select e.* into request from public.revive_silent_events e where e.client_ref=new.client_ref
      and e.occurred_at<new.occurred_at and e.occurred_at>=new.occurred_at-interval '15 minutes'
     order by e.occurred_at desc,e.event_key limit 1;
    if not found or request.kind<>'reschedule_requested' or request.direction<>'customer'
      or exists (select 1 from public.revive_silent_events e where e.client_ref=new.client_ref
        and e.occurred_at=request.occurred_at and e.event_key<>request.event_key) then return new; end if;
  end if;
  new.kind:='reschedule_confirmed';
  new.booking_details:=coalesce(new.booking_details,'{}'::jsonb)||jsonb_build_object(
    'reschedule_clue',request.booking_details->'reschedule_clue');
  return new;
end $$;

create or replace function public.revive_apply_reschedule()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  clue jsonb:=new.booking_details->'reschedule_clue';
  new_day date;
  new_time time;
  old_day date;
  old_time time;
  local_clock timestamp:=new.occurred_at at time zone 'Asia/Riyadh';
  matched text;
  prior public.revive_silent_schedule;
  details jsonb;
  mins int;
begin
  if clue is null or new.direction<>'staff' then return new; end if;
  new_day:=(clue->>'date')::date; new_time:=(clue->>'time')::time;
  old_day:=(clue->>'old_date')::date; old_time:=(clue->>'old_time')::time;
  if new_day is null or new_time is null or new_day+new_time<local_clock
     or new_day>local_clock::date+93 then return new; end if;

  -- Share target-slot lock with the normal placement trigger, and exclude duplicate confirmations.
  perform pg_advisory_xact_lock(hashtextextended('revive:'||new.client_ref||':'||new_day::text||':'||new_time::text,0));
  if exists(select 1 from public.revive_silent_schedule s join public.revive_silent_events e on e.event_key=s.event_key
      where e.client_ref=new.client_ref and s.status='confirmed' and s.visit_date=new_day and s.visit_time=new_time)
  then return new; end if;
  select min(s.event_key) into matched
    from public.revive_silent_schedule s join public.revive_silent_events e on e.event_key=s.event_key
    where e.client_ref=new.client_ref and s.status='confirmed' and e.occurred_at<new.occurred_at
      and s.visit_date+s.visit_time>=local_clock
      and (old_day is null or (s.visit_date=old_day and s.visit_time=old_time))
    having count(*)=1;
  if matched is null then return new; end if;
  select s.* into prior from public.revive_silent_schedule s where s.event_key=matched and s.status='confirmed' for update;
  if not found or (old_day is not null and (prior.visit_date<>old_day or prior.visit_time<>old_time)) then return new; end if;
  details:=coalesce(prior.booking_details,'{}'::jsonb);
  if greatest((details->>'rescheduled_at')::timestamptz,(details->>'manual_slot_at')::timestamptz)>=new.occurred_at then return new; end if;
  mins:=case when details->>'duration' ~ '^[0-9]{1,3}$' then (details->>'duration')::int else 0 end;
  if prior.therapist<>'Unassigned' then
    perform pg_advisory_xact_lock(hashtextextended('revive-therapist:'||prior.therapist||':'||new_day::text,0));
    if exists(select 1 from public.revive_silent_schedule s
      where s.status='confirmed' and s.event_key<>matched and s.therapist=prior.therapist and s.visit_date=new_day
      and (s.visit_time=new_time or (
        extract(epoch from s.visit_time)/60 < extract(epoch from new_time)/60 + mins
        and extract(epoch from new_time)/60 < extract(epoch from s.visit_time)/60 +
          (case when s.booking_details->>'duration' ~ '^[0-9]{1,3}$' then (s.booking_details->>'duration')::int else 0 end)
      ))) then
        update public.revive_silent_schedule set booking_details=details||jsonb_build_object('reschedule_note','Confirmed WhatsApp change overlaps another booking. Check the requested time before moving.'),updated_at=now() where event_key=matched;
        return new;
    end if;
  end if;
  update public.revive_silent_schedule
    set visit_date=new_day,visit_time=new_time,
        booking_details=(details-'reschedule_note'-'driver_crosscheck')||jsonb_build_object('rescheduled_at',new.occurred_at),
        updated_at=now()
    where event_key=matched and status='confirmed';
  return new;
end $$;

revoke all on function public.revive_prepare_reschedule() from public,anon,authenticated;
revoke all on function public.revive_apply_reschedule() from public,anon,authenticated;
grant execute on function public.revive_prepare_reschedule() to service_role;
grant execute on function public.revive_apply_reschedule() to service_role;
create trigger revive_prepare_reschedule before insert on public.revive_silent_events
for each row when (new.direction='staff') execute function public.revive_prepare_reschedule();
create trigger revive_move_confirmed_booking after insert on public.revive_silent_events
for each row when (new.direction='staff' and new.kind='reschedule_confirmed') execute function public.revive_apply_reschedule();

-- A resend of the original confirmation cannot undo a reschedule.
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
      (s.event_key=candidate.event_key or (s.visit_date=candidate.visit_date and s.visit_time=candidate.visit_time)
        or ((s.booking_details ? 'rescheduled_at' or s.booking_details ? 'manual_slot_at')
            and e.visit_date=candidate.visit_date and e.visit_time=candidate.visit_time))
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

