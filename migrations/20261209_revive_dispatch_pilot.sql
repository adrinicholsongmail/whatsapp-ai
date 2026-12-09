create schema revive_dispatch_pilot_private;
revoke all on schema revive_dispatch_pilot_private from public,anon,authenticated;
grant usage on schema revive_dispatch_pilot_private to service_role;
create table revive_dispatch_pilot_private.window(
 singleton boolean primary key default true check(singleton),
 starts_at timestamptz not null, ends_at timestamptz not null, purge_at timestamptz not null,
 check(ends_at=starts_at+interval '48 hours'), check(purge_at=ends_at+interval '12 hours')
);
create table revive_dispatch_pilot_private.sample(
 event_key text primary key check(event_key ~ '^[a-f0-9]{64}$'),
 occurred_at timestamptz not null,
 role text not null check(role in ('driver','therapist')),
 reason text not null check(reason in ('fields_captured','date_unclear','change_or_cancel','time_missing_or_unclear','outside_match_window','customer_reference_unclear','therapist_missing_or_unclear','customer_reference_missing','unsupported_format')),
 applied integer not null default 0 check(applied between 0 and 40),
 entries jsonb not null check(jsonb_typeof(entries)='array' and jsonb_array_length(entries)<=40)
);
alter table revive_dispatch_pilot_private.window enable row level security;
alter table revive_dispatch_pilot_private.sample enable row level security;
revoke all on all tables in schema revive_dispatch_pilot_private from public,anon,authenticated,service_role;
grant select on revive_dispatch_pilot_private.window to service_role;
grant select,insert,update(applied) on revive_dispatch_pilot_private.sample to service_role;
create function public.revive_capture_dispatch_pilot(payload jsonb)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare
 stamp timestamptz:=statement_timestamp();
 occured timestamptz;
 clean jsonb;
 d jsonb;
 who text;
 target text;
 booked public.revive_silent_schedule%rowtype;
 cohort text;
 svc text;
 mins integer;
 changed integer:=0;
