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
  james:"James","جيمس":"James","جيمز":"James",daisy:"Daisy",daisey:"Daisy",dazy:"Daisy","ديزي":"Daisy","دايزي":"Daisy","داييسي":"Daisy",jennalyn:"Jenalyn",jenny:"Jenalyn",jen:"Jenalyn",jeanie:"Jenalyn",jeannie:"Jenalyn",jennie:"Jenalyn",genie:"Jenalyn",jay:"Jenalyn","جنلن":"Jenalyn",janelle:"Jenalyn",jenelyn:"Jenalyn","جيني":"Jenalyn",jenalyn:"Jenalyn","جينالين":"Jenalyn","جينلن":"Jenalyn","جونلن":"Jenalyn","جني":"Jenalyn","جينلين":"Jenalyn","جنالين":"Jenalyn","جينيلين":"Jenalyn","جينيلن":"Jenalyn","جانيلين":"Jenalyn",
  sandra:"Sandre",sandray:"Sandre",sandry:"Sandre",sandre:"Sandre",sander:"Sandre","ساندرا":"Sandre","ساندري":"Sandre","ساندر":"Sandre","ساندريه":"Sandre"
});
const weekdayKeys=["الاحد","الاثنين","الثلاثاء","الاربعاء","الخميس","الجمعه","السبت"];
function field(copy, labels) {
  const found=arNorm(copy).split(/\r?\n/).flatMap(line=>{
    const parts=line.match(/^[^\p{L}\p{N}]*(.*?)\s*[:：]\s*(.*?)\s*$/u);
    return parts&&labels.includes(parts[1].trim().toLowerCase())?[parts[2]]:[];
  });
  return found.length===1?found[0]:"";
}

function operativeConfirmation(copy) {
  const lines=copy.split(/\r?\n/);
  const clean=s=>arNorm(s).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,"").trim();
  const header=lines.findIndex(line=>line.trim());
  if(header<0||!/^(?:تم تاكيد (?:موعدك|موعدكم|حجزك|حجزكم|الحجز)|your (?:booking|appointment) (?:is|has been) (?:confirmed|scheduled)|booking confirmed)$/i.test(clean(lines[header])))return copy;
  const footer=lines.findIndex((line,index)=>index>header&&/^(?:شروط (?:الحجز والالغاء|الالغاء والحجز|الالغاء)|سياسه (?:الحجز والالغاء|الالغاء والحجز|الالغاء)|(?:booking and )?cancellation policy)$/i.test(clean(line)));
  if(footer<0)return copy;
  const body=lines.slice(0,footer).join("\n");
  return field(body,["اليوم","التاريخ","date","day"])&&field(body,["الساعه","الوقت","time"])?body:copy;
}

