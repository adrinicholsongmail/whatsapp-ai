import { sendMessage } from "./twilioClient.js";
import {
  loadUserStateFromDatabase,
  saveMessageToDatabase,
  saveConversationState,
  updateCustomerConversationMode
} from "./database.js";
import { recordHumanResponse } from "./LearningEngine.js";

function cleanPhone(value = "") {
  const digits = String(value).replace(/^whatsapp:/i, "").replace(/[^0-9]/g, "");
  return digits ? `+${digits}` : "";
}

export function isAuthorizedStaff(phone) {
  const allowed = (process.env.HANDOFF_STAFF_WHATSAPP || "")
    .split(",")
    .map(cleanPhone)
    .filter(Boolean);
  return allowed.includes(cleanPhone(phone));
}

export function parseStaffCommand(body = "") {
  const text = String(body).trim();
  const reply = text.match(/^!reply\s+(\+\d{8,15})\s*\|\s*([\s\S]{1,1500})$/i);
  if (reply) return { type: "reply", customer: `whatsapp:${reply[1]}`, message: reply[2].trim() };

  const resume = text.match(/^!return\s+(\+\d{8,15})$/i);
  if (resume) return { type: "return", customer: `whatsapp:${resume[1]}` };
  return null;
}

export function isStaffWindowPing(body = "") {
  return /^ready$/i.test(String(body).trim());
}

export function formatHandoffAlert({ customerPhone, customerName, lastMessage, reason, category }) {
  const customer = cleanPhone(customerPhone);
  const label = String(customerName || "").trim().slice(0, 80);
  const message = String(lastMessage || "").replace(/\s+/g, " ").trim().slice(0, 120);
  return [
    "🚨 AI NEEDS HELP — HUMAN REPLY REQUIRED",
    `Customer: ${label ? `${label} (${customer})` : customer}`,
    `Reason: ${category || reason || "review"}`,
    message ? `Customer message: "${message}"` : "",
    `Reply: !reply ${customer} | your message`,
    `Return to AI: !return ${customer}`
  ].filter(Boolean).join("\n");
}

export async function sendHandoffAlert({ customerPhone, customerName, lastMessage, reason, category }) {
  const recipients = (process.env.HANDOFF_NOTIFICATION_TO || "")
    .split(",")
    .map(cleanPhone)
    .filter(Boolean);

  if (!recipients.length) {
    console.error("Handoff alert not sent: configure HANDOFF_NOTIFICATION_TO.");
    return false;
  }

  const body = formatHandoffAlert({ customerPhone, customerName, lastMessage, reason, category });

  const results = await Promise.allSettled(recipients.map((to) => sendMessage(`whatsapp:${to}`, body)));
  const failed = results.filter((result) => result.status === "rejected");
  if (failed.length) console.error("One or more WhatsApp handoff alerts failed.");
  return failed.length === 0;
}

export async function handleStaffCommand(from, body) {
  if (isStaffWindowPing(body)) {
    if (!isAuthorizedStaff(from)) return false;
    console.info("Authorized staff opened or renewed the WhatsApp alert window.");
    return true;
  }

  const command = parseStaffCommand(body);
  if (!command) {
    if (isAuthorizedStaff(from)) {
      console.info("Ignored a non-command message from an authorized staff number.");
      return true;
    }
    return false;
  }

  if (!isAuthorizedStaff(from)) {
    console.warn("Rejected an unauthorized staff command.");
    return true;
  }

  const customer = await loadUserStateFromDatabase(command.customer);
  if (customer.current.mode !== "human") {
    await sendMessage(from, "That customer is not currently in human handoff.");
    return true;
  }

  if (command.type === "reply") {
    try {
      await sendMessage(command.customer, command.message);
    } catch (error) {
      console.error("Staff reply could not be sent to the customer.", error?.code || "unknown");
      await sendMessage(from, "The reply was not sent. The customer-service window may have closed; use an approved WhatsApp template or wait for the customer to message again.");
      return true;
    }
    await saveMessageToDatabase(command.customer, "assistant", command.message);
    customer.current.latestHumanResponse = command.message;
    await saveConversationState(command.customer, customer);
    if (customer.current.humanHandoffCaseId) {
      await recordHumanResponse(customer.current.humanHandoffCaseId, command.message);
    }
    await sendMessage(
      from,
      `Sent to ${cleanPhone(command.customer)}. The AI remains paused. Send !return ${cleanPhone(command.customer)} when ready to hand it back.`
    );
    return true;
  }

  customer.current.mode = "ai";
  delete customer.current.humanHandoffCaseId;
  await updateCustomerConversationMode(command.customer, "ai");
  await saveConversationState(command.customer, customer);
  const resumedMessage = customer.current.language === "ar"
    ? "رجعت أساعدك، ونقدر نكمل محادثتنا من حيث توقفنا. ارسل رسالتك هنا."
    : "I’m back to help, and we can continue where we paused. Send your next message here.";
  await sendMessage(command.customer, resumedMessage);
  await saveMessageToDatabase(command.customer, "assistant", resumedMessage);
  await sendMessage(from, `AI resumed for ${cleanPhone(command.customer)}.`);
  return true;
}
