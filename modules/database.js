// modules/database.js

import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

export const supabase =
  supabaseUrl && supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey)
    : null;

export async function getOrCreateCustomer(phone) {
  if (!supabase) return null;

  const { data: existing } = await supabase
    .from("customers")
    .select("*")
    .eq("phone", phone)
    .maybeSingle();

  if (existing) return existing;

  const { data, error } = await supabase
    .from("customers")
    .insert([{ phone, conversation_mode: "ai" }])
    .select()
    .single();

  if (error) {
    console.error("Create customer error:", error);
    return null;
  }

  return data;
}

export async function getCustomerBookings(phone) {
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("bookings")
    .select("*")
    .eq("phone", phone)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Load bookings error:", error);
    return [];
  }

  return data || [];
}

export function mapDbBookingToLocal(b) {
  return {
    id: b.id,
    dbId: b.id,
    status: b.status,
    type: b.massage_type,
    duration: b.duration,
    peopleCount: b.people_count,
    customerGender: b.customer_gender,
    therapistGender: b.therapist_gender,
    bookingFor: b.booking_for,
    giftCard: b.gift_card,
    addOns: b.add_ons || [],
    bookingDate: b.booking_date,
    time: b.booking_time,
    location: b.location_link,
    addressType: b.address_type,
    addressDetails: b.address_details,
    assessmentAnswer: b.assessment_answer,
    amountPaid: b.amount_paid,
    date: b.created_at
  };
}

export async function loadUserStateFromDatabase(phone) {
  const customer = await getOrCreateCustomer(phone);
  const bookings = await getCustomerBookings(phone);

  return {
    bookings: bookings.map(mapDbBookingToLocal),
    current: {
      mode: customer?.conversation_mode || "ai"
    },
    profile: {
      hasReceivedPromo: !!customer,
      totalBookings: bookings.length,
      customerSummary: customer?.customer_summary || "عميل جديد."
    }
  };
}

export async function saveMessageToDatabase(phone, role, message) {
  if (!supabase || !message) return;

  const customer = await getOrCreateCustomer(phone);

  await supabase.from("messages").insert([
    {
      customer_id: customer?.id || null,
      phone,
      role,
      message
    }
  ]);
}

export async function saveBookingToDatabase(phone, booking) {
  if (!supabase) return null;

  const customer = await getOrCreateCustomer(phone);

  const { data, error } = await supabase
    .from("bookings")
    .insert([
      {
        customer_id: customer?.id || null,
        phone,
        status: booking.status,
        massage_type: booking.type,
        duration: Number(booking.duration),
        people_count: Number(booking.peopleCount || 1),
        customer_gender: booking.customerGender,
        therapist_gender: booking.therapistGender,
        booking_for: booking.bookingFor,
        gift_card: booking.giftCard || false,
        add_ons: booking.addOns || [],
        booking_date: booking.bookingDate,
        booking_time: booking.time,
        location_link: booking.location,
        address_type: booking.addressType,
        address_details: booking.addressDetails,
        assessment_answer: booking.assessmentAnswer,
        amount_paid: booking.amountPaid
      }
    ])
    .select()
    .single();

  if (error) {
    console.error("Save booking error:", error);
    return null;
  }

  return data;
}

export async function updateBookingStatusInDatabase(bookingId, status) {
  if (!supabase || !bookingId) return;

  await supabase
    .from("bookings")
    .update({
      status,
      updated_at: new Date().toISOString()
    })
    .eq("id", bookingId);
}

export async function updateBookingDateTimeInDatabase(bookingId, bookingDate, time) {
  if (!supabase || !bookingId) return;

  await supabase
    .from("bookings")
    .update({
      booking_date: bookingDate,
      booking_time: time,
      status: "rescheduled",
      updated_at: new Date().toISOString()
    })
    .eq("id", bookingId);
}

export async function updateBookingFieldsInDatabase(bookingId, fields = {}) {
  if (!supabase || !bookingId) return;

  await supabase
    .from("bookings")
    .update({
      ...fields,
      updated_at: new Date().toISOString()
    })
    .eq("id", bookingId);
}

export async function updateCustomerConversationMode(phone, mode) {
  if (!supabase) return;

  const customer = await getOrCreateCustomer(phone);
  if (!customer) return;

  await supabase
    .from("customers")
    .update({
      conversation_mode: mode,
      updated_at: new Date().toISOString()
    })
    .eq("phone", phone);
}