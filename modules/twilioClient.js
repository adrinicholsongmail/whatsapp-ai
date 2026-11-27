// modules/twilioClient.js

import twilio from "twilio";

const client = twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
);

const USE_TWILIO = process.env.USE_TWILIO === "true";

export async function sendMessage(to, body) {
  if (!USE_TWILIO) {
    console.log("🟢 [MOCK] Sending message:", { to, body });
    return;
  }

  await client.messages.create({
    from: process.env.TWILIO_WHATSAPP_NUMBER,
    to,
    body
  });

  console.log("📤 Sent real message:", body);
}

export async function sendMediaMessage(to, body, mediaUrl) {
  if (!mediaUrl) {
    console.log("⚠️ No mediaUrl provided. Sending text only.");
    return sendMessage(to, body);
  }

  if (!USE_TWILIO) {
    console.log("🟢 [MOCK] Sending media message:", {
      to,
      body,
      mediaUrl
    });
    return;
  }

  await client.messages.create({
    from: process.env.TWILIO_WHATSAPP_NUMBER,
    to,
    body,
    mediaUrl: [mediaUrl]
  });

  console.log("📤 Sent media message:", { body, mediaUrl });
}