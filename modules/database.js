// modules/database.js

import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

export let supabase =
  supabaseUrl && supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey)
    : null;

export function setDatabaseClientForTests(client) {
  supabase = client;
}

function requireDatabase() {
  if (!supabase) {
    const error = new Error("Supabase is required; conversation state must not fall back to memory.");
    error.code = "DATABASE_NOT_CONFIGURED";
    throw error;
  }
  return supabase;
}

export async function getOrCreateCustomer(phone) {
  const db = requireDatabase();

  const { data: existing, error: lookupError } = await db
    .from("customers")
    .select("*")
    .eq("phone", phone)
    .maybeSingle();

  if (lookupError) throw lookupError;
  if (existing) return existing;

  const { data, error } = await db
    .from("customers")
    .insert([{ phone, conversation_mode: "ai" }])
    .select()
    .single();

  if (error?.code === "23505") {
    const { data: concurrentCustomer, error: retryError } = await db
      .from("customers")
      .select("*")
      .eq("phone", phone)
      .single();
    if (retryError) throw retryError;
    return concurrentCustomer;
  }
  if (error) {
    console.error("Create customer error:", error);
    throw error;
  }

  return data;
}

export async function getCustomerBookings(phone) {
  const db = requireDatabase();

  const { data, error } = await db
    .from("bookings")
    .select("*")
    .eq("phone", phone)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Load bookings error:", error);
    throw error;
  }

  return data || [];
}

export async function getAllActiveBookings(bookingDate = null) {
  const db = requireDatabase();
  let query = db
    .from("bookings")
    .select("*")
    .in("status", ["confirmed", "rescheduled"]);
  if (bookingDate) query = query.eq("booking_date", bookingDate);

  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map(mapDbBookingToLocal);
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
  const conversationState = customer.conversation_state || {};

  return {
    bookings: bookings.map(mapDbBookingToLocal),
    current: { ...conversationState, mode: customer.conversation_mode || conversationState.mode || "ai" },
    profile: {
      hasReceivedPromo: !!customer,
      totalBookings: bookings.length,
      customerSummary: customer?.customer_summary || "???? ????."
    }
  };
}

export async function saveMessageToDatabase(phone, role, message) {
  if (!message) return;
  const db = requireDatabase();

  const customer = await getOrCreateCustomer(phone);

  const { error } = await db.from("messages").insert([
    {
      customer_id: customer?.id || null,
      phone,
      role,
      message
    }
  ]);
  if (error) throw error;
}

export async function saveBookingToDatabase(phone, booking) {
  const db = requireDatabase();

  const customer = await getOrCreateCustomer(phone);

  const { data, error } = await db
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
    throw error;
  }

  return data;
}

export async function updateBookingStatusInDatabase(bookingId, status) {
  if (!bookingId) return;
  const db = requireDatabase();

  const { error } = await db
    .from("bookings")
    .update({
      status,
      updated_at: new Date().toISOString()
    })
    .eq("id", bookingId);
  if (error) throw error;
}

export async function updateBookingDateTimeInDatabase(bookingId, bookingDate, time) {
  if (!bookingId) return;
  const db = requireDatabase();

  const { error } = await db
    .from("bookings")
    .update({
      booking_date: bookingDate,
      booking_time: time,
      status: "rescheduled",
      updated_at: new Date().toISOString()
    })
    .eq("id", bookingId);
  if (error) throw error;
}

export async function updateBookingFieldsInDatabase(bookingId, fields = {}) {
  if (!bookingId) return;
  const db = requireDatabase();

  const { error } = await db
    .from("bookings")
    .update({
      ...fields,
      updated_at: new Date().toISOString()
    })
    .eq("id", bookingId);
  if (error) throw error;
}

export async function updateCustomerConversationMode(phone, mode) {
  const db = requireDatabase();

  const customer = await getOrCreateCustomer(phone);
  if (!customer) return;

  const { error } = await db
    .from("customers")
    .update({
      conversation_mode: mode,
      updated_at: new Date().toISOString()
    })
    .eq("phone", phone);
  if (error) throw error;
}

export async function saveConversationState(phone, user) {
  const db = requireDatabase();
  const customer = await getOrCreateCustomer(phone);
  const current = user?.current || {};
  const { error } = await db
    .from("customers")
    .update({
      conversation_mode: current.mode || "ai",
      conversation_state: current,
      updated_at: new Date().toISOString()
    })
    .eq("id", customer.id);
  if (error) throw error;
}

