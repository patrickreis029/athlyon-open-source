// Integrated loopback handler test after root router mounts CRM.
import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {startLocalApi} from "../server.ts";
test("CRM HTTP scoped commands, replay and conflicting keys",async()=>{
 const app=await startLocalApi({port:0});
 try{
  const address=app.server.address();assert.ok(address&&typeof address!=="string");const base="http://127.0.0.1:"+address.port;
  const owner={"x-demo-session":"demo-a-owner"};
  const session=await (await fetch(base+"/dev/session",{headers:owner})).json();
  const unit=base+"/api/v1/tenants/"+session.tenantId+"/units/"+session.unitIds[0];
  const otherUnit=base+"/api/v1/tenants/"+session.tenantId+"/units/"+session.unitIds[1];
  async function post(p:string,data:object,key=randomUUID(),status=201){const r=await fetch(unit+p,{method:"POST",headers:{...owner,"content-type":"application/json","Idempotency-Key":key},body:JSON.stringify(data)});assert.equal(r.status,status);return r.json()}
  const key=randomUUID(),body={name:"Lead Demo HTTP",origin:"referral"};
  const lead=await post("/crm-leads",body,key);assert.equal((await post("/crm-leads",body,key)).id,lead.id);
  await post("/crm-leads",{...body,origin:"social"},key,409);
  const opp=await post("/crm-opportunities",{leadId:lead.id,title:"Oportunidade Demo HTTP"});
  await post("/crm-opportunities/"+opp.id+"/stage",{stage:"contacted"},randomUUID(),200);
  await post("/crm-opportunities/"+opp.id+"/stage",{stage:"qualified"},randomUUID(),200);
  const students=await (await fetch(unit+"/students?limit=100",{headers:owner})).json();
  const convertKey=randomUUID(),studentId=students.items[0].id;
  const converted=await post("/crm-opportunities/"+opp.id+"/convert",{studentId},convertKey,200);assert.equal(converted.stage,"won");
  assert.equal((await post("/crm-opportunities/"+opp.id+"/convert",{studentId},convertKey,200)).id,opp.id);
  const r=await fetch(otherUnit+"/crm-leads",{headers:owner});assert.equal(r.status,200);assert.equal((await r.json()).items.length,0);
  const denied=await fetch(unit+"/crm-leads",{headers:{"x-demo-session":"demo-a-reception"}});assert.equal(denied.status,403);
  const activity=await (await fetch(unit+"/crm-activities",{headers:owner})).json();assert.equal(activity.items.filter((a:{action:string})=>a.action==="converted").length,1);
 }finally{await app.close()}
});
