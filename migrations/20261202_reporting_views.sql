create or replace view public.analytics_therapist_sales with(security_invoker=true) as
with a as(
 select bt.booking_id,bt.therapist_id,t.name therapist,count(*) over(partition by bt.booking_id) therapist_count
 from public.booking_therapists bt join public.therapists t on t.id=bt.therapist_id
),
p as(select booking_id,sum(amount_sar)::numeric(12,2) paid from public.booking_payments group by booking_id)
select b.booking_date report_date,a.therapist_id,a.therapist,count(distinct b.id)::int bookings,
 coalesce(sum(b.people_count::numeric/nullif(a.therapist_count,0)),0)::numeric(12,2) people_served,
 coalesce(sum(b.quoted_amount_sar/nullif(a.therapist_count,0)),0)::numeric(12,2) allocated_quote_sar,
 coalesce(sum(p.paid/nullif(a.therapist_count,0)),0)::numeric(12,2) allocated_paid_sar
from a join public.bookings b on b.id=a.booking_id left join p on p.booking_id=b.id
where b.booking_date is not null and b.status not in('cancelled','canceled') group by 1,2,3;

create or replace view public.analytics_nonbooking_contacts with(security_invoker=true) as
select a.customer_id,a.phone,a.name,a.preferred_language,a.contact_sessions,a.last_contact_at,
 latest.source_type,latest.source_id,latest.campaign_id
from public.analytics_customer_lifetime a
left join lateral(
 select s.source_type,s.source_id,s.campaign_id from public.contact_sessions s
 where s.customer_id=a.customer_id order by s.opened_at desc limit 1
) latest on true
where a.bookings=0 and a.contact_sessions>0;

create or replace view public.analytics_campaign_performance with(security_invoker=true) as
with sm as(
 select cs.id,cs.campaign_id,cs.source_id,cs.source_headline,cs.customer_id,
  (select count(*)::int from public.bookings b where b.contact_session_id=cs.id and b.status not in('cancelled','canceled')) bookings,
  (select coalesce(sum(b.quoted_amount_sar),0)::numeric(12,2) from public.bookings b where b.contact_session_id=cs.id and b.status not in('cancelled','canceled')) quoted
 from public.contact_sessions cs
)
select coalesce(mc.name,nullif(sm.source_headline,''),sm.source_id,'Unattributed') campaign,
 coalesce(mc.platform,'meta') platform,sm.source_id,count(*)::int contact_sessions,
 count(distinct sm.customer_id)::int unique_customers,sum(sm.bookings)::int bookings,
 coalesce(sum(sm.quoted),0)::numeric(12,2) quoted_sar,coalesce(mc.spend_sar,0)::numeric(12,2) spend_sar
from sm left join public.marketing_campaigns mc on mc.id=sm.campaign_id
group by 1,2,3,mc.spend_sar;

create or replace view public.analytics_booking_operations with(security_invoker=true) as
select b.id,b.phone,b.customer_id,b.status,b.booking_date,b.booking_time,b.massage_type,
 b.duration,b.people_count,b.quoted_amount_sar,
 coalesce(string_agg(t.name,', ' order by t.name),'Unassigned') therapists
from public.bookings b left join public.booking_therapists bt on bt.booking_id=b.id
left join public.therapists t on t.id=bt.therapist_id
where b.status not in('cancelled','canceled')
group by b.id;

revoke all on public.analytics_therapist_sales,public.analytics_nonbooking_contacts,public.analytics_campaign_performance,public.analytics_booking_operations from public,anon,authenticated;
grant select on public.analytics_therapist_sales,public.analytics_nonbooking_contacts,public.analytics_campaign_performance,public.analytics_booking_operations to service_role;