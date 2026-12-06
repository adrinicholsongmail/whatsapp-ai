-- Retain only structured, bounded assignment evidence from signed device events.
create index if not exists revive_assignment_context on public.revive_silent_events (client_ref, occurred_at desc);
create index if not exists revive_dispatch_match on public.revive_silent_events (
 (booking_details #>> '{dispatch_clue,client_ref}'), (booking_details #>> '{dispatch_clue,date}'),
 (booking_details #>> '{dispatch_clue,time}')
) where booking_details ? 'dispatch_clue';

create or replace function public.revive_resolve_therapist()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  clue jsonb := new.booking_details->'dispatch_clue';
  booking public.revive_silent_schedule;
  confirmed public.revive_silent_events;
  key_found text;
  boundary timestamptz;
  conversational text;
  dispatched text;
  driven text;
  n_convo int;
  n_staff int;
  n_driver int;
  chosen text;
  reason text;
  details jsonb;
begin
  if new.kind='confirmation_candidate' then
    key_found:=new.event_key;
  elsif new.direction='staff' and clue->>'role' in ('therapist','driver') then
    -- Never create a booking from dispatch. Only an exact customer, date & time may match.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      'revive:' || (clue->>'client_ref') || ':' || (clue->>'date') || ':' || (clue->>'time') || ':00', 0));
    select min(s.event_key) into key_found
      from public.revive_silent_schedule s join public.revive_silent_events e on e.event_key=s.event_key
      where e.client_ref=clue->>'client_ref' and s.status='confirmed'
        and s.visit_date::text=clue->>'date' and left(s.visit_time::text,5)=clue->>'time'
      having count(*)=1;
  else return new; end if;
  if key_found is null then return new; end if;
  select s.* into booking from public.revive_silent_schedule s where s.event_key=key_found and s.status='confirmed' for update;
  if not found then return new; end if;
  select e.* into strict confirmed from public.revive_silent_events e where e.event_key=key_found;
  if confirmed.visit_date<>booking.visit_date or confirmed.visit_time<>booking.visit_time then return new; end if;
  details:=coalesce(booking.booking_details,'{}'::jsonb);
  select greatest(confirmed.occurred_at-interval '2 hours', max(e.occurred_at)) into boundary
    from public.revive_silent_events e where e.client_ref=confirmed.client_ref
      and e.direction='staff' and e.kind in ('confirmation_candidate','schedule_review') and e.occurred_at<confirmed.occurred_at;
  with latest_staff as (
    select e.occurred_at,e.booking_details->'assignment_clue' as signal
      from public.revive_silent_events e
      where e.client_ref=confirmed.client_ref and e.direction='staff'
       and e.occurred_at>boundary and e.occurred_at<confirmed.occurred_at
       and e.booking_details ? 'assignment_clue'
  ), accepted as (
    select signal->>'therapist' as name from latest_staff a
    where (a.signal->>'type'='assigned' or (a.signal->>'type'='available' and exists (
      select 1 from lateral (
        select c.booking_details->'assignment_clue' as signal
        from public.revive_silent_events c where c.client_ref=confirmed.client_ref
          and c.direction='customer' and c.media_type='text' and c.occurred_at>boundary
          and c.occurred_at<a.occurred_at and c.occurred_at>=a.occurred_at-interval '15 minutes'
        order by c.occurred_at desc,c.event_key limit 1
      ) c where c.signal->>'type'='requested' and c.signal->>'therapist'=a.signal->>'therapist'
    )))
    and not exists (select 1 from latest_staff b where b.occurred_at>=a.occurred_at and b.signal->>'type'='stop')
    and not exists (
      select 1 from public.revive_silent_events c where c.client_ref=confirmed.client_ref and c.direction='customer'
       and c.occurred_at>=a.occurred_at and c.occurred_at<confirmed.occurred_at
       and c.booking_details #>> '{assignment_clue,type}'='requested'
       and c.booking_details #>> '{assignment_clue,therapist}'<>a.signal->>'therapist'
    )
  ) select count(distinct name),min(name) into n_convo,conversational from accepted where name in ('James','Daisy','Jenalyn','Sandra');

  select count(distinct d.booking_details #>> '{dispatch_clue,therapist}') filter (where d.booking_details #>> '{dispatch_clue,role}'='therapist'),
         min(d.booking_details #>> '{dispatch_clue,therapist}') filter (where d.booking_details #>> '{dispatch_clue,role}'='therapist'),
         count(distinct d.booking_details #>> '{dispatch_clue,therapist}') filter (where d.booking_details #>> '{dispatch_clue,role}'='driver'),
         min(d.booking_details #>> '{dispatch_clue,therapist}') filter (where d.booking_details #>> '{dispatch_clue,role}'='driver')
    into n_staff,dispatched,n_driver,driven
    from public.revive_silent_events d where d.direction='staff' and d.booking_details ? 'dispatch_clue'
      and d.booking_details #>> '{dispatch_clue,client_ref}'=confirmed.client_ref
      and d.booking_details #>> '{dispatch_clue,date}'=booking.visit_date::text
      and d.booking_details #>> '{dispatch_clue,time}'=left(booking.visit_time::text,5)
      and d.booking_details #>> '{dispatch_clue,therapist}' in ('James','Daisy','Jenalyn','Sandra')
      and d.occurred_at>=confirmed.occurred_at-interval '2 hours';
  chosen:=coalesce(nullif(booking.therapist,'Unassigned'),dispatched,conversational);
  if (details->>'assignment_source') is distinct from 'manual' and (
      n_convo>1 or n_staff>1 or n_driver>1 or
      (chosen is not null and (dispatched<>chosen or conversational<>chosen or driven<>chosen))) then
    reason:='Booking messages disagree about the therapist.';
    details:=details||jsonb_build_object('assignment_note',reason);
  elsif booking.therapist='Unassigned' and chosen is not null then
    -- An overlapping booking is not evidence of availability. Leave the booking visible for Razan.
    perform pg_advisory_xact_lock(hashtextextended('revive-therapist:'||chosen||':'||booking.visit_date::text,0));
    if exists (select 1 from public.revive_silent_schedule other
      where other.event_key<>key_found and other.status='confirmed' and other.therapist=chosen and other.visit_date=booking.visit_date
       and (other.visit_time=booking.visit_time or (
         extract(epoch from other.visit_time)/60 < extract(epoch from booking.visit_time)/60 + (case when booking.booking_details->>'duration' ~ '^[0-9]{1,3}$' then (booking.booking_details->>'duration')::int else 0 end)
         and extract(epoch from booking.visit_time)/60 < extract(epoch from other.visit_time)/60 + (case when other.booking_details->>'duration' ~ '^[0-9]{1,3}$' then (other.booking_details->>'duration')::int else 0 end)
       ))) then
      details:=details||jsonb_build_object('assignment_note','The named therapist has an overlapping booking.');
    else
      booking.therapist:=chosen;
      details:=(details-'assignment_note')||jsonb_build_object('assignment_source',case when dispatched is not null then 'therapist_dispatch' else 'conversation' end);
    end if;
  end if;
  if driven=booking.therapist and n_driver=1 then
    details:=details||jsonb_build_object('driver_crosscheck',true);
  end if;
  update public.revive_silent_schedule s set therapist=booking.therapist, booking_details=details, updated_at=now()
    where s.event_key=key_found and (s.therapist is distinct from booking.therapist or s.booking_details is distinct from details);
  return new;
end $$;
revoke all on function public.revive_resolve_therapist() from public, anon, authenticated;
grant execute on function public.revive_resolve_therapist() to service_role;
-- Alphabetically after the existing placement trigger; placement still works independently.
create trigger revive_zz_resolve_therapist after insert on public.revive_silent_events for each row
when (new.direction='staff' and (new.kind='confirmation_candidate' or (new.booking_details ? 'dispatch_clue')))
execute function public.revive_resolve_therapist();
