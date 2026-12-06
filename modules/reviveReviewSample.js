import {createHmac} from "node:crypto";

// No arbitrary user text crosses the persistence boundary. All saved wording is
// drawn from fixed grammatical phrases; the full ingress text is inspected in memory.
const faq=[
 ["reschedule",/reschedul|change (?:my|the|your) (?:booking|appointment)|ممكن اغير|تغيير الموعد|تعديل الموعد|انقل موعد|اعدل موعد|تغيير الحجز/i],
 ["cancel",/cancel|الغاء|الغي (?:موعدي|حجزي)|الغوا|كنسل/i],
 ["arrival",/where (?:is|are)|arriv|delay|running late|وين وصل|تأخر|تاخر|بتوصل/i],
 ["payment",/payment|receip|transfer|receipt|ايصال|تحويل|ادفع|عربون|الدفع/i],
 ["coverage",/neighbou?rhood|district|location|map pin|الحي|الموقع|اللوكيشن|تغطون/i],
 ["therapist_request",/therapist|دايزي|ديزي|جينالين|جينلن|جيمس|ساندري|اخصائي/i],
 ["price",/how much|price|cost|بكم|كم السعر|التكلفه|الاسعار/i],
 ["availability",/availab|appointment|slot|متاح|مواعيد|موعد|احجز/i],
 ["confirmation",/confirm|تم تاكيد|تم الحجز/i],
 ["feedback",/feedback|good service|complaint|disappoint|ما عجب|غير راضي|الجلسه كانت|شكوى/i],
 ["greeting",/^(?:سلام|السلام عليكم|هلا|اهلا|مرحبا|hi|hello|hey)\b|^(?:السلام عليكم|هلا|اهلا|مرحبا)(?:[\s،.!]|$)/i],
 ["closing",/thank you|thanks|شكرا|يعطيكم العافيه|العفو/i]
];
const clips=[
 "السلام عليكم","وعليكم السلام","اهلا وسهلا","كيف نقدر نساعدك","كيف أقدر أساعدك","هلا فيك","حياك الله",
 "اي يوم يناسبك","أي يوم ووقت يناسبك","بشيك لك على المتاح","بشيّك لك على المواعيد","وش نوع المساج","كم مدة الجلسة",
 "السعر يعتمد على نوع الجلسة","ممكن اسم الحي","ممكن ترسلين اللوكيشن","وصلنا الايصال","بنراجع المبلغ",
 "تم تأكيد حجزك","تم إلغاء موعدك","تم تغيير موعدك","موعدك الحالي باقي","بشيّك على وقت بديل",
 "بشيّك على وقت الوصول","براجع مع المنسقة","بنعطيك تحديث","العفو","يعطيك العافية","شكرا لاختيارك ريفايف",
 "how can we help","what day and time works for you","i will check availability","please send the receipt",
 "we received the receipt","your booking is confirmed","your booking has been cancelled","i’ll check on a different time",
 "your current booking is unchanged","i’ll check the arrival time","thank you for choosing revive"
];
const norm=x=>x.normalize("NFKC").replace(/[\u064b-\u065f\u0670ـ]/g,"").replace(/[أإآ]/g,"ا").replace(/ة/g,"ه").replace(/[’‘]/g,"'").toLowerCase().replace(/\s+/g," ").trim();
const id=(key,scope,v)=>createHmac("sha256",key).update("revive-review-48h:v1:"+scope+":"+v).digest("hex");
const tel=v=>{const n=String(v??"").replace(/\D/g,"");return /^05\d{8}$/.test(n)?"966"+n.slice(1):n;};

export function reviewRow(event, projected, key, driverPhone, dispatchPhones, now=Date.now()) {
 const msg=event?.data?.message;
 if(!msg || msg.type!=="text" || typeof msg.text?.body!=="string" || !key || !projected?.event_key || !projected?.client_ref) return null;
 const at=Date.parse(projected.occurred_at);
 if (!Number.isFinite(at)||at<now-600000||at>now+60000 || !["staff","customer"].includes(projected.direction)) return null;
 const peer=tel(projected.direction==="staff"?msg.to:msg.from), driver=tel(driverPhone);
 const isTherapist=Object.values(dispatchPhones??{}).some(n=>!!tel(n)&&tel(n)===peer);
 const role=(driver&&driver===peer)?(isTherapist?"unknown":"driver"):isTherapist?"therapist":"client";
 const value=norm(msg.text.body.slice(0,2400));
 const hasSensitive=/https?:|www\.|@|\d{5,}|iban|\b(sa\d{2})|\b(?:allerg|pregnan|medical|diagnos|surg|cancer)|حامل|حمل|عمليه|تشخيص|سكري|حساسي|ملف طبي|مرض|ايبان|كلمه مرور|رمز التحقق/i.test(value.replace(/[٠-٩۰-۹]/g,"0"));
 // Extract only exact fixed phrases, never interpolate message text or identifiers.
 // Longer/uncertain or sensitive text still has an ordered event entry with labels.
 const excerpts=hasSensitive?[]:clips.filter(c=>{
   const q=norm(c).replace(/[.*+?^$(){}|[\]\\]/g,"\\$&");
   return new RegExp("(?:^|[^\\p{L}])"+q+"(?:$|[^\\p{L}])","u").test(value);
 }).slice(0,3);
 let tags=faq.filter(([,re])=>re.test(value)).map(([tag])=>tag);
 if(/^(?:confirmation_candidate|reschedule_confirmed|reschedule_requested)$/.test(projected.kind)) {
   tags=[projected.kind==="confirmation_candidate"?"confirmation":"reschedule",...tags];
 }
 return {
   sample_event:id(key,"event",projected.event_key),
   thread_token:id(key,"conversation",projected.client_ref),
   event_at:new Date(at).toISOString(),
   direction:projected.direction, role,
   language:/[\u0600-\u06ff]/.test(value)?"ar":/[a-z]/i.test(value)?"en":"other",
   tags:[...new Set(tags)].slice(0,4),
   safe_phrases:excerpts,
   wording_status:hasSensitive?"sensitive_omitted":excerpts.length?"matched_phrase":"unclassified_wording"
 };
}
