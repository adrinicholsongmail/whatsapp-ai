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

export async function getDailyTherapistCapacity(date, gender) {
  const { data, error } = await requireDatabase().rpc("revive_daily_capacity", {
    p_date: date, p_gender: gender
  });
  if (error) throw error;
  return data;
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
    amountPaid: b.quoted_amount_sar ?? b.amount_paid,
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
      customerSummary: customer?.customer_summary || "عميل جديد."
    }
  };
}

export async function saveMessageToDatabase(phone, role, message, metadata = {}) {
  if (!message) return;
  const db = requireDatabase();

  if (role === "customer") {
    const { error } = await db.rpc("record_inbound_whatsapp_message", {
      p_phone: phone,
      p_message: message,
      p_provider_message_id: metadata.providerMessageId || null,
      p_referral: metadata.referral || {}
    });
    if (error) throw error;
    return;
  }

  const customer = await getOrCreateCustomer(phone);
  const { error } = await db.from("messages").insert([{
    customer_id: customer?.id || null,
    phone,
    role,
    message,
    provider_message_id: metadata.providerMessageId || null,
    contact_session_id: metadata.contactSessionId || null
  }]);
  if (error?.code === "23505" && metadata.providerMessageId) return;
  if (error) throw error;
}

export async function updateCustomerProfile(phone, name, language) {
  const db = requireDatabase();
  const customer = await getOrCreateCustomer(phone);
  const updates = { updated_at: new Date().toISOString() };
  if (name) updates.name = String(name).trim().slice(0, 100);
  if (language === "ar" || language === "en") updates.preferred_language = language;
  const { error } = await db.from("customers").update(updates).eq("id", customer.id);
  if (error) throw error;
}

export async function assignTherapistsToBooking(bookingId, therapistNames, staffPhone) {
  const db = requireDatabase();
  const requested = [...new Set(therapistNames.map((name) => String(name).trim()).filter(Boolean))];
  if (!bookingId || !requested.length) throw new Error("Booking and therapist names are required.");
  const { data: roster, error: rosterError } = await db.from("therapists")
    .select("id,name,gender,weekly_day_off").eq("active", true);
  if (rosterError) throw rosterError;
  const assigned = requested.map((name) => roster.find((row) => row.name.toLowerCase() === name.toLowerCase()));
  if (assigned.some((row) => !row)) {
    const error = new Error("One or more therapist names do not match the active roster.");
    error.code = "THERAPIST_NOT_FOUND";
    throw error;
  }
  const { data: booking, error: bookingError } = await db.from("bookings")
    .select("id,therapist_gender,booking_date,people_count").eq("id", bookingId).maybeSingle();
  if (bookingError) throw bookingError;
  if (!booking) {
    const error = new Error("Booking was not found.");
    error.code = "BOOKING_NOT_FOUND";
    throw error;
  }
  if (assigned.length > Number(booking.people_count || 1)) {
    const error = new Error("There cannot be more therapist assignments than booked people.");
    error.code = "ASSIGNMENT_COUNT_MISMATCH";
    throw error;
  }
  const appointmentDay = booking.booking_date ? new Date(`${booking.booking_date}T12:00:00Z`).getUTCDay() : null;
  if (assigned.some((row) => row.gender !== booking.therapist_gender ||
      (row.weekly_day_off !== null && row.weekly_day_off === appointmentDay))) {
    const error = new Error("Therapist gender or day off does not match this appointment.");
    error.code = "THERAPIST_UNAVAILABLE";
    throw error;
  }
  const { error: deleteError } = await db.from("booking_therapists").delete().eq("booking_id", bookingId);
  if (deleteError) throw deleteError;
  const { error } = await db.from("booking_therapists").insert(
    assigned.map((row) => ({ booking_id: bookingId, therapist_id: row.id, assigned_by_phone: staffPhone }))
  );
  if (error) throw error;
  return assigned.map((row) => row.name);
}

export async function markBookingCompleted(bookingId) {
  const db = requireDatabase();
  const { error } = await db.from("bookings").update({
    status: "completed",
    updated_at: new Date().toISOString()
  }).eq("id", bookingId);
  if (error) throw error;
}

