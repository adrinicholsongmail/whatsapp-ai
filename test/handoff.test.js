import test from "node:test";
import assert from "node:assert/strict";
import { isAuthorizedStaff, parseStaffCommand, sendHandoffAlert, formatHandoffAlert } from "../modules/HandoffManager.js";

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
  } finally {
    if (oldStaff === undefined) delete process.env.HANDOFF_STAFF_WHATSAPP;
    else process.env.HANDOFF_STAFF_WHATSAPP = oldStaff;
  }
});

test("handoff alert uses the configured SMS recipient and sender without real delivery in test mode", async () => {
  const oldRecipient = process.env.HANDOFF_NOTIFICATION_TO;
  const oldSender = process.env.TWILIO_SMS_FROM;
  const oldUseTwilio = process.env.USE_TWILIO;
  const oldNodeEnv = process.env.NODE_ENV;
  process.env.HANDOFF_NOTIFICATION_TO = "+966500000001";
  process.env.TWILIO_SMS_FROM = "+15551234567";
  process.env.USE_TWILIO = "false";
  process.env.NODE_ENV = "test";
  try {
    assert.equal(await sendHandoffAlert({
      customerPhone: "whatsapp:+966500000010",
      reason: "customer_requested_human",
      category: "customer request"
    }), true);
  } finally {
    if (oldRecipient === undefined) delete process.env.HANDOFF_NOTIFICATION_TO;
    else process.env.HANDOFF_NOTIFICATION_TO = oldRecipient;
    if (oldSender === undefined) delete process.env.TWILIO_SMS_FROM;
    else process.env.TWILIO_SMS_FROM = oldSender;
    if (oldUseTwilio === undefined) delete process.env.USE_TWILIO;
    else process.env.USE_TWILIO = oldUseTwilio;
    if (oldNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldNodeEnv;
  }
});


test("handoff alert identifies the WhatsApp profile and opens the customer chat", () => {
  const body = formatHandoffAlert({
    customerPhone: "whatsapp:+966500000010",
    customerName: "Aisha",
    lastMessage: "I need help changing my booking.",
    category: "customer request"
  });
  assert.ok(body.includes("Aisha (+966500000010)"));
  assert.ok(body.includes('Customer message: "I need help changing my booking."'));
  assert.ok(body.includes("https://wa.me/966500000010"));
  assert.ok(body.includes("!reply +966500000010 | your message"));
  assert.ok(body.includes("!return +966500000010"));
});
