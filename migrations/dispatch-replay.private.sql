-- Revive dispatch replay: owner-approved staged change only. No calendar tables are touched.
-- Database activation row is separate and intentionally not seeded by this migration.
begin;
create schema revive_dispatch_replay_private;
revoke all on schema revive_dispatch_replay_private from public, anon, authenticated;
grant usage on schema revive_dispatch_replay_private to service_role;
create table revive_dispatch_replay_private.window (
 singleton boolean primary key default true check(singleton),
 starts_at timestamptz not null,
 ends_at timestamptz not null,
 check(ends_at > starts_at and ends_at <= starts_at + interval '48 hours')
);
create table revive_dispatch_replay_private.message (
 event_key text primary key check(event_key ~ '^[a-f0-9]{64}$'),
 thread_key text not null check(thread_key ~ '^[a-f0-9]{64}$'),
 event_at timestamptz not null,
 saved_at timestamptz not null default statement_timestamp(),
 expires_at timestamptz not null,
 direction text not null check(direction in ('from_staff','to_staff')),
 peer_role text not null check(peer_role in ('therapist','driver')),
 parser_reason text check(parser_reason ~ '^[a-z_]{3,48}$'),
 box text not null check(length(box) between 40 and 1403700)
);
create index revive_dispatch_replay_by_time on revive_dispatch_replay_private.message(event_at,event_key);
create index revive_dispatch_replay_by_thread on revive_dispatch_replay_private.message(thread_key,event_at,event_key);
create index revive_dispatch_replay_expire on revive_dispatch_replay_private.message(expires_at);
alter table revive_dispatch_replay_private.window enable row level security;
alter table revive_dispatch_replay_private.message enable row level security;
revoke all on all tables in schema revive_dispatch_replay_private from public,anon,authenticated,service_role;
grant select on revive_dispatch_replay_private.window to service_role;
grant select,insert on revive_dispatch_replay_private.message to service_role;
create function public.revive_dispatch_replay_write(payload jsonb)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare ts timestamptz; start_at timestamptz; end_at timestamptz;
begin
 select starts_at,ends_at into start_at,end_at from revive_dispatch_replay_private.window
 where statement_timestamp() >= starts_at and statement_timestamp() < ends_at;
 if end_at is null or jsonb_typeof(payload) is distinct from 'object' then return false;end if;
 ts:=(payload->>'event_at')::timestamptz;
 if ts is null or ts<start_at or ts>=end_at or ts>statement_timestamp()+interval '5 minutes' then return false;end if;
 -- Keep the maximum number of private records bounded for this pilot.
 perform pg_advisory_xact_lock(hashtextextended('revive private dispatch replay',0));
 if (select count(*) from revive_dispatch_replay_private.message where expires_at>statement_timestamp())>=2000 then return false;end if;
 insert into revive_dispatch_replay_private.message(event_key,thread_key,event_at,expires_at,direction,peer_role,parser_reason,box)
 values(payload->>'event_key',payload->>'thread_key',ts,end_at+interval '7 days',payload->>'direction',payload->>'peer_role',payload->>'parser_reason',payload->>'box')
 on conflict(event_key) do nothing;
 return found;
end $$;
create function public.revive_dispatch_replay_read(p_from timestamptz,p_until timestamptz,p_thread text default null,p_offset integer default 0)
returns table(event_key text,thread_key text,event_at timestamptz,direction text,peer_role text,parser_reason text,box text)
language sql stable security invoker set search_path=pg_catalog as $$
 select m.event_key,m.thread_key,m.event_at,m.direction,m.peer_role,m.parser_reason,m.box
 from revive_dispatch_replay_private.message m
 where p_from is not null and p_until>p_from and p_until<=p_from+interval '24 hours'
   and m.event_at>=p_from and m.event_at<p_until and m.expires_at>statement_timestamp()
   and (p_thread is null or m.thread_key=p_thread)
 order by m.event_at,m.event_key offset least(greatest(coalesce(p_offset,0),0),3960) limit 41
$$;
revoke all on function public.revive_dispatch_replay_write(jsonb) from public,anon,authenticated;
revoke all on function public.revive_dispatch_replay_read(timestamptz,timestamptz,text,integer) from public,anon,authenticated;
grant execute on function public.revive_dispatch_replay_write(jsonb) to service_role;
grant execute on function public.revive_dispatch_replay_read(timestamptz,timestamptz,text,integer) to service_role;
-- pg_cron is installed in the current database; fail the transaction if the purge cannot be registered.
select cron.schedule('revive-dispatch-replay-purge','*/15 * * * *',
  'delete from revive_dispatch_replay_private.message where expires_at<=statement_timestamp()');
commit;
