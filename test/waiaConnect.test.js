import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  sendWaiaTextMessage,
  setWaiaFetchForTests
} from "../modules/waiaConnectClient.js";
import {
  handleWaiaEvent,
  verifyWaiaWebhook
} from "../modules/waiaConnectWebhook.js";

function sign(body, secret, timestamp = String(Math.floor(Date.now() / 1000))) {
  const digest = createHmac("sha256", secret).update(`${timestamp}.`).update(body).digest("hex");
  return {
    "x-connect-timestamp": timestamp,
    "x-connect-signature-256": `sha256=${digest}`
  };
}

test("WAIA sends text through its API with normalized number and idempotency key", async () => {
  const previous = {
    key: process.env.WAIA_CONNECT_API_KEY,
    connection: process.env.WAIA_CONNECT_CONNECTION_ID,
    provider: process.env.WHATSAPP_PROVIDER
  };
  process.env.WAIA_CONNECT_API_KEY = "wc_test_key";
  process.env.WAIA_CONNECT_CONNECTION_ID = "conn_test";
  let request;
  setWaiaFetchForTests(async (url, options) => {
    request = { url, options };
    return { ok: true, status: 202, json: async () => ({ id: "msg_test" }) };
  });

  try {
    const result = await sendWaiaTextMessage("whatsapp:+966 50 000 0000", "Hello");
    assert.equal(result.id, "msg_test");
    assert.equal(request.url, "https://api.waiaconnect.com/v1/messages");
    assert.equal(request.options.method, "POST");
    assert.equal(request.options.headers.Authorization, "Bearer wc_test_key");
    assert.ok(request.options.headers["Idempotency-Key"]);
    assert.deepEqual(JSON.parse(request.options.body), {
      connectionId: "conn_test",
      to: "966500000000",
      type: "text",
      text: { body: "Hello" }
    });
  } finally {
    setWaiaFetchForTests(null);
    if (previous.key === undefined) delete process.env.WAIA_CONNECT_API_KEY;
    else process.env.WAIA_CONNECT_API_KEY = previous.key;
    if (previous.connection === undefined) delete process.env.WAIA_CONNECT_CONNECTION_ID;
    else process.env.WAIA_CONNECT_CONNECTION_ID = previous.connection;
    if (previous.provider === undefined) delete process.env.WHATSAPP_PROVIDER;
    else process.env.WHATSAPP_PROVIDER = previous.provider;
  }
});

test("WAIA webhook signature accepts valid body and rejects tampering and stale timestamps", () => {
  const secret = "webhook-test-secret";
  const body = Buffer.from('{"id":"evt_1","type":"webhook.test"}');
  const headers = sign(body, secret);
  assert.equal(verifyWaiaWebhook(body, headers, secret), true);
  assert.equal(verifyWaiaWebhook(Buffer.from(`${body.toString()} `), headers, secret), false);
  assert.equal(verifyWaiaWebhook(body, sign(body, secret, "1"), secret), false);
});

test("WAIA inbound text event is handed to the existing booking flow exactly once", async () => {
  let claimed = 0;
  let completed = 0;
  let received;
  const event = {
    id: "evt_inbound_1",
    type: "message.received",
    data: { message: { id: "wamid_1", from: "966500000000", type: "text", text: { body: "Hello" } } }
  };
  const deps = {
    claimWhatsAppWebhookEvent: async () => { claimed += 1; return claimed === 1; },
    finishWhatsAppWebhookEvent: async (_id, status) => { if (status === "processed") completed += 1; },
    handleIncomingMessage: async (...args) => { received = args; }
  };

  assert.deepEqual(await handleWaiaEvent(event, deps), { status: "processed" });
  assert.deepEqual(received, ["whatsapp:+966500000000", {
    From: "whatsapp:+966500000000",
    Body: "Hello",
    WaId: "966500000000",
    ProviderMessageId: "wamid_1",
    Referral: {}
  }]);
  assert.deepEqual(await handleWaiaEvent(event, deps), { status: "duplicate" });
  assert.equal(claimed, 2);
  assert.equal(completed, 1);
});

test("WAIA webhook test event can verify the endpoint without touching the database", async () => {
  assert.deepEqual(await handleWaiaEvent({ id: "evt_test", type: "webhook.test" }, {
    claimWhatsAppWebhookEvent: async () => { throw new Error("must not access the database"); }
  }), { status: "ok", test: true });
});


test("a receipt attachment is saved as a contact message and recorded against its matched booking", async () => {
  const saved = [];
  const sent = [];
  const alerts = [];
  const event = {
    id: "evt_receipt_1",
    type: "message.received",
    data: {
      message: {
        id: "wamid_receipt_1",
        from: "966500000013",
        type: "image",
        image: { caption: "Payment receipt" }
      }
    }
  };
  const user = { current: { mode: "ai", awaitingPaymentReceipt: true, language: "en" }, bookings: [] };
  const result = await handleWaiaEvent(event, {
    claimWhatsAppWebhookEvent: async () => true,
    finishWhatsAppWebhookEvent: async () => {},
    loadUserStateFromDatabase: async () => user,
    saveMessageToDatabase: async (...args) => { saved.push(args); },
    recordCustomerPaymentReceipt: async (phone, sourceId) => {
      assert.equal(phone, "whatsapp:+966500000013");
      assert.equal(sourceId, "wamid_receipt_1");
      return { bookingId: "booking-1", amount: 200 };
    },
    saveConversationState: async () => {},
    sendMessage: async (...args) => { sent.push(args); },
    sendHandoffAlert: async (...args) => { alerts.push(args); }
  });

  assert.deepEqual(result, { status: "processed" });
  assert.equal(saved[0][1], "customer");
  assert.equal(saved[0][3].providerMessageId, "wamid_receipt_1");
  assert.equal(sent[0][0], "whatsapp:+966500000013");
  assert.match(sent[0][1], /recorded against your booking: 200 SAR/);
  assert.equal(alerts.length, 0);
  assert.equal(user.current.awaitingPaymentReceipt, undefined);
});

test("unhandled media alerts staff without replying to the customer", async () => {
  const user = { current: { mode: "ai" }, bookings: [] };
  const alerts = [];
  const saved = [];
  const result = await handleWaiaEvent({
    id: "evt_unhandled_image",
    type: "message.received",
    data: { message: { id: "wamid_image", from: "966500000013", type: "image", image: { caption: "Can you look at this?" } } }
  }, {
    claimWhatsAppWebhookEvent: async () => true,
    finishWhatsAppWebhookEvent: async () => {},
    loadUserStateFromDatabase: async () => user,
    saveMessageToDatabase: async (...args) => { saved.push(args); },
    updateCustomerConversationMode: async (_phone, mode) => assert.equal(mode, "human"),
    saveConversationState: async () => {},
    sendMessage: async () => assert.fail("handoff must not send a customer reply"),
    sendHandoffAlert: async (alert) => { alerts.push(alert); }
  });
  assert.deepEqual(result, { status: "processed" });
  assert.equal(user.current.mode, "human");
  assert.deepEqual(saved.map((row) => row[1]), ["customer"]);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].customerPhone, "whatsapp:+966500000013");
  assert.match(alerts[0].lastMessage, /Can you look at this\?/);
});
