import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { makeHandler } from '../modules/silentServer.js';
import { project } from '../modules/silentProjection.js';

const secret="test-only-signature";
const envelope=(type,message,origin="device")=>({
  id:"evt_test", type, createdAt:"2026-12-04T08:00:00Z",
  connection:{id:"conn_test"},data:{origin,message}
});
const staff=(text,id="q")=>envelope("message.echo",{id,type:"text",to:"966500000001",text:{body:text}});
const inbound=(text,id="a")=>envelope("message.received",{id,type:"text",from:"966500000001",text:{body:text}});
test("projection preserves a human quote and explicit slot, not raw content",()=>{
  const x=project(staff("تم تأكيد حجزك ٢٠٢٦-١٢-٠٥ ١٩:٠٠ السعر ٢٥٠ ريال"),secret,"conn_test");
  assert.equal(x.quoted_sar,250); assert.equal(x.visit_date,"2026-12-05"); assert.equal(x.visit_time,"19:00");
  assert.equal(x.kind,"confirmation_candidate"); assert.equal(x.booking_details.phone,"+966500000001"); assert.ok(!Object.hasOwn(x,"body"));
});
test("separates inquiry, multiple prices, ambiguous schedules, and learning",()=>{
  assert.equal(project(inbound("How much is the massage?"),secret,"conn_test").faq_intent,"price");
  assert.equal(project(inbound("كم السعر؟"),secret,"conn_test").faq_language,"ar");
  assert.equal(project(staff("The price is 250 SAR."),secret,"conn_test").staff_example,"The price is 250 SAR.");
  assert.equal(project(staff("The price is 250 SAR. Call 966500000001."),secret,"conn_test").staff_example,null);
  assert.equal(project(staff("250 SAR total. Deposit 50 SAR"),secret,"conn_test").quoted_sar,null);
  assert.equal(project(staff("Your booking is confirmed tomorrow at 7pm"),secret,"conn_test").kind,"schedule_review");
  assert.equal(project(staff("Your booking is cancelled"),secret,"conn_test").kind,"schedule_review");
});
test("actual HTTP entry writes only private projected rows and never routes a send",async t=>{
  const writes=new Map();const password="synthetic-demo-password-abcdef1234";
  const calls=[];
  const store=async(table,q,opts)=>{
    calls.push(table);
    if(opts?.method==="POST") {const x=JSON.parse(opts.body);writes.set(x.event_key??x.example_key,x);}
    return [];
  };
  const srv=createServer(makeHandler({secret,identityKey:secret,connection:"conn_test",cutoff:"2026-12-04T00:00:00Z",store,dashboardPassword:password}));
  await new Promise(r=>srv.listen(0,"127.0.0.1",r));t.after(()=>srv.close());
  const url="http://127.0.0.1:"+srv.address().port;
  const request=(event,valid=true)=>{
    const body=JSON.stringify(event), ts=String(Math.floor(Date.now()/1000));
    const sig=createHmac("sha256",secret).update(ts+".").update(body).digest("hex");
    return fetch(url+"/waia/webhook",{method:"POST",body,headers:{"x-connect-timestamp":ts,"x-connect-signature-256":valid?"sha256="+sig:"bad"}});
  };
  const media=envelope("message.received",{id:"media",from:"966500000001",type:"image",image:{caption:"50 SAR bank transfer"}});
  const forged=await request(staff("250 SAR"),false);assert.equal(forged.status,403);
  for(const obj of [inbound("price?"),staff("250 SAR"),media,media,
    envelope("message.echo",{id:"ignored",type:"text",to:"966500000001",text:{body:"100 SAR"}},"api"),
    {...staff("500 SAR","other"),connection:{id:"other"}},
    {...staff("500 SAR","old"),createdAt:"2026-12-03T10:00:00Z"},
    envelope("history.batch",{id:"old-batch"}),envelope("webhook.test",{})]) {
    const r=await request(obj);assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:"ok"});
  }
  assert.equal(writes.size,3);assert.ok([...writes.values()].some(x=>x.kind==="media_review"&&x.quoted_sar===null));
  assert.ok(calls.every(x=>x==="revive_silent_events"));
  assert.equal((await fetch(url+"/whatsapp/webhook",{method:"POST",body:"From=+123"})).status,404);
  assert.equal((await fetch(url+"/revive/dialogue")).status,401);
  const authorization="Basic "+Buffer.from("coordinator:"+password).toString("base64");
  assert.equal((await fetch(url+"/revive/dialogue",{headers:{authorization}})).status,200);
  assert.equal((await fetch(url+"/revive/schedule?date=2026-02-30",{headers:{authorization}})).status,400);
  assert.equal((await fetch(url+"/revive/dialogue",{method:"POST",headers:{authorization},body:"token=bad&id="+"a".repeat(64)})).status,403);
});


