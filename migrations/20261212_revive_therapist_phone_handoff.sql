-- Apply privacy-minimized phone evidence from verified therapist recipients only.
create or replace function public.revive_apply_therapist_phone_handoff()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public as $fn$
declare
  clue jsonb;
  ref text;
  who text;
  day_hint text;
  time_hint text;
  target text;
  when_sent timestamptz;
  booked public.revive_silent_schedule%rowtype;
  details jsonb;
  cohort text;
  svc text;
  mins integer;
begin
  if new.direction<>'staff' or new.occurred_at<statement_timestamp()-interval '24 hours'
     or new.occurred_at>statement_timestamp()+interval '5 minutes' then return new; end if;
  for clue,when_sent in
    select distinct x.item,e.occurred_at
    from public.revive_silent_events e
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(e.booking_details->'therapist_phone_handoffs')='array'
           then e.booking_details->'therapist_phone_handoffs' else '[]'::jsonb end) x(item)
    where e.direction='staff' and
      (e.event_key=new.event_key or (new.kind='confirmation_candidate' and
       e.occurred_at between new.occurred_at-interval '2 hours' and new.occurred_at
       and x.item->>'client_ref'=new.client_ref))
    order by e.occurred_at,x.item
  loop
    ref:=clue->>'client_ref'; who:=clue->>'therapist';
    day_hint:=clue->>'date'; time_hint:=clue->>'time';
    if ref is null or ref !~ '^[a-f0-9]{20}$' or who is null
       or who not in ('Daisy','Jenalyn','Sandre','James')
       or (day_hint is not null and day_hint !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$')
       or (time_hint is not null and time_hint !~ '^(1[0-9]|2[0-3]):[0-5][0-9]$') then continue; end if;

    perform pg_advisory_xact_lock(hashtextextended('revive-phone:'||ref,0));
    -- A phone identifies the customer, not which of their bookings is meant.
    -- Consider all eligible bookings, not just unassigned rows, to avoid stealing a handoff.
    select min(s.event_key) into target
    from public.revive_silent_schedule s join public.revive_silent_events c using(event_key)
    where c.client_ref=ref and s.status='confirmed'
      and c.occurred_at<=when_sent+interval '2 hours'
      and ((s.visit_date+s.visit_time) at time zone 'Asia/Riyadh')>=greatest(when_sent-interval '5 minutes',statement_timestamp())
      and ((s.visit_date+s.visit_time) at time zone 'Asia/Riyadh')<when_sent+interval '3 days'
      and (day_hint is null or s.visit_date::text=day_hint)
      and (time_hint is null or left(s.visit_time::text,5)=time_hint)
    having count(*)=1;
    if target is null or (new.kind='confirmation_candidate' and target<>new.event_key) then continue; end if;

    select * into booked from public.revive_silent_schedule where event_key=target and status='confirmed' for update;
    if not found or (day_hint is not null and booked.visit_date::text<>day_hint)
       or (time_hint is not null and left(booked.visit_time::text,5)<>time_hint)
       or ((booked.visit_date+booked.visit_time) at time zone 'Asia/Riyadh')<statement_timestamp()
       or ((booked.visit_date+booked.visit_time) at time zone 'Asia/Riyadh')>=when_sent+interval '3 days'
       then continue; end if;
    details:=coalesce(booked.booking_details,'{}'::jsonb);
    if details->>'assignment_source'='manual' or (details ? 'manual_slot_at')
       or coalesce(details->>'assignment_blocked','false')='true'
       or nullif(details->>'assignment_note','') is not null then continue; end if;

    if exists(select 1 from public.revive_silent_events e
      cross join lateral jsonb_array_elements(case when jsonb_typeof(e.booking_details->'therapist_phone_handoffs')='array'
        then e.booking_details->'therapist_phone_handoffs' else '[]'::jsonb end) x(item)
      where e.direction='staff' and e.occurred_at>=when_sent-interval '2 hours'
        and e.occurred_at<=new.occurred_at and x.item->>'client_ref'=ref and x.item->>'therapist'<>who
        and (x.item->>'date' is null or x.item->>'date'=booked.visit_date::text)
        and (x.item->>'time' is null or x.item->>'time'=left(booked.visit_time::text,5)))
      or booked.therapist not in ('Unassigned',who) then
      update public.revive_silent_schedule
        set booking_details=details||jsonb_build_object('assignment_note','Therapist messages disagree for this booking.'),updated_at=now()
        where event_key=target;
      continue;
    end if;
    if booked.therapist<>'Unassigned' then continue; end if;
    cohort:=lower(coalesce(details #>> '{schedule_evidence,service_cohort}',''));
    svc:=lower(coalesce(details->>'service',details #>> '{schedule_evidence,service}',''));
    if not ((cohort in ('رجال','رجل','رجالي','men') and who in ('James','Sandre'))
          or (cohort in ('نساء','نسائي','women') and who in ('Daisy','Jenalyn')))
       or svc='' or (svc ~ '(lymph|لمفاوي|ليمفاوي)' and who<>'Daisy')
       or (svc ~ '(manicure|pedicure|بديكير|منيكير|مانيكير|بديكـير)' and cohort in ('رجال','رجل','رجالي','men') and who<>'Sandre')
       or (extract(isodow from booked.visit_date)=1 and who in ('Daisy','James'))
       or (extract(isodow from booked.visit_date)=2 and who in ('Jenalyn','Sandre'))
       or coalesce(details->>'duration','') !~ '^[1-9][0-9]{1,2}$' then continue; end if;
    mins:=(details->>'duration')::int;
    if mins not between 15 and 360 then continue; end if;
    perform pg_advisory_xact_lock(hashtextextended('revive-therapist:'||who||':'||booked.visit_date::text,0));
    if exists(select 1 from public.revive_silent_schedule s
      where s.event_key<>target and s.status='confirmed' and s.therapist=who and s.visit_date=booked.visit_date
      and extract(epoch from s.visit_time)/60<extract(epoch from booked.visit_time)/60+mins
      and extract(epoch from booked.visit_time)/60<extract(epoch from s.visit_time)/60+
        (case when s.booking_details->>'duration' ~ '^[1-9][0-9]{1,2}$' then (s.booking_details->>'duration')::int else 120 end))
    then
      update public.revive_silent_schedule
        set booking_details=details||jsonb_build_object('assignment_note','The dispatched therapist has an overlapping booking.'),updated_at=now()
        where event_key=target;
      continue;
    end if;
    update public.revive_silent_schedule
      set therapist=who, booking_details=details||jsonb_build_object('assignment_source','therapist_phone_dispatch'),updated_at=now()
      where event_key=target and status='confirmed' and therapist='Unassigned';
  end loop;
  return new;
end $fn$;
revoke all on function public.revive_apply_therapist_phone_handoff() from public,anon,authenticated;
grant execute on function public.revive_apply_therapist_phone_handoff() to service_role;
create trigger revive_zzzz_therapist_phone_handoff after insert on public.revive_silent_events
for each row when (new.direction='staff' and (new.kind='confirmation_candidate' or (new.booking_details ? 'therapist_phone_handoffs')))
execute function public.revive_apply_therapist_phone_handoff();
