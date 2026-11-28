import test from "node:test";
import assert from "node:assert/strict";
import twilio from "twilio";
import { validateTwilioWebhook } from "../modules/twilioSecurity.js";
import { sendMessage } from "../modules/twilioClient.js";

test("Twilio webhook signature accepts a valid signature and rejects a forged one", () => {
  const token = "test-auth-token";
  const url = "https://example.test/whatsapp/webhook";
  const body = { From: "whatsapp:+966500000000", Body: "Hello" };
  const signature = twilio.getExpectedTwilioSignature(token, url, body);
  assert.equal(validateTwilioWebhook({ headers: { "x-twilio-signature": signature }, body }, token, url), true);
  assert.equal(validateTwilioWebhook({ headers: { "x-twilio-signature": "forged" }, body }, token, url), false);
});

test("production transport refuses mock mode", async () => {
  const previousMode = process.env.NODE_ENV;
  const previousTwilio = process.env.USE_TWILIO;
  process.env.NODE_ENV = "production";
  process.env.USE_TWILIO = "false";
  try {
    await assert.rejects(sendMessage("whatsapp:+966500000000", "test"), (error) => error.code === "TWILIO_NOT_CONFIGURED");
  } finally {
    if (previousMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousMode;
    if (previousTwilio === undefined) delete process.env.USE_TWILIO;
    else process.env.USE_TWILIO = previousTwilio;
  }
});

