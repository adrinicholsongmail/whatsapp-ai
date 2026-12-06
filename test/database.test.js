import test from "node:test";
import assert from "node:assert/strict";
import {
  loadUserStateFromDatabase,
  saveConversationState,
  getAllActiveBookings,
  saveBookingToDatabase,
  saveMessageToDatabase,
  updateBookingDateTimeInDatabase,
  markBookingConfirmationSent,
  markBookingConfirmationFailed,
  cancelBookingForCustomer,
  recordCustomerPaymentReceipt,
  setDatabaseClientForTests
} from "../modules/database.js";
import { handleIncomingMessage } from "../modules/bookingEngine.js";
import { setWaiaFetchForTests } from "../modules/waiaConnectClient.js";

function createFakeSupabase(rpcError = null) {
  const tables = {
    customers: [], bookings: [], messages: [], ai_learning_cases: [],
    contact_sessions: [], booking_therapists: [], booking_payments: [],
    marketing_campaigns: [], therapists: []
  };
  const rpcCalls = [];

  class Query {
    constructor(table) {
      this.table = table;
      this.filters = [];
      this.action = "select";
      this.payload = null;
      this.returning = false;
    }
    select() { this.returning = true; return this; }
    insert(rows) { this.action = "insert"; this.payload = rows; return this; }
    update(values) { this.action = "update"; this.payload = values; return this; }
    delete() { this.action = "delete"; return this; }
    eq(field, value) { this.filters.push([field, value]); return this; }
    in(field, values) { this.filters.push([field, values, "in"]); return this; }
    is(field, value) { this.filters.push([field, value, "is"]); return this; }
    order() { return this; }
    limit() { return this; }
    maybeSingle() { return this.execute(true); }
    single() { return this.execute(true); }
    then(resolve, reject) { return this.execute(false).then(resolve, reject); }
    async execute(single) {
      let records = tables[this.table];
      const matches = (row) => this.filters.every(([field, value, op]) =>
        op === "in" ? value.includes(row[field]) : op === "is" ? row[field] === value : row[field] === value
      );
      if (this.action === "insert") {
        records.push(...this.payload.map((row) => ({ id: `id-${records.length + 1}`, ...row })));
        const inserted = records.slice(-this.payload.length);
        return { data: single ? inserted[0] : inserted, error: null };
      }
      if (this.action === "update") {
        records = records.filter(matches);
        records.forEach((row) => Object.assign(row, this.payload));
        return { data: single ? records[0] : records, error: null };
      }
      if (this.action === "delete") {
        const removed = records.filter(matches);
        tables[this.table] = records.filter((row) => !matches(row));
        return { data: removed, error: null };
      }
      const selected = records.filter(matches);
      return { data: single ? selected[0] || null : selected, error: null };
    }
  }

  return {
    tables,
    rpcCalls,
    client: {
      from: (table) => new Query(table),
      async rpc(name, args) {
        rpcCalls.push({ name, args });
        if (name === "record_inbound_whatsapp_message") {
          const duplicate = args.p_provider_message_id && tables.messages.find((row) => row.provider_message_id === args.p_provider_message_id);
          if (duplicate) return { data: duplicate.contact_session_id, error: null };
          let customer = tables.customers.find((row) => row.phone === args.p_phone);
          if (!customer) {
            customer = { id: `customer-${tables.customers.length + 1}`, phone: args.p_phone };
            tables.customers.push(customer);
          }
          let session = tables.contact_sessions.find((row) => row.phone === args.p_phone);
          if (!session) {
            session = {
              id: `session-${tables.contact_sessions.length + 1}`,
              phone: args.p_phone,
              customer_id: customer.id,
              inbound_message_count: 0,
              source_id: args.p_referral?.source_id || null
            };
            tables.contact_sessions.push(session);
          }
          session.inbound_message_count += 1;
          tables.messages.push({
            id: `message-${tables.messages.length + 1}`,
            customer_id: customer.id,
            phone: args.p_phone,
            role: "customer",
            message: args.p_message,
            provider_message_id: args.p_provider_message_id,
            contact_session_id: session.id
          });
          return { data: session.id, error: null };
        }
        return { data: { id: "booking-from-rpc" }, error: rpcError };
      }
    }
  };
}

