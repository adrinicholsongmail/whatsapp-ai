-- Reporting foundation. Quoted prices and collected payments are stored separately.
alter table public.messages add column if not exists provider_message_id text;
alter table public.messages add column if not exists contact_session_id uuid;
create unique index if not exists messages_provider_message_id_uidx on public.messages(provider_message_id) where provider_message_id is not null;

create table if not exists public.marketing_campaigns (
 id uuid primary key default gen_random_uuid(),
 external_source_id text unique,
 platform text not null default 'meta',
 name text not null,
 start_date date,
 end_date date,
 spend_sar numeric(12,2) check (spend_sar is null or spend_sar >= 0),
 notes text,
 created_at timestamptz not null default now()
);

create table if not exists public.contact_sessions (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references public.customers(id) on delete cascade,
 phone text not null,
 opened_at timestamptz not null default now(),
 last_message_at timestamptz not null default now(),
 inbound_message_count integer not null default 1 check(inbound_message_count > 0),
 first_message_id text,
 source_type text,
 source_id text,
 source_url text,
 source_headline text,
 source_body text,
 campaign_id uuid references public.marketing_campaigns(id) on delete set null
);
create index if not exists contact_sessions_phone_time_idx on public.contact_sessions(phone,last_message_at desc);
alter table public.messages add constraint messages_contact_session_id_fkey foreign key(contact_session_id) references public.contact_sessions(id) on delete set null;

alter table public.bookings add column if not exists contact_session_id uuid references public.contact_sessions(id) on delete set null;
alter table public.bookings add column if not exists quoted_amount_sar numeric(12,2) check(quoted_amount_sar is null or quoted_amount_sar >= 0);
update public.bookings set quoted_amount_sar=amount_paid where quoted_amount_sar is null and amount_paid is not null;

create table if not exists public.booking_therapists (
 booking_id uuid not null references public.bookings(id) on delete cascade,
 therapist_id bigint not null references public.therapists(id) on delete restrict,
 assigned_at timestamptz not null default now(),
 assigned_by_phone text,
 primary key(booking_id,therapist_id)
);
create table if not exists public.booking_payments (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null references public.bookings(id) on delete cascade,
 amount_sar numeric(12,2) not null check(amount_sar>0),
 method text not null,
 recorded_by_phone text not null,
 source_message_id text unique,
 paid_at timestamptz not null default now()
);

create or replace function public.record_inbound_whatsapp_message(p_phone text,p_message text,p_provider_message_id text default null,p_referral jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_customer uuid; v_session uuid; v_campaign uuid; v_msg uuid; v_source text:=nullif(p_referral->>'source_id','');
begin
 if p_phone is null or p_message is null or length(p_message)=0 then raise exception 'Invalid inbound message' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtext(p_phone));
 if p_provider_message_id is not null then
  select contact_session_id into v_session from public.messages where provider_message_id=p_provider_message_id limit 1;
  if found then return v_session; end if;
 end if;
 insert into public.customers(phone,conversation_mode,updated_at) values(p_phone,'ai',now())
 on conflict(phone) do update set updated_at=now() returning id into v_customer;
 if v_source is not null then select id into v_campaign from public.marketing_campaigns where external_source_id=v_source limit 1; end if;
 select id into v_session from public.contact_sessions where phone=p_phone and last_message_at>=now()-interval '24 hours' order by last_message_at desc limit 1 for update;
 if v_session is null then
  insert into public.contact_sessions(customer_id,phone,opened_at,last_message_at,inbound_message_count,first_message_id,source_type,source_id,source_url,source_headline,source_body,campaign_id)
  values(v_customer,p_phone,now(),now(),1,p_provider_message_id,nullif(p_referral->>'source_type',''),v_source,nullif(p_referral->>'source_url',''),nullif(p_referral->>'headline',''),nullif(p_referral->>'body',''),v_campaign) returning id into v_session;
 else
  update public.contact_sessions set last_message_at=now(),inbound_message_count=inbound_message_count+1,
   source_type=coalesce(source_type,nullif(p_referral->>'source_type','')),source_id=coalesce(source_id,v_source),
   source_url=coalesce(source_url,nullif(p_referral->>'source_url','')),source_headline=coalesce(source_headline,nullif(p_referral->>'headline','')),
   source_body=coalesce(source_body,nullif(p_referral->>'body','')),campaign_id=coalesce(campaign_id,v_campaign) where id=v_session;
 end if;
 insert into public.messages(customer_id,phone,role,message,provider_message_id,contact_session_id)
 values(v_customer,p_phone,'customer',p_message,p_provider_message_id,v_session)
 on conflict(provider_message_id) where provider_message_id is not null do nothing returning id into v_msg;
 return v_session;
