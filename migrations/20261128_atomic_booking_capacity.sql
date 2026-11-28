create or replace function public.create_booking_if_available(
  p_customer_id uuid,
  p_phone text,
  p_massage_type text,
  p_duration integer,
  p_people_count integer,
  p_customer_gender text,
  p_therapist_gender text,
  p_booking_for text,
  p_gift_card boolean,
  p_add_ons text[],
  p_booking_date date,
  p_booking_time text,
  p_location_link text,
  p_address_type text,
  p_address_details text,
  p_assessment_answer text,
  p_amount_paid numeric
)
returns public.bookings
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_start_minute integer;
  v_used integer;
  v_booking public.bookings;
begin
  if p_booking_date is null
     or p_booking_time is null
     or p_duration is null
     or p_people_count is null
     or p_therapist_gender is null
     or p_booking_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or p_duration not in (60, 75, 90, 120)
     or p_people_count not between 1 and 2
     or p_therapist_gender not in ('male', 'female') then
    raise exception 'Invalid booking details' using errcode = '22023';
  end if;

  v_start_minute := (split_part(p_booking_time, ':', 1)::integer * 60)
                    + split_part(p_booking_time, ':', 2)::integer;

  -- Serialize capacity checks for this day and therapist gender so two
  -- simultaneous webhook requests cannot both claim the final capacity.
  perform pg_advisory_xact_lock(hashtext(p_booking_date::text), hashtext(p_therapist_gender));

  select coalesce(sum(coalesce(b.people_count, 1)), 0)::integer
    into v_used
    from public.bookings b
   where b.booking_date = p_booking_date
     and b.therapist_gender = p_therapist_gender
     and b.status in ('confirmed', 'rescheduled')
     and case when b.booking_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
              then (split_part(b.booking_time, ':', 1)::integer * 60
                    + split_part(b.booking_time, ':', 2)::integer) < v_start_minute + p_duration
              else false end
     and case when b.booking_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
              then (split_part(b.booking_time, ':', 1)::integer * 60
                    + split_part(b.booking_time, ':', 2)::integer)
                   + coalesce(nullif(b.duration, 0), 60) > v_start_minute
              else false end;

  if v_used + p_people_count > 2 then
    raise exception 'Requested time is no longer available' using errcode = '23P01';
  end if;

  insert into public.bookings (
    customer_id, phone, status, massage_type, duration, people_count,
    customer_gender, therapist_gender, booking_for, gift_card, add_ons,
    booking_date, booking_time, location_link, address_type, address_details,
    assessment_answer, amount_paid
  ) values (
    p_customer_id, p_phone, 'confirmed', p_massage_type, p_duration, p_people_count,
    p_customer_gender, p_therapist_gender, p_booking_for, coalesce(p_gift_card, false),
    coalesce(p_add_ons, '{}'::text[]), p_booking_date, p_booking_time,
    p_location_link, p_address_type, p_address_details, p_assessment_answer, p_amount_paid
  ) returning * into v_booking;

  return v_booking;
end;
$$;

create or replace function public.reschedule_booking_if_available(
  p_booking_id uuid,
  p_phone text,
  p_booking_date date,
  p_booking_time text
)
returns public.bookings
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_booking public.bookings;
  v_start_minute integer;
  v_used integer;
begin
  if p_booking_id is null
     or p_phone is null
     or p_booking_date is null
     or p_booking_time is null
     or p_booking_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'Invalid booking date or time' using errcode = '22023';
  end if;

  select * into v_booking
    from public.bookings
   where id = p_booking_id
     and phone = p_phone
     and status in ('confirmed', 'rescheduled')
   for update;

  if not found then
    raise exception 'Active booking was not found' using errcode = 'P0002';
  end if;

  v_start_minute := (split_part(p_booking_time, ':', 1)::integer * 60)
                    + split_part(p_booking_time, ':', 2)::integer;

  perform pg_advisory_xact_lock(hashtext(p_booking_date::text), hashtext(v_booking.therapist_gender));

  select coalesce(sum(coalesce(b.people_count, 1)), 0)::integer
    into v_used
    from public.bookings b
   where b.id <> p_booking_id
     and b.booking_date = p_booking_date
     and b.therapist_gender = v_booking.therapist_gender
     and b.status in ('confirmed', 'rescheduled')
     and case when b.booking_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
              then (split_part(b.booking_time, ':', 1)::integer * 60
                    + split_part(b.booking_time, ':', 2)::integer) < v_start_minute + coalesce(nullif(v_booking.duration, 0), 60)
              else false end
     and case when b.booking_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
              then (split_part(b.booking_time, ':', 1)::integer * 60
                    + split_part(b.booking_time, ':', 2)::integer)
                   + coalesce(nullif(b.duration, 0), 60) > v_start_minute
              else false end;

  if v_used + coalesce(v_booking.people_count, 1) > 2 then
    raise exception 'Requested time is no longer available' using errcode = '23P01';
  end if;

  update public.bookings
     set booking_date = p_booking_date,
         booking_time = p_booking_time,
         status = 'rescheduled',
         updated_at = now()
   where id = p_booking_id
  returning * into v_booking;

  return v_booking;
end;
$$;

revoke all on function public.create_booking_if_available(uuid, text, text, integer, integer, text, text, text, boolean, text[], date, text, text, text, text, text, numeric) from public, anon, authenticated;
revoke all on function public.reschedule_booking_if_available(uuid, text, date, text) from public, anon, authenticated;
grant execute on function public.create_booking_if_available(uuid, text, text, integer, integer, text, text, text, boolean, text[], date, text, text, text, text, text, numeric) to service_role;
grant execute on function public.reschedule_booking_if_available(uuid, text, date, text) to service_role;

