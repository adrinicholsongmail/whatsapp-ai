import test from "node:test";
import assert from "node:assert/strict";
import {
  loadUserStateFromDatabase,
  saveConversationState,
  getAllActiveBookings,
  setDatabaseClientForTests
} from "../modules/database.js";
import { handleIncomingMessage } from "../modules/bookingEngine.js";

function createFakeSupabase() {
  const tables = { customers: [], bookings: [], messages: [] };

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
    eq(field, value) { this.filters.push([field, value]); return this; }
    in(field, values) { this.filters.push([field, values, "in"]); return this; }
    order() { return this; }
    maybeSingle() { return this.execute(true); }
    single() { return this.execute(true); }
    then(resolve, reject) { return this.execute(false).then(resolve, reject); }
    async execute(single) {
      let records = tables[this.table];
      const matches = (row) => this.filters.every(([field, value, op]) =>
        op === "in" ? value.includes(row[field]) : row[field] === value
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
      const selected = records.filter(matches);
      return { data: single ? selected[0] || null : selected, error: null };
    }
  }

  return { tables, client: { from: (table) => new Query(table) } };
}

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

