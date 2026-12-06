import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac, createHash } from "node:crypto";
import { makeHandler } from "../modules/silentServer.js";
import { project } from "../modules/silentProjection.js";
const secret="fixture-webhook", identityKey="fixture-identity",connection="fixture-line";
const dashboardPassword="test-password-only-calendar";
const hdr={Authorization:"Basic "+Buffer.from("coordinator:"+dashboardPassword).toString("base64")};
const token=createHmac("sha256",dashboardPassword).update("coordinator-form-v1").digest("hex");
const id="a".repeat(64), date="2026-12-07";
const details={phone:"+00000001942",district:"Jalmuda",location:"https://maps.app.goo.gl/demo",service:"Deep tissue",duration:90,notes:"<script>unsafe</script>"};
const row={updated_at:"2026-12-06T08:00:00.000Z",event_key:id,visit_date:date,visit_time:"17:30:00",therapist:"James",status:"confirmed",quoted_sar:210,payment_state:"pending",booking_details:details};
function staff(text){return {type:"message.echo",connection:{id:connection},data:{origin:"device",message:{id:"fixture",to:"00000001942",timestamp:new Date().toISOString(),type:"text",text:{body:text}}}}}
test("only explicit confirmations capture limited details",()=>{
  const x=staff("Your booking is confirmed\n2026-12-07 17:30\nDistrict: Jalmuda\nService: Deep tissue\nDuration: 90 min\nLocation: Maps pin");
  assert.deepEqual(project(x,identityKey,connection).booking_details,{phone:details.phone,district:details.district,location:"Maps pin",service:details.service,duration:90,schedule_evidence:{status:"confirmation",review_reasons:[],date:"2026-12-07",time:"17:30",service:details.service,duration:90}});
  assert.equal(project(staff("hello"),identityKey,connection).booking_details,undefined);
  x.type="message.received"; x.data.message.from=x.data.message.to;
  assert.equal(project(x,identityKey,connection).booking_details,undefined);
});
test("authenticated calendar, sample, details, edits, and silent webhook",async t=>{
  const calls=[];const store=async (table,q,o)=>{calls.push({table,q,o});if(o)return o.method==="PATCH"?[{event_key:id}]:null;if(q.includes("select=booking_details"))return [row];if(table==="revive_silent_schedule")return [row];if(q.includes("kind=in."))return [];return [{event_key:id,kind:"confirmation_candidate"}]};
  const srv=createServer(makeHandler({secret,connection,identityKey,cutoff:"2026-01-01",store,dashboardPassword}));
  await new Promise(r=>srv.listen(0,"127.0.0.1",r));t.after(()=>srv.close());
  const url="http://127.0.0.1:"+srv.address().port;
  assert.equal((await fetch(url+"/revive/schedule")).status,401);
  const live=await fetch(url+"/revive/schedule?date="+date+"&days=7&therapist=james",{headers:hdr});
  assert.equal(live.status,200);assert.equal(live.headers.get("cache-control"),"no-store");
  const markup=await live.text();
  assert.match(markup,/Monday,? 7 Dec/);assert.match(markup,/<th scope="col">James<\/th>/);assert.doesNotMatch(markup,/<th scope="col">Daisy<\/th>/);
  for(const s of ["Jalmuda","•••• 1942","210 SAR","Open Maps pin","Deep tissue","90 min","Payment pending","Session / buffer","&lt;script&gt;"])assert.ok(markup.includes(s),s);
  const scripts=[...markup.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]);
  assert.equal(scripts.length,1);
  assert.match(scripts[0],/calendar-filters/);
  assert.doesNotMatch(markup,/<script>unsafe<\/script>/);
  assert.ok(live.headers.get("content-security-policy").includes("'sha256-"+createHash("sha256").update(scripts[0]).digest("base64")+"'"));
  const oldsize=calls.length;
  const demo=await fetch(url+"/revive/schedule?preview=1",{headers:hdr});
  assert.match(await demo.text(),/Sample data only/);assert.equal(calls.length,oldsize);
  const friday=await fetch(url+"/revive/schedule?date=2026-12-11",{headers:hdr});
  const fridayHtml=await friday.text();
  assert.match(fridayHtml,/Friday: first start 14:00 · last start 22:30/);
  assert.match(fridayHtml,/scope="row">22:30/);
  assert.doesNotMatch(fridayHtml,/scope="row">12:00/);
  assert.doesNotMatch(markup.split("</section>")[0],/scope="row">22:30/);
  const post=new URLSearchParams({token,id,version:row.updated_at,date,time:"17:30",therapist:"James",status:"confirmed",payment:"paid_verified",quote:"210",district:"Jalmuda",duration:"90"});
  assert.equal((await fetch(url+"/revive/schedule",{method:"POST",headers:hdr,redirect:"manual",body:post})).status,303);
  assert.equal(JSON.parse(calls.at(-1).o.body).booking_details.duration,90);
  assert.equal(JSON.parse(calls.at(-1).o.body).booking_details.phone,details.phone);
  post.set("duration","900");
  assert.equal((await fetch(url+"/revive/schedule",{method:"POST",headers:hdr,body:post})).status,400);
  const raw=JSON.stringify(staff("Your booking is confirmed\n2026-12-07 17:30"));
  const ts=String(Math.floor(Date.now()/1000));
  const sig=createHmac("sha256",secret).update(ts+".").update(raw).digest("hex");
  const before=calls.length;
  const ok=await fetch(url+"/waia/webhook",{method:"POST",headers:{"x-connect-timestamp":ts,"x-connect-signature-256":"sha256="+sig},body:raw});
  assert.equal(ok.status,200);assert.equal(calls.length,before+1);assert.equal(calls.at(-1).table,"revive_silent_events");
  assert.equal(JSON.parse(calls.at(-1).o.body).booking_details.phone,details.phone);
  assert.equal((await (await fetch(url+"/ready")).json()).mode,"silent");
});
test("Revive Arabic quick reply uses labeled Saudi time and quoted total",()=>{
  const x=staff("✨ تم تأكيد موعدك ✨\n🗓️ اليوم: الاثنين٧ ديسمبر\n🕔الساعه:٧:٠٠\n👤الخدمة:نساء\n💆نوع المساج: استرخاء\n⏱️المدة:٧٥ دقيقة\n💰اجمالي الفاتوره:٤٠٠\n🚗 يرجى الاستعداد قبل ٣٠ دقيقة.");
  x.data.message.timestamp="2026-12-05T17:50:00.000Z";
  const r=project(x,identityKey,connection);
  assert.deepEqual([r.kind,r.visit_date,r.visit_time,r.quoted_sar,r.booking_details.service,r.booking_details.duration],["confirmation_candidate","2026-12-07","19:00",400,"استرخاء",75]);
  x.data.message.text.body=x.data.message.text.body.replace("الاثنين","الثلاثاء");
  assert.equal(project(x,identityKey,connection).kind,"schedule_review");
});
test("Friday 10:30 PM is recognized; ordinary 10:30 PM and Friday morning need review",()=>{
  for(const [d,day,h,expected] of [[11,"الجمعة","١٠:٣٠","22:30"],[10,"الخميس","١٠:٣٠",null],[11,"الجمعة","١:٠٠",null],[11,"الجمعة","٢:٠٠","14:00"]]) {
    const x=staff("✨ تم تأكيد موعدك ✨\n🗓️ اليوم: "+day+d+" ديسمبر\n🕔الساعه:"+h);
    x.data.message.timestamp="2026-12-05T17:50:00.000Z";
    const r=project(x,identityKey,connection);
    assert.equal(r.visit_time,expected);
    assert.equal(r.kind,expected?"confirmation_candidate":"schedule_review");
  }
});