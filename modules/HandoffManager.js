import { sendMessage } from "./twilioClient.js";
import {
  loadUserStateFromDatabase,
  saveMessageToDatabase,
  saveConversationState,
  updateCustomerConversationMode,
  assignTherapistsToBooking,
  recordBookingPayment,
  markBookingCompleted,
  saveMarketingCampaign,
  getAnalyticsReport,
  getStaffBookings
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
  const assign = text.match(/^!assign\s+([0-9a-f-]{36})\s*\|\s*([\s\S]{1,160})$/i);
  if (assign) return { type: "assign", bookingId: assign[1], names: assign[2].split(",").map((x) => x.trim()).filter(Boolean) };
  const paid = text.match(/^!paid\s+([0-9a-f-]{36})\s*\|\s*(\d+(?:\.\d{1,2})?)\s*\|\s*([^|]{1,40})$/i);
  if (paid) return { type: "paid", bookingId: paid[1], amount: Number(paid[2]), method: paid[3].trim() };
  const complete = text.match(/^!done\s+([0-9a-f-]{36})$/i);
  if (complete) return { type: "complete", bookingId: complete[1] };
  const report = text.match(/^!report\s+(today|week|month)$/i);
  if (report) return { type: "report", period: report[1].toLowerCase() };
  const bookings = text.match(/^!bookings\s+today$/i);
  if (bookings) return { type: "bookings_today" };
  const campaign = text.match(/^!campaign\s+([^|]{2,100})\s*\|\s*([^|]{2,120})\s*\|\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(\d+(?:\.\d{1,2})?)$/i);
  if (campaign) return { type: "campaign", sourceId: campaign[1].trim(), name: campaign[2].trim(), startDate: campaign[3], endDate: campaign[4], spend: Number(campaign[5]) };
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

function riyadhDate(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(value);
  const fields = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

async function buildStaffReport(period) {
  const end = riyadhDate();
  let start = end;
  if (period === "month") start = `${end.slice(0, 7)}-01`;
  if (period === "week") {
    const date = new Date(`${end}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - 6);
    start = date.toISOString().slice(0, 10);
  }
  const data = await getAnalyticsReport(start, end);
  const sum = (rows, key) => rows.reduce((total, row) => total + Number(row[key] || 0), 0);
  const contacts = sum(data.funnel, "contact_sessions");
  const conversions = sum(data.funnel, "converted_sessions");
  const bookings = sum(data.funnel, "bookings_created");
  const cancelled = sum(data.funnel, "cancelled_bookings");
  const quoted = sum(data.funnel, "quoted_sar");
  const paid = sum(data.services, "verified_paid_sar");
  const serviceTotals = new Map();
  for (const row of data.services) serviceTotals.set(row.service, (serviceTotals.get(row.service) || 0) + Number(row.bookings || 0));
  const topServices = [...serviceTotals].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const therapistTotals = new Map();
  for (const row of data.therapists) therapistTotals.set(row.therapist, (therapistTotals.get(row.therapist) || 0) + Number(row.bookings || 0));
  const topTherapists = [...therapistTotals].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const conversion = contacts ? (100 * conversions / contacts).toFixed(1) : "0.0";
  return `📊 Revive ${period} report (${start} to ${end})
Contacts: ${contacts}
Bookings confirmed: ${bookings}
Cancellations: ${cancelled}
Contact-to-booking: ${conversion}%
Quoted value: ${quoted.toFixed(2)} SAR
Verified collected: ${paid.toFixed(2)} SAR
Top services: ${topServices.map(([name, count]) => `${name} (${count})`).join(", ") || "No data"}
Therapist bookings: ${topTherapists.map(([name, count]) => `${name} (${count})`).join(", ") || "No assignments yet"}`;
}

export async function handleStaffCommand(from, body, metadata = {}) {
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

  const staffPhone = cleanPhone(from);
  try {
    if (command.type === "assign") {
      const names = await assignTherapistsToBooking(command.bookingId, command.names, staffPhone);
      await sendMessage(from, `Assigned booking to: ${names.join(", ")}.`);
      return true;
    }
    if (command.type === "paid") {
      const result = await recordBookingPayment({
        bookingId: command.bookingId, amount: command.amount, method: command.method,
        staffPhone, sourceMessageId: metadata.sourceMessageId || null
      });
      await sendMessage(from, result?.duplicate ? "Payment already recorded for this message." : "Verified payment recorded.");
      return true;
    }
    if (command.type === "complete") {
      await markBookingCompleted(command.bookingId);
      await sendMessage(from, "Booking marked completed.");
      return true;
    }
    if (command.type === "campaign") {
      await saveMarketingCampaign({
        sourceId: command.sourceId, name: command.name, startDate: command.startDate,
        endDate: command.endDate, spendSar: command.spend
      });
      await sendMessage(from, "Campaign saved. Incoming WhatsApp ad referrals with this source ID will be attributed to it.");
      return true;
    }
    if (command.type === "report") {
      await sendMessage(from, await buildStaffReport(command.period));
      return true;
    }
    if (command.type === "bookings_today") {
      const today = riyadhDate();
      const bookings = await getStaffBookings(today);
      const body = bookings.length
        ? `📋 Today's bookings (Saudi time)\n${bookings.map((b) =>
            `\n${b.booking_time} | ${b.massage_type || "Service"} | ${b.phone}\nID: ${b.id}\nTherapist: ${b.therapists} | Quote: ${b.quoted_amount_sar ?? "—"} SAR`
          ).join("\n")}`
        : "No bookings found for today.";
      await sendMessage(from, body.slice(0, 1500));
      return true;
    }
  } catch (error) {
    console.error("Staff analytics command failed.", error?.code || "unknown");
    const message = error?.code === "BOOKING_NOT_FOUND" ? "Booking ID not found."
      : error?.code === "THERAPIST_NOT_FOUND" ? "Therapist name must match an active roster name."
      : "Command could not be completed. Check the booking ID and format.";
    await sendMessage(from, message);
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