export async function saveMarketingCampaign({ sourceId, name, startDate, endDate, spendSar, notes }) {
  const db = requireDatabase();
  const values = {
    external_source_id: sourceId,
    platform: "meta",
    name: String(name || "").trim().slice(0, 120),
    start_date: startDate || null,
    end_date: endDate || null,
    spend_sar: Number(spendSar),
    notes: notes || null
  };
  if (!values.external_source_id || !values.name || !Number.isFinite(values.spend_sar) || values.spend_sar < 0) {
    throw new Error("Campaign source ID, name, and valid spend are required.");
  }
  const { data, error } = await db.from("marketing_campaigns")
    .upsert(values, { onConflict: "external_source_id" }).select().single();
  if (error) throw error;
  return data;
}

export async function getStaffBookings(bookingDate) {
  const { data, error } = await requireDatabase()
    .from("analytics_booking_operations")
    .select("id,phone,status,booking_date,booking_time,massage_type,duration,people_count,quoted_amount_sar,therapists")
    .eq("booking_date", bookingDate)
    .order("booking_time")
    .limit(15);
  if (error) throw error;
  return data || [];
}

export async function getAnalyticsReport(startDate, endDate) {
  const db = requireDatabase();
  const [funnelResult, serviceResult, therapistResult] = await Promise.all([
    db.from("analytics_daily_funnel").select("*").gte("report_date", startDate).lte("report_date", endDate).order("report_date"),
    db.from("analytics_service_sales").select("*").gte("report_date", startDate).lte("report_date", endDate).order("report_date"),
    db.from("analytics_therapist_sales").select("*").gte("report_date", startDate).lte("report_date", endDate).order("report_date")
  ]);
  const failure = funnelResult.error || serviceResult.error || therapistResult.error;
  if (failure) throw failure;
  return { funnel: funnelResult.data || [], services: serviceResult.data || [], therapists: therapistResult.data || [] };
}

export async function recordBookingPayment({ bookingId, amount, method, staffPhone, sourceMessageId }) {
  const db = requireDatabase();
  const parsedAmount = Number(amount);
  const cleanMethod = String(method || "").trim().slice(0, 40);
  if (!bookingId || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || !cleanMethod || !staffPhone) {
    throw new Error("Booking, positive amount, payment method, and staff number are required.");
  }
  const { data: booking, error: bookingError } = await db.from("bookings").select("id").eq("id", bookingId).maybeSingle();
  if (bookingError) throw bookingError;
  if (!booking) {
    const error = new Error("Booking was not found.");
    error.code = "BOOKING_NOT_FOUND";
    throw error;
  }
  const { data, error } = await db.from("booking_payments").insert([{
    booking_id: bookingId,
    amount_sar: parsedAmount,
    method: cleanMethod,
    recorded_by_phone: staffPhone,
    source_message_id: sourceMessageId || null
  }]).select().single();
  if (error?.code === "23505" && sourceMessageId) return { duplicate: true };
  if (error) throw error;
  return data;
}

export async function saveBookingToDatabase(phone, booking) {
  const db = requireDatabase();

  const customer = await getOrCreateCustomer(phone);
  const { data, error } = await db.rpc("create_booking_if_available", {
    p_customer_id: customer.id,
    p_phone: phone,
    p_massage_type: booking.type ?? null,
    p_duration: Number(booking.duration),
    p_people_count: Number(booking.peopleCount || 1),
    p_customer_gender: booking.customerGender ?? null,
    p_therapist_gender: booking.therapistGender ?? null,
    p_booking_for: booking.bookingFor ?? null,
    p_gift_card: Boolean(booking.giftCard),
    p_add_ons: booking.addOns || [],
    p_booking_date: booking.bookingDate,
    p_booking_time: booking.time,
    p_location_link: booking.location ?? null,
    p_address_type: booking.addressType ?? null,
    p_address_details: booking.addressDetails ?? null,
    p_assessment_answer: booking.assessmentAnswer ?? null,
    p_amount_paid: null
  });

  if (error) {
    if (error.code === "23P01") error.code = "SLOT_UNAVAILABLE";
    console.error("Save booking error:", error);
    throw error;
  }

  const savedBooking = Array.isArray(data) ? data[0] : data;
  if (savedBooking?.id) {
    const { data: session, error: sessionError } = await db
      .from("contact_sessions")
      .select("id")
      .eq("phone", phone)
      .order("last_message_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (sessionError) throw sessionError;
    const { error: analyticsError } = await db
      .from("bookings")
      .update({
        contact_session_id: session?.id || null,
        quoted_amount_sar: booking.amountPaid ?? null,
        updated_at: new Date().toISOString()
      })
      .eq("id", savedBooking.id);
    if (analyticsError) throw analyticsError;
  }
  return savedBooking;
}

export async function markBookingConfirmationSent(bookingId) {
  if (!bookingId) throw new Error("Booking ID is required.");
  const now = new Date().toISOString();
  const { error } = await requireDatabase().from("bookings").update({
    status: "confirmed",
    confirmation_sent_at: now,
    confirmation_delivery_status: "sent",
    updated_at: now
  }).eq("id", bookingId);
  if (error) throw error;
}

export async function markBookingConfirmationFailed(bookingId) {
  if (!bookingId) return;
  const now = new Date().toISOString();
  const { error } = await requireDatabase().from("bookings").update({
    status: "confirmation_failed",
    confirmation_delivery_status: "failed",
    updated_at: now
  }).eq("id", bookingId).is("confirmation_sent_at", null);
  if (error) throw error;
}

export async function cancelBookingForCustomer(bookingId, phone) {
  if (!bookingId || !phone) throw new Error("Booking and customer phone are required.");
  const now = new Date().toISOString();
  const { data, error } = await requireDatabase().from("bookings")
    .update({
      status: "cancelled",
      cancelled_at: now,
      cancellation_reason: "customer_requested",
      updated_at: now
    })
    .eq("id", bookingId)
    .eq("phone", phone)
    .in("status", ["confirmed", "rescheduled"])
    .not("confirmation_sent_at", "is", null)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  return Boolean(data?.id);
}

export async function recordCustomerPaymentReceipt(phone, sourceMessageId) {
  if (!phone || !sourceMessageId) return { needsReview: true, reason: "missing_receipt_id" };
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
  const bookings = (await getCustomerBookings(phone))
    .filter((booking) =>
      ["confirmed", "rescheduled"].includes(booking.status) &&
      booking.confirmation_sent_at &&
      booking.booking_date >= today &&
      Number(booking.quoted_amount_sar) > 0
    )
    .sort((a, b) => String(a.booking_date).localeCompare(String(b.booking_date)) ||
      String(a.booking_time).localeCompare(String(b.booking_time)));
  if (bookings.length !== 1) {
    return { needsReview: true, reason: bookings.length ? "multiple_active_bookings" : "no_matching_booking" };
  }
  const booking = bookings[0];
  const result = await recordBookingPayment({
    bookingId: booking.id,
    amount: booking.quoted_amount_sar,
    method: "customer_receipt",
    staffPhone: phone,
    sourceMessageId
  });
  return { ...result, bookingId: booking.id, amount: Number(booking.quoted_amount_sar) };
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

export async function updateBookingDateTimeInDatabase(bookingId, bookingDate, time, phone) {
  if (!bookingId) return;
  const db = requireDatabase();
  const { error } = await db.rpc("reschedule_booking_if_available", {
    p_booking_id: bookingId,
    p_phone: phone,
    p_booking_date: bookingDate,
    p_booking_time: time
  });
  if (error?.code === "23P01") error.code = "SLOT_UNAVAILABLE";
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

export async function claimWhatsAppWebhookEvent(eventId, eventType) {
  const { data, error } = await requireDatabase().rpc("claim_whatsapp_webhook_event", {
    p_event_id: eventId,
    p_event_type: eventType
  });
  if (error) throw error;
  return data === true;
}

export async function finishWhatsAppWebhookEvent(eventId, status, errorCode = null) {
  const { error } = await requireDatabase().rpc("finish_whatsapp_webhook_event", {
    p_event_id: eventId,
    p_status: status,
    p_error: errorCode
  });
  if (error) throw error;
}