function localBookingDate(value, occurred) {
  const v=value.trim().replace(/\*/g,"").trim();
  if(isoDate(v)) return v;
  if(/^(?:today|tomorrow|اليوم|بكره|بكرا|غدا)$/i.test(v)) {
    const tomorrow=/^(?:tomorrow|بكره|بكرا|غدا)$/i.test(v);
    return new Date(+occurred+(tomorrow?27:3)*3600000).toISOString().slice(0,10);
  }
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

const phoneDigits = x => String(x??"").trim().replace(/^whatsapp:/i,"").replace(/[\s()+-]/g,"");
function knownTherapist(value) {
  const word=arNorm(value).toLowerCase().replace(/[*_]/g,"").trim().replace(/^(?:الاخصائيه?|المعالجه?|therapist)\s+/u,"").replace(/[.!،]+$/u,"").trim();
  return Object.hasOwn(therapistNames,word)?therapistNames[word]:null;
}
function bookingClue(copy,staff,occurred) {
  const txt=arNorm(normalize(copy)).toLowerCase().replace(/[*_]/g,"").trim().replace(/[.!،؟?]+$/,"").trim();
  const uncertain=/\b(?:if|maybe|not|but|instead|was|might)\b|غير متاح|مو متاح|مش متاح|كانت|او\s|لو\s|ممكن\s|ما (?:هي |هو )?متاح/;
  if (staff) {
    if (/^(?:لا|no)[\s،,!]*$|\b(?:not available|unavailable|cancelled|canceled|rescheduled|(?:can'?t|cannot) (?:make|do))\b|غير متاح|(?:مو|مش|ما (?:هي |هو )?)(?:\s*)(?:متاح|فاضي)|ما (?:تقدر|يقدر)|اعتذر|الغاء/.test(txt)) return {type:"stop"};
    if (!txt||/[؟?]/.test(copy)||uncertain.test(txt)) return null;
    const assigned=txt.match(/^(?:you(?:'ll| will) (?:have|receive|be seen by)|your therapist (?:will be|is)|we(?:'ve| have) assigned|بيجيك|بتجيك|بتجيكم|راح تجيك|راح يجيك|حجزناك مع|تم الحجز مع|حجزك مع|موعدك مع|جلستك مع|الجلسه مع|الاخصائيه بتكون|الاخصائي بيكون|بتكون معك|بيكون معك)\s+((?:(?:الاخصائيه?|المعالجه?)\s+)?[\p{L}]+)$/u);
    const available=txt.match(/^(?:(?:yes|ايه|ايوه|ايوا|نعم|تمام)[،,\s]+)?((?:(?:الاخصائيه?|المعالجه?)\s+)?[\p{L}]+)\s+(?:is available|متاحه?|فاضيه?)$/u);
    const named=knownTherapist(assigned?.[1]??available?.[1]??"");
    if(named) return {type:assigned?"assigned":"available",therapist:named};
    if (/^(?:(?:yes|ok(?:ay)?|sure|ايه|ايوه|ايوا|نعم|تمام|اوكي|ابشري?|اوك)(?:[،,\s]+(?:(?:she|he)(?:'s| is) available|متاحه?|فاضيه?))?(?:\s*👍[🏻-🏿]?)?|(?:she|he)(?:'s| is) available|متاحه?|فاضيه?|👍[🏻-🏿]?)$/u.test(txt)) return {type:"ack"};
    return null;
  }
  if(!txt||uncertain.test(txt)) return null;
  const head=txt.match(/^(?:(?:i (?:want|choose|would like)|(?:can i (?:book|get|have)|i would like to book)(?: with)?|is|ابغى|ابي|ابغا|ابغي|اختار|عندكم|هل|ممكن احجز مع|اقدر احجز مع|اقدر مع)\s+)?(?:(?:مع|عند)\s+)?((?:(?:الاخصائيه?|المعالجه?)\s+)?[\p{L}]+)(.*)$/u);
  const therapist=knownTherapist(head?.[1]??"");
  if(!therapist) return null;
  const tail=(head?.[2]??"").trim().replace(/^(?:available|متاحه?|فاضيه?)(?:\s+|$)/,"");
  const timing=tail.match(/^(?:(?:at|for|على|الساعه)\s+)?(\d{1,2}(?::[0-5]\d)?(?:\s*(?:am|pm|مساء|صباحا?|م|ص))?)?(?:\s*(today|tomorrow|اليوم|بكره|بكرا))?$/u);
  if(!timing) return null;
  const [,clock,relative]=timing;
  const localDay=relative?new Date(+occurred+(3+(/^(?:tomorrow|بكره|بكرا)$/.test(relative)?24:0))*3600000).toISOString().slice(0,10):null;
  const visitTime=clock?localBookingTime(clock,false)??localBookingTime(clock,true):null;
  if(clock&&!visitTime) return null;
  return {type:"requested",therapist,...(visitTime?{time:visitTime}:{}),...(localDay?{date:localDay}:{})};
}


function knownMapsPin(value) {
  const matches=[...String(value??"").matchAll(/https:\/\/[^\s<>]+/gi)];
  if(matches.length!==1) return null;
  try {
    const u=new URL(matches[0][0].replace(/[.,)]+$/,""));
    if(u.username||u.password||u.port) return null;
    if(u.hostname==="maps.app.goo.gl"&&/^\/[a-z0-9_-]{6,}\/?$/i.test(u.pathname))return u.hostname+u.pathname.replace(/\/$/,"");
    if(["maps.google.com","www.google.com","google.com"].includes(u.hostname)&&/^\/maps\/(?:place\/|@)/i.test(u.pathname))return u.hostname+u.pathname+u.search;
  }catch{}
  return null;
}
export function pinReference(value,key){
  const pin=knownMapsPin(value);
  return pin&&key?tag(key,"pin",pin):null;
}
function dispatchBatch(copy,role,therapist,occurred,key,recipient) {
  if (!role || !copy) return [];
  const txt=arNorm(copy).replace(/\b([ap])\.m\./gi,(_m,a)=>a+"m");
  const headings=[...txt.matchAll(/^\s*(today|tomorrow|اليوم|بكره|بكرا|20\d{2}-\d\d-\d\d)\s*[:.!]?\s*$/gmi)];
  if(headings.length>1||/(?:^|\s)(?:next week|tomorrow|بكره|بكرا)(?:\s|$)/i.test(txt)&&!headings.length) return [];
  const heading=headings[0]?.[1]?.toLowerCase();
  const offset=heading&&/^(?:tomorrow|بكره|بكرا)$/.test(heading)?1:0;
  const day=isoDate(heading)??new Date(+occurred+(3+offset*24)*3600000).toISOString().slice(0,10);
  const captured=+occurred;
  const friday=new Date(day+"T12:00:00Z").getUTCDay()===5;
  const future=(x)=>{
    const minutes=Date.parse(day+"T"+x+":00+03:00");
    return Number.isFinite(minutes)&&minutes>=captured-5*60000&&minutes<captured+3*86400000;
  };
  const localPhone=s=>/^05\d{8}$/.test(s)?"966"+s.slice(1):s;
  const noHeading=headings.length?txt.replace(headings[0][0],"\n"):txt;
  const sections=role==="driver"
    ?noHeading.split(/🔴|(?:\r?\n)(?=\s*(?:location\s*:\s*)?https:\/\/)/i)
    :noHeading.split(/🔴|(?:\r?\n)(?=\s*(?:\+?9665\d{8}|05\d{8})\s*(?:\r?\n|$))/i);
  const out=[];
  for(const block of sections.slice(0,40)){
    if(/\b(?:cancel(?:led)?|rescheduled|ignore|not confirmed|change(?:d)?)\b|الغاء|تاجيل|مو مؤكد/.test(block.toLowerCase()))continue;
    const times=[...new Set([...block.matchAll(/(?:^|\s)(?:@|at\s+|for\s+)\s*(\d{1,2})(?::?([0-5]\d))?\s*(am|pm|م|ص)(?=$|[\s,.!؛])/gim)].map(([,h,m,a])=>localBookingTime(h+":"+ (m??"00")+" "+a,friday)).filter(Boolean))];
    if(times.length!==1||!future(times[0]))continue;
    const type={role,date:day,time:times[0]};
    if(role==="therapist"){
      const phones=[...new Set([...block.matchAll(/^\s*(\+?9665\d{8}|05\d{8})[ \t]*$/gm)].map(x=>localPhone(phoneDigits(x[1]))))];
      if(phones.length!==1||phones[0]===recipient||!therapist)continue;
      out.push({...type,therapist,client_ref:tag(key,"client",phones[0]).slice(0,20)});
    }else{
      const names=[...new Set([...block.matchAll(/[\p{L}]+/gu)].map(x=>knownTherapist(x[0])).filter(Boolean))];
      const pin=knownMapsPin(block);
      if(names.length!==1||!pin)continue;
      out.push({...type,therapist:names[0],pin_ref:tag(key,"pin",pin)});
    }
  }
  return out;
}

// Extract minimized dispatch evidence for the guarded pilot. Never retain message text.
function observeDispatch(copy, role, recipientTherapist, occurred, key, recipient, phoneHandoff=false) {
  const txt=arNorm(copy).replace(/\b([ap])\.m\./gi,"$1m");
  const rows=txt.split(/\r?\n/).map(line=>line.trim().replace(/^[*•]+\s*|\s*[*]+$/g,""));
  const datePattern=/^(today|tomorrow|اليوم|بكره|بكرا|غدا|20\d{2}-\d\d-\d\d)\s*[:.!]?$/i;
  const dateLabel=/^(?:date|day|appointment date|visit date|التاريخ|اليوم|تاريخ الموعد)\s*[:：]/i;
  const dayParts=rows.flatMap(l=>l.split(/[|•;؛]/u).map(s=>s.trim())).filter(l=>datePattern.test(l)||dateLabel.test(l));
  const offset=x=>new Date(+occurred+(3+24*x)*3600000).toISOString().slice(0,10);
  const resolveDay=value=>{
    const v=value.trim().toLowerCase();
    if(/^(today|اليوم)$/.test(v))return offset(0);
    if(/^(tomorrow|بكره|بكرا|غدا)$/.test(v))return offset(1);
    return localBookingDate(v,occurred);
  };
  const dates=dayParts.map(l=>resolveDay(l.replace(dateLabel,"").replace(/[:.!]$/,"")));
  if(dates.some(d=>!d)||new Set(dates).size>1)return {role,reason:"date_unclear",entries:[]};
  const date=dates[0]??offset(0);
  if(!dates.length&&/\b(?:tomorrow|next week|next monday|next tuesday)\b|بكره|بكرا|الاسبوع الجاي/i.test(txt))return {role,reason:"date_unclear",entries:[]};
  const friday=new Date(date+"T12:00:00Z").getUTCDay()===5;
  const sections=txt.split(/🔴|(?:\r?\n)\s*(?:-{3,}|={3,})\s*(?:\r?\n|$)/).slice(0,40);
  const entries=[];
  const reasons=new Set();
  // Keep appointment fragments separate; never scan arbitrary prose for a person or time.
  const fragments=block=>block.split(/(?:\r?\n|[|•;؛]|\s+[-–—]\s+)/u).map(l=>l.trim().replace(/^[_*]+\s*|\s*[_*]+$/g,"")).filter(Boolean);
  const phonePattern=/^(?:\+?966|00966|0)[ .()-]*5(?:[ .()-]*\d){8}$/;
  const phoneLabel=/^(?:client(?:['’]s)?(?: phone(?: number)?| number| mobile)?|customer(?:['’]s)?(?: phone(?: number)?| number| mobile)?|mobile(?: number)?|phone(?: number)?|رقم العميل(?:ه)?|رقم الزبون(?:ه)?|رقم الجوال|جوال العميل(?:ه)?|جوال)\s*[:：-]\s*/iu;
  const parsePhone=value=>{
    const v=value.trim().replace(/^(?:📞|☎️?|📱)\s*/u,"");
    if (phonePattern.test(v)) return v.replace(/\D/g,"").replace(/^00966/,"966").replace(/^05/,"9665");
    const wa=v.match(/^https:\/\/wa\.me\/((?:966|00966|0)5\d{8})\/?$/i);
    return wa?.[1]?.replace(/^00966/,"966").replace(/^05/,"9665")??null;
  };
  const timeLabel=/^(?:time|visit time|appointment time|massage time|booking time|slot|الوقت|الساعه|وقت الموعد|وقت الجلسه|موعد الجلسه)\s*[:：-]\s*/i;
  const nameLabel=/^(?:therapist|assigned therapist|drop[- ]?off (?:for|to)|الاخصائي(?:ه)?|المعالج(?:ه)?|توصيل (?:لـ?|الى))\s*[:：-]\s*/i;
  // WhatsApp dispatches use PM shorthand; keep it confined to whole clock fragments.
  const clockEmoji=/^(?:[🕐-🕧]|[⏰⏱⏲⌚🕰])\uFE0F?\s*/u;
  const timePrefix=/^(?:[@:：]\s*|(?:at|الساعه|ساعه)\s+)/iu;
  const clockWords=Object.freeze({one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,twelve:12,
    واحده:1,واحد:1,ثنتين:2,اثنين:2,اثنتين:2,ثلاث:3,ثلاثه:3,اربع:4,اربعه:4,خمس:5,خمسه:5,ست:6,سته:6,سبع:7,سبعه:7,ثمان:8,ثمانيه:8,تمانيه:8,تسع:9,تسعه:9,عشر:10,عشره:10,"اثنا عشر":12,"اثنتا عشره":12});
  const pairA=/^(.{1,36}?)\s*(?:@|\bat\b|الساعه|[🕐-🕧]|[⏰⏱⏲⌚🕰])\uFE0F?\s*(.+)$/iu;
  const pairBare=/^(.{1,36}?)\s+(\d{1,4}(?:\s*[:.]\s*\d{2})?\s*(?:am|pm|صباحا?|مساء?|م|ص)?[.!،]?)$/iu;
  const cleanedClock=x=>x.trim().replace(clockEmoji,"").replace(timePrefix,"").trim().replace(/[.!،]+$/u,"").trim();
  const clockCandidate=(x,allowWords=false)=>{
    const v=cleanedClock(x).toLowerCase();
    if(allowWords&&Object.hasOwn(clockWords,v))return true;
    return /^(?:\d{1,2}(?:\s*[:.]\s*\d{2})?|\d{3,4})(?:\s*(?:[ap]m|صباحا?|مساء?|م|ص))?$/iu.test(v)
      && (!/^\d{1,2}$/.test(v) || +v<=23);
  };
  const clock=x=>{
    let v=cleanedClock(x).toLowerCase();
    if(Object.hasOwn(clockWords,v))v=String(clockWords[v]);
    v=v.replace(/^(\d{1,2})\s*\.\s*(\d{2})/,"$1:$2")
      .replace(/^(\d{1,2})([0-5]\d)(\s*(?:am|pm|م|ص|صباحا?|مساء?))?$/i,"$1:$2$3");
    return localBookingTime(v,friday);
  };
  for(const block of sections){
    if(/\b(?:cancel\w*|reschedul\w*|ignore|replace\w*|not confirmed|instead|change\w*|tentative)\b|الغاء|ملغي|تاجيل|تعديل|مو مؤكد|غير مؤكد/i.test(block)){reasons.add("change_or_cancel");continue;}
    const lines=fragments(block);
    const unique=x=>[...new Set(x)];
    const terminal=x=>knownTherapist(x.replace(/^(?:drop[- ]?off\s+(?:for|to)\s+|(?:مع|ل)\s+)/iu,""));
    const pairs=lines.flatMap(l=>{const m=l.match(pairA)??l.match(pairBare), who=m&&terminal(m[1]);return who&&clockCandidate(m[2],true)?[{therapist:who,clock:m[2]}]:[]});
    const namedFields=lines.filter(l=>nameLabel.test(l)).map(l=>terminal(l.replace(nameLabel,"")));
    const names=unique([...namedFields.filter(Boolean),...lines.map(terminal).filter(Boolean),...pairs.map(x=>x.therapist)]);
    const therapist=role==="therapist"?recipientTherapist:names[0];
    const declared=lines.filter(l=>timeLabel.test(l)).map(l=>clock(l.replace(timeLabel,"")));
    const pickupContext=lines.some(l=>/^(?:pick[- ]?up(?:\b|:)|collect(?:ion)?(?:\b|:)|وقت (?:الاستلام|التحرك)|استلام(?:\s|:|$)|وقت الوصول)/iu.test(l));
    const shorthand=pickupContext?[]:lines.flatMap(l=>clockCandidate(l,clockEmoji.test(l)||timePrefix.test(l))?[clock(l)]:[]);
    const times=unique([...declared,...shorthand,...(pickupContext?[]:pairs.map(x=>clock(x.clock)))]);
    if(!phoneHandoff&&(times.length!==1||!times[0])){reasons.add("time_missing_or_unclear");continue;}
    const time=times[0];
    if(time){
      const scheduled=Date.parse(date+"T"+time+":00+03:00");
      if(dates.length&&(scheduled<+occurred-5*60000||scheduled>=+occurred+3*86400000)){reasons.add("outside_match_window");continue;}
      if(!phoneHandoff&&scheduled<+occurred-5*60000){reasons.add("outside_match_window");continue;}
    }
    const phoneFields=lines.filter(l=>phoneLabel.test(l)).map(l=>parsePhone(l.replace(phoneLabel,"")));
    const phones=unique([...phoneFields,...lines.map(parsePhone)].filter(Boolean));
    if(phones.length>1||phoneFields.includes(null)||phones.includes(recipient)){reasons.add("customer_reference_unclear");continue;}
    if(!therapist||names.length>1||namedFields.includes(null)||names.some(n=>n!==therapist)){reasons.add("therapist_missing_or_unclear");continue;}
    if(phoneHandoff){
      // A phone alone can resolve a unique booking; an ambiguous or malformed time cannot.
      if(role!=="therapist"||!phones[0]||pickupContext||times.length>1||times.includes(null)||
        (!time&&lines.some(l=>timeLabel.test(l)||timePrefix.test(l)||clockEmoji.test(l)))) continue;
      entries.push({therapist,client_ref:tag(key,"client",phones[0]).slice(0,20),
        ...(dates.length?{date}:{}),...(time?{time}:{})});
      continue;
    }
    const pin_ref=pinReference(block,key);
    if((role==="therapist"&&!phones[0])||(!phones[0]&&!pin_ref)){reasons.add("customer_reference_missing");continue;}
    entries.push({role,therapist,date,time,date_source:dates.length?"explicit":"same_day_assumption",
      ...(phones[0]?{client_ref:tag(key,"client",phones[0]).slice(0,20)}:{}),...(pin_ref?{pin_ref}:{})});
  }
  return {role,reason:entries.length?"fields_captured":reasons.values().next().value??"unsupported_format",entries};
}

function rescheduleClue(copy,staff,occurred) {
  const txt=arNorm(copy).toLowerCase().trim().replace(/\b([ap])\.m\./g,"$1m");
  const first=txt.split(/\r?\n/)[0];
  const expressStaff=/^(?:(?:confirmed[,:]?\s+)?(?:your )?(?:appointment|booking) (?:is |has been |was )?rescheduled|(?:تم\s+(?:تغيير|تعديل|نقل|اعاده\s+جدوله)\s+(?:حجزك|الحجز|موعدك|الموعد)))(?:$|[\s.!،:])/i;
  const expressCustomer=/^(?:can (?:i|we) (?:reschedule|move|change) (?:my |our |the )?(?:booking |appointment |it )?|(?:i (?:want|need|would like) to |please )?(?:reschedule|move|change) (?:my |our |the )?(?:booking |appointment |it )?|(?:ممكن |ابغى |ابي )?(?:اغير|نغير|نعدل|اعدل|انقل|ننقل|تغيير|تعديل|نقل) (?:موعدي|الحجز|الموعد|حجزي)\s*)/i;
  if(staff?!expressStaff.test(first):!expressCustomer.test(first)) return null;
  if(staff&&(/[؟?]/.test(first)||/\b(?:if|not|cannot|can't|instead of confirming)\b|اذا|في حال|مو مؤكد|لا نقدر/.test(first))) return null;
  let d=field(copy,["new date","new day","التاريخ الجديد","اليوم الجديد","date","day","التاريخ","اليوم"]);
  let h=field(copy,["new time","الوقت الجديد","الساعه الجديده","time","الوقت","الساعه"]);
  if(!d&&!h){
    const pattern=/(?:^|\s)(?:to|الى|للساعه|لساعه)\s+(\d{1,2}(?::[0-5]\d)?\s*(?:am|pm|مساء|صباحا?|م|ص)?)\s+(today|tomorrow|اليوم|بكره|بكرا|20\d{2}-\d\d-\d\d)[.!؟?]*$/i;
    const end=first.match(pattern);
    if(end){h=end[1];d=end[2];}
  }
  const day=(x)=>{
    if(/^(?:today|tomorrow|اليوم|بكره|بكرا)$/.test(x))
      return new Date(+occurred+(3+(/^(?:tomorrow|بكره|بكرا)$/.test(x)?24:0))*3600000).toISOString().slice(0,10);
    return localBookingDate(x,occurred);
  };
  const date=day(d);
  if(!date) return null;
  const friday=new Date(date+"T12:00:00Z").getUTCDay()===5;
  const time=localBookingTime(h,friday);
  if(!time) return null;
  const oldD=field(copy,["previous date","old date","التاريخ السابق","التاريخ القديم"]);
  const oldT=field(copy,["previous time","old time","الوقت السابق","الوقت القديم"]);
  const oldDate=oldD?day(oldD):null;
  const oldTime=oldT&&oldDate?localBookingTime(oldT,new Date(oldDate+"T12:00:00Z").getUTCDay()===5):null;
  if((oldD||oldT)&&(!oldDate||!oldTime)) return null;
  return {date,time,...(oldDate?{old_date:oldDate,old_time:oldTime}:{})};
}

export function project(event,key,connection,driverPhone,dispatchPhones={}) {
  if (!key || !connection || event.connection?.id !== connection) return null;
  const m = event.data?.message;
  const inbound = event.type === "message.received";
  const staff = event.type === "message.echo" && event.data?.origin === "device";
  if ((!inbound && !staff) || !m || !["text","image","document","audio","video","location","interactive"].includes(m.type)) return null;
  const rawId = m.id || event.id;
  const compact=phoneDigits(inbound ? m.from : m.to);
  const canonicalSaudi=p=>/^05\d{8}$/.test(p)?"966"+p.slice(1):/^009665\d{8}$/.test(p)?p.slice(2):p;
  const digits=canonicalSaudi(compact);
  const occurred = String(m.timestamp ?? event.createdAt ?? "");
  const time = /^\d{10}$/.test(occurred) ? new Date(Number(occurred)*1000) : new Date(occurred);
  if (!rawId || !/^\d{8,15}$/.test(digits) || !Number.isFinite(+time)) return null;
  const copy = normalize(String(m.type === "text" ? m.text?.body ?? "" : "").slice(0,4000));
  const driver = String(driverPhone || "").replace(/^whatsapp:/i,"").replace(/[^0-9]/g,"");
  const localToInternational=canonicalSaudi;
  const driverCopy = staff && !!driver && digits === localToInternational(driver);
  const staffRecipients = staff?["James","Daisy","Jenalyn","Sandre"].filter(name=>{
    const phone=phoneDigits(dispatchPhones?.[name]);
    return /^\d{8,15}$/.test(phone)&&digits===localToInternational(phone);
  }):[];
  const labelledCustomer=localToInternational(phoneDigits(field(copy,["client phone","customer phone","رقم العميل","رقم العميله","رقم الجوال"])));
  const dispatchRecipient=staff&&(driverCopy||staffRecipients.length>0||(/^\d{8,15}$/.test(labelledCustomer)&&labelledCustomer!==digits));
  const dispatchRole=driverCopy&&staffRecipients.length===0?"driver":!driverCopy&&staffRecipients.length===1?"therapist":null;
  const receipt = inbound && /^(image|document)$/.test(m.type);
  const operative=staff&&!dispatchRecipient?operativeConfirmation(copy):copy;
  const dateMatches = [...new Set(operative.match(/\b20\d{2}-\d\d-\d\d\b/g) ?? [])];
  const times = [...new Set([...operative.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\s*(am|pm|ص|م)?(?=$|[^\w])/gi)].map(([,h,m,a]) => {
    const hh = a ? (+h % 12) + (/pm|م/i.test(a) ? 12 : 0) : +h;
    return a && (+h < 1 || +h > 12) ? null : `${String(hh).padStart(2,"0")}:${m}`;
  }).filter(Boolean))];
  const confirmed = /\b(?:your (?:booking|appointment) (?:is|has been) (?:confirmed|scheduled)|booking confirmed)\b|تم\s+تأكيد\s+(?:حجزك|الحجز|موعدك(?:م)?|حجزكم)/i.test(operative) ||
    /(?:تم\s+(?:جدولة|حجز)\s+(?:موعدك|موعدكم)|موعدك(?:م)?\s+(?:مؤكد|مجدول))/.test(operative);
  const cancelled = /\b(?:your (?:booking|appointment) (?:is|has been) cancel[l]?ed|booking cancel[l]?ed)\b|تم\s+إلغاء\s+(?:حجزك|الحجز|موعدك)/i.test(operative);
  const changed = /\brescheduled\b|تم\s+(?:تغيير|تعديل)\s+(?:حجزك|الحجز|موعدك)/i.test(operative);
  const quotes = staff ? [...new Set([...operative.matchAll(/(?:^|[^\d.,])([1-9]\d{0,3}(?:[.,]\d\d)?)[ \t]*(?:SAR\b|SR\b|ريال|ر\.?س)/gi)].map(x=>Number(x[1].replace(",","."))))] : [];
  const ambiguousPrice = /\b(?:deposit|balance|remaining|discount|delivery fee|starts? from|or)\b|عربون|متبقي|خصم|توصيل|ابتداء|\sأو\s/i.test(operative);
  const labelPrice=field(copy,["اجمالي الفاتوره","الاجمالي","total","total price"]).match(/^([1-9]\d{0,3}(?:[.,]\d{1,2})?)\s*(?:ريال|sar|sr|ر\.?س)?(?:\s+غير مدفوعه?)?$/i);
  const quoted = confirmed&&labelPrice ? Number(labelPrice[1].replace(",", ".")) : quotes.length === 1 && !ambiguousPrice ? quotes[0] : null;
  const dayLine=field(operative,["اليوم","التاريخ","date","day"]);
  const hourLine=field(operative,["الساعه","الوقت","time"]);
  const bookedDate=dayLine?localBookingDate(dayLine,time):dateMatches.length===1?isoDate(dateMatches[0]):null;
  const friday=!!bookedDate&&new Date(bookedDate+"T12:00:00Z").getUTCDay()===5;
  const timeCandidate=hourLine?localBookingTime(hourLine,friday):times.length===1?times[0]:null;
  const bookedTime=friday&&timeCandidate&&(timeCandidate<"14:00"||timeCandidate>"22:30")?null:timeCandidate;
  const conditional = /\b(?:once|if) (?:your |the )?(?:booking|appointment)\b|اذا (?:تم |تاكد)|في حال(?![\p{L}])/u.test(arNorm(operative).toLowerCase());
  let kind = staff ? "staff_activity" : receipt ? "media_review" : "customer_activity";
  if (staff) {
    if (cancelled || changed || confirmed) kind = "schedule_review";
    if (confirmed && !conditional && !dispatchRecipient && !cancelled && !changed && bookedDate && bookedTime) kind = "confirmation_candidate";
    if(dispatchRecipient) kind = "staff_activity";
    if (!dispatchRecipient && kind === "staff_activity" && quotes.length) kind = "quote_review";
  }
  // Only retain operational fields from a staff confirmation, not the transcript or any receipt.
  const booking = {};
  const change=m.type==="text"&&!dispatchRecipient&&!cancelled?rescheduleClue(copy,staff,time):null;
  if(change) {
    booking.reschedule_clue=change;
    kind=staff?"reschedule_confirmed":"reschedule_requested";
  }
  if(staff&&m.type==="text"&&!dispatchRecipient&&kind==="staff_activity") {
    const ack=bookingClue(copy,true,time);
    if(ack?.type==="ack") booking.reschedule_ack=true;
  }
  if(m.type==="text" && !dispatchRecipient && kind!=="confirmation_candidate" && !confirmed && !changed && !cancelled) {
    const clue=bookingClue(copy,staff,time);
    if(clue) booking.assignment_clue=clue;
  }
  if(dispatchRecipient && dispatchRole && bookedDate && bookedTime && !changed && !cancelled) {
    const customer=labelledCustomer;
    const name=knownTherapist(field(copy,["therapist","assigned therapist","الاخصائي","الاخصائيه","المعالج","المعالجه"]));
    const assignee=dispatchRole==="therapist"?staffRecipients[0]:name;
    if(/^\d{8,15}$/.test(customer)&&customer!==digits&&assignee&&(!name||name===assignee)) {
      booking.dispatch_clue={role:dispatchRole,therapist:assignee,client_ref:tag(key,"client",customer).slice(0,20),date:bookedDate,time:bookedTime};
    }
  }
  if(dispatchRecipient && dispatchRole && m.type==="text" && !booking.dispatch_clue) {
    const entries=dispatchBatch(copy,dispatchRole,staffRecipients[0],time,key,digits);
    if(entries.length) booking.dispatch_entries=entries;
  }
  if(dispatchRole && m.type==="text") {
    booking.dispatch_observation=observeDispatch(copy,dispatchRole,staffRecipients[0],time,key,digits);
    if(dispatchRole==="therapist"){
      const {entries}=observeDispatch(copy,dispatchRole,staffRecipients[0],time,key,digits,true);
      if(entries.length) booking.therapist_phone_handoffs=entries;
    }
  }
  // Save booking evidence independently of calendar eligibility. No raw transcript or receipt payload.
  if (staff && m.type==="text" && !dispatchRecipient && (confirmed || changed || cancelled || kind==="reschedule_confirmed")) {
    const therapist=knownTherapist(field(operative,["الاخصائي","الاخصائيه","المعالج","المعالجه","اسم الاخصائي","اسم الاخصائيه","therapist","assigned therapist"]));
    const service=field(operative,["نوع المساج","نوع الخدمه","service"]);
    const durationLabel=field(operative,["المده","مده الجلسه","duration"]).trim();
    const duration=durationLabel.match(/^(\d{2,3})\s*(?:دقيقه|دقائق|min(?:utes?)?)?$/i)?.[1]
      ?? (/^ساعه\s*و\s*نصف$/.test(durationLabel)?90:/^ساعه$/.test(durationLabel)?60:null);
    const rawCohort=field(operative,["الخدمه","service for"]);
    const serviceCohort=/^(?:رجل|رجال|رجالي|men)$/i.test(rawCohort)?"رجال":
      /^(?:امراه|سيده|نساء|نسائي|women)$/i.test(rawCohort)?"نساء":null;
    const compactDate=dayLine.trim().replace(/\*/g,"").trim().toLowerCase();
    const compactTime=hourLine.trim().replace(/\*/g,"").trim().toLowerCase();
    const dateLabel=/^(?:20\d{2}-\d\d-\d\d|\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?|today|tomorrow|اليوم|بكره|بكرا|غدا|monday|tuesday|wednesday|thursday|friday|saturday|sunday|الاحد|الاثنين|الثلاثاء|الاربعاء|الخميس|الجمعه|السبت)$/i.test(compactDate)?compactDate:null;
    const timeLabel=/^\d{1,2}(?::[0-5]\d)?\s*(?:am|pm|صباحا?|مساء?|ص|م)?$/i.test(compactTime)?compactTime:null;
    booking.schedule_evidence={
      status:cancelled?"cancellation":changed||kind==="reschedule_confirmed"?"reschedule":"confirmation",
      review_reasons:kind==="confirmation_candidate"?[]:[
        ...(conditional?["conditional"]:[]),...(!bookedDate&&!change?.date?["unresolved_date"]:[]),
        ...(!bookedTime&&!change?.time?["unresolved_time"]:[]),
        ...(cancelled?["cancellation"]:changed||kind==="reschedule_confirmed"?["reschedule"]:[])
      ],
      ...(bookedDate||change?.date?{date:bookedDate||change.date}:{}),
      ...(bookedTime||change?.time?{time:bookedTime||change.time}:{}),
      ...(!bookedDate&&dateLabel?{date_label:dateLabel}:{}),
      ...(!bookedTime&&timeLabel?{time_label:timeLabel}:{}),
      ...(therapist?{therapist}:{}),
      ...(serviceCohort?{service_cohort:serviceCohort}:{}),
      ...(service&&service.length<=100?{service}:{}),
      ...(duration&&+duration>=15&&+duration<=360?{duration:+duration}:{}),
      ...(quoted!==null?{quoted_sar:quoted}:{})
    };
  }
  if (kind === "confirmation_candidate") {
    if(booking.schedule_evidence?.duration) booking.duration=booking.schedule_evidence.duration;
    if (/\b(?:not available|unavailable)\b|غير متاح|مو\s+متاح|مش\s+متاح|ما\s+(?:هي\s+|هو\s+)?متاح/.test(arNorm(copy).toLowerCase())) booking.assignment_blocked=true;
    booking.phone = "+"+digits;
    const therapist=field(copy,["الاخصائي","الاخصائيه","المعالج","المعالجه","اسم الاخصائي","اسم الاخصائيه","therapist","assigned therapist"]);
    // Only use explicit assignment language on confirmation lines, not name mentions or availability.
    const named=[...new Set([knownTherapist(therapist),...operative.split(/\r?\n/).map(line=>{
      const clue=bookingClue(line,true,time);
      return clue?.type==="assigned"?clue.therapist:null;
    })].filter(Boolean))];
    const known=named.length===1?named[0]:null;
    if(known && !booking.assignment_blocked) booking.therapist=known;
    if(named.length>1) booking.assignment_blocked=true;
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
    const pin=pinReference(booking.location,key);
    if(pin) booking.pin_ref=pin;
    const durations=[...copy.matchAll(/^(?:duration|المدة|مدة الجلسة)\s*[:：]\s*(\d{2,3})\s*(?:min(?:utes?)?|دقيقة|دقائق)?\s*$/gim)];
    if(durations.length===1&&+durations[0][1]>=15&&+durations[0][1]<=360) booking.duration=+durations[0][1];
  }
  return { event_key:tag(key,"event",String(rawId)), client_ref:tag(key,"client",digits).slice(0,20), occurred_at:time.toISOString(),
    ...(Object.keys(booking).length?{booking_details:booking}:{}),
    direction:staff?"staff":"customer", kind, media_type:m.type, quoted_sar:quoted,
    ...(inbound && m.type==="text" ? faqIntent(copy) ?? {} : {}),
    staff_example:staff && !dispatchRecipient && m.type==="text" ? safeStaffExample(copy) : null,
    visit_date:kind==="confirmation_candidate"?bookedDate:null,
    visit_time:kind==="confirmation_candidate"?bookedTime:null };
}


export function profileTherapist(value,source="image") {
  const copy=arNorm(String(value??"").slice(0,3500)).toLowerCase();
  const marker=/(?:\b(?:therapist|specialist|profile|massage therapist)\b|(?:الاخصائيه?|المعالجه?|بروفايل|الملف التعريفي))/u;
  if(!marker.test(copy)) return null;
  if(source==="image" && !/(?:\brevive\b|ريفايف|ريفايڤ)/u.test(copy)) return null;
  if(/\b(?:confirmed|cancelled|rescheduled|receipt|invoice)\b|تاکيد|تاكيد الحجز|تاكيد الموعد|فاتوره|ايصال|حواله|\d{7,}/u.test(normalize(copy))) return null;
  const names=[...new Set([...copy.matchAll(/[\p{L}]+/gu)].map(m=>knownTherapist(m[0])).filter(Boolean))];
  return names.length===1?names[0]:null;
}