end; $$;
revoke all on function public.record_inbound_whatsapp_message(text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.record_inbound_whatsapp_message(text,text,text,jsonb) to service_role;

create or replace view public.analytics_daily_funnel with(security_invoker=true) as
with c as(select(opened_at at time zone 'Asia/Riyadh')::date d,count(*)::int contacts,count(distinct customer_id)::int customers from public.contact_sessions group by 1),
b as(select(created_at at time zone 'Asia/Riyadh')::date d,count(*)::int bookings,count(distinct customer_id)::int customers_booked,coalesce(sum(quoted_amount_sar),0)::numeric(12,2) quoted from public.bookings group by 1),
w as(select(cs.opened_at at time zone 'Asia/Riyadh')::date d,count(distinct cs.id)::int converted from public.contact_sessions cs join public.bookings bk on bk.contact_session_id=cs.id where bk.status not in('cancelled','canceled') group by 1)
select coalesce(c.d,b.d) report_date,coalesce(c.contacts,0) contact_sessions,coalesce(c.customers,0) unique_customers,coalesce(b.bookings,0) bookings_created,
coalesce(b.customers_booked,0) customers_booked,coalesce(w.converted,0) converted_sessions,
case when coalesce(c.contacts,0)=0 then 0 else round(100.0*coalesce(w.converted,0)/c.contacts,1) end session_conversion_pct,
coalesce(b.quoted,0)::numeric(12,2) quoted_sar from c full join b on b.d=c.d left join w on w.d=coalesce(c.d,b.d);

create or replace view public.analytics_service_sales with(security_invoker=true) as
with p as(select booking_id,sum(amount_sar)::numeric(12,2) paid from public.booking_payments group by booking_id)
select b.booking_date report_date,coalesce(b.massage_type,'Unspecified') service,count(*)::int bookings,
coalesce(sum(b.people_count),0)::int people_served,coalesce(sum(b.quoted_amount_sar),0)::numeric(12,2) quoted_sar,
coalesce(sum(p.paid),0)::numeric(12,2) verified_paid_sar
from public.bookings b left join p on p.booking_id=b.id
where b.booking_date is not null and b.status not in('cancelled','canceled') group by 1,2;

create or replace view public.analytics_customer_lifetime with(security_invoker=true) as
with c as(select customer_id,count(*)::int sessions,max(last_message_at) last_contact from public.contact_sessions group by customer_id),
b as(select customer_id,count(*) filter(where status not in('cancelled','canceled'))::int bookings,
count(*) filter(where status='completed')::int completed,coalesce(sum(quoted_amount_sar) filter(where status not in('cancelled','canceled')),0)::numeric(12,2) quoted,max(booking_date) last_booking from public.bookings group by customer_id),
p as(select bk.customer_id,coalesce(sum(pay.amount_sar),0)::numeric(12,2) paid from public.bookings bk join public.booking_payments pay on pay.booking_id=bk.id group by bk.customer_id)
select cu.id customer_id,cu.phone,cu.name,cu.preferred_language,cu.created_at first_seen_at,coalesce(c.sessions,0) contact_sessions,
coalesce(b.bookings,0) bookings,coalesce(b.completed,0) completed_bookings,coalesce(b.quoted,0)::numeric(12,2) quoted_sar,
coalesce(p.paid,0)::numeric(12,2) verified_paid_sar,c.last_contact last_contact_at,b.last_booking last_booking_date
from public.customers cu left join c on c.customer_id=cu.id left join b on b.customer_id=cu.id left join p on p.customer_id=cu.id;

alter table public.marketing_campaigns enable row level security;
alter table public.contact_sessions enable row level security;
alter table public.booking_therapists enable row level security;
alter table public.booking_payments enable row level security;
revoke all on public.marketing_campaigns,public.contact_sessions,public.booking_therapists,public.booking_payments from public,anon,authenticated;
grant select,insert,update,delete on public.marketing_campaigns,public.contact_sessions,public.booking_therapists,public.booking_payments to service_role;
grant select,insert,update on public.messages,public.bookings to service_role;
revoke all on public.analytics_daily_funnel,public.analytics_service_sales,public.analytics_customer_lifetime from public,anon,authenticated;
grant select on public.analytics_daily_funnel,public.analytics_service_sales,public.analytics_customer_lifetime to service_role;