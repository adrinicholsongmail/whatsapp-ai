CREATE OR REPLACE FUNCTION public.revive_resolve_therapist()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
  specialty text;
  service_text text;
  cohort_text text;
  is_lymphatic boolean;
  is_nails boolean;
  men_service boolean;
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
  ), considered as (
    select a.occurred_at,a.signal,
      case when a.signal->>'type'='assigned' then a.signal->>'therapist'
        when c.direction='customer' and c.request->>'type'='requested'
          and (c.request->>'time' is null or c.request->>'time'=left(booking.visit_time::text,5))
          and (c.request->>'date' is null or c.request->>'date'=booking.visit_date::text)
          and (a.signal->>'type'='ack' or (a.signal->>'type'='available' and c.request->>'therapist'=a.signal->>'therapist'))
        then c.request->>'therapist' end as name
    from latest_staff a
    left join lateral (
      select e.direction,e.booking_details->'assignment_clue' as request
      from public.revive_silent_events e
      where e.client_ref=confirmed.client_ref and e.occurred_at>boundary
        and e.occurred_at<a.occurred_at and e.occurred_at>=a.occurred_at-interval '15 minutes'
        and not exists (select 1 from public.revive_silent_events same where same.client_ref=e.client_ref and same.occurred_at=e.occurred_at and same.event_key<>e.event_key)
      order by e.occurred_at desc,e.event_key limit 1
    ) c on true
  ), accepted as (
    select a.name from considered a
    where a.name is not null and coalesce(confirmed.booking_details->>'assignment_blocked','false')<>'true'
    and not exists (select 1 from latest_staff b where b.occurred_at>=a.occurred_at and b.signal->>'type'='stop')
    and not exists (
      select 1 from public.revive_silent_events c where c.client_ref=confirmed.client_ref and c.direction='customer'
       and c.occurred_at>=a.occurred_at and c.occurred_at<confirmed.occurred_at
       and c.booking_details #>> '{assignment_clue,type}'='requested'
       and (c.booking_details #>> '{assignment_clue,therapist}'<>a.name
         or (c.booking_details #>> '{assignment_clue,time}' is not null and c.booking_details #>> '{assignment_clue,time}'<>left(booking.visit_time::text,5))
         or (c.booking_details #>> '{assignment_clue,date}' is not null and c.booking_details #>> '{assignment_clue,date}'<>booking.visit_date::text))
    )
  ) select count(distinct name),min(name) into n_convo,conversational from accepted where name in ('James','Daisy','Jenalyn','Sandra');

  -- A final staff confirmation can close a single matching conversational choice.
  -- Profile evidence is accepted only after a staff profile reader recognizes it;
  -- other media events do not supply an assignment clue.
  if n_convo=0 and coalesce(confirmed.booking_details->>'assignment_blocked','false')<>'true' then
    with scoped_signals as (
      select e.direction,e.occurred_at,e.booking_details->'assignment_clue' as signal
       from public.revive_silent_events e
       where e.client_ref=confirmed.client_ref
         and e.occurred_at>boundary and e.occurred_at<confirmed.occurred_at
         and e.booking_details ? 'assignment_clue'
    ), inferred as (
select distinct n.signal->>'therapist' as name
from scoped_signals n
where n.occurred_at>boundary and n.occurred_at<confirmed.occurred_at
  and ((n.direction='customer' and n.signal->>'type'='requested')
    or (n.direction='staff' and n.signal->>'type'='offered_profile'))
  and (n.signal->>'date' is null or n.signal->>'date'=booking.visit_date::text)
  and (n.signal->>'time' is null or n.signal->>'time'=left(booking.visit_time::text,5))
  and not exists (
    select 1 from scoped_signals b
    where b.direction='staff' and b.signal->>'type'='stop'
      and b.occurred_at>boundary and b.occurred_at<confirmed.occurred_at
  )
  and not exists (
    select 1 from scoped_signals mismatch
    where mismatch.occurred_at>boundary and mismatch.occurred_at<confirmed.occurred_at
      and mismatch.signal->>'type' in ('requested','offered_profile')
      and (mismatch.signal->>'date' is not null and mismatch.signal->>'date'<>booking.visit_date::text
        or mismatch.signal->>'time' is not null and mismatch.signal->>'time'<>left(booking.visit_time::text,5))
  )
)
    select count(*),min(name) into n_convo,conversational from inferred
      where name in ('James','Daisy','Jenalyn','Sandra');
    if n_convo=1 and (
      (extract(isodow from booking.visit_date)=1 and conversational in ('Daisy','James'))
      or (extract(isodow from booking.visit_date)=2 and conversational in ('Jenalyn','Sandra'))
    ) then
      n_convo:=0;
      conversational:=null;
    end if;
  end if;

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

  service_text:=lower(translate(coalesce(nullif(confirmed.booking_details->>'service',''),confirmed.booking_details #>> '{schedule_evidence,service}',''),'أإآة','اااه'));
  service_text:=regexp_replace(service_text,'[ً-ٰٟـ]','','g');
  cohort_text:=lower(translate(coalesce(confirmed.booking_details #>> '{schedule_evidence,service_cohort}',''),'أإآة','اااه'));
  is_lymphatic:=service_text ~ '(^|[^[:alnum:]])(lymphatic|lymph[ -]drainage|(?:ال)?(?:لي?[من]فاوي|لمفي)ه?)([^[:alnum:]]|$)';
  is_nails:=service_text ~ '(^|[^[:alnum:]])(pedicure|manicure|(?:ال)?(?:ب[اي]?د[ي]?كير|من[اي]كير|م[اي]?نيكير|مينيكير))([^[:alnum:]]|$)';
  men_service:=(cohort_text ~ '^(men|male|رجال|رجالي|للرجال)$' or service_text ~ '(^|[^[:alnum:]])(men|male|mens|للرجال|رجالي)([^[:alnum:]]|$)')
     and not (cohort_text ~ '^(women|female|نساء|نسائي|للنساء)$' or service_text ~ '(^|[^[:alnum:]])(women|female|womens|للنساء|نسائي)([^[:alnum:]]|$)');
  if service_text !~ '(^|[^[:alnum:]])(without|not|instead|or|بدون|بدل|الغاء|او)([^[:alnum:]]|$)' then
    if is_lymphatic and not is_nails then specialty:='Daisy';
    elsif is_nails and not is_lymphatic and men_service then specialty:='Sandra';
    end if;
  end if;
  chosen:=coalesce(nullif(booking.therapist,'Unassigned'),dispatched,specialty,conversational);
  if specialty is not null and details->>'assignment_source' is distinct from 'manual' and (
     coalesce(confirmed.booking_details->>'assignment_blocked','false')='true'
     or (specialty='Daisy' and extract(isodow from booking.visit_date)=1)
     or (specialty='Sandra' and extract(isodow from booking.visit_date)=2)
     or (nullif(booking.therapist,'Unassigned') is not null and booking.therapist<>specialty)
     or (dispatched is not null and dispatched<>specialty)
  ) then
    details:=details||jsonb_build_object('assignment_note','Check specialty assignment against the confirmation and therapist rota.');
    update public.revive_silent_schedule s set booking_details=details,updated_at=now()
       where s.event_key=key_found and s.booking_details is distinct from details;
    return new;
  end if;
  if (details->>'assignment_source') is distinct from 'manual' and (
      (specialty is null and n_convo>1) or n_staff>1 or n_driver>1 or
      (chosen is not null and (dispatched<>chosen or (specialty is null and conversational<>chosen) or driven<>chosen))) then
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
      details:=(details-'assignment_note')||jsonb_build_object('assignment_source',case when dispatched is not null then 'therapist_dispatch' when specialty is not null then 'service_specialty' else 'conversation' end);
    end if;
  end if;
  if driven=booking.therapist and n_driver=1 then
    details:=details||jsonb_build_object('driver_crosscheck',true);
  end if;
  update public.revive_silent_schedule s set therapist=booking.therapist, booking_details=details, updated_at=now()
    where s.event_key=key_found and (s.therapist is distinct from booking.therapist or s.booking_details is distinct from details);
  return new;
end $function$;