begin
 if not exists(select 1 from revive_dispatch_pilot_private.window where starts_at<=stamp and ends_at>stamp) then return false; end if;
 if payload->>'event_key' is null or payload->>'event_key' !~ '^[a-f0-9]{64}$'
 or jsonb_typeof(payload->'entries') is distinct from 'array'
 or jsonb_array_length(payload->'entries')>40 then return false; end if;
 occured:=(payload->>'occurred_at')::timestamptz;
 if not exists(select 1 from revive_dispatch_pilot_private.window where starts_at<=occured and ends_at>occured) then return false; end if;
 select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
 'therapist',item->>'therapist','date',item->>'date','time',item->>'time','date_source',item->>'date_source',
 'client_ref',case when (item->>'client_ref') ~ '^[a-f0-9]{20}$' then item->>'client_ref' end,
 'pin_ref',case when (item->>'pin_ref') ~ '^[a-f0-9]{64}$' then item->>'pin_ref' end
 ))),'[]'::jsonb) into clean
 from jsonb_array_elements(payload->'entries') as e(item)
 where item->>'therapist' in ('Daisy','Jenalyn','Sandre','James')
 and (item->>'date') ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
 and (item->>'time') ~ '^(1[0-9]|2[0-3]):[0-5][0-9]$'
 and item->>'date_source' in ('explicit','same_day_assumption')
 and ((item->>'client_ref') ~ '^[a-f0-9]{20}$' or (item->>'pin_ref') ~ '^[a-f0-9]{64}$');
 insert into revive_dispatch_pilot_private.sample(event_key,occurred_at,role,reason,entries)
 values(payload->>'event_key',occured,payload->>'role',payload->>'reason',clean)
 on conflict (event_key) do nothing;
 if not found then return false; end if;
 for d in select value from jsonb_array_elements(clean) order by value->>'date',value->>'time' loop
   who:=d->>'therapist';
   -- A fuzzy date, pin without client ref, or conflicting recent handoff stays in review.
   if d->>'date_source' <> 'explicit' or not (d ? 'client_ref') then continue; end if;
   select min(s.event_key) into target
   from public.revive_silent_schedule s join public.revive_silent_events ce on ce.event_key=s.event_key
   where s.visit_date::text=d->>'date' and left(s.visit_time::text,5)=d->>'time'
     and ce.client_ref=d->>'client_ref' and ce.occurred_at<=occured
     and (not (d ? 'pin_ref') or s.booking_details->>'pin_ref'=d->>'pin_ref')
   having count(*)=1;
   if target is null then continue; end if;
   perform pg_advisory_xact_lock(hashtextextended('revive:'||(d->>'client_ref')||':'||(d->>'date')||':'||((d->>'time')::time)::text,0));
   select s.* into booked from public.revive_silent_schedule s
    where s.event_key=target and s.status='confirmed' and s.visit_date::text=d->>'date'
      and left(s.visit_time::text,5)=d->>'time'
      and (not (d ? 'pin_ref') or s.booking_details->>'pin_ref'=d->>'pin_ref')
      and lower(btrim(coalesce(s.therapist,''))) in ('','unassigned','needs assignment') for update;
   if not found then continue; end if;
   if nullif(booked.booking_details->>'assignment_note','') is not null
     or booked.booking_details->>'assignment_source'='manual'
     or statement_timestamp()>((booked.visit_date+booked.visit_time) at time zone 'Asia/Riyadh')
     then continue; end if;
   cohort:=booked.booking_details->'schedule_evidence'->>'service_cohort';
   svc:=lower(coalesce(booked.booking_details->>'service',booked.booking_details->'schedule_evidence'->>'service',''));
   if not ((coalesce(cohort,'')='نساء' and who in ('Daisy','Jenalyn')) or (coalesce(cohort,'')='رجال' and who in ('James','Sandre')))
     or svc='' or (svc ~ '(lymph|لمفاوي|ليمفاوي)' and who<>'Daisy')
     or (svc ~ '(manicure|pedicure|بديكير|مانيكير|مناكير)' and cohort='رجال' and who<>'Sandre')
     or (extract(isodow from booked.visit_date)=1 and who in ('Daisy','James'))
     or (extract(isodow from booked.visit_date)=2 and who in ('Jenalyn','Sandre')) then continue; end if;
   if exists(select 1 from revive_dispatch_pilot_private.sample ev cross join lateral jsonb_array_elements(ev.entries) e(x)
      where ev.occurred_at between occured-interval '4 hours' and stamp
       and e.x->>'date'=d->>'date' and e.x->>'time'=d->>'time'
       and (e.x->>'client_ref'=d->>'client_ref' or (booked.booking_details ? 'pin_ref' and e.x->>'pin_ref'=booked.booking_details->>'pin_ref'))
       and e.x->>'therapist'<>who) then continue; end if;
   if coalesce(booked.booking_details->>'duration','') !~ '^[1-9][0-9]{1,2}$' then continue; end if;
   mins:=(booked.booking_details->>'duration')::int;
   if mins>240 then continue; end if;
   perform pg_advisory_xact_lock(hashtextextended('revive-therapist:'||who||':'||booked.visit_date::text,0));
   if exists(select 1 from public.revive_silent_schedule s where s.event_key<>target and s.status='confirmed' and s.therapist=who
     and s.visit_date=booked.visit_date
     and extract(epoch from s.visit_time)/60<extract(epoch from booked.visit_time)/60+mins
     and extract(epoch from booked.visit_time)/60<extract(epoch from s.visit_time)/60+
       (case when s.booking_details->>'duration' ~ '^[1-9][0-9]{1,2}$' then (s.booking_details->>'duration')::int else 120 end))
     then continue; end if;
   update public.revive_silent_schedule
    set therapist=who,booking_details=coalesce(booking_details,'{}'::jsonb)||jsonb_build_object('assignment_source','dispatch_pilot'),updated_at=now()
    where event_key=target and status='confirmed' and lower(btrim(coalesce(therapist,''))) in ('','unassigned','needs assignment');
   if found then changed:=changed+1; end if;
 end loop;
 if changed>0 then update revive_dispatch_pilot_private.sample set applied=changed where event_key=payload->>'event_key'; end if;
 return true;
end $$;
revoke all on function public.revive_capture_dispatch_pilot(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.revive_capture_dispatch_pilot(jsonb) to service_role;