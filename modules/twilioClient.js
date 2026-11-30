import twilio from "twilio";
import { sendWaiaImageMessage, sendWaiaTextMessage } from "./waiaConnectClient.js";

let client;

function getClient() {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN } = process.env;
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN) {
    const error = new Error("Twilio credentials are not configured.");
    error.code = "TWILIO_NOT_CONFIGURED";
    throw error;
  }
  if (!client) client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
  return client;
}

function useMockTransport() {
  if (process.env.USE_TWILIO === "true") return false;
  if (process.env.NODE_ENV === "production") {
    const error = new Error("Mock WhatsApp transport is disabled in production.");
    error.code = "TWILIO_NOT_CONFIGURED";
    throw error;
  }
  return true;
}

function getSender() {
  if (!process.env.TWILIO_WHATSAPP_NUMBER) {
    const error = new Error("Twilio WhatsApp sender is not configured.");
    error.code = "TWILIO_NOT_CONFIGURED";
    throw error;
  }
  return process.env.TWILIO_WHATSAPP_NUMBER;
}

export async function sendMessage(to, body) {
  if ((process.env.WHATSAPP_PROVIDER || "twilio").toLowerCase() === "waia_connect") {
    return sendWaiaTextMessage(to, body);
  }
  if (useMockTransport()) {
    console.log("[MOCK] WhatsApp text message queued.");
    return null;
  }
  return getClient().messages.create({ from: getSender(), to, body });
}

export async function sendSmsMessage(to, body) {
  if (useMockTransport()) {
    console.log("[MOCK] Handoff SMS notification queued.");
    return null;
  }
  if (!process.env.TWILIO_SMS_FROM) {
    const error = new Error("Twilio SMS sender is not configured.");
    error.code = "TWILIO_SMS_NOT_CONFIGURED";
    throw error;
  }
  return getClient().messages.create({ from: process.env.TWILIO_SMS_FROM, to, body });
}

export async function sendMediaMessage(to, body, mediaUrl) {
  if (!mediaUrl) return sendMessage(to, body);
  if ((process.env.WHATSAPP_PROVIDER || "twilio").toLowerCase() === "waia_connect") {
    return sendWaiaImageMessage(to, body, mediaUrl);
  }
  if (useMockTransport()) {
    console.log("[MOCK] WhatsApp media message queued.");
    return null;
  }
  return getClient().messages.create({
    from: getSender(),
    to,
    body,
    mediaUrl: [mediaUrl]
  });
}
