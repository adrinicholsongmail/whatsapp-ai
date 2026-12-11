import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createHmac} from "node:crypto";
import {makeHandler} from "../modules/silentServer.js";
import {parseReplayConfig,sealReplay,unsealReplay} from "../modules/reviveDispatchReplay.js";
const driver="966500000200", daisy="966500000300", customer="966500000100";
const start=Date.now()-60_000,end=Date.now()+60_000;
const replayConfig={key:Buffer.alloc(32,9),password:"owner-secret-fixture-A1234567890!extra",start,end};
const password="legacy-coordinator-fixture-1234567890";
const secret="signed-webhook-demo", identityKey="fixture-identity-key",connection="fixture-revive";
const dispatchPhones={Daisy:daisy};
const scope={config:replayConfig,driverPhone:driver,dispatchPhones,identityKey,connection};
const ambiguous="  Daisy 645 \n العميل 050 000 0100\n🕒: ٧:٣٠ م\nhttps://maps.app.goo.gl/ExampleFixture\n<script>fake()</script>   ";
let seq=0;
function evt({number=driver,direction="out",text=ambiguous,type="text",origin="device",id="m"+(++seq),ts=Date.now()}={}){
 const is=direction==="in"; const date=new Date(ts).toISOString();
 return {id:"envelope-"+id,connection:{id:connection},type:is?"message.received":"message.echo",data:{origin,message:{id,type,timestamp:date,...(is?{from:number}:{to:number}),...(type==="text"?{text:{body:text},context:{id:"previous-message"}}:{image:{id:"no-download-synthetic",caption:text}})}}};
}
test("full dispatch and replies round trip without redaction, and boxes hide text on disk",()=>{
 const e=evt();const x=sealReplay(e,{...scope,observation:{reason:"time_missing_or_unclear",entries:[]}});
 const y=sealReplay(evt({direction:"in",text:"تمام، ٦:٤٥ ولا ٧:٣٠؟"}),scope);
 assert.equal(x.thread_key,y.thread_key);assert.notEqual(x.event_key,y.event_key);
 assert.deepEqual(unsealReplay(x,replayConfig.key).message,e.data.message);
 assert.equal(unsealReplay(y,replayConfig.key).message.text.body,"تمام، ٦:٤٥ ولا ٧:٣٠؟");
 assert.equal(x.parser_reason,"time_missing_or_unclear");
 assert.equal(y.parser_reason,null);
 for(const s of ["fake","645","050 000 0100","ExampleFixture","previous-message"])assert.ok(!JSON.stringify(x).includes(s));
 assert.equal(sealReplay(e,scope).event_key,x.event_key);
 assert.notEqual(sealReplay(e,scope).box,x.box);
});
test("strict scope: customer messages/groups/API echoes and wrong connection never enter capture",()=>{
 for(const e of [evt({number:customer}),evt({number:customer,direction:"in"}),evt({number:"966500000200-123@g.us"}),evt({number:driver,origin:"api"}),{...evt(),connection:{id:"not-revive"}}])assert.equal(sealReplay(e,scope),null);
 assert.equal(sealReplay(evt(),{...scope,dispatchPhones:{James:driver}}),null);
 assert.equal(sealReplay(evt({ts:start-1}),scope),null);
 assert.equal(sealReplay(evt(),{...scope,now:end}),null);
 assert.equal(sealReplay(evt(),{...scope,config:null}),null);
});
test("exact media caption, reply context and both role routes are retained without downloading media",()=>{
 const e=evt({type:"image",number:daisy,text:"  Original caption  "});
 const w=sealReplay(e,scope); assert.equal(w.peer_role,"therapist");assert.equal(w.parser_reason,"nontext");
 assert.equal(unsealReplay(w,replayConfig.key).message.image.caption,"  Original caption  ");
});
test("tampered content, metadata or wrong encryption key are rejected",()=>{
 const x=sealReplay(evt(),scope);assert.throws(()=>unsealReplay({...x,direction:"from_staff"},replayConfig.key));
 assert.throws(()=>unsealReplay({...x,box:Buffer.alloc(100,8).toString("base64")},replayConfig.key));
 assert.throws(()=>unsealReplay(x,Buffer.alloc(32,1)));
});
test("requires explicit window and separate owner password",()=>{
 const env={REVIVE_DISPATCH_REPLAY_KEY:"9".repeat(64),REVIVE_DISPATCH_REPLAY_PASSWORD:replayConfig.password,REVIVE_DISPATCH_REPLAY_START:new Date(start).toISOString(),REVIVE_DISPATCH_REPLAY_END:new Date(end).toISOString()};
 assert.ok(parseReplayConfig(env));
 assert.equal(parseReplayConfig({...env,REVIVE_OBSERVER_DASHBOARD_PASSWORD:replayConfig.password}),null);
 assert.equal(parseReplayConfig({...env,REVIVE_DISPATCH_REPLAY_END:""}),null);
 assert.equal(parseReplayConfig({...env,REVIVE_DISPATCH_REPLAY_END:new Date(start+3*86400000).toISOString()}),null);
});
async function harness(t,{fail=false,configure=true}={}){
 const writes=[];const memory=new Map();
 const server=createServer(makeHandler({secret,connection,identityKey,cutoff:"2026-12-01T00:00:00Z",dashboardPassword:password,driverPhone:driver,dispatchPhones,replayConfig:configure?replayConfig:null,
   store:async(path,q,opt)=>{
    const row=opt?.body&&JSON.parse(opt.body);writes.push([path,q,row]);
    if(path==="rpc/revive_dispatch_replay_write"){
      if(fail)throw Error("test outage");
      if(!memory.has(row.payload.event_key))memory.set(row.payload.event_key,row.payload);
    }
    if(path==="rpc/revive_dispatch_replay_read")return [...memory.values()];
    return [];
   }}));
 await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>server.close());
 const base="http://127.0.0.1:"+server.address().port;
 const send=async(event,valid=true)=>{
  const raw=JSON.stringify(event), ts=String(Math.floor(Date.now()/1000)), key=valid?secret:"bad";
  return fetch(base+"/waia/webhook",{method:"POST",body:raw,headers:{"x-connect-timestamp":ts,"x-connect-signature-256":"sha256="+createHmac("sha256",key).update(ts+".").update(raw).digest("hex")}});
 };
 const auth=p=>({headers:{Authorization:"Basic "+Buffer.from("owner:"+p).toString("base64")}});
 return {base,writes,memory,send,auth};
}
test("signed webhook only; ordinary event row stays unchanged; duplicate receives one replay row",async t=>{
 const {writes,memory,send}=await harness(t);const e=evt();
 assert.equal((await send(e,false)).status,403);assert.equal(writes.length,0);
 assert.equal((await send(e)).status,200);assert.equal((await send(e)).status,200);
 assert.equal(memory.size,1);
 assert.equal((await send(evt({direction:"in",number:customer}))).status,200);assert.equal(memory.size,1);
 assert.deepEqual([...new Set(writes.map(x=>x[0]))],["revive_silent_events","rpc/revive_dispatch_replay_write"]);
 assert.ok(!JSON.stringify(writes).includes("ExampleFixture"));
});
test("read-only owner replay shows exact context safely and does not permit calendar or staff access",async t=>{
 const {base,auth,send,writes}=await harness(t);await send(evt());
 const path=base+"/revive/dispatch-replay";
 assert.equal((await fetch(path)).status,401);
 assert.equal((await fetch(path,auth(password))).status,401);
 const g=await fetch(path,auth(replayConfig.password));assert.equal(g.status,200);assert.equal(g.headers.get("cache-control"),"no-store");
 let html=await g.text();assert.ok(html.includes("050 000 0100"));assert.ok(html.includes("Daisy 645"));assert.ok(html.includes("&lt;script&gt;fake()&lt;/script&gt;"));assert.ok(!html.includes("<script>fake()"));
 assert.ok(html.includes("previous-message"));assert.equal((await fetch(path+"?thread=invalid",auth(replayConfig.password))).status,400);
 assert.equal((await fetch(path,{...auth(replayConfig.password),method:"POST"})).status,405);
 assert.ok(writes.every(x=>!x[0].includes("schedule")));
});
test("capture store failure does not fail normal signed webhook; feature off by default",async t=>{
 const failing=await harness(t,{fail:true});assert.equal((await failing.send(evt())).status,200);
 assert.equal(failing.writes[0][0],"revive_silent_events");assert.equal(failing.memory.size,0);
 const off=await harness(t,{configure:false});assert.equal((await off.send(evt())).status,200);assert.equal(off.writes.length,1);
 assert.equal((await fetch(off.base+"/revive/dispatch-replay")).status,404);
});
