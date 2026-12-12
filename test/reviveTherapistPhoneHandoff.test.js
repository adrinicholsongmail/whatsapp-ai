import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {project} from "../modules/silentProjection.js";
const key="synthetic-phone-tests", config={James:"966500000900",Sandre:"966500000901",Daisy:"966500000902",Jenalyn:"966500000903"};
const driver="966500000904";
let seq=0;
function event(role,to,body,when){
  return project({id:"new-flow-"+(++seq),type:role==="staff"?"message.echo":"message.received",connection:{id:"fixture"},
  data:{origin:"device",message:{type:"text",timestamp:when,[role==="staff"?"to":"from"]:to,text:{body}}}},key,"fixture",driver,config);
}
test("the Revive Arabic customer confirmation is usable without a therapist",()=>{
  const row=event("staff","+966500000100","✨ *تم تأكيد موعدك* ✨\n🗓️ اليوم: السبت ١٢ ديسمبر\n🕔 الساعة: ٨م\n👤 الخدمة: رجل\n💆 نوع الخدمة: استرخائي\n⏱️ المدة: ساعة و نصف\n💰 إجمالي الفاتورة:٢٤١ غير مدفوعة\n📍اللوكيشن:\n\n\n🚗 *وقت الوصول*\n قد يتأخر الوصول في حالات استثنائية.\n\n❌*شروط الحجز والإلغاء*\n الإلغاء حسب سياسة الحجز.", "2026-12-12T14:25:00Z");
  assert.equal(row.kind,"confirmation_candidate"); assert.equal(row.visit_date,"2026-12-12");
  assert.equal(row.visit_time,"20:00"); assert.equal(row.quoted_sar,241); assert.equal(row.booking_details.duration,90);
  assert.equal(row.booking_details.schedule_evidence.service_cohort,"رجال");
  assert.equal(row.booking_details.therapist,undefined);
});
test("dispatch evidence is hashed, limited to verified recipients, and rejects malformed hints",()=>{
  const now=new Date().toISOString();
  const ref=event("customer","+966500000100","Hello",now).client_ref;
  for(const number of ["0500000100","+966 50 000 0100","00966 50 000 0100"]){
    const hit=event("staff","+"+config.James,"Customer phone: "+number,now);
    assert.deepEqual(hit.booking_details.therapist_phone_handoffs,[{client_ref:ref,therapist:"James"}]);
    assert.ok(!JSON.stringify(hit.booking_details.therapist_phone_handoffs).includes(number));
  }
  for(const [to,body] of [
    [driver,"0500000100"],["966500000999","0500000100"],[config.James,"Cancelled\n0500000100"],
    [config.James,"0500000100\n0500000101"],[config.James,"Time: some time\n0500000100"],
    [config.James,"Therapist: Sandre\nClient phone: 0500000100"],
    [config.James,"Client phone: 0500000900"]]){
    assert.equal(event("staff",to,body,now).booking_details?.therapist_phone_handoffs,undefined,body);
  }
});
test("isolated production-style SQL: update only one confirmed slot and preserve reschedules",{skip:!process.env.REVIVE_TEST_PGLITE},async()=>{
 const {PGlite}=await import(process.env.REVIVE_TEST_PGLITE);
 const db=new PGlite();
 try{
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;");
  await db.exec(fs.readFileSync(new URL("../migrations/20261204_revive_silent_observer.sql",import.meta.url),"utf8"));
  await db.exec("alter table revive_silent_events add column booking_details jsonb; alter table revive_silent_schedule add column booking_details jsonb;");
  for(const f of ["20261206_revive_auto_schedule.sql","20261206_revive_assignment_evidence.sql","20261206_revive_contextual_ack.sql","20261206_revive_confirmed_reschedule.sql","20261206_revive_dispatch_batch.sql","20261206_revive_sandre_and_mens_nails.sql","20261212_revive_therapist_phone_handoff.sql"]){
   await db.exec(fs.readFileSync(new URL("../migrations/"+f,import.meta.url),"utf8"));
  }
  const acl=(await db.query("select has_function_privilege('anon','public.revive_apply_therapist_phone_handoff()','execute') anon, has_function_privilege('authenticated','public.revive_apply_therapist_phone_handoff()','execute') authenticated")).rows[0];
  assert.deepEqual(acl,{anon:false,authenticated:false});
  await db.exec("set role service_role");
  const base=new Date();
  const day=[1,2].map(x=>new Date(+base+(3+24*x)*3600000)).find(x=>x.getUTCDay()!==1).toISOString().slice(0,10);
  const t=(n)=>new Date(+base-(120-n)*1000).toISOString();
  const confirm=(hr)=>"Your appointment is scheduled.\nDate: "+day+"\nTime: "+hr+"\nService for: men\nService: Relaxing massage\nDuration: 60 min";
  const write=async(role,to,body,n)=>{
   const row=event(role,to,body,t(n)); const k=Object.keys(row);
   if(row.booking_details){
    delete row.booking_details.dispatch_observation;
    delete row.booking_details.dispatch_entries;
    delete row.booking_details.dispatch_clue;
   }
   await db.query("insert into revive_silent_events("+k.join(",")+") values("+k.map((_,i)=>"$"+(i+1)).join(",")+")",Object.values(row));
   return row;
  };
  const client=(n)=>"9665000001"+String(n).padStart(2,"0");
  const dispatch=(n)=>"Customer phone: 05000001"+String(n).padStart(2,"0");
  const bookings=async()=> (await db.query("select s.event_key,left(s.visit_time::text,5) as time,s.therapist,s.booking_details from revive_silent_schedule s order by s.visit_time")).rows;
  await write("staff",driver,dispatch(0),1);
  assert.equal((await bookings()).length,0);
  const original=await write("staff",client(0),confirm("20:00"),2);
  const byOriginal=async()=>(await bookings()).find(x=>x.event_key===original.event_key);
  assert.equal((await byOriginal()).therapist,"Unassigned");
  await write("staff",driver,dispatch(0),3);
  assert.equal((await byOriginal()).therapist,"Unassigned");
  await write("staff",config.James,dispatch(0),4);
  assert.equal((await byOriginal()).therapist,"James");
  assert.equal((await byOriginal()).time,"20:00");
  assert.equal((await byOriginal()).booking_details.assignment_source,"therapist_phone_dispatch");
  await write("customer",client(0),"Can I reschedule my booking to 9 pm "+day+"?",5);
  assert.equal((await byOriginal()).time,"20:00");
  await write("staff",client(0),"Your booking is rescheduled.\nNew date: "+day+"\nNew time: 21:00",6);
  assert.equal((await byOriginal()).time,"21:00"); assert.equal((await bookings()).length,1);
  await write("staff",client(1),confirm("16:00"),7);
  await write("staff",client(1),confirm("17:00"),8);
  await write("staff",config.James,dispatch(1),9);
  assert.deepEqual((await bookings()).filter(r=>["16:00","17:00"].includes(r.time)).map(r=>r.therapist),["Unassigned","Unassigned"]);
  await write("staff",config.James,"Date: "+day+"\nTime: 17:00\n"+dispatch(1),10);
  assert.equal((await bookings()).find(r=>r.time==="17:00").therapist,"James");
  await write("staff",config.James,dispatch(2),11);
  await write("staff",client(2),confirm("18:30"),12);
  assert.equal((await bookings()).find(r=>r.time==="18:30").therapist,"James");
  await write("staff",client(3),confirm("19:00"),13);
  await write("staff",config.James,dispatch(3),14);
  const overlap=(await bookings()).find(r=>r.time==="19:00");
  assert.equal(overlap.therapist,"Unassigned"); assert.match(overlap.booking_details.assignment_note,/overlapping/);
  await write("staff",client(4),confirm("22:00"),15);
  await write("staff",config.Daisy,dispatch(4),16);
  assert.equal((await bookings()).find(r=>r.time==="22:00").therapist,"Unassigned");
 }finally{await db.close();}
});