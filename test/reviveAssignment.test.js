import test from "node:test";
import {createServer} from "node:http";
import {createHmac} from "node:crypto";
import {makeHandler} from "../modules/silentServer.js";
import assert from "node:assert/strict";
import {project} from "../modules/silentProjection.js";
import fs from "node:fs";
let nr=0;
const customer="+966500000100", driver="+966500000200", daisy="+966500000300";
const date="2026-12-06", tick=(minute)=>date+"T10:"+String(minute).padStart(2,"0")+":00Z";
const session=(role,recipient,copy,minute)=>project({
  id:"fixture-"+(++nr),type:role==="staff"?"message.echo":"message.received",
  connection:{id:"pilot"},data:{origin:"device",message:{type:"text",timestamp:tick(minute),
  [role==="staff"?"to":"from"]:recipient,text:{body:copy}}}
},"synthetic-key","pilot",driver,{Daisy:daisy});
const final=(hour)=>"Your appointment is scheduled.\nDate: "+date+"\nTime: "+hour;
const notice=(hour,phone="0500000100",name="Daisy")=>"Bookings today\nDate: "+date+"\nTime: "+hour+"\nClient phone: "+phone+"\nTherapist: "+name;
test("structured evidence distinguishes requested, accepted, explicit, negated and dispatch",()=>{
  assert.deepEqual(session("customer",customer,"أبغى ديزي",1).booking_details.assignment_clue,{type:"requested",therapist:"Daisy"});
  assert.deepEqual(session("staff",customer,"ايوه ديزي متاحة",2).booking_details.assignment_clue,{type:"available",therapist:"Daisy"});
  assert.deepEqual(session("staff",customer,"بتجيك جيني",3).booking_details.assignment_clue,{type:"assigned",therapist:"Jenalyn"});
  assert.deepEqual(session("staff",customer,"Daisy is not available",4).booking_details.assignment_clue,{type:"stop"});
  assert.equal(session("staff",customer,"Daisy is available?",4).booking_details,undefined);
  const ref=session("customer",customer,"hello",1).client_ref;
  const dispatch=session("staff",daisy,notice("15:00"),5);
  assert.deepEqual(dispatch.booking_details.dispatch_clue,{client_ref:ref,role:"therapist",therapist:"Daisy",date,time:"15:00"});
  assert.equal(JSON.stringify(dispatch).includes("0500000100"),false);
  assert.equal(session("staff",daisy,notice("15:00","0500000100","Sandra"),5).booking_details,undefined);
  assert.equal(session("staff","+966500000400",final("15:00")+"\nClient phone: 0500000100",5).kind,"staff_activity");
  assert.equal(session("staff",driver,notice("15:00"),5).booking_details.dispatch_clue.role,"driver");
});
test("production SQL: confirmation, exact matching, late dispatch, conflict, overlap and no duplicates",{skip:!process.env.REVIVE_TEST_PGLITE},async()=>{
  const {PGlite}=await import(process.env.REVIVE_TEST_PGLITE);
  const db=new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role;");
    await db.exec(fs.readFileSync(new URL("../migrations/20261204_revive_silent_observer.sql",import.meta.url),"utf8"));
    await db.exec("alter table revive_silent_events add column booking_details jsonb; alter table revive_silent_schedule add column booking_details jsonb;");
    for(const file of ["20261206_revive_auto_schedule.sql","20261206_revive_assignment_evidence.sql","20261206_revive_contextual_ack.sql","20261206_revive_confirmed_reschedule.sql"]) await db.exec(fs.readFileSync(new URL("../migrations/"+file,import.meta.url),"utf8"));
    const write=(role,recipient,copy,minute)=>{
      const row=session(role,recipient,copy,minute);
      const k=Object.keys(row);
      return db.query("insert into revive_silent_events("+k.join(",")+") values("+k.map((_,i)=>"$"+(i+1)).join(",")+")",Object.values(row));
    };
    const person=async(hour)=>(await db.query("select therapist,booking_details from revive_silent_schedule where visit_time=$1 order by event_key",[hour])).rows;
    await write("customer",customer,"أبغى ديزي",1);
    await write("staff",customer,final("15:00"),3);
    assert.equal((await person("15:00"))[0].therapist,"Unassigned");
    await write("staff",driver,notice("15:00"),4);
    assert.equal((await person("15:00"))[0].therapist,"Unassigned");
    await write("staff",daisy,notice("15:00","0500000144"),5);
    assert.equal((await person("15:00"))[0].therapist,"Unassigned");
    await write("staff",daisy,notice("15:00"),6);
    assert.equal((await person("15:00"))[0].therapist,"Daisy");
    assert.equal((await person("15:00"))[0].booking_details.driver_crosscheck,true);
    await write("staff",driver,notice("15:00","0500000100","Sandra"),7);
    assert.equal((await person("15:00"))[0].therapist,"Daisy");
    assert.match((await person("15:00"))[0].booking_details.assignment_note,/disagree/);
    await write("staff",customer,final("15:00"),8);
    assert.equal((await person("15:00")).length,1);
    await write("customer",customer,"I want Daisy",10);
    await write("staff",customer,"Daisy is available",11);
    await write("staff",customer,final("20:00"),12);
    assert.equal((await person("20:00"))[0].therapist,"Daisy");
    await write("staff","+966500000111","you'll have Daisy",13);
    await write("staff","+966500000111",final("20:00"),14);
    assert.deepEqual((await person("20:00")).map(x=>x.therapist).sort(),["Daisy","Unassigned"]);
    await write("staff",customer,"بتجيك جيني",15);
    await write("staff",customer,final("21:00"),16);
    assert.equal((await person("21:00"))[0].therapist,"Jenalyn");
    await write("staff",customer,"Your therapist will be Sandra",17);
    await write("staff",customer,"Your therapist will be Daisy",18);
    await write("staff",customer,final("22:00"),19);
    assert.equal((await person("22:00"))[0].therapist,"Unassigned");
    assert.match((await person("22:00"))[0].booking_details.assignment_note,/disagree/);

    await write("customer","+966500000121","Is Daisy available at 3 pm today?",21);
    await write("staff","+966500000121","👍🏻",22);
    await write("staff","+966500000121",final("15:15"),23);
    assert.equal((await person("15:15"))[0].therapist,"Unassigned");
    await write("customer","+966500000122","Is Daisy available at 4 pm today?",24);
    await write("staff","+966500000122","Okay",25);
    await write("staff","+966500000122",final("16:00"),26);
    assert.equal((await person("16:00"))[0].therapist,"Daisy");
    await write("customer","+966500000123","ديزي متاحة الساعة 4:30؟",27);
    await write("staff","+966500000123","👍",28);
    await write("staff","+966500000123","لا، مو متاحة",29);
    await write("staff","+966500000123",final("16:30"),30);
    assert.equal((await person("16:30"))[0].therapist,"Unassigned");
    await write("customer","+966500000124","Is Daisy available at 5 pm?",31);
    await write("staff","+966500000124",final("17:00"),32);
    assert.equal((await person("17:00"))[0].therapist,"Unassigned");
    await write("customer","+966500000125","Is Daisy available at 5:30 pm?",33);
    await write("customer","+966500000125","Can I transfer the payment?",34);
    await write("staff","+966500000125","Yes",35);
    await write("staff","+966500000125",final("17:30"),36);
    assert.equal((await person("17:30"))[0].therapist,"Unassigned");
    await write("customer","+966500000126","Is Daisy available at 6 pm?",37);
    await write("staff","+966500000126","Yes, she's available",38);
    await write("staff","+966500000126",final("18:00"),39);
    assert.equal((await person("18:00"))[0].therapist,"Daisy");
    await write("customer","+966500000127","Is Daisy available at 6:30 pm?",40);
    await write("staff","+966500000127","👍",41);
    await write("staff","+966500000127",final("18:30"),42);
    assert.equal((await person("18:30"))[0].therapist,"Daisy");
    await write("customer","+966500000128","Is Daisy available at 7 pm?",43);
    await write("staff","+966500000128","Okay",44);
    await write("staff","+966500000128",final("19:00")+"\nBut Daisy is not available",45);
    assert.equal((await person("19:00"))[0].therapist,"Unassigned");

    const c8="+966500000128";
    const original=(await person("19:00"))[0];
    await write("customer",c8,"Can I reschedule to 7:15 pm today?",46);
    assert.equal((await person("19:00")).length,1);
    assert.equal((await person("19:15")).length,0);
    await write("staff",c8,"Okay",47);
    assert.equal((await person("19:00")).length,0);
    assert.equal((await person("19:15")).length,1);
    assert.equal((await person("19:15"))[0].booking_details.phone,original.booking_details.phone);
    await write("staff",c8,final("19:15"),48);
    assert.equal((await person("19:15")).length,1);
    await write("staff",c8,"Your appointment has been rescheduled.\nNew date: "+date+"\nNew time: 19:30",49);
    assert.equal((await person("19:15")).length,0);
    assert.equal((await person("19:30")).length,1);
    await write("staff",c8,final("19:00"),50);
    assert.equal((await person("19:00")).length,0);

    const c9="+966500000129";
    await write("staff",c9,final("18:15"),50);
    await write("customer",c9,"أبغى أغير موعدي للساعة ٧:٤٥ اليوم",51);
    await write("staff",c9,final("19:45"),52);
    assert.equal((await person("18:15")).length,0);
    assert.equal((await person("19:45")).length,1);

    await write("staff",c9,final("20:15"),53);
    await write("customer",c9,"Please reschedule to 8:45 pm today",54);
    await write("staff",c9,"yes",55);
    assert.equal((await person("20:45")).length,0);
    assert.equal((await person("19:45")).length,1);
    assert.equal((await person("20:15")).length,1);
    await write("staff",c9,"Your appointment has been rescheduled.\nOld date: "+date+"\nOld time: 20:15\nNew date: "+date+"\nNew time: 20:45",56);
    assert.equal((await person("20:15")).length,0);
    assert.equal((await person("20:45")).length,1);
  } finally { await db.close(); }
});
test("calendar lets authorized staff reassign, change the slot and change the service without sending",async t=>{
 const id="a".repeat(64),password="synthetic-calendar-edit-test-password";
 const version="2026-12-06T07:00:00+00:00";
 const row={event_key:id,visit_date:date,visit_time:"15:00:00",therapist:"Daisy",status:"confirmed",payment_state:"pending",updated_at:version,booking_details:{service:"Relaxation"}};
 const writes=[];
 const srv=createServer(makeHandler({secret:"test",identityKey:"test",connection:"pilot",cutoff:"2026-12-04T00:00:00Z",dashboardPassword:password,store:async(table,q,opts)=>{
   if(opts?.method==="PATCH"){writes.push({table,q,data:JSON.parse(opts.body)});return [{event_key:id}];}
   if(table==="revive_silent_events")return [{event_key:id,kind:"confirmation_candidate"}];
   if(table==="revive_silent_schedule")return [row];
   return [];
 }}));
 await new Promise(r=>srv.listen(0,"127.0.0.1",r));t.after(()=>srv.close());
 const url="http://127.0.0.1:"+srv.address().port;
 const authorization="Basic "+Buffer.from("coordinator:"+password).toString("base64");
 const token=createHmac("sha256",password).update("coordinator-form-v1").digest("hex");
 const request=(ver)=>fetch(url+"/revive/schedule",{method:"POST",headers:{authorization},redirect:"manual",
   body:new URLSearchParams({id,token,date:"2026-12-07",time:"16:15",therapist:"Jenalyn",status:"confirmed",payment:"pending",service:"Deep tissue",version:ver})});
 const html=await (await fetch(url+"/revive/schedule?date="+date,{headers:{authorization}})).text();
 assert.match(html,/Edit or reschedule/);assert.match(html,/name="version"/);assert.match(html,/Sandry/);assert.match(html,/Jennalyn/);
 const monday=await (await fetch(url+"/revive/schedule?date=2026-12-07",{headers:{authorization}})).text();
 assert.match(monday,/Daisy<br><small>Usual day off/);assert.match(monday,/James<br><small>Usual day off/);
 assert.equal((await request("2026-12-05T07:00:00Z")).status,409);
 const res=await request(version);
 assert.equal(res.status,303);assert.equal(res.headers.get("location"),"/revive/schedule?date=2026-12-07");
 assert.equal(writes.length,1);assert.equal(writes[0].table,"revive_silent_schedule");
 assert.equal(writes[0].data.visit_time,"16:15");assert.equal(writes[0].data.therapist,"Jenalyn");
 assert.equal(writes[0].data.booking_details.service,"Deep tissue");
 assert.ok(writes[0].data.booking_details.manual_slot_at);
});
