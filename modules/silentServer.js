import { createServer } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";
import { project } from "./silentProjection.js";
import { proposedReply } from "./silentFaq.js";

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

const startingSlots = ["17:30","19:00","20:30","22:00"];
const roster = ["Daisy","James","Jenalyn","Sandra"];
const staffKey = name => {
  const n = String(name ?? "").trim().toLowerCase();
  return n === "sandray" ? "sandra" : n;
};
function scheduleGrid(date, days, rows, staffFilter) {
  const staff=new Map(roster.map(n=>[staffKey(n),n]));
  for(const r of rows) if(r.therapist && !staff.has(staffKey(r.therapist))) staff.set(staffKey(r.therapist),r.therapist);
  const selected=staff.has(staffFilter) ? staffFilter : "";
  const visible=[...staff].filter(([k])=>!selected||k===selected);
  const options=[...staff].map(([k,n])=>'<option value="'+esc(k)+'"'+(k===selected?' selected':'')+'>'+esc(n)+'</option>').join("");
  const dateAt = n=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
  const link = d=>'?'+new URLSearchParams({date:d,days:String(days),therapist:selected});
  const slices=Array.from({length:days},(_,i)=>{
    const d=dateAt(i);
    const list=rows.filter(r=>r.visit_date===d);
    const times=[...new Set([...startingSlots,...list.map(r=>r.visit_time?.slice(0,5)).filter(Boolean)])].sort();
    const pretty=new Intl.DateTimeFormat("en-GB",{weekday:"long",month:"short",day:"numeric",timeZone:"UTC"}).format(new Date(d));
    const headings=visible.map(([,name])=>'<th scope="col">'+esc(name)+'</th>').join("");
    const cells=times.map(t=>'<tr><th scope="row">'+esc(t)+'</th>'+visible.map(([k])=>{
      const bookings=list.filter(r=>staffKey(r.therapist)===k&&r.visit_time?.slice(0,5)===t);
      if(!bookings.length) return '<td class="unknown">Check availability</td>';
      const conflicts=bookings.filter(r=>r.status==="confirmed").length>1;
      const cards=bookings.map(r=>{
        const label=r.status==="confirmed"?"Booked":"Cancelled";
        const status=r.status==="confirmed"?"booked":"cancelled";
        const payment={pending:"Payment pending",deposit_verified:"Deposit verified",paid_verified:"Paid verified"}[r.payment_state]??"";
        const shortRef=r.revive_silent_events?.client_ref?.slice(0,8);
        const note=[shortRef?"Ref "+shortRef:"",r.quoted_sar==null?"":String(r.quoted_sar)+" SAR",payment].filter(Boolean).join(" · ");
        return '<div class="card '+status+'"><strong>'+label+'</strong>'+(note?'<small>'+esc(note)+'</small>':'')+'</div>';
      }).join("");
      return '<td>'+ (conflicts?'<strong class="conflict">Double-booked start</strong>':'')+cards+'</td>';
    }).join("")+'</tr>').join("");
    return '<section class="day"><h2>'+esc(pretty)+'</h2><div class="table-wrap"><table class="grid"><thead><tr><th scope="col">Time</th>'+headings+'</tr></thead><tbody>'+cells+'</tbody></table></div></section>';
  }).join("");
  return '<form class="filters" method="get"><label>Date <input type="date" name="date" value="'+esc(date)+'"></label><label>View <select name="days"><option value="1">Day</option><option value="7"'+(days===7?' selected':'')+'>Week</option></select></label><label>Therapist <select name="therapist"><option value="">All therapists</option>'+options+'</select></label><button>View</button></form>'+
    '<nav class="links" aria-label="Calendar navigation"><a href="'+esc(link(dateAt(-days)))+'">Previous</a><a href="'+esc(link(calendarDate()))+'">Today</a><a href="'+esc(link(dateAt(days)))+'">Next</a></nav>'+
    '<p class="legend"><span class="booked">Booked</span> <span class="cancelled">Cancelled</span> <span class="unknown">Check availability</span></p>'+
    '<p class="hint">Saudi time · Start times only. Blank booking records don’t prove a therapist is free. Check shifts, session lengths and travel before filling a slot.</p>'+slices;
}

function page(date, days, rows, review, token, staffFilter) {
  const notes = review.map(x=>`<tr><td>${esc(x.client_ref)}</td><td>${esc(x.kind)}</td><td>${esc(x.quoted_sar)}</td><td><form method="post"><input type="hidden" name="token" value="${token}"><input type="hidden" name="id" value="${esc(x.event_key)}"><input aria-label="date" required type="date" name="date" value="${esc(x.visit_date)}"><input aria-label="time" required type="time" name="time" value="${esc(x.visit_time?.slice(0,5))}"><input placeholder="Therapist" required maxlength="60" name="therapist"><input aria-label="quote" type="number" min="0" max="9999" step=".01" name="quote" value="${esc(x.quoted_sar)}"><select name="status"><option>confirmed</option><option>cancelled</option></select><select name="payment"><option>pending</option><option>deposit_verified</option><option>paid_verified</option></select><button>Save / correct</button></form></td></tr>`).join("");
  return heading+`<title>Revive therapist calendar</title><style>body{font:16px system-ui;margin:clamp(12px,3vw,32px);color:#291a35;background:#fbf8ff}h1,h2{margin:0 0 12px}a{color:#654081}.filters,.links{display:flex;gap:12px;flex-wrap:wrap;align-items:end;margin:16px 0}.filters label{display:grid;gap:4px;font-size:.85rem;font-weight:600}input,select,button{font:inherit;border:1px solid #b9a7c8;border-radius:7px;padding:7px;background:white;color:inherit}button{cursor:pointer}.day,.review{background:white;border:1px solid #e4d9ef;border-radius:14px;padding:13px;margin:16px 0}.table-wrap,.review{overflow-x:auto}table{border-collapse:collapse;width:100%;text-align:left}td,th{padding:8px;border-bottom:1px solid #e8dfef;vertical-align:top}.grid th:first-child{position:sticky;left:0;background:white;white-space:nowrap}.grid td{min-width:105px}.grid thead th{background:#f4ebff}.card,.legend span{border-radius:8px;padding:7px;display:inline-block}.card{display:block;margin-bottom:4px}.card small{display:block;margin-top:3px}.booked{background:#e4d1fa;color:#33164f}.cancelled{background:#ffe5e5;color:#78212c}.unknown{background:#f4f3f6;color:#514b5d;font-size:.86rem}.conflict{display:block;color:#8e281b}.hint{color:#514b5d;font-size:.9rem}.review form{display:flex;flex-wrap:wrap;gap:4px}</style><h1>Revive therapist calendar</h1><a href="/revive/dialogue">Dialogue review</a>${scheduleGrid(date,days,rows,staffFilter)}<section class="review"><h2>Needs review · latest</h2><table><thead><tr><th>Client reference</th><th>Type</th><th>Quote (SAR)</th><th>Proposed time</th></tr></thead><tbody>${notes}</tbody></table></section>`;
}
export function makeStore(base,key) {
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(base) || !key) throw Error("database configuration missing");
  return async (table,query="",options={}) => {
    const r = await fetch(new URL("/rest/v1/"+table+query,base), {
      ...options, redirect:"error", signal:AbortSignal.timeout(8000),
      headers:{apikey:key,authorization:"Bearer "+key,"content-type":"application/json",...options.headers}
    });
    if(!r.ok) throw Error("silent database unavailable");
    return r.status===204||options.method==="POST" ? null : r.json();
  };
}
export function makeHandler({secret,connection,identityKey,cutoff,store,dashboardPassword}) {
  if (!secret || !connection || !identityKey || !Number.isFinite(Date.parse(cutoff))) throw Error("observer configuration missing");
  return async (req,res) => {
    res.setHeader("Cache-Control","no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
    const redirect = path => { res.writeHead(303,{Location:path}); res.end(); };
    const send = (status, value="", type="text/plain; charset=utf-8") => {
      res.writeHead(status,{"Content-Type":type}); res.end(value);
    };
    try {
      const url = new URL(req.url,"http://localhost");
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
        const row=project(event ?? {},identityKey,connection);
        if (row && Date.parse(row.occurred_at)>=Date.parse(cutoff)) {
          await store("revive_silent_events","?on_conflict=event_key",{
            method:"POST", headers:{Prefer:"resolution=ignore-duplicates,return=minimal"}, body:JSON.stringify(row)
          });
        }
        return send(200,'{"status":"ok"}',"application/json");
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
            if (!["confirmation_candidate","schedule_review"].includes(e.kind) || !dateOk(date??"") ||
               !/^([01]\d|2[0-3]):[0-5]\d$/.test(time??"") || !therapist || therapist.length>60 ||
               !["confirmed","cancelled"].includes(status) || !["pending","deposit_verified","paid_verified"].includes(payment) ||
               (q && !/^\d{1,4}(?:\.\d{1,2})?$/.test(q))) return send(400);
            table="revive_silent_schedule";conflict="event_key";
            data={event_key:id,visit_date:date,visit_time:time,therapist,status,quoted_sar:q?Number(q):null,payment_state:payment,updated_at:new Date().toISOString()};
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
        const date=url.searchParams.get("date") ?? calendarDate();
        const parsed = /^20\d\d-\d\d-\d\d$/.test(date) ? new Date(date) : new Date(NaN);
        if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0,10)!==date) return send(400);
        const days=url.searchParams.get("days")==="7"?7:1;
        const until=new Date(+parsed+days*86400000).toISOString().slice(0,10);
        const [rows,review] = await Promise.all([
          store("revive_silent_schedule",`?select=visit_date,visit_time,therapist,status,quoted_sar,payment_state,revive_silent_events(client_ref)&visit_date=gte.${date}&visit_date=lt.${until}&order=visit_date,visit_time&limit=500`),
          store("revive_silent_events","?select=event_key,client_ref,kind,quoted_sar,visit_date,visit_time&kind=in.(confirmation_candidate,quote_review,schedule_review,media_review)&order=occurred_at.desc&limit=30")
        ]);
        return send(200,page(date,days,rows,review,token,staffKey(url.searchParams.get('therapist'))),"text/html; charset=utf-8");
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
    dashboardPassword:env.REVIVE_OBSERVER_DASHBOARD_PASSWORD, store
  })).listen(Number(env.PORT || 3000));
}
