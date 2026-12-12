import { parseReplayConfig, renderDispatchReplay, sealReplay } from "./reviveDispatchReplay.js";
import { reviewRow } from "./reviveReviewSample.js";
import { createServer } from "node:http";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { pinReference,project } from "./silentProjection.js";
import { proposedReply } from "./silentFaq.js";
import { makeStaffProfileReader } from "./silentStaffProfile.js";
import { calendarAssets, calendarMobileCss, installHelp } from "./reviveCalendarApp.js";

function equal(a,b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x,y);
}
async function body(req, max = 1024 * 1024) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > max) throw Error("request too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function validSignature(raw,headers,secret) {
  const ts = headers["x-connect-timestamp"] ?? "";
  const sig = headers["x-connect-signature-256"] ?? "";
  return /^\d{10}$/.test(ts) && Math.abs(Date.now()/1000 - Number(ts)) <= 300 &&
    equal(sig,"sha256="+createHmac("sha256",secret).update(ts+".").update(raw).digest("hex"));
}
const calendarDate = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Riyadh",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const heading = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">';
const dateOk = s => /^20\d\d-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;


const calendarArabic=Object.freeze({
  "Revive therapist calendar":"جدول أخصائيي ريفايف","Date":"التاريخ","Time":"الوقت","View":"العرض","Therapist":"الأخصائي","Choose therapist":"اختر الأخصائي",
  "Quote (SAR)":"السعر (ريال)","Booking":"الحجز","Confirmed":"مؤكد","Cancelled":"ملغى","Payment":"الدفع","Payment pending":"الدفع معلّق",
  "Deposit verified":"العربون مؤكد","Paid verified":"الدفع مؤكد","Save therapist":"حفظ الأخصائي","Save changes":"حفظ التعديلات","Phone":"الجوال",
  "Client phone":"جوال العميل","Neighborhood":"الحي","Address or Maps pin":"العنوان أو رابط الخريطة","Service":"الخدمة","Duration":"المدة",
  "Duration (minutes)":"المدة (دقيقة)","Booking notes":"ملاحظات الحجز","Location":"الموقع","Open Maps pin":"فتح الموقع في الخريطة",
  "Quoted price":"السعر المتفق عليه","Notes":"الملاحظات","Not recorded":"غير مسجل","Booked · Assign therapist":"مؤكد · عيّن الأخصائي",
  "Booked":"مؤكد","Assign therapist":"تعيين الأخصائي","Edit or reschedule":"تعديل أو تغيير الموعد","Double-booked start":"تعارض في وقت البداية",
  "Session / buffer":"جلسة / فترة فاصلة","Check availability":"تحقّق من التوفر","Usual day off":"يوم الإجازة المعتاد",
  "Friday: first start 14:00 · last start 22:30, subject to availability.":"الجمعة: أول موعد ١٤:٠٠ وآخر موعد ٢٢:٣٠، حسب التوفر.",
  "Show unassigned bookings":"عرض الحجوزات بدون أخصائي","Day":"يوم","Week":"أسبوع","All therapists":"كل الأخصائيين",
  "Calendar navigation":"التنقل في الجدول","Previous":"السابق","Today":"اليوم","Next":"التالي","Dialogue review":"مراجعة المحادثات",
  "Back to live bookings":"الرجوع للحجوزات الفعلية","See sample bookings":"عرض حجوزات تجريبية","Sample data only. Nothing here is saved.":"بيانات تجريبية فقط. لا يتم حفظ أي شيء هنا.",
  "Saudi time · Core slots and confirmed starts. The calendar shows a 30-minute buffer after recorded sessions; check the therapist’s shift and driver travel before offering a gap.":"بتوقيت السعودية. الأوقات المعروضة تشمل المواعيد الأساسية والحجوزات المؤكدة. تحقّق من دوام الأخصائي ووقت وصول السائق قبل عرض أي موعد.",
  "Staff WhatsApp confirmations add bookings automatically. An unassigned booking is still confirmed. Open a booking to edit its date, time, therapist or service. Calendar edits do not send WhatsApp messages.":"تُضاف الحجوزات تلقائيًا بعد تأكيدها في واتساب. الحجز بدون أخصائي يظل مؤكدًا. افتح الحجز لتعديل التاريخ أو الوقت أو الأخصائي أو الخدمة. تعديل الجدول لا يرسل رسائل واتساب.",
  "No bookings in this view.":"لا توجد حجوزات في هذا العرض.","Time slots":"الأوقات","Set up on your phone":"إضافة إلى شاشة الجوال","Unassigned":"بدون أخصائي",
  "James":"جيمس","Daisy":"ديزي","Jennalyn":"جينالين","Sandre":"ساندري","Ref":"مرجع","min":"دقيقة","SAR":"ريال",
  "Booking messages disagree about the therapist.":"رسائل الحجز لا تتفق على الأخصائي.","The named therapist has an overlapping booking.":"لدى الأخصائي حجز يتداخل مع هذا الموعد.",
  "Check specialty assignment against the confirmation and therapist rota.":"تحقّق من توافق الأخصائي المتخصص مع رسالة التأكيد وجدول الدوام.",
  "Fictional booking for preview.":"حجز افتراضي للعرض فقط.","Example address only":"عنوان تجريبي فقط"
});
const calT=(lang,key)=>lang==="ar"?(calendarArabic[key]??key):key;
const serviceLexicon=[
 ["Relaxation","استرخاء",["relaxation massage","مساج استرخاء","الاسترخاء"]],
 ["Deep tissue","مساج الأنسجة العميقة",["deep tissue massage","الأنسجة العميقة","مساج عميق","مساج الانسجة العميقة"]],
 ["Therapeutic massage","مساج علاجي",["therapeutic","علاجي"]],
 ["Sports massage","مساج رياضي",["sports","رياضي"]],
 ["Lymphatic drainage","مساج لمفاوي",["lymphatic","lymphatic massage","لمفاوي","لنفاوي","ليمفاوي","مساج لنفاوي","مساج ليمفاوي","التصريف اللمفاوي"]],
 ["Hot stones","أحجار ساخنة",["hot stone massage","hot stones massage","احجار ساخنه","مساج أحجار ساخنة"]],
 ["Wood therapy","مساج الأخشاب",["wood massage","مساج الأخشاب","مساج اخشاب","اخشاب"]],
 ["Reflexology","ريفلكسولوجي",["reflexology massage","ريفليكسولوجي","مساج ريفلكسولوجي"]],
 ["Men’s pedicure","بديكير رجالي",["men's pedicure","mens pedicure","بديكير للرجال"]],
 ["Men’s manicure","مانيكير رجالي",["men's manicure","mens manicure","مانيكير للرجال"]],
 ["Pedicure","بديكير",["باديكير","بدكير"]],
 ["Manicure","مانيكير",["مناكير","منكير"]],
];
const serviceKey=x=>String(x??"").normalize("NFKC").trim().toLowerCase().replace(/[أإآ]/g,"ا").replace(/ة/g,"ه").replace(/’/g,"'").replace(/\s+/g," ");
function viewService(lang,value){
  if(!value)return value;
  return String(value).split(/(\s+(?:with|and|مع|و)\s+|\s*[+&،]\s*)/i).map((part,i)=>{
    if(i%2)return lang==="ar"&&/\b(?:and|with)\b/i.test(part)?(/\bwith\b/i.test(part)?" مع ":" و "):lang==="en"&&/\sمع\s/.test(part)?" with ":part;
    const item=serviceLexicon.find(r=>[r[0],r[1],...r[2]].some(x=>serviceKey(x)===serviceKey(part)));
    return item?item[lang==="ar"?1:0]:part;
  }).join("");
}
const calLocale=v=>v==="ar"?"ar":v==="en"?"en":null;
const localeFrom=(req,url)=>calLocale(url.searchParams.get("lang"))??calLocale(String(req.headers.cookie??"").match(/(?:^|;\s*)revive_calendar_lang=(ar|en)(?:;|$)/)?.[1])??"en";

