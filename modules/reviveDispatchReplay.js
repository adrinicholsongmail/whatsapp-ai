import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const broadKinds = new Set(["text","image","document","audio","video","location","interactive","button","sticker","reaction","contacts"]);
const isoDay = /^20\d{2}-\d{2}-\d{2}$/;
const tokenShape = /^[a-f0-9]{64}$/;
const dayMs = 86400000;
const digest = (key, label, value) => createHmac("sha256",key).update(label+"\0"+String(value)).digest("hex");
const aadv = ({event_key,thread_key,event_at,direction,peer_role,parser_reason}) =>
  JSON.stringify([1,event_key,thread_key,new Date(event_at).toISOString(),direction,peer_role,parser_reason??null]);
const localDay = t => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Riyadh",year:"numeric",month:"2-digit",day:"2-digit"}).format(t);
const esc = s => String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function canonicalPhone(value) {
  const v=String(value??"").trim().replace(/^whatsapp:/i,"").replace(/@s\.whatsapp\.net$/i,"");
  if(!/^\+?[\d ()-]+$/.test(v))return "";
  const p=v.replace(/\D/g,"").replace(/^00966/,"966").replace(/^05(\d{8})$/,"9665$1");
  return /^\d{8,15}$/.test(p)?p:"";
}
export function parseReplayConfig(env=process.env) {
  const keyHex=env.REVIVE_DISPATCH_REPLAY_KEY??"";
  const password=env.REVIVE_DISPATCH_REPLAY_PASSWORD??"";
  if(!/^[a-f0-9]{64}$/i.test(keyHex)||password.length<32||
     password===env.REVIVE_OBSERVER_DASHBOARD_PASSWORD)return null;
  const start=Date.parse(env.REVIVE_DISPATCH_REPLAY_START??"");
  const end=Date.parse(env.REVIVE_DISPATCH_REPLAY_END??"");
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>2*dayMs)return null;
  return {key:Buffer.from(keyHex,"hex"),password,start,end};
}
function replayContact(driverPhone, dispatchPhones, peer) {
  if(!peer)return null;
  const matches=[];
  if(canonicalPhone(driverPhone)===peer)matches.push({role:"driver",label:"Driver"});
  for(const who of ["James","Daisy","Jenalyn","Sandre"]){
    if(canonicalPhone(dispatchPhones?.[who])===peer)matches.push({role:"therapist",label:who});
  }
  return matches.length===1?matches[0]:null;
}
export function sealReplay(event,{config,connection,driverPhone,dispatchPhones,identityKey,observation,now=Date.now()}) {
  if(!config||!identityKey||!connection||event?.connection?.id!==connection||now<config.start||now>=config.end)return null;
  const incoming=event.type==="message.received";
  const outgoing=event.type==="message.echo"&&event.data?.origin==="device";
  const m=event.data?.message;
  if((!incoming&&!outgoing)||!m||!broadKinds.has(m.type))return null;
  const rawId=m.id||event.id;if(typeof rawId!=="string"||!rawId.length||rawId.length>600)return null;
  const peer=canonicalPhone(incoming?m.from:m.to);
  const staff=replayContact(driverPhone,dispatchPhones,peer);
  if(!staff)return null;
  const date=String(m.timestamp??event.createdAt??"");
  const ts=/^\d{10}$/.test(date)?Number(date)*1000:Date.parse(date);
  if(!Number.isFinite(ts)||ts<config.start||ts>=config.end||ts>now+300000)return null;
  const row={
    event_key:digest(config.key,"revive-dispatch-replay-event",connection+":"+rawId),
    thread_key:digest(config.key,"revive-dispatch-replay-thread",connection+":"+peer),
    event_at:new Date(ts).toISOString(),direction:incoming?"from_staff":"to_staff",peer_role:staff.role,
    parser_reason:outgoing?(observation?.reason??(m.type==="text"?"not_evaluated":"nontext")):null
  };
  // Only this specific staff message is retained, not the webhook credentials,
  // contact book or event envelope. The entire message object and verbatim text survive.
  const plaintext=Buffer.from(JSON.stringify({message:m,peer_label:staff.label,outcome:observation??null}),"utf8");
  if(plaintext.length>1052672)throw Error("dispatch replay payload too large");
  const iv=randomBytes(12);const cipher=createCipheriv("aes-256-gcm",config.key,iv);
  cipher.setAAD(Buffer.from(aadv(row)));
  row.box=Buffer.concat([iv,cipher.update(plaintext),cipher.final(),cipher.getAuthTag()]).toString("base64");
  return row;
}
export function unsealReplay(row,key){
  if(!tokenShape.test(row.event_key)||!tokenShape.test(row.thread_key))throw Error("bad replay record");
  const wire=Buffer.from(row.box,"base64");
  if(wire.length<29||wire.length>1052700)throw Error("bad replay payload");
  const decipher=createDecipheriv("aes-256-gcm",key,wire.subarray(0,12));
  decipher.setAAD(Buffer.from(aadv(row)));
  decipher.setAuthTag(wire.subarray(-16));
  return JSON.parse(Buffer.concat([decipher.update(wire.subarray(12,-16)),decipher.final()]).toString("utf8"));
}
function validAuth(req,password){
  const target=Buffer.from("Basic "+Buffer.from("owner:"+password).toString("base64"));
  const given=Buffer.from(req.headers.authorization??"");
  return given.length===target.length&&timingSafeEqual(given,target);
}
function dayRange(day){
  if(!isoDay.test(day))return null;
  const start=Date.parse(day+"T00:00:00+03:00");
  if(!Number.isFinite(start)||localDay(new Date(start))!==day)return null;
  return [new Date(start).toISOString(),new Date(start+dayMs).toISOString()];
}
const labels={time_missing_or_unclear:"Time not resolved",fields_captured:"Fields extracted (not an assignment)",not_evaluated:"Not evaluated by dispatch parser",nontext:"Non-text event",customer_reference_missing:"Customer reference not resolved",therapist_missing_or_unclear:"Therapist not resolved"};
function exactText(m){
  if(m.type==="text")return m.text?.body??"";
  if(typeof m[m.type]?.caption==="string")return m[m.type].caption;
  if(m.type==="interactive")return m.interactive?.button_reply?.title??m.interactive?.list_reply?.title??m.interactive?.nfm_reply?.body??"";
  if(m.type==="button")return m.button?.text??"";
  if(m.type==="location")return JSON.stringify(m.location??null,null,2);
  return "";
}
export async function renderDispatchReplay(req,url,config,readReplay,now=Date.now()) {
  if(!config||!readReplay||now>=config.end+7*dayMs)return {status:404,body:"Not found"};
  if(req.method!=="GET")return {status:405,body:"Read-only view"};
  if(!validAuth(req,config.password))return {status:401,body:"Owner sign-in required"};
  const day=url.searchParams.get("day")??localDay(new Date(now));
  const range=dayRange(day);
  const thread=url.searchParams.get("thread")??null;
  const offsetText=url.searchParams.get("page")??"0";
  if(!range||(thread&&!tokenShape.test(thread))||!/^\d{1,2}$/.test(offsetText))return {status:400,body:"Invalid review filter"};
  const page=Number(offsetText);
  const result=await readReplay({p_from:range[0],p_until:range[1],p_thread:thread,p_offset:page*40});
  const rows=(Array.isArray(result)?result:[]).map(row=>({row,value:unsealReplay(row,config.key)}));
  const next=rows.length>40?'<p><a href="?day='+esc(day)+(thread?'&amp;thread='+esc(thread):'')+'&amp;page='+(page+1)+'">Next 40</a></p>':"";
  return {status:200,type:"text/html; charset=utf-8",body:'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Revive private dispatch replay</title><style>body{max-width:880px;margin:24px auto;padding:0 15px;font:16px system-ui;color:#182129}article{border:1px solid #d0d8e0;margin:12px 0;padding:12px;border-radius:6px}pre{white-space:pre-wrap;overflow-wrap:anywhere}.flag{color:#7a3815} small{color:#364d60}</style><h1>Revive dispatch replay</h1><p>Owner-only. Full text is preserved. Nothing here sends a message or edits the calendar.</p><form method="get"><label>Saudi date <input name="day" type="date" value="'+esc(day)+'"></label>'+(thread?'<input name="thread" type="hidden" value="'+esc(thread)+'">':'')+' <button>View</button></form>'+(thread?'<p><a href="?day='+esc(day)+'">All staff threads for this date</a></p>':'')+(!rows.length?'<p>No captured staff messages for this date.</p>':'')+rows.slice(0,40).map(({row,value})=>{
    const when=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Riyadh",dateStyle:"medium",timeStyle:"medium"}).format(new Date(row.event_at));
    const content=exactText(value.message);
    const direction=row.direction==="to_staff"?"Coordinator → ":"Reply from ";
    return '<article><small>'+esc(when)+' Saudi time · '+esc(direction+value.peer_label)+' · '+esc(row.event_key.slice(0,10))+'</small><p class="flag">'+esc(labels[row.parser_reason]??row.parser_reason??"Staff reply / context")+'</p><pre dir="auto">'+esc(content||"["+value.message.type+" message, no written text]")+'</pre><details><summary>Full WhatsApp message details (including reply context)</summary><pre dir="auto">'+esc(JSON.stringify(value.message,null,2))+'</pre></details><p><a href="?day='+esc(day)+'&amp;thread='+esc(row.thread_key)+'">View this staff conversation</a></p></article>';
  }).join("")+next+'</html>'};
}