test("Arabic staff quick reply carries the exact booked slot and known therapist",()=>{
  const msg = "تم تأكيد موعدك\n📅 اليوم: الجمعة ٤ ديسمبر\n⏰ الساعة: ١٠:٣٠ مساء\nالأخصائية: ديزي\nنوع المساج: استرخاء\nالمدة: ٦٠ دقيقة\nإجمالي الفاتورة: ٢٥٠ ريال\nيرجى الاستعداد لموعدك".replaceAll("\\\n","\n");
  const e=staff(msg, "final");
  const r=project(e,secret,"conn_test");
  assert.equal(r.kind,"confirmation_candidate");
  assert.equal(r.visit_time,"22:30");
  assert.equal(r.booking_details.therapist,"Daisy");
  assert.equal(r.booking_details.duration,60);
  assert.equal(r.quoted_sar,250);
  assert.equal(project(e,secret,"conn_test","whatsapp:+966500000001").kind,"staff_activity");
  assert.notEqual(project(inbound(msg),secret,"conn_test").kind,"confirmation_candidate");
  assert.notEqual(project(staff("If your booking is confirmed 2026-12-04 18:00"),secret,"conn_test").kind,"confirmation_candidate");
  assert.notEqual(project(staff("Booking cancelled, your appointment is confirmed 2026-12-04 18:00"),secret,"conn_test").kind,"confirmation_candidate");
});

test("matches Arabic and English aliases without guessing the assignment",()=>{
  for(const [message,fromStaff,type,name] of [["أبي الأخصائية دايزي",false,"requested","Daisy"],["أقدر أحجز مع جيني؟",false,"requested","Jenalyn"],["تمام، الأخصائية دايزي متاحة",true,"available","Daisy"],["موعدك مع الأخصائية جيني",true,"assigned","Jenalyn"],["بتجيك جينلين",true,"assigned","Jenalyn"],["الأخصائية دايزي مو متاحة",true,"stop",null],["جيني أو دايزي",true,null,null],["ممكن تجيك جيني",true,null,null],["عندكم موعد؟",false,null,null],["راح يجيك ساندري",true,"assigned","Sandre"],["راح تجيك جيني؟",true,null,null],["Your therapist will be Jeanie",true,"assigned","Jenalyn"],["Your therapist will be Sander",true,"assigned","Sandre"],["بيجيك جيمز",true,"assigned","James"]]) {
    const r=project((fromStaff?staff:inbound)(message),secret,"conn_test");
    assert.equal(r.booking_details?.assignment_clue?.type??null,type,message);
    assert.equal(r.booking_details?.assignment_clue?.therapist??null,name,message);
  }
  for(const [tail,name] of [["\nموعدك مع الأخصائية جيني","Jenalyn"],["\nالأخصائية دايزي متاحة",null],["\nالأخصائية: دايزي\nموعدك مع الأخصائية جيني",null]]) {
    const r=project(staff("تم تأكيد موعدك\nاليوم: الجمعة ٤ ديسمبر\nالساعة: ١٠:٣٠ مساء"+tail),secret,"conn_test");
    assert.equal(r.kind,"confirmation_candidate");
    assert.equal(r.booking_details?.therapist??null,name,tail);
  }
});

test("historical Sandre spellings normalize to the correct calendar value",()=>{
  for(const word of ["Sandre","Sandra","Sander","Sandry","ساندر","ساندري"]) {
    const r=project(staff("Your therapist will be "+word),secret,"conn_test");
    assert.equal(r.booking_details.assignment_clue.therapist,"Sandre");
  }
});