const startingSlots = ["12:00","13:00","14:00","15:00","16:00","17:30","19:00","20:30","22:00"];
const payLabels=Object.freeze({pending:"Payment pending",deposit_verified:"Deposit verified",paid_verified:"Paid verified"});
const detailFields=[
  ["phone","Client phone","tel",18],["district","Neighborhood","text",80],["location","Address or Maps pin","text",500],
  ["service","Service","text",100],["duration","Duration (minutes)","number",3],["notes","Booking notes","text",400]
];
const mins=t=>Number(t?.slice(0,2))*60+Number(t?.slice(3,5));
function detailsFields(d,t=x=>x) {
  return detailFields.map(([k,label,type,max])=>'<label>'+t(label)+' <input name="'+k+'" type="'+type+'" maxlength="'+max+'" value="'+esc(d?.[k])+'"'+(k==="duration"?' min="15" max="360" step="1"':'')+'></label>').join("");
}
function readDetails(f) {
  const detail={};
  for(const [k,, ,max] of detailFields){
    if(!f.has(k)) continue;
    const v=(f.get(k)??"").trim();
    if(v.length>max) return null;
    if(k==="phone"&&v){
      const phone=v.replace(/[ ()-]/g,"");
      if(!/^\+?\d{8,15}$/.test(phone)) return null;
      detail[k]=phone; continue;
    }
    if(k==="duration"&&v){
      if(!/^\d{2,3}$/.test(v)||+v<15||+v>360) return null;
      detail[k]=+v; continue;
    }
    detail[k]=v||null;
  }
  return detail;
}
function locationHtml(v,t=x=>x){
  if(!v) return "";
  try {
    const u=new URL(v);
    const ok=u.protocol==="https:"&&!u.username&&!u.password&&
      ((["www.google.com","google.com"].includes(u.hostname)&&/^\/maps(?:\/|$)/.test(u.pathname))||u.hostname==="maps.app.goo.gl"||u.hostname==="maps.google.com");
    if(ok) return '<a href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer">'+t("Open Maps pin")+'</a>';
  } catch {}
  return esc(v);
}
function bookingForm({event_key,visit_date,visit_time,therapist,quoted_sar,status,payment_state,booking_details,updated_at},token,lang="en") {
  const t=key=>calT(lang,key);
  return '<form method="post" action="/revive/schedule"><input type="hidden" name="token" value="'+token+'"><input type="hidden" name="lang" value="'+lang+'"><input type="hidden" name="id" value="'+esc(event_key)+'"><input type="hidden" name="version" value="'+esc(updated_at)+'">'+
    '<label>'+t("Date")+' <input required type="date" name="date" value="'+esc(visit_date)+'"></label><label>'+t("Time")+' <input required type="time" name="time" value="'+esc(visit_time?.slice(0,5))+'"></label>'+
    '<label>'+t("Therapist")+' <select required name="therapist"><option value="">'+t("Choose therapist")+'</option>'+[...new Set([...roster,therapist].filter(Boolean))].map(v=>'<option value="'+esc(v)+'"'+(v===therapist?' selected':'')+'>'+esc(t(staffLabel(v)))+'</option>').join("")+'</select></label>'+
    '<label>'+t("Quote (SAR)")+' <input type="number" min="0" max="9999.99" step=".01" name="quote" value="'+esc(quoted_sar)+'"></label>'+
    '<label>'+t("Booking")+' <select name="status"><option value="confirmed">'+t("Confirmed")+'</option><option value="cancelled"'+(status==="cancelled"?' selected':'')+'>'+t("Cancelled")+'</option></select></label>'+
    '<label>'+t("Payment")+' <select name="payment">'+Object.entries(payLabels).map(([k,v])=>'<option value="'+k+'"'+(k===payment_state?' selected':'')+'>'+t(v)+'</option>').join("")+'</select></label>'+
    detailsFields(booking_details,t)+'<button>'+t(status==="confirmed"&&staffKey(therapist)==="unassigned"?'Save therapist':'Save changes')+'</button></form>';
}
const roster = ["Daisy","James","Jenalyn","Sandre","Unassigned"];
const staffKey = name => {
  const n = String(name ?? "").trim().toLowerCase();
  return ["sandra","sandry","sandray","sander"].includes(n) ? "sandre" : n==="jennalyn"?"jenalyn":n;
};
const staffLabel=name=>({sandre:"Sandre",jenalyn:"Jennalyn"}[staffKey(name)]??name);
const regularDayOff={daisy:1,james:1,jenalyn:2,sandre:2};
const calendarFilterScript="const filterForm=document.getElementById(\"calendar-filters\");\nif(filterForm&&typeof filterForm.requestSubmit===\"function\"){\n  const autoFields=new Set([\"date\",\"days\",\"therapist\"]);\n  filterForm.addEventListener(\"change\",event=>{\n    const field=event.target;\n    if(!autoFields.has(field.name)||!field.value&&field.name!==\"therapist\"||!filterForm.checkValidity()) return;\n    if(field.name===\"date\"&&!/^20\\d\\d-\\d\\d-\\d\\d$/.test(field.value))return;\n    filterForm.requestSubmit();\n  });\n  filterForm.querySelector(\"button[type=submit]\").hidden=true;\n}";
const calendarFilterHash=createHash("sha256").update(calendarFilterScript).digest("base64");
function scheduleGrid(date, days, rows, staffFilter, token, demo, lang="en") {
  const tx=key=>calT(lang,key);
  const staff=new Map(roster.map(n=>[staffKey(n),tx(staffLabel(n))]));
  for(const r of rows) if(r.therapist && !staff.has(staffKey(r.therapist))) staff.set(staffKey(r.therapist),r.therapist);
  const selected=staff.has(staffFilter) ? staffFilter : "";
  const visible=[...staff].filter(([k])=>!selected||k===selected);
  const options=[...staff].map(([k,n])=>'<option value="'+esc(k)+'"'+(k===selected?' selected':'')+'>'+esc(n)+'</option>').join("");
  const dateAt = n=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
  const link = d=>'?'+new URLSearchParams({date:d,days:String(days),therapist:selected,lang,...(demo?{preview:"1"}:{})});
  const slices=Array.from({length:days},(_,i)=>{
    const d=dateAt(i);
    const list=rows.filter(r=>r.visit_date===d);
    const dayOfWeek=new Date(d+"T12:00:00Z").getUTCDay();
    const friday=dayOfWeek===5;
    const guide=friday?[...startingSlots.filter(t=>t>="14:00"),"22:30"]:startingSlots;
    const times=[...new Set([...guide,...list.map(r=>r.visit_time?.slice(0,5)).filter(Boolean)])].sort();
    const agenda=[];
    const pretty=new Intl.DateTimeFormat(lang==="ar"?"ar-SA-u-ca-gregory":"en-GB",{weekday:"long",month:"short",day:"numeric",timeZone:"UTC"}).format(new Date(d));
    const headings=visible.map(([key,name])=>'<th scope="col">'+esc(name)+(!demo&&regularDayOff[key]===dayOfWeek?'<br><small>'+tx("Usual day off")+'</small>':'')+'</th>').join("");
    const cells=times.map(t=>'<tr><th scope="row">'+esc(t)+'</th>'+visible.map(([k])=>{
      const bookings=list.filter(r=>staffKey(r.therapist)===k&&r.visit_time?.slice(0,5)===t);
      const others=list.filter(r=>staffKey(r.therapist)===k&&r.status==="confirmed");
      const blocked=others.some(r=>r.booking_details?.duration&& mins(r.visit_time)<mins(t)&&
        mins(r.visit_time)+r.booking_details.duration+30>mins(t));
      if(!bookings.length && k==="unassigned") return "<td>—</td>";
      if(!bookings.length) return blocked?'<td class="buffer">'+tx("Session / buffer")+'</td>':'<td class="unknown">'+tx("Check availability")+'</td>';
      const conflicts=bookings.filter(r=>r.status==="confirmed").length>1 || (blocked&&bookings.some(r=>r.status==="confirmed"));
      const cards=bookings.map(r=>{
        const unassigned=r.status==="confirmed" && staffKey(r.therapist)==="unassigned";
        const label=unassigned?"Booked · Assign therapist":r.status==="confirmed"?"Booked":"Cancelled";
        const status=unassigned?"assign":r.status==="confirmed"?"booked":"cancelled";
        const d=r.booking_details??{};
        const payment=tx(payLabels[r.payment_state]??"Not recorded");
        const shortRef=r.revive_silent_events?.client_ref?.slice(0,8);
        const digits=d.phone?.replace(/\D/g,"").slice(-4);
        const note=[d.district,digits?"•••• "+digits:shortRef?tx("Ref")+" "+shortRef:""].filter(Boolean).join(" · ");
        const lines=[["Phone",d.phone],["Neighborhood",d.district],["Location",locationHtml(demo?tx(d.location):d.location,tx),true],["Service",viewService(lang,d.service)],["Duration",d.duration?d.duration+" "+tx("min"):""],
          ["Quoted price",r.quoted_sar==null?"":String(r.quoted_sar)+" "+tx("SAR")],["Payment",payment],["Notes",demo?tx(d.notes):d.notes]];
        return '<details class="card '+status+'"'+(unassigned&&selected==="unassigned"?' open':'')+'><summary><strong>'+tx(label)+'</strong>'+(note?'<small>'+esc(note)+'</small>':'')+
          '</summary><dl>'+lines.map(([k,v,html])=>'<dt>'+tx(k)+'</dt><dd>'+(v?(html?v:(lang==="ar"?'<bdi>'+esc(v)+'</bdi>':esc(v))):tx('Not recorded'))+'</dd>').join("")+
          '</dl>'+(d.assignment_note?'<small class="conflict">'+esc(tx(d.assignment_note))+'</small>':'')+(d.reschedule_note?'<small class="conflict">'+esc(tx(d.reschedule_note))+'</small>':'')+(!demo?'<details class="edit"><summary>'+tx(unassigned?'Assign therapist':'Edit or reschedule')+'</summary>'+bookingForm(r,token,lang)+'</details>':'')+'</details>';
      }).join("");
      const warning=conflicts?'<strong class="conflict">'+tx("Double-booked start")+'</strong>':'';
      agenda.push('<div class="agenda-slot"><h3><time datetime="'+esc(t)+'">'+esc(t)+'</time> · '+esc(staff.get(k))+'</h3>'+warning+cards+'</div>');
      return '<td>'+warning+cards+'</td>';
    }).join("")+'</tr>').join("");
    const grid='<div class="table-wrap"><table class="grid"><thead><tr><th scope="col">'+tx("Time")+'</th>'+headings+'</tr></thead><tbody>'+cells+'</tbody></table></div>';
    const mobile='<div class="mobile-agenda">'+(agenda.length?agenda.join(""):'<p class="hint">'+tx("No bookings in this view.")+'</p>')+
      '<details class="availability"><summary>'+tx("Time slots")+'</summary>'+grid+'</details></div>';
    return '<section class="day"><h2>'+esc(pretty)+'</h2>'+(friday?'<p class="hint">'+tx("Friday: first start 14:00 · last start 22:30, subject to availability.")+'</p>':'')+
      '<div class="desktop-grid">'+grid+'</div>'+mobile+'</section>';
  }).join("");
  const unassigned=rows.filter(r=>r.status==="confirmed"&&staffKey(r.therapist)==="unassigned").length;
  const assignUrl='?'+new URLSearchParams({date,days:String(days),therapist:"unassigned",lang});
  const assignNotice=!demo&&unassigned ? '<p class="assign banner"><strong>'+(lang==="ar"?'عدد الحجوزات المؤكدة بدون أخصائي: '+unassigned:unassigned+' confirmed '+(unassigned===1?'booking needs':'bookings need')+' a therapist.')+'</strong> '+(selected==="unassigned"?"":'<a href="'+esc(assignUrl)+'">'+tx("Show unassigned bookings")+'</a>')+'</p>' : '';
  return assignNotice+'<form id="calendar-filters" class="filters" method="get" action="/revive/schedule"><input type="hidden" name="lang" value="'+lang+'"><label>'+tx("Date")+' <input type="date" name="date" value="'+esc(date)+'"></label><label>'+tx("View")+' <select name="days"><option value="1">'+tx("Day")+'</option><option value="7"'+(days===7?' selected':'')+'>'+tx("Week")+'</option></select></label><label>'+tx("Therapist")+' <select name="therapist"><option value="">'+tx("All therapists")+'</option>'+options+'</select></label>'+(demo?'<input type="hidden" name="preview" value="1">':'')+'<button type="submit">'+tx("View")+'</button></form><script>'+calendarFilterScript+'</script>'+
    '<nav class="links" aria-label="Calendar navigation"><a href="'+esc(link(dateAt(-days)))+'">'+tx("Previous")+'</a><a href="'+esc(link(calendarDate()))+'">'+tx("Today")+'</a><a href="'+esc(link(dateAt(days)))+'">'+tx("Next")+'</a></nav>'+
    '<p class="legend"><span class="booked">'+tx("Booked")+'</span> <span class="cancelled">'+tx("Cancelled")+'</span> <span class="unknown">'+tx("Check availability")+'</span></p>'+
    '<p class="hint">'+tx("Saudi time · Core slots and confirmed starts. The calendar shows a 30-minute buffer after recorded sessions; check the therapist’s shift and driver travel before offering a gap.")+'</p>'+slices;
}

