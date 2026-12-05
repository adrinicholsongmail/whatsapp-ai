import { createHmac } from "node:crypto";
import { faqIntent,safeStaffExample } from "./silentFaq.js";
const normalize = s => s.replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) % 16)).replace(/٫/g, ".").replace(/٬/g, ",");
const tag = (key, scope, value) => createHmac("sha256", key).update(scope + ":" + value).digest("hex");
function isoDate(v) {
  if (!v || !/^20\d{2}-\d\d-\d\d$/.test(v)) return null;
  const d = new Date(v);
  return Number.isFinite(+d) && d.toISOString().slice(0,10) === v ? v : null;
}
export function project(event,key,connection) {
  if (!key || !connection || event.connection?.id !== connection) return null;
  const m = event.data?.message;
  const inbound = event.type === "message.received";
  const staff = event.type === "message.echo" && event.data?.origin === "device";
  if ((!inbound && !staff) || !m || !["text","image","document","audio","video","location","interactive"].includes(m.type)) return null;
  const rawId = m.id || event.id;
  const digits = String(inbound ? m.from : m.to).replace(/^whatsapp:/i,"").replace(/^\+/,"");
  const occurred = String(m.timestamp ?? event.createdAt ?? "");
  const time = /^\d{10}$/.test(occurred) ? new Date(Number(occurred)*1000) : new Date(occurred);
  if (!rawId || !/^\d{8,15}$/.test(digits) || !Number.isFinite(+time)) return null;
  const copy = normalize(String(m.type === "text" ? m.text?.body ?? "" : "").slice(0,4000));
  const receipt = inbound && /^(image|document)$/.test(m.type);
  const dateMatches = [...new Set(copy.match(/\b20\d{2}-\d\d-\d\d\b/g) ?? [])];
  const times = [...new Set([...copy.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\s*(am|pm|ص|م)?(?=$|[^\w])/gi)].map(([,h,m,a]) => {
    const hh = a ? (+h % 12) + (/pm|م/i.test(a) ? 12 : 0) : +h;
    return a && (+h < 1 || +h > 12) ? null : `${String(hh).padStart(2,"0")}:${m}`;
  }).filter(Boolean))];
  const confirmed = /\b(?:your (?:booking|appointment) (?:is|has been) confirmed|booking confirmed)\b|تم\s+تأكيد\s+(?:حجزك|الحجز|موعدك)/i.test(copy);
  const cancelled = /\b(?:your (?:booking|appointment) (?:is|has been) cancel[l]?ed|booking cancel[l]?ed)\b|تم\s+إلغاء\s+(?:حجزك|الحجز|موعدك)/i.test(copy);
  const changed = /\brescheduled\b|تم\s+(?:تغيير|تعديل)\s+(?:حجزك|الحجز|موعدك)/i.test(copy);
  const quotes = staff ? [...new Set([...copy.matchAll(/(?:^|[^\d.,])([1-9]\d{0,3}(?:[.,]\d\d)?)[ \t]*(?:SAR\b|SR\b|ريال|ر\.?س)/gi)].map(x=>Number(x[1].replace(",","."))))] : [];
  const ambiguousPrice = /\b(?:deposit|balance|remaining|discount|delivery fee|starts? from|or)\b|عربون|متبقي|خصم|توصيل|ابتداء|\sأو\s/i.test(copy);
  const quoted = quotes.length === 1 && !ambiguousPrice ? quotes[0] : null;
  let kind = staff ? "staff_activity" : receipt ? "media_review" : "customer_activity";
  if (staff) {
    if (cancelled || changed || confirmed) kind = "schedule_review";
    if (confirmed && !cancelled && !changed && isoDate(dateMatches[0]) && dateMatches.length === 1 && times.length === 1) kind = "confirmation_candidate";
    if (kind === "staff_activity" && quotes.length) kind = "quote_review";
  }
  // Only retain operational fields from a staff confirmation, not the transcript or any receipt.
  const booking = {};
  if (kind === "confirmation_candidate") {
    booking.phone = "+"+digits;
    for (const [k, pattern, max] of [
      ["district",/^(?:neighbou?rhood|district|الحي)\s*[:：]\s*(.+)$/im,80],
      ["service",/^(?:service|الخدمة|نوع المساج)\s*[:：]\s*(.+)$/im,100],
      ["location",/^(?:location|address|الموقع|العنوان)\s*[:：]\s*(.+)$/im,500],
    ]) {
      const matches=[...copy.matchAll(new RegExp(pattern.source,pattern.flags+"g"))];
      const v=matches.length===1?matches[0][1].trim():"";
      if(v&&v.length<=max) booking[k]=v;
    }
    const durations=[...copy.matchAll(/^(?:duration|المدة|مدة الجلسة)\s*[:：]\s*(\d{2,3})\s*(?:min(?:utes?)?|دقيقة|دقائق)?\s*$/gim)];
    if(durations.length===1&&+durations[0][1]>=15&&+durations[0][1]<=360) booking.duration=+durations[0][1];
  }
  return { event_key:tag(key,"event",String(rawId)), client_ref:tag(key,"client",digits).slice(0,20), occurred_at:time.toISOString(),
    ...(kind==="confirmation_candidate"?{booking_details:booking}:{}),
    direction:staff?"staff":"customer", kind, media_type:m.type, quoted_sar:quoted,
    ...(inbound && m.type==="text" ? faqIntent(copy) ?? {} : {}),
    staff_example:staff && m.type==="text" ? safeStaffExample(copy) : null,
    visit_date:kind==="confirmation_candidate"?dateMatches[0]:null,
    visit_time:kind==="confirmation_candidate"?times[0]:null };
}
