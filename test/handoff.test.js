import test from "node:test";
import assert from "node:assert/strict";
import { isAuthorizedStaff, isStaffWindowPing, handleStaffCommand, parseStaffCommand, sendHandoffAlert, formatHandoffAlert } from "../modules/HandoffManager.js";
import { setWaiaFetchForTests } from "../modules/waiaConnectClient.js";

test("staff commands require an explicit phone number and command shape", () => {
  const oldStaff = process.env.HANDOFF_STAFF_WHATSAPP;
  process.env.HANDOFF_STAFF_WHATSAPP = "+966500000001, +966500000002";
  try {
    assert.equal(isAuthorizedStaff("whatsapp:+966500000001"), true);
    assert.equal(isAuthorizedStaff("whatsapp:+966500000003"), false);
    assert.deepEqual(parseStaffCommand("!reply +966500000010 | I checked the booking."), {
      type: "reply",
      customer: "whatsapp:+966500000010",
      message: "I checked the booking."
    });
    assert.deepEqual(parseStaffCommand("!return +966500000010"), {
      type: "return",
      customer: "whatsapp:+966500000010"
    });
    assert.equal(parseStaffCommand("!return all"), null);
    assert.deepEqual(parseStaffCommand("!assign 12345678-1234-1234-1234-123456789012 | Daisy, James"), {
      type: "assign", bookingId: "12345678-1234-1234-1234-123456789012", names: ["Daisy", "James"]
    });
    assert.deepEqual(parseStaffCommand("!paid 12345678-1234-1234-1234-123456789012 | 150 | cash"), {
      type: "paid", bookingId: "12345678-1234-1234-1234-123456789012", amount: 150, method: "cash"
    });
    assert.deepEqual(parseStaffCommand("!report month"), { type: "report", period: "month" });
    assert.deepEqual(parseStaffCommand("!bookings today"), { type: "bookings_today" });
    assert.deepEqual(parseStaffCommand("!campaign meta-123 | December | 2026-12-01 | 2026-12-31 | 500"), {
      type: "campaign", sourceId: "meta-123", name: "December",
      startDate: "2026-12-01", endDate: "2026-12-31", spend: 500
    });
  } finally {
    if (oldStaff === undefined) delete process.env.HANDOFF_STAFF_WHATSAPP;
    else process.env.HANDOFF_STAFF_WHATSAPP = oldStaff;
  }
});

test("authorized READY opens the staff alert window without customer processing or a reply", async () => {
  const oldStaff = process.env.HANDOFF_STAFF_WHATSAPP;
  process.env.HANDOFF_STAFF_WHATSAPP = "+966590807202";
  try {
    assert.equal(isStaffWindowPing("  READY "), true);
    assert.equal(await handleStaffCommand("whatsapp:+966590807202", "READY"), true);
    assert.equal(await handleStaffCommand("whatsapp:+966500000001", "READY"), false);
    assert.equal(await handleStaffCommand("whatsapp:+966590807202", "Good morning"), true);
  } finally {
    if (oldStaff === undefined) delete process.env.HANDOFF_STAFF_WHATSAPP;
    else process.env.HANDOFF_STAFF_WHATSAPP = oldStaff;
  }
});

test("handoff alert sends to the configured staff WhatsApp through WAIA", async () => {
  const previous = {
    recipient: process.env.HANDOFF_NOTIFICATION_TO,
    provider: process.env.WHATSAPP_PROVIDER,
    key: process.env.WAIA_CONNECT_API_KEY,
    connection: process.env.WAIA_CONNECT_CONNECTION_ID,
    baseUrl: process.env.WAIA_CONNECT_API_BASE_URL
  };
  process.env.HANDOFF_NOTIFICATION_TO = "+966590807202";
  process.env.WHATSAPP_PROVIDER = "waia_connect";
  process.env.WAIA_CONNECT_API_KEY = "wc_test_key";
  process.env.WAIA_CONNECT_CONNECTION_ID = "conn_test";
  process.env.WAIA_CONNECT_API_BASE_URL = "https://api.waiaconnect.com";
  let request;
  setWaiaFetchForTests(async (url, options) => {
    request = { url, options };
    return { ok: true, status: 202, json: async () => ({ id: "handoff_test" }) };
  });

  try {
    assert.equal(await sendHandoffAlert({
      customerPhone: "whatsapp:+966500000010",
      customerName: "Aisha",
      lastMessage: "Please check my booking",
      reason: "customer_requested_human",
      category: "customer request"
    }), true);
    assert.equal(request.url, "https://api.waiaconnect.com/v1/messages");
    const payload = JSON.parse(request.options.body);
    assert.equal(payload.connectionId, "conn_test");
    assert.equal(payload.to, "966590807202");
    assert.match(payload.text.body, /Aisha \(\+966500000010\)/);
    assert.match(payload.text.body, /Customer message: "Please check my booking"/);
  } finally {
    setWaiaFetchForTests(null);
    for (const [name, value] of Object.entries({
      HANDOFF_NOTIFICATION_TO: previous.recipient,
      WHATSAPP_PROVIDER: previous.provider,
      WAIA_CONNECT_API_KEY: previous.key,
      WAIA_CONNECT_CONNECTION_ID: previous.connection,
      WAIA_CONNECT_API_BASE_URL: previous.baseUrl
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});


test("handoff alert identifies the WhatsApp profile and staff controls", () => {
  const body = formatHandoffAlert({
    customerPhone: "whatsapp:+966500000010",
    customerName: "Aisha",
    lastMessage: "I need help changing my booking.",
    category: "customer request"
  });
  assert.ok(body.includes("Aisha (+966500000010)"));
  assert.ok(body.includes('Customer message: "I need help changing my booking."'));
  assert.ok(body.includes("!reply +966500000010 | your message"));
  assert.ok(body.includes("!return +966500000010"));
});