function page(date, days, rows, token, staffFilter, demo, lang="en") {
  const t=key=>calT(lang,key);
  const other=lang==="ar"?"en":"ar";
  const switchUrl='/revive/schedule?'+new URLSearchParams({date,days:String(days),therapist:staffFilter,lang:other,...(demo?{preview:"1"}:{})});
  const demoUrl='/revive/schedule?'+new URLSearchParams({date,days:String(days),therapist:staffFilter,lang,...(demo?{}:{preview:"1"})});
  const htmlStart='<!doctype html><html lang="'+lang+'" dir="'+(lang==="ar"?"rtl":"ltr")+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">';
  return htmlStart + '<title>'+t("Revive therapist calendar")+'</title><meta name="theme-color" content="#654081"><link rel="manifest" href="/revive/calendar.webmanifest"><link rel="apple-touch-icon" href="/revive/calendar-180.png"><meta name="apple-mobile-web-app-capable" content="yes">' +
    '<style>'+"body{font:16px system-ui;margin:clamp(12px,3vw,32px);color:#291a35;background:#fbf8ff}h1,h2{margin:0 0 12px}a{color:#654081}.filters,.links{display:flex;gap:12px;flex-wrap:wrap;align-items:end;margin:16px 0}.filters label{display:grid;gap:4px;font-size:.85rem;font-weight:600}input,select,button{font:inherit;border:1px solid #b9a7c8;border-radius:7px;padding:7px;background:white;color:inherit}button{cursor:pointer}.day,.review{background:white;border:1px solid #e4d9ef;border-radius:14px;padding:13px;margin:16px 0}.table-wrap,.review{overflow-x:auto}table{border-collapse:collapse;width:100%;text-align:left}td,th{padding:8px;border-bottom:1px solid #e8dfef;vertical-align:top}.grid th:first-child{position:sticky;left:0;background:white;white-space:nowrap}.grid td{min-width:105px}.grid thead th{background:#f4ebff}.card,.legend span{border-radius:8px;padding:7px;display:inline-block}.card{display:block;margin-bottom:4px}.card small{display:block;margin-top:3px}.booked{background:#e4d1fa;color:#33164f}.assign{background:#fff1cf;color:#593901}.banner{border:1px solid #dbb86c;border-radius:8px;padding:10px}.cancelled{background:#ffe5e5;color:#78212c}.unknown{background:#f4f3f6;color:#514b5d;font-size:.86rem}.buffer{background:#e8e6ec;color:#473d52;font-size:.86rem}.card summary{cursor:pointer}.card dl{margin:.5rem 0;font-size:.86rem}.card dt{font-weight:650}.card dd{margin:0 0 .35rem;overflow-wrap:anywhere}.edit form,.review form{max-width:900px}.edit label,.review label{display:grid;gap:2px;font-size:.78rem}.edit input,.review input{max-width:190px}.conflict{display:block;color:#8e281b}.hint{color:#514b5d;font-size:.9rem}.review form{display:flex;flex-wrap:wrap;gap:4px}"+calendarMobileCss+'</style>'+
    '<header class="calendar-top"><h1>'+t("Revive therapist calendar")+'</h1><a class="lang-switch" lang="'+other+'" href="'+esc(switchUrl)+'">'+(other==="ar"?"العربية":"English")+'</a></header>'+
    '<div class="calendar-secondary"><a href="/revive/dialogue">'+t("Dialogue review")+'</a> · <a href="'+esc(demoUrl)+'">'+t(demo?"Back to live bookings":"See sample bookings")+'</a></div>'+
    (demo?'<p><strong>'+t("Sample data only. Nothing here is saved.")+'</strong></p>':installHelp(lang))+
    scheduleGrid(date,days,rows,staffFilter,token,demo,lang)+(demo?"":'<p class="hint">'+t("Staff WhatsApp confirmations add bookings automatically. An unassigned booking is still confirmed. Open a booking to edit its date, time, therapist or service. Calendar edits do not send WhatsApp messages.")+'</p>');
}
export function makeStore(base,key) {
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(base) || !key) throw Error("database configuration missing");
  return async (table,query="",options={}) => {
    const {timeoutMs=8000,...fetchOptions}=options;
    const r = await fetch(new URL("/rest/v1/"+table+query,base), {
      ...fetchOptions, redirect:"error", signal:AbortSignal.timeout(timeoutMs),
      headers:{apikey:key,authorization:"Bearer "+key,"content-type":"application/json",...options.headers}
    });
    if(!r.ok) throw Error("silent database unavailable");
    return r.status===204||options.method==="POST" ? null : r.json();
  };
}
export function makeHandler({secret,connection,identityKey,cutoff,store,dashboardPassword,driverPhone,dispatchPhones,readStaffProfile,reviewCaptureUntil=0,dispatchCaptureUntil=0,replayConfig=null}) {
  if (!secret || !connection || !identityKey || !Number.isFinite(Date.parse(cutoff))) throw Error("observer configuration missing");
  return async (req,res) => {
    res.setHeader("Cache-Control","no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    const calendarScriptPolicy=req.url?.split("?")[0]==="/revive/schedule"?" script-src 'sha256-"+calendarFilterHash+"'; manifest-src 'self'; img-src 'self';":"";
    res.setHeader("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline';"+calendarScriptPolicy+" form-action 'self'; frame-ancestors 'none'");
    const redirect = path => { res.writeHead(303,{Location:path}); res.end(); };
    const send = (status, value="", type="text/plain; charset=utf-8") => {
      res.writeHead(status,{"Content-Type":type}); res.end(value);
    };
    try {
      const url = new URL(req.url,"http://localhost");
      if (req.method==="GET" && calendarAssets.has(url.pathname)) {
        const asset=calendarAssets.get(url.pathname);
        return send(200,asset.value,asset.type);
      }
      if (req.method==="GET" && url.pathname==="/health") return send(200,'{"status":"ok","mode":"silent"}',"application/json");
      if (req.method==="GET" && url.pathname==="/ready") {
        await store("revive_silent_events","?select=event_key&limit=0");
        return send(200,'{"ready":true,"mode":"silent"}',"application/json");
      }
      if (req.method==="POST" && url.pathname==="/waia/webhook") {
        const raw=await body(req);
        if (!validSignature(raw,req.headers,secret)) return send(403);
        let event;
        try { event=JSON.parse(raw); } catch { return send(400); }
        const row=project(event ?? {},identityKey,connection,driverPhone,dispatchPhones);
        let replayObservation=null;
        if (row && Date.parse(row.occurred_at)>=Date.parse(cutoff)) {
          if(readStaffProfile && row.direction==="staff" && row.media_type==="image"){
            const canonicalPhone=v=>{
              const n=String(v??"").replace(/\D/g,"");
              return /^05\d{8}$/.test(n)?"966"+n.slice(1):n;
            };
            const internal=[driverPhone,...Object.values(dispatchPhones??{})].map(canonicalPhone).filter(Boolean);
            if(!internal.includes(canonicalPhone(event.data?.message?.to))){
              const therapist=await readStaffProfile(event.data?.message?.image);
              if(["James","Daisy","Jenalyn","Sandre"].includes(therapist)){
                row.booking_details={...(row.booking_details??{}),assignment_clue:{type:"offered_profile",therapist}};
              }
            }
          }
          const dispatchObservation=row.booking_details?.dispatch_observation;
          replayObservation=dispatchObservation??null;
          if(dispatchObservation) {
            delete row.booking_details.dispatch_observation;
            if(!Object.keys(row.booking_details).length) delete row.booking_details;
          }
          // The calendar only uses verified therapist-recipient handoffs; keep legacy observations out of assignment triggers.
          if(dispatchObservation) {
            delete row.booking_details?.dispatch_clue;
            delete row.booking_details?.dispatch_entries;
          }
          await store("revive_silent_events","?on_conflict=event_key",{
            method:"POST", headers:{Prefer:"resolution=ignore-duplicates,return=minimal"}, body:JSON.stringify(row)
          });
          if(dispatchObservation && Date.now()<dispatchCaptureUntil) {
            try {
              await store("rpc/revive_capture_dispatch_pilot","",{
                method:"POST", timeoutMs:850, body:JSON.stringify({
                  payload:{event_key:row.event_key,occurred_at:row.occurred_at,...dispatchObservation}
                })
              });
            } catch { console.warn("Revive temporary dispatch capture skipped"); }
          }
          if(Date.now()<reviewCaptureUntil){
            try {
              const sample=reviewRow(event,row,identityKey,driverPhone,dispatchPhones);
              if(sample) await store("revive_review_sample_48h","?on_conflict=sample_event",{
                method:"POST",timeoutMs:850,headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify(sample)
              });
            } catch { console.warn("Revive temporary review sample save skipped"); }
          }
        }
        if(replayConfig) {
          try {
            const replay=sealReplay(event,{config:replayConfig,connection,driverPhone,dispatchPhones,identityKey,observation:replayObservation});
            if(replay) await store("rpc/revive_dispatch_replay_write","",{method:"POST",timeoutMs:850,body:JSON.stringify({payload:replay})});
          } catch { console.warn("Revive private dispatch replay save skipped"); }
        }
        return send(200,'{"status":"ok"}',"application/json");
      }
      if (url.pathname==="/revive/dispatch-replay") {
        res.setHeader("Referrer-Policy","no-referrer");
        res.setHeader("X-Content-Type-Options","nosniff");
        res.setHeader("X-Frame-Options","DENY");
        res.setHeader("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
        res.setHeader("X-Robots-Tag","noindex, nofollow, noarchive");
        const result=await renderDispatchReplay(req,url,replayConfig,(args)=>store("rpc/revive_dispatch_replay_read","?"+new URLSearchParams(Object.entries(args).filter(([,v])=>v!==null)),{}));
        if(result.status===401)res.setHeader("WWW-Authenticate",'Basic realm="Revive owner replay"');
        return send(result.status,result.body,result.type);
      }
      if (["/revive/schedule","/revive/dialogue"].includes(url.pathname)) {
        if (!dashboardPassword || dashboardPassword.length<24) return send(404);
        const encoded = Buffer.from("coordinator:"+dashboardPassword).toString("base64");
        if (!equal(req.headers.authorization ?? "", "Basic "+encoded)) {
          res.setHeader("WWW-Authenticate",'Basic realm="Revive coordinator"');
          return send(401);
        }
        const token=createHmac("sha256",dashboardPassword).update("coordinator-form-v1").digest("hex");
        if (req.method==="POST") {
          const f=new URLSearchParams((await body(req,10000)).toString("utf8"));
          const id=f.get("id")??"";
          if (!equal(f.get("token")??"",token) || !/^[a-f0-9]{64}$/.test(id)) return send(403);
          const [e]=await store("revive_silent_events",`?select=event_key,kind,faq_intent&event_key=eq.${id}&limit=1`);
          if (!e) return send(404);
          let table,data,conflict;
          if (url.pathname.endsWith("/dialogue")) {
            const decision=f.get("decision"), reply=(f.get("reply")??"").trim();
            if (!e.faq_intent || !["approved","rejected"].includes(decision) || reply.length>600 ||
                (decision==="approved" && (!reply || /https?:|[@]|(?:[+\d][ .-]?){7}/i.test(reply)))) return send(400);
            table="revive_silent_faq_review"; conflict="example_key";
            data={example_key:id,decision,reply:decision==="approved"?reply:"",updated_at:new Date().toISOString()};
          } else {
            const date=f.get("date"),time=f.get("time"),therapist=(f.get("therapist")??"").trim();
            const status=f.get("status"),payment=f.get("payment"),q=f.get("quote")??"";
            if (e.kind!=="confirmation_candidate" || !dateOk(date??"") ||
               !/^([01]\d|2[0-3]):[0-5]\d$/.test(time??"") || !therapist || therapist.length>60 ||
               !["confirmed","cancelled"].includes(status) || !["pending","deposit_verified","paid_verified"].includes(payment) ||
               (q && !/^\d{1,4}(?:\.\d{1,2})?$/.test(q))) return send(400);
            const details=readDetails(f);
            const version=f.get("version")??"";
            if(!details||!Number.isFinite(Date.parse(version))) return send(400);
            const [prior]=await store("revive_silent_schedule","?select=booking_details,visit_date,visit_time,therapist,updated_at&event_key=eq."+id+"&limit=1");
            if (!prior) return send(404);
            const stale=()=>send(409,"This booking changed after you opened it. Go back, refresh the calendar and reopen the booking before saving.");
            if(prior.updated_at!==version) return stale();
            const now=new Date().toISOString();
            const slotChanged=prior.visit_date!==date||prior.visit_time.slice(0,5)!==time;
            const next={...prior.booking_details,...details};
            if(prior.therapist!==therapist) {next.assignment_source="manual";next.assignment_note=null;delete next.driver_crosscheck;}
            if(details.location!==undefined&&details.location!==prior.booking_details?.location){ const pin=pinReference(details.location,identityKey);if(pin)next.pin_ref=pin;else delete next.pin_ref;delete next.driver_crosscheck; }
            if(slotChanged){ next.manual_slot_at=now;next.reschedule_note=null;delete next.driver_crosscheck; }
            const patched=await store("revive_silent_schedule","?event_key=eq."+id+"&updated_at=eq."+encodeURIComponent(version)+"&select=event_key",{
              method:"PATCH",headers:{Prefer:"return=representation"},
              body:JSON.stringify({visit_date:date,visit_time:time,therapist,status,quoted_sar:q?Number(q):null,payment_state:payment,booking_details:next,updated_at:now})
            });
            if(!patched?.length) return stale();
            return redirect("/revive/schedule?"+new URLSearchParams({date,lang:calLocale(f.get("lang"))??localeFrom(req,url)}));
          }
          await store(table,"?on_conflict="+conflict,{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(data)});
          return redirect(url.pathname);
        }
        if (req.method!=="GET") return send(405);
        if (url.pathname.endsWith("/dialogue")) {
          const [events,decisions]=await Promise.all([
            store("revive_silent_events","?select=event_key,client_ref,direction,occurred_at,faq_intent,faq_language,faq_variant,staff_example&order=occurred_at.desc&limit=800"),
            store("revive_silent_faq_review","?select=example_key,decision,reply&order=updated_at.desc&limit=800")
          ]);
          const byId=new Map(decisions.map(x=>[x.example_key,x])), next=new Map(), pairs=[];
          for (const e of events) {
            const n=next.get(e.client_ref);
            if (e.direction==="staff") {next.set(e.client_ref,e);continue;}
            next.delete(e.client_ref);
            if(e.faq_intent) pairs.push({...e,example:n&&Date.parse(n.occurred_at)-Date.parse(e.occurred_at)<=7200000?n.staff_example:null});
          }
          const grouped=new Map(); for (const e of pairs) { const k=e.faq_intent+" / "+e.faq_language; if (!grouped.has(k)) grouped.set(k,[]); grouped.get(k).push(e); }
          const html=[...grouped].map(([group,examples])=>`<h2>${esc(group)} · ${examples.length}</h2>`+examples.slice(0,20).map(e=>{
            const saved=byId.get(e.event_key);
            return `<details><summary>${esc(e.faq_variant)} · ${esc(saved?.decision??"pending")} · ${esc(e.occurred_at)}</summary><p>Staff replied: ${esc(e.example??"No reusable example captured")}</p><form method="post"><input type="hidden" name="token" value="${token}"><input type="hidden" name="id" value="${esc(e.event_key)}"><label>Proposed reply <textarea name="reply" maxlength="600">${esc(saved?.reply||proposedReply(e.faq_intent,e.faq_language))}</textarea></label><button name="decision" value="approved">Approve / save edit</button><button name="decision" value="rejected">Reject</button></form></details>`;
          }).join("")).join("");
          return send(200,heading+`<title>Revive dialogue review</title><h1>Revive dialogue review</h1><a href="/revive/schedule">Schedule</a><p>Review the most recent examples grouped by intent. Keep names and private details out of reusable replies. No reply is sent by approving a draft.</p>${html}`,"text/html; charset=utf-8");
        }
        const lang=localeFrom(req,url);
        if (calLocale(url.searchParams.get("lang"))) res.setHeader("Set-Cookie","revive_calendar_lang="+lang+"; Path=/revive; Max-Age=31536000; SameSite=Lax; Secure; HttpOnly");
        res.setHeader("Content-Language",lang);
        const date=url.searchParams.get("date") ?? calendarDate();
        const parsed = /^20\d\d-\d\d-\d\d$/.test(date) ? new Date(date) : new Date(NaN);
        if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0,10)!==date) return send(400);
        const days=url.searchParams.get("days")==="7"?7:1;
        const until=new Date(+parsed+days*86400000).toISOString().slice(0,10);
        const demo=url.searchParams.get("preview")==="1";
        if(demo) {
          const example=(therapist,visit_time,district,service,duration,status="confirmed")=>({visit_date:date,visit_time,therapist,status,quoted_sar:200,payment_state:"pending",
            booking_details:{phone:"+00000001942",district,service,duration,location:"Example address only",notes:"Fictional booking for preview."}});
          return send(200,page(date,days,[example("James","17:30","Jalmuda","Deep tissue",60),example("Daisy","19:00","Jubail Balad","Relaxation",90),example("Jenalyn","20:30","Jubail Industrial","Hot stones",60,"cancelled")],token,staffKey(url.searchParams.get("therapist")),true,lang),"text/html; charset=utf-8");
        }
        const rows = await store("revive_silent_schedule",`?select=event_key,visit_date,visit_time,therapist,status,quoted_sar,payment_state,booking_details,updated_at,revive_silent_events(client_ref)&visit_date=gte.${date}&visit_date=lt.${until}&order=visit_date,visit_time&limit=500`);
        return send(200,page(date,days,rows,token,staffKey(url.searchParams.get('therapist')),false,lang),"text/html; charset=utf-8");
      }
      // The legacy provider route and everything else are inactive.
      return send(404);
    } catch {
      if (!res.headersSent) send(503);
    }
  };
}
export function serve(env=process.env) {
  const store=makeStore(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY);
  return createServer(makeHandler({
    secret:env.WAIA_CONNECT_WEBHOOK_SECRET, connection:env.WAIA_CONNECT_CONNECTION_ID,
    identityKey:env.REVIVE_OBSERVER_IDENTITY_KEY, cutoff:env.REVIVE_OBSERVER_CUTOFF,
    dashboardPassword:env.REVIVE_OBSERVER_DASHBOARD_PASSWORD, driverPhone:env.REVIVE_DISPATCH_DRIVER, dispatchPhones:{James:env.REVIVE_DISPATCH_JAMES,Daisy:env.REVIVE_DISPATCH_DAISY,Jenalyn:env.REVIVE_DISPATCH_JENALYN,Sandre:env.REVIVE_DISPATCH_SANDRE},
    replayConfig:parseReplayConfig(env),
    readStaffProfile:makeStaffProfileReader({apiKey:env.WAIA_CONNECT_API_KEY}), reviewCaptureUntil:Date.parse("2026-12-10T00:00:00Z"), dispatchCaptureUntil:Date.parse("2026-12-12T12:00:00Z"), store
  })).listen(Number(env.PORT || 3000));
}

