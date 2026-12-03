import { createHmac, timingSafeEqual } from "node:crypto";
import { handleIncomingMessage } from "./bookingEngine.js";
import {
  claimWhatsAppWebhookEvent,
  finishWhatsAppWebhookEvent,
  loadUserStateFromDatabase,
  recordCustomerPaymentReceipt,
  saveConversationState,
  saveMessageToDatabase,
  updateCustomerConversationMode
} from "./database.js";
import { sendHandoffAlert } from "./HandoffManager.js";
import { recordHumanResponse } from "./LearningEngine.js";
import { sendMessage } from "./twilioClient.js";

const MAX_WEBHOOK_AGE_SECONDS = 300;

export function verifyWaiaWebhook(rawBody, headers, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!Buffer.isBuffer(rawBody) || !secret) return false;

  const timestamp = String(headers["x-connect-timestamp"] || "");
  const signature = String(headers["x-connect-signature-256"] || "");
  if (!/^\d+$/.test(timestamp) || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > MAX_WEBHOOK_AGE_SECONDS) return false;

  const expected = `sha256=${createHmac("sha256", secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest("hex")}`;
  const expectedBytes = Buffer.from(expected);
  const providedBytes = Buffer.from(signature);
  return expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes);
}

function whatsappAddress(value) {
  const digits = String(value || "").replace(/^whatsapp:/i, "").replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `whatsapp:+${digits}` : null;
}

function extractText(message = {}) {
  if (message.type === "text") return message.text?.body || "";
  return "";
}

async function handleDeviceEcho(event, deps) {
  const message = event.data?.message || {};
  if (event.data?.origin !== "device") return;
  const customerPhone = whatsappAddress(message.to);
  const body = extractText(message);
  if (!customerPhone || !body) return;

  const user = await deps.loadUserStateFromDatabase(customerPhone);
  user.current = { ...(user.current || {}), mode: "human", lastReplySource: "human" };
  if (user.current.humanHandoffCaseId) {
    await deps.recordHumanResponse(user.current.humanHandoffCaseId, body);
  }
  user.current.latestHumanResponse = body;
  await deps.updateCustomerConversationMode(customerPhone, "human");
  await deps.saveMessageToDatabase(customerPhone, "assistant", body);
  await deps.saveConversationState(customerPhone, user);
}

function getReceiptCaption(message = {}) {
  const payload = message.image || message.document || {};
  return String(payload.caption || payload.filename || "").trim();
}

function isReceiptContext(message = {}, user = {}) {
  if (!["image", "document"].includes(String(message.type || "").toLowerCase())) return false;
  const evidence = getReceiptCaption(message);
  const receiptTerms = /\b(receipt|proof of payment|payment proof|transfer slip|payment sent|paid|bank transfer)\b|إيصال|ايصال|تحويل|تم التحويل|سداد|دفعت/i;
  return Boolean(user.current?.awaitingPaymentReceipt || receiptTerms.test(evidence));
}

async function handleReceivedMessage(event, deps) {
  const message = event.data?.message || {};
  const customerPhone = whatsappAddress(message.from);
  if (!customerPhone) throw Object.assign(new Error("Webhook message has no valid sender."), { code: "INVALID_WEBHOOK_SENDER" });

  const text = extractText(message);
  if (text) {
    await deps.handleIncomingMessage(customerPhone, {
      From: customerPhone,
      Body: text,
      WaId: message.from,
      ProviderMessageId: message.id || event.id,
      Referral: message.referral || {}
    });
    return;
  }

  const kind = String(message.type || "media").toLowerCase();
  const user = await deps.loadUserStateFromDatabase(customerPhone);
  const providerMessageId = message.id || event.id;
  const placeholder = `[Customer sent ${kind}; manual review needed.]`;
  await deps.saveMessageToDatabase(customerPhone, "customer", placeholder, {
    providerMessageId,
    referral: message.referral || {}
  });

  if (isReceiptContext(message, user)) {
    const receipt = await deps.recordCustomerPaymentReceipt(customerPhone, providerMessageId);
    if (!receipt?.needsReview) {
      delete user.current.awaitingPaymentReceipt;
      await deps.saveConversationState(customerPhone, user);
      if (user.current.mode === "human") {
        await deps.sendHandoffAlert({
          customerPhone,
          reason: "payment_receipt_received_during_handoff",
          category: "payment"
        });
        return;
      }
      const caption = getReceiptCaption(message);
      const english = !(/[\u0600-\u06ff]/.test(caption)) && (/\b(receipt|proof|payment|transfer|paid)\b/i.test(caption) || user.current.language === "en");
      const response = english
        ? `Receipt received and recorded against your booking: ${receipt.amount} SAR.`
        : `وصل الإيصال وتم تسجيل ${receipt.amount} ريال على حجزك.`;
      await deps.sendMessage(customerPhone, response);
      await deps.saveMessageToDatabase(customerPhone, "assistant", response);
      return;
    }
    user.current = { ...(user.current || {}), mode: "human", lastReplySource: "human", humanHandoffReason: "payment_receipt_match_required" };
    await deps.updateCustomerConversationMode(customerPhone, "human");
    await deps.saveConversationState(customerPhone, user);
    await deps.sendHandoffAlert({
      customerPhone,
      reason: receipt.reason || "payment_receipt_match_required",
      category: "payment"
    });
    return;
  }

  user.current = { ...(user.current || {}), mode: "human", lastReplySource: "human", humanHandoffReason: `incoming_${kind}` };
  await deps.updateCustomerConversationMode(customerPhone, "human");
  await deps.saveConversationState(customerPhone, user);
  await deps.sendHandoffAlert({ customerPhone, reason: `incoming_${kind}`, category: "media" });
  const response = "I’ve received this and asked our coordinator to review it. They’ll get back to you here shortly.";
  await deps.sendMessage(customerPhone, response);
  await deps.saveMessageToDatabase(customerPhone, "assistant", response);
}

export async function handleWaiaEvent(event, overrides = {}) {
  const deps = {
    claimWhatsAppWebhookEvent,
    finishWhatsAppWebhookEvent,
    handleIncomingMessage,
    loadUserStateFromDatabase,
    recordCustomerPaymentReceipt,
    saveConversationState,
    saveMessageToDatabase,
    updateCustomerConversationMode,
    sendHandoffAlert,
    sendMessage,
    recordHumanResponse,
    ...overrides
  };

  if (event?.type === "webhook.test") return { status: "ok", test: true };
  if (!event?.id || typeof event.type !== "string") {
    throw Object.assign(new Error("Malformed WAIA Connect event."), { code: "INVALID_WEBHOOK_EVENT" });
  }

  const claimed = await deps.claimWhatsAppWebhookEvent(event.id, event.type);
  if (!claimed) return { status: "duplicate" };

  try {
    if (event.type === "message.received") await handleReceivedMessage(event, deps);
    else if (event.type === "message.echo") await handleDeviceEcho(event, deps);
    await deps.finishWhatsAppWebhookEvent(event.id, "processed");
    return { status: "processed" };
  } catch (error) {
    await deps.finishWhatsAppWebhookEvent(event.id, "failed", error?.code || "PROCESSING_FAILED");
    throw error;
  }
}

export function parseWaiaWebhookBody(rawBody) {
  try {
    return JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw Object.assign(new Error("Invalid WAIA Connect JSON body."), { code: "INVALID_WEBHOOK_JSON" });
  }
}