test("complaints and follow-ups alert only staff without replying or issuing a refund", async () => {
  const { tables, client } = createFakeSupabase();
  const phone = "whatsapp:+966500000006";
  const env = {
    WHATSAPP_PROVIDER: "waia_connect",
    WAIA_CONNECT_API_KEY: "wc_test_key",
    WAIA_CONNECT_CONNECTION_ID: "conn_test",
    HANDOFF_NOTIFICATION_TO: "+966500000099"
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  const outbound = [];
  Object.assign(process.env, env);
  setWaiaFetchForTests(async (_url, options) => {
    outbound.push(JSON.parse(options.body));
    return { ok: true, status: 202, json: async () => ({ id: "msg_test" }) };
  });
  setDatabaseClientForTests(client);
  try {
    await handleIncomingMessage(phone, { Body: "I want a refund" });
    assert.equal(outbound.length, 1);
    assert.equal(tables.customers[0].conversation_mode, "human");
    assert.equal(tables.ai_learning_cases[0].handoff_reason, "complaint_requires_verification");
    await handleIncomingMessage(phone, { Body: "The therapist never arrived on Friday." });
    assert.deepEqual(outbound.map((message) => message.to), ["966500000099", "966500000099"]);
    assert.match(outbound[0].text.body, /I want a refund/);
    assert.match(outbound[1].text.body, /The therapist never arrived on Friday/);
    assert.equal(tables.bookings.length, 0);
    assert.deepEqual(tables.messages.map((message) => message.role), ["customer", "customer"]);
  } finally {
    setDatabaseClientForTests(null);
    setWaiaFetchForTests(null);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("repeated unrelated questions do not create a handoff", async () => {
  const { tables, client } = createFakeSupabase();
  setDatabaseClientForTests(client);
  try {
    for (let i = 0; i < 2; i++) {
      await handleIncomingMessage("whatsapp:+966500000007", { Body: "What is Bitcoin?" });
      assert.equal(tables.messages.at(-1).message, "I can help with Revive massage services and bookings.");
    }
    assert.equal(tables.ai_learning_cases.length, 0);
  } finally {
    setDatabaseClientForTests(null);
  }
});

test("conversation state is stored and restored between independent loads", async () => {
  const { tables, client } = createFakeSupabase();
  setDatabaseClientForTests(client);
  try {
    const firstRequest = await loadUserStateFromDatabase("whatsapp:+966500000000");
    firstRequest.current = {
      mode: "human",
      started: true,
      step: "collecting_address",
      bookingDate: "2026-12-02"
    };
    await saveConversationState("whatsapp:+966500000000", firstRequest);

    const nextRequest = await loadUserStateFromDatabase("whatsapp:+966500000000");
    assert.deepEqual(nextRequest.current, firstRequest.current);
    assert.equal(tables.customers.length, 1);
    assert.equal(tables.customers[0].conversation_mode, "human");
  } finally {
    setDatabaseClientForTests(null);
  }
});

test("active bookings come from the database query, scoped to the requested day", async () => {
  const { tables, client } = createFakeSupabase();
  tables.bookings.push(
    { id: "booking-1", phone: "whatsapp:+966500000000", status: "confirmed", booking_date: "2026-12-02", booking_time: "14:00", therapist_gender: "female", people_count: 1 },
    { id: "booking-2", phone: "whatsapp:+966500000001", status: "cancelled", booking_date: "2026-12-02", booking_time: "15:00", therapist_gender: "female", people_count: 1 }
  );
  setDatabaseClientForTests(client);
  try {
    const bookings = await getAllActiveBookings("2026-12-02");
    assert.equal(bookings.length, 1);
    assert.equal(bookings[0].id, "booking-1");
    assert.equal(bookings[0].time, "14:00");
  } finally {
    setDatabaseClientForTests(null);
  }
});

test("separate webhook calls reload the same persisted customer session", async () => {
  const { tables, client } = createFakeSupabase();
  setDatabaseClientForTests(client);
  try {
    const phone = "whatsapp:+966500000002";
    await handleIncomingMessage(phone, { Body: "Hello" });
    const stateAfterFirstMessage = tables.customers[0].conversation_state;
    assert.equal(stateAfterFirstMessage.started, true);

    await handleIncomingMessage(phone, { Body: "I want to book" });
    assert.equal(tables.customers.length, 1);
    assert.equal(tables.customers[0].conversation_state.started, true);
    assert.equal(tables.messages.length, 4);
  } finally {
    setDatabaseClientForTests(null);
  }
});

test("booking creation and rescheduling use atomic Supabase database functions", async () => {
  const { rpcCalls, client } = createFakeSupabase();
  setDatabaseClientForTests(client);
  try {
    const booking = await saveBookingToDatabase("whatsapp:+966500000003", {
      status: "confirmed",
      type: "relaxation",
      duration: 90,
      peopleCount: 1,
      customerGender: "female",
      therapistGender: "female",
      bookingDate: "2026-12-02",
      time: "14:00",
      amountPaid: 200
    });
    assert.equal(booking.id, "booking-from-rpc");
    assert.equal(rpcCalls[0].name, "create_booking_if_available");
    assert.equal(rpcCalls[0].args.p_booking_time, "14:00");
    assert.equal(rpcCalls[0].args.p_amount_paid, null);

    await updateBookingDateTimeInDatabase("booking-id", "2026-12-03", "15:00", "whatsapp:+966500000003");
    assert.equal(rpcCalls[1].name, "reschedule_booking_if_available");
    assert.equal(rpcCalls[1].args.p_phone, "whatsapp:+966500000003");
  } finally {
    setDatabaseClientForTests(null);
  }
});

test("missing Supabase configuration fails closed instead of creating memory-only state", async () => {
  setDatabaseClientForTests(null);
  await assert.rejects(
    loadUserStateFromDatabase("whatsapp:+966500000004"),
    (error) => error.code === "DATABASE_NOT_CONFIGURED"
  );
});

test("database booking conflicts are surfaced as a slot-unavailable result", async () => {
  const { client } = createFakeSupabase({ code: "23P01", message: "Requested time is no longer available" });
  setDatabaseClientForTests(client);
  try {
    await assert.rejects(
      saveBookingToDatabase("whatsapp:+966500000005", {
        type: "relaxation",
        duration: 60,
        peopleCount: 1,
        therapistGender: "female",
        bookingDate: "2026-12-02",
        time: "14:00"
      }),
      (error) => error.code === "SLOT_UNAVAILABLE"
    );
  } finally {
    setDatabaseClientForTests(null);
  }
});

test("home visits, therapist matching, and profile requests get short policy replies", async () => {
  const { tables, client } = createFakeSupabase();
  setDatabaseClientForTests(client);
  try {
    const phone = "whatsapp:+966500000008";
    for (const [body, expected] of [
      ["Do I need to provide a massage table?", /bring everything/],
      ["Can you send a female therapist?", /female therapists serve women/],
      ["Send me photos of the girls", /What would you like to know/],
      ["Do you offer a happy ending?", /professional massage only/]
    ]) {
      await handleIncomingMessage(phone, { Body: body });
      assert.match(tables.messages.at(-1).message, expected);
    }
    assert.equal(tables.ai_learning_cases.length, 0);
  } finally {
    setDatabaseClientForTests(null);
  }
});

test("allowlisted staff can reply through the business sender and return the saved conversation to AI", async () => {
  const { tables, client } = createFakeSupabase();
  const customerPhone = "whatsapp:+966500000010";
  const staffPhone = "whatsapp:+966500000011";
  tables.customers.push({
    id: "customer-handoff",
    phone: customerPhone,
    conversation_mode: "human",
    conversation_state: { mode: "human", started: true, type: "relaxation", duration: 60, humanHandoffCaseId: "case-handoff" }
  });
  tables.ai_learning_cases.push({ id: "case-handoff", phone: customerPhone, human_response: null });
  setDatabaseClientForTests(client);
  const oldStaff = process.env.HANDOFF_STAFF_WHATSAPP;
  const oldUseTwilio = process.env.USE_TWILIO;
  const oldNodeEnv = process.env.NODE_ENV;
  process.env.HANDOFF_STAFF_WHATSAPP = "+966500000011";
  process.env.USE_TWILIO = "false";
  process.env.NODE_ENV = "test";
  try {
    await handleIncomingMessage("whatsapp:+966500000099", { Body: "!return +966500000010" });
    assert.equal(tables.customers[0].conversation_mode, "human");

    await handleIncomingMessage(staffPhone, {
      Body: "!reply +966500000010 | I confirmed the price with the coordinator."
    });
    assert.equal(tables.customers[0].conversation_mode, "human");
    assert.equal(tables.messages.at(-1).message, "I confirmed the price with the coordinator.");
    assert.equal(tables.customers[0].conversation_state.latestHumanResponse, "I confirmed the price with the coordinator.");

    await handleIncomingMessage(staffPhone, { Body: "!return +966500000010" });
    assert.equal(tables.customers[0].conversation_mode, "ai");
    assert.equal(tables.customers[0].conversation_state.type, "relaxation");
    assert.equal(tables.customers[0].conversation_state.duration, 60);
  } finally {
    setDatabaseClientForTests(null);
    if (oldStaff === undefined) delete process.env.HANDOFF_STAFF_WHATSAPP;
    else process.env.HANDOFF_STAFF_WHATSAPP = oldStaff;
    if (oldUseTwilio === undefined) delete process.env.USE_TWILIO;
    else process.env.USE_TWILIO = oldUseTwilio;
    if (oldNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldNodeEnv;
  }
});


test("inbound messages retain provider ID and ad referral in a contact-session RPC", async () => {
  const { tables, client, rpcCalls } = createFakeSupabase();
  setDatabaseClientForTests(client);
  try {
    await saveMessageToDatabase("whatsapp:+966500000012", "customer", "Hello Revive", {
      providerMessageId: "wamid.test.123",
      referral: { source_type: "ad", source_id: "meta-ad-1", headline: "Evening massage" }
    });
    const call = rpcCalls.find((entry) => entry.name === "record_inbound_whatsapp_message");
    assert.equal(call.args.p_provider_message_id, "wamid.test.123");
    assert.equal(call.args.p_referral.source_id, "meta-ad-1");
    assert.equal(tables.messages[0].message, "Hello Revive");
    assert.equal(tables.contact_sessions[0].source_id, "meta-ad-1");
    assert.equal(tables.contact_sessions[0].inbound_message_count, 1);
  } finally {
    setDatabaseClientForTests(null);
  }
});


test("booking confirmation is timestamped only after the outbound confirmation succeeds", async () => {
  const { tables, client } = createFakeSupabase();
  tables.bookings.push({ id: "booking-confirm", status: "confirmed", confirmation_sent_at: null });
  setDatabaseClientForTests(client);
  try {
    await markBookingConfirmationSent("booking-confirm");
    assert.ok(tables.bookings[0].confirmation_sent_at);
    assert.equal(tables.bookings[0].confirmation_delivery_status, "sent");
    assert.equal(tables.bookings[0].status, "confirmed");
  } finally {
    setDatabaseClientForTests(null);
  }
});

test("failed confirmation delivery is not counted as a confirmed booking", async () => {
  const { tables, client } = createFakeSupabase();
  tables.bookings.push({ id: "booking-failed", status: "confirmed", confirmation_sent_at: null });
  setDatabaseClientForTests(client);
  try {
    await markBookingConfirmationFailed("booking-failed");
    assert.equal(tables.bookings[0].confirmation_sent_at, null);
    assert.equal(tables.bookings[0].confirmation_delivery_status, "failed");
    assert.equal(tables.bookings[0].status, "confirmation_failed");
  } finally {
    setDatabaseClientForTests(null);
  }
});

test("customer confirmation of cancellation timestamps the cancellation on their own booking", async () => {
  const { tables, client } = createFakeSupabase();
  tables.bookings.push({
    id: "booking-cancel",
    phone: "whatsapp:+966500000010",
    status: "confirmed",
    confirmation_sent_at: "2026-12-02T12:00:00Z"
  });
  setDatabaseClientForTests(client);
  try {
    assert.equal(await cancelBookingForCustomer("booking-cancel", "whatsapp:+966500000010"), true);
    assert.equal(tables.bookings[0].status, "cancelled");
    assert.equal(tables.bookings[0].cancellation_reason, "customer_requested");
    assert.ok(tables.bookings[0].cancelled_at);
    assert.equal(await cancelBookingForCustomer("booking-cancel", "whatsapp:+966500000011"), false);
  } finally {
    setDatabaseClientForTests(null);
  }
});

test("payment receipt records the quoted amount only for one confirmed upcoming booking", async () => {
  const { tables, client } = createFakeSupabase();
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
  tables.bookings.push({
    id: "booking-receipt",
    phone: "whatsapp:+966500000012",
    status: "confirmed",
    confirmation_sent_at: new Date().toISOString(),
    booking_date: today,
    booking_time: "18:00",
    quoted_amount_sar: 200
  });
  setDatabaseClientForTests(client);
  try {
    const result = await recordCustomerPaymentReceipt("whatsapp:+966500000012", "wamid_receipt");
    assert.equal(result.amount, 200);
    assert.equal(result.bookingId, "booking-receipt");
    assert.equal(tables.booking_payments.length, 1);
    assert.equal(tables.booking_payments[0].amount_sar, 200);
    assert.equal(tables.booking_payments[0].method, "customer_receipt");
    assert.equal(tables.booking_payments[0].source_message_id, "wamid_receipt");
  } finally {
    setDatabaseClientForTests(null);
  }
});
