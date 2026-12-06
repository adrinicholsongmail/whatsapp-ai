import { createHmac } from "node:crypto";
import { faqIntent,safeStaffExample } from "./silentFaq.js";
const normalize = s => s.replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) % 16)).replace(/٫/g, ".").replace(/٬/g, ",");
const tag = (key, scope, value) => createHmac("sha256", key).update(scope + ":" + value).digest("hex");
function isoDate(v) {
  if (!v || !/^20\d{2}-\d\d-\d\d$/.test(v)) return null;
  const d = new Date(v);
  return Number.isFinite(+d) && d.toISOString().slice(0,10) === v ? v : null;
}
const arNorm=s=>s.normalize("NFKC").replace(/[\u064b-\u065f\u0670ـ]/g,"").replace(/[أإآ]/g,"ا").replace(/ة/g,"ه");
const monthKeys=["يناير","فبراير","مارس","ابريل","مايو","يونيو","يوليو","اغسطس","سبتمبر","اكتوبر","نوفمبر","ديسمبر"];
const therapistNames = Object.freeze({
  james:"James","جيمس":"James",daisy:"Daisy","ديزي":"Daisy",jenalyn:"Jenalyn","جينالين":"Jenalyn","جينلن":"Jenalyn","جونلن":"Jenalyn",
  sandra:"Sandra",sandray:"Sandra","ساندرا":"Sandra","ساندري":"Sandra"
});
const weekdayKeys=["الاحد","الاثنين","الثلاثاء","الاربعاء","الخميس","الجمعه","السبت"];
function field(copy, labels) {
  const found=arNorm(copy).split(/\r?\n/).flatMap(line=>{
    const parts=line.match(/^[^\p{L}\p{N}]*(.*?)\s*[:：]\s*(.*?)\s*$/u);
    return parts&&labels.includes(parts[1].trim().toLowerCase())?[parts[2]]:[];
  });
  return found.length===1?found[0]:"";
}
function localBookingDate(value, occurred) {
  const v=value.trim().replace(/\*/g,"").trim();
  if(isoDate(v)) return v;
  const match=v.match(/^(?:(الاحد|الاثنين|الثلاثاء|الاربعاء|الخميس|الجمعه|السبت)\s*)?(\d{1,2})\s*([\u0600-\u06ff]+)(?:\s+(\d{4}))?$/);
  if(!match) return null;
  const [,weekday,day,month,year]=match;
  const mi=monthKeys.indexOf(month);
  if(mi<0||+day<1||+day>31) return null;
  const today=new Date(occurred.valueOf()+3*3600000).toISOString().slice(0,10);
  const y=+today.slice(0,4);
  const pad=x=>String(x).padStart(2,"0");
  const candidates=(year?[+year]:[y,y+1]).map(x=>x+"-"+pad(mi+1)+"-"+pad(day)).filter(isoDate);
  return candidates.find(date=>{
    const delta=(Date.parse(date)-Date.parse(today))/86400000;
    return delta>=0&&delta<=93&&(!weekday||weekdayKeys[new Date(date).getUTCDay()]===weekday);
  })??null;
}
function localBookingTime(value, friday) {
  const m=value.trim().match(/^(\d{1,2})(?:\s*:\s*([0-5]\d))?\s*(صباحا?|مساء?|م|ص|am|pm)?$/i);
  if(!m) return null;
  let h=+m[1];
  const a=m[3]?.toLowerCase();
  if(a){
    if(h<1||h>12) return null;
    h=(h%12)+(/^(?:مساء?|م|pm)$/.test(a)?12:0);
  } else if(h>=1&&h<=10) h+=12;
  const hm=String(h).padStart(2,"0")+":"+(m[2]??"00");
  return hm>=(friday?"14:00":"12:00")&&hm<=(friday?"22:30":"22:00")?hm:null;
}
export function project(event,key,connection,driverPhone) {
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
  const driver = String(driverPhone || "").replace(/^whatsapp:/i,"").replace(/[^0-9]/g,"");
  const driverCopy = staff && !!driver && digits === driver;
  const receipt = inbound && /^(image|document)$/.test(m.type);
  const dateMatches = [...new Set(copy.match(/\b20\d{2}-\d\d-\d\d\b/g) ?? [])];
  const times = [...new Set([...copy.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\s*(am|pm|ص|م)?(?=$|[^\w])/gi)].map(([,h,m,a]) => {
    const hh = a ? (+h % 12) + (/pm|م/i.test(a) ? 12 : 0) : +h;
    return a && (+h < 1 || +h > 12) ? null : `${String(hh).padStart(2,"0")}:${m}`;
  }).filter(Boolean))];
  const confirmed = /\b(?:your (?:booking|appointment) (?:is|has been) (?:confirmed|scheduled)|booking confirmed)\b|تم\s+تأكيد\s+(?:حجزك|الحجز|موعدك)/i.test(copy) ||
    /(?:تم\s+(?:جدولة|حجز)\s+(?:موعدك|موعدكم)|موعدك(?:م)?\s+(?:مؤكد|مجدول))/.test(copy);
  const cancelled = /\b(?:your (?:booking|appointment) (?:is|has been) cancel[l]?ed|booking cancel[l]?ed)\b|تم\s+إلغاء\s+(?:حجزك|الحجز|موعدك)/i.test(copy);
  const changed = /\brescheduled\b|تم\s+(?:تغيير|تعديل)\s+(?:حجزك|الحجز|موعدك)/i.test(copy);
  const quotes = staff ? [...new Set([...copy.matchAll(/(?:^|[^\d.,])([1-9]\d{0,3}(?:[.,]\d\d)?)[ \t]*(?:SAR\b|SR\b|ريال|ر\.?س)/gi)].map(x=>Number(x[1].replace(",","."))))] : [];
  const ambiguousPrice = /\b(?:deposit|balance|remaining|discount|delivery fee|starts? from|or)\b|عربون|متبقي|خصم|توصيل|ابتداء|\sأو\s/i.test(copy);
  const labelPrice=field(copy,["اجمالي الفاتوره","الاجمالي","total","total price"]).match(/^([1-9]\d{0,3}(?:[.,]\d{1,2})?)\s*(?:ريال|sar|sr|ر\.?س)?$/i);
  const quoted = confirmed&&labelPrice ? Number(labelPrice[1].replace(",", ".")) : quotes.length === 1 && !ambiguousPrice ? quotes[0] : null;
  const dayLine=field(copy,["اليوم","التاريخ","date","day"]);
  const hourLine=field(copy,["الساعه","الوقت","time"]);
  const bookedDate=dayLine?localBookingDate(dayLine,time):dateMatches.length===1?isoDate(dateMatches[0]):null;
  const friday=!!bookedDate&&new Date(bookedDate+"T12:00:00Z").getUTCDay()===5;
  const timeCandidate=hourLine?localBookingTime(hourLine,friday):times.length===1?times[0]:null;
  const bookedTime=friday&&timeCandidate&&(timeCandidate<"14:00"||timeCandidate>"22:30")?null:timeCandidate;
  let kind = staff ? "staff_activity" : receipt ? "media_review" : "customer_activity";
  if (staff) {
    if (cancelled || changed || confirmed) kind = "schedule_review";
    const conditional = /\b(?:once|if) (?:your |the )?(?:booking|appointment)\b|اذا (?:تم |تاكد)|في حال/.test(arNorm(copy).toLowerCase());
    if (confirmed && !conditional && !driverCopy && !cancelled && !changed && bookedDate && bookedTime) kind = "confirmation_candidate";
    if(driverCopy) kind = "staff_activity";
    if (!driverCopy && kind === "staff_activity" && quotes.length) kind = "quote_review";
  }
  // Only retain operational fields from a staff confirmation, not the transcript or any receipt.
  const booking = {};
  if (kind === "confirmation_candidate") {
    booking.phone = "+"+digits;
    const therapist=field(copy,["الاخصائي","الاخصائيه","المعالج","المعالجه","اسم الاخصائي","اسم الاخصائيه","therapist","assigned therapist"]);
    const known=Object.hasOwn(therapistNames,therapist.toLowerCase())?therapistNames[therapist.toLowerCase()]:null;
    if(known) booking.therapist=known;
    for (const [k, pattern, max] of [
      ["district",/^(?:neighbou?rhood|district|الحي)\s*[:：]\s*(.+)$/im,80],
      ["service",/^(?:service|الخدمة|نوع المساج)\s*[:：]\s*(.+)$/im,100],
      ["location",/^(?:location|address|الموقع|العنوان)\s*[:：]\s*(.+)$/im,500],
    ]) {
      const matches=[...copy.matchAll(new RegExp(pattern.source,pattern.flags+"g"))];
      const v=matches.length===1?matches[0][1].trim():"";
      if(v&&v.length<=max) booking[k]=v;
    }
    const arabicService=field(copy,["نوع المساج","نوع الخدمه"]);
    if(arabicService&&arabicService.length<=100) booking.service=arabicService;
    const arabicDuration=field(copy,["المده","مده الجلسه"]).match(/^(\d{2,3})\s*(?:دقيقه|دقائق)?$/);
    if(arabicDuration&&+arabicDuration[1]>=15&&+arabicDuration[1]<=360) booking.duration=+arabicDuration[1];
    const district=field(copy,["الحي","district","neighborhood"]);
    if(district&&district.length<=80&&!booking.district)booking.district=district;
    const addr=field(copy,["الموقع","العنوان","address","location"]);
    if(addr&&addr.length<=500&&!booking.location)booking.location=addr;
    const durations=[...copy.matchAll(/^(?:duration|المدة|مدة الجلسة)\s*[:：]\s*(\d{2,3})\s*(?:min(?:utes?)?|دقيقة|دقائق)?\s*$/gim)];
    if(durations.length===1&&+durations[0][1]>=15&&+durations[0][1]<=360) booking.duration=+durations[0][1];
  }
  return { event_key:tag(key,"event",String(rawId)), client_ref:tag(key,"client",digits).slice(0,20), occurred_at:time.toISOString(),
    ...(kind==="confirmation_candidate"?{booking_details:booking}:{}),
    direction:staff?"staff":"customer", kind, media_type:m.type, quoted_sar:quoted,
    ...(inbound && m.type==="text" ? faqIntent(copy) ?? {} : {}),
    staff_example:staff && m.type==="text" ? safeStaffExample(copy) : null,
    visit_date:kind==="confirmation_candidate"?bookedDate:null,
    visit_time:kind==="confirmation_candidate"?bookedTime:null };
}

