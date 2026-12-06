import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { makeHandler } from "../modules/silentServer.js";
test("calendar language follows the user without translating stored notes or editing bookings",async t=>{
 const password="fixture-calendar-password-only", auth="Basic "+Buffer.from("coordinator:"+password).toString("base64");
 const row={event_key:"a".repeat(64),visit_date:"2026-12-09",visit_time:"15:00:00",therapist:"Daisy",status:"confirmed",payment_state:"pending",quoted_sar:245,updated_at:"2026-12-06T11:00:00Z",booking_details:{phone:"+00000001942",district:"الجبيل",service:"مساج لمفاوي",duration:75,notes:"<script>private fixture</script>"}};
 const server=createServer(makeHandler({secret:"only-fixture",connection:"fixture",identityKey:"fixture",cutoff:"2026-01-01",dashboardPassword:password,store:async (table,q,opts)=>{assert.equal(opts,undefined);return [row];}}));
 await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>server.close());
 const base="http://127.0.0.1:"+server.address().port;
 assert.equal((await fetch(base+"/revive/schedule")).status,401);
 const path="/revive/schedule?date=2026-12-09&days=7&therapist=daisy";
 const ar=await fetch(base+path+"&lang=ar",{headers:{Authorization:auth}});
 assert.equal(ar.status,200);assert.equal(ar.headers.get("content-language"),"ar");
 assert.equal(ar.headers.get("cache-control"),"no-store");
 assert.match(ar.headers.get("set-cookie"),/revive_calendar_lang=ar/);
 const html=await ar.text();
 for(const part of ['lang="ar" dir="rtl"','مساج لمفاوي','تعديل أو تغيير الموعد','ديزي','mobile-agenda','availability','calendar.webmanifest','date=2026-12-09&amp;days=7&amp;therapist=daisy&amp;lang=en','name="service" type="text" maxlength="100" value="مساج لمفاوي"']) assert.ok(html.includes(part),part);
 assert.match(html,/&lt;script&gt;private fixture&lt;\/script&gt;/);
 const en=await fetch(base+path+"&lang=en",{headers:{Authorization:auth, Cookie:"revive_calendar_lang=ar"}});
 assert.equal(en.headers.get("content-language"),"en");
 assert.match(await en.text(),/Lymphatic drainage/);
 const remembered=await fetch(base+path,{headers:{Authorization:auth,Cookie:"revive_calendar_lang=ar"}});
 assert.equal(remembered.headers.get("content-language"),"ar");
 const manifest=await fetch(base+"/revive/calendar.webmanifest");
 assert.equal(manifest.status,200);
 const app=await manifest.json();assert.equal(app.start_url,"/revive/schedule");assert.equal(app.display,"standalone");
 for (const icon of app.icons) {
   const out=await fetch(base+icon.src);
   assert.equal(out.headers.get('content-type'),'image/png');
   const png=Buffer.from(await out.arrayBuffer());
   const [n]=icon.sizes.split('x').map(Number);
   assert.equal(png.readUInt32BE(16),n);assert.equal(png.readUInt32BE(20),n);
 }
});
