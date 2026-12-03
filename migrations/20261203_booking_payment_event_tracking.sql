alter table public.bookings
  add column if not exists confirmation_sent_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancellation_reason text,
  add column if not exists confirmation_delivery_status text not null default 'pending';

-- Older records were created only after the customer confirmed the booking.
update public.bookings
set confirmation_sent_at = created_at
where confirmation_sent_at is null
  and status in ('confirmed','rescheduled','completed','cancelled','canceled');

update public.bookings
set confirmation_delivery_status = 'sent'
where confirmation_sent_at is not null and confirmation_delivery_status = 'pending';

update public.bookings
set cancelled_at = updated_at
where cancelled_at is null and status in ('cancelled','canceled');

create or replace view public.analytics_daily_funnel with(security_invoker=true) as
with c as (
  select (opened_at at time zone 'Asia/Riyadh')::date d,
         count(*)::int contacts,
         count(distinct customer_id)::int customers
  from public.contact_sessions group by 1
),
b as (
  select (confirmation_sent_at at time zone 'Asia/Riyadh')::date d,
         count(*)::int bookings,
         count(distinct customer_id)::int customers_booked,
         coalesce(sum(quoted_amount_sar),0)::numeric(12,2) quoted
  from public.bookings
  where confirmation_sent_at is not null
  group by 1
),
w as (
  select (cs.opened_at at time zone 'Asia/Riyadh')::date d,
         count(distinct cs.id)::int converted
  from public.contact_sessions cs
  join public.bookings bk on bk.contact_session_id=cs.id
  where bk.confirmation_sent_at is not null
  group by 1
),
x as (
  select (cancelled_at at time zone 'Asia/Riyadh')::date d,
         count(*)::int cancellations
  from public.bookings where cancelled_at is not null group by 1
)
select coalesce(c.d,b.d,x.d) report_date,
       coalesce(c.contacts,0) contact_sessions,
       coalesce(c.customers,0) unique_customers,
       coalesce(b.bookings,0) bookings_created,
       coalesce(b.customers_booked,0) customers_booked,
       coalesce(w.converted,0) converted_sessions,
       case when coalesce(c.contacts,0)=0 then 0
            else round(100.0*coalesce(w.converted,0)/c.contacts,1) end session_conversion_pct,
       coalesce(b.quoted,0)::numeric(12,2) quoted_sar,
       coalesce(x.cancellations,0) cancelled_bookings
from c
full join b on b.d=c.d
full join x on x.d=coalesce(c.d,b.d)
left join w on w.d=coalesce(c.d,b.d,x.d);

create or replace view public.analytics_service_sales with(security_invoker=true) as
with p as (
  select booking_id,sum(amount_sar)::numeric(12,2) paid
  from public.booking_payments group by booking_id
)
select b.booking_date report_date,
       coalesce(b.massage_type,'Unspecified') service,
       count(*)::int bookings,
       coalesce(sum(b.people_count),0)::int people_served,
       coalesce(sum(b.quoted_amount_sar),0)::numeric(12,2) quoted_sar,
       coalesce(sum(p.paid),0)::numeric(12,2) verified_paid_sar
from public.bookings b
left join p on p.booking_id=b.id
where b.booking_date is not null
  and b.confirmation_sent_at is not null
  and b.status not in('cancelled','canceled')
group by 1,2;

create or replace view public.analytics_customer_lifetime with(security_invoker=true) as
with c as (
  select customer_id,count(*)::int sessions,max(last_message_at) last_contact
  from public.contact_sessions group by customer_id
),
b as (
  select customer_id,
         count(*) filter(where confirmation_sent_at is not null and status not in('cancelled','canceled'))::int bookings,
         count(*) filter(where confirmation_sent_at is not null and status='completed')::int completed,
         count(*) filter(where cancelled_at is not null)::int cancelled_bookings,
         coalesce(sum(quoted_amount_sar) filter(where confirmation_sent_at is not null and status not in('cancelled','canceled')),0)::numeric(12,2) quoted,
         max(booking_date) filter(where confirmation_sent_at is not null) last_booking
  from public.bookings group by customer_id
),
p as (
  select bk.customer_id,coalesce(sum(pay.amount_sar),0)::numeric(12,2) paid
  from public.bookings bk
  join public.booking_payments pay on pay.booking_id=bk.id
  group by bk.customer_id
)
select cu.id customer_id,cu.phone,cu.name,cu.preferred_language,
       cu.created_at first_seen_at,coalesce(c.sessions,0) contact_sessions,
       coalesce(b.bookings,0) bookings,coalesce(b.completed,0) completed_bookings,
       coalesce(b.cancelled_bookings,0) cancelled_bookings,
       coalesce(b.quoted,0)::numeric(12,2) quoted_sar,
       coalesce(p.paid,0)::numeric(12,2) verified_paid_sar,
       c.last_contact last_contact_at,b.last_booking last_booking_date
from public.customers cu
left join c on c.customer_id=cu.id
left join b on b.customer_id=cu.id
left join p on p.customer_id=cu.id;

create or replace view public.analytics_therapist_sales with(security_invoker=true) as
with a as (
  select bt.booking_id,bt.therapist_id,t.name therapist,
         count(*) over(partition by bt.booking_id) therapist_count
  from public.booking_therapists bt
  join public.therapists t on t.id=bt.therapist_id
),
p as (
  select booking_id,sum(amount_sar)::numeric(12,2) paid
  from public.booking_payments group by booking_id
)
select b.booking_date report_date,a.therapist_id,a.therapist,
       count(distinct b.id)::int bookings,
       coalesce(sum(b.people_count::numeric/nullif(a.therapist_count,0)),0)::numeric(12,2) people_served,
       coalesce(sum(b.quoted_amount_sar/nullif(a.therapist_count,0)),0)::numeric(12,2) allocated_quote_sar,
       coalesce(sum(p.paid/nullif(a.therapist_count,0)),0)::numeric(12,2) allocated_paid_sar
from a
join public.bookings b on b.id=a.booking_id
left join p on p.booking_id=b.id
where b.booking_date is not null
  and b.confirmation_sent_at is not null
  and b.status not in('cancelled','canceled')
group by 1,2,3;

create or replace view public.analytics_nonbooking_contacts with(security_invoker=true) as
select a.customer_id,a.phone,a.name,a.preferred_language,a.contact_sessions,a.last_contact_at,
       latest.source_type,latest.source_id,latest.campaign_id
from public.analytics_customer_lifetime a
left join lateral (
  select s.source_type,s.source_id,s.campaign_id
  from public.contact_sessions s
  where s.customer_id=a.customer_id
  order by s.opened_at desc limit 1
) latest on true
where a.bookings=0 and a.contact_sessions>0;

create or replace view public.analytics_campaign_performance with(security_invoker=true) as
with sm as (
  select cs.id,cs.campaign_id,cs.source_id,cs.source_headline,cs.customer_id,
         (select count(*)::int from public.bookings b
          where b.contact_session_id=cs.id and b.confirmation_sent_at is not null) bookings,
         (select coalesce(sum(b.quoted_amount_sar),0)::numeric(12,2)
          from public.bookings b
          where b.contact_session_id=cs.id and b.confirmation_sent_at is not null) quoted
  from public.contact_sessions cs
)
select coalesce(mc.name,nullif(sm.source_headline,''),sm.source_id,'Unattributed') campaign,
       coalesce(mc.platform,'meta') platform,sm.source_id,
       count(*)::int contact_sessions,count(distinct sm.customer_id)::int unique_customers,
       sum(sm.bookings)::int bookings,coalesce(sum(sm.quoted),0)::numeric(12,2) quoted_sar,
       coalesce(mc.spend_sar,0)::numeric(12,2) spend_sar
from sm
left join public.marketing_campaigns mc on mc.id=sm.campaign_id
group by 1,2,3,mc.spend_sar;

create or replace view public.analytics_booking_operations with(security_invoker=true) as
select b.id,b.phone,b.customer_id,b.status,b.booking_date,b.booking_time,b.massage_type,
       b.duration,b.people_count,b.quoted_amount_sar,
       coalesce(string_agg(t.name,', ' order by t.name),'Unassigned') therapists
from public.bookings b
left join public.booking_therapists bt on bt.booking_id=b.id
left join public.therapists t on t.id=bt.therapist_id
where b.confirmation_sent_at is not null
  and b.status not in('cancelled','canceled')
group by b.id;
