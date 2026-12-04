import { randomUUID } from "node:crypto";

const DEFAULT_API_BASE_URL = "https://api.waiaconnect.com";
let fetchImplementation = (...args) => globalThis.fetch(...args);

export function setWaiaFetchForTests(fetcher) {
  fetchImplementation = fetcher || ((...args) => globalThis.fetch(...args));
}

function getConfig() {
  const apiKey = process.env.WAIA_CONNECT_API_KEY;
  const connectionId = process.env.WAIA_CONNECT_CONNECTION_ID;
  if (!apiKey || !connectionId) {
    const error = new Error("WAIA Connect credentials are not configured.");
    error.code = "WAIA_CONNECT_NOT_CONFIGURED";
    throw error;
  }
  return {
    apiKey,
    connectionId,
    baseUrl: (process.env.WAIA_CONNECT_API_BASE_URL || DEFAULT_API_BASE_URL).replace(/\/$/, "")
  };
}

function normalizeRecipient(value) {
  const recipient = String(value || "").replace(/^whatsapp:/i, "").replace(/\D/g, "");
  if (recipient.length < 8 || recipient.length > 15) {
    const error = new Error("Recipient must be a valid E.164 phone number.");
    error.code = "INVALID_WHATSAPP_RECIPIENT";
    throw error;
  }
  return recipient;
}

async function send(to, message) {
  const { apiKey, connectionId, baseUrl } = getConfig();
  const response = await fetchImplementation(`${baseUrl}/v1/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": randomUUID()
    },
    body: JSON.stringify({
      connectionId,
      to: normalizeRecipient(to),
      ...message
    })
  });

  let result = {};
  try {
    result = await response.json();
  } catch {
    // Preserve the HTTP status as the useful error if the provider returns no JSON.
  }
  if (!response.ok) {
    const error = new Error("WAIA Connect rejected the WhatsApp message.");
    error.code = result?.code || "WAIA_CONNECT_SEND_FAILED";
    error.status = response.status;
    throw error;
  }
  return result;
}

export function sendWaiaTextMessage(to, body) {
  return send(to, { type: "text", text: { body: String(body || "") } });
}

export function sendWaiaImageMessage(to, body, mediaUrl) {
  if (!mediaUrl) return sendWaiaTextMessage(to, body);
  return send(to, { type: "image", image: { link: mediaUrl, caption: String(body || "") } });
}
