import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createDb,seedDemo} from "../../db/index.mjs";
import {crmCreate,crmAction,crmList} from "./crm.ts";
test("CRM local persistence, conversion, metrics, immutable timeline and unit/tenant isolation",async()=>{
 const db=await createDb();
 try{
  const ids=await seedDemo(db),c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
  const otherUnit={...c,unitId:ids.secondUnitId},other={tenantId:ids.otherTenantId,unitId:ids.otherUnitId,actorId:ids.otherActorId},employee={...c,actorId:ids.receptionActorId};
  const create=(kind:string,data:Record<string,unknown>)=>db.withContext(c,t=>crmCreate(t,c,kind,data));
  const action=(kind:string,id:string,verb:string,data:Record<string,unknown>)=>db.withContext(c,t=>crmAction(t,c,kind,id,verb,data));
  const list=(kind:string,scope=c)=>db.withContext(scope,t=>crmList(t,scope,kind));
  await assert.rejects(()=>create("crm-leads",{name:"not a synthetic lead",origin:"website"}));
  const lead=await create("crm-leads",{name:"Lead Exemplo A",origin:"website"});
  await assert.rejects(()=>db.withContext(c,t=>t.query("UPDATE crm_lead SET student_id=$1 WHERE id=$2",[ids.studentId,lead.id])));
  const first=await create("crm-opportunities",{leadId:lead.id,title:"Oportunidade Exemplo A"});
  const second=await create("crm-opportunities",{leadId:lead.id,title:"Oportunidade Exemplo B"});
  await assert.rejects(()=>action("crm-opportunities",first.id,"convert",{studentId:ids.studentId}));
  await assert.rejects(()=>action("crm-opportunities",first.id,"stage",{stage:"won"}));
  await assert.rejects(()=>action("crm-opportunities",first.id,"stage",{stage:"proposal"}));
  const task=await create("crm-tasks",{opportunityId:first.id,title:"follow_up",dueAt:new Date(Date.now()+3600000).toISOString()});
  await assert.rejects(()=>create("crm-tasks",{opportunityId:first.id,title:"send_whatsapp",dueAt:new Date(Date.now()+3600000).toISOString()}));
  const completed=await action("crm-tasks",task.id,"complete",{});assert.ok("status" in completed);assert.equal(completed.status,"completed");
  await assert.rejects(()=>action("crm-tasks",task.id,"complete",{}));
  await action("crm-opportunities",first.id,"stage",{stage:"contacted"});
  await action("crm-opportunities",first.id,"stage",{stage:"qualified"});
  await assert.rejects(()=>action("crm-opportunities",first.id,"convert",{studentId:ids.otherStudentId}));
  const won=await action("crm-opportunities",first.id,"convert",{studentId:ids.studentId});assert.ok("stage" in won);assert.equal(won.stage,"won");assert.equal(won.studentId,ids.studentId);
  await assert.rejects(()=>action("crm-opportunities",first.id,"stage",{stage:"lost"}));
  await action("crm-opportunities",second.id,"stage",{stage:"lost"});
  const metrics=await list("crm-metrics");assert.ok("leads" in metrics && "opportunities" in metrics && "won" in metrics && "lost" in metrics && "open" in metrics && "completed" in metrics && "conversion" in metrics && "byStage" in metrics && "byOrigin" in metrics);assert.deepEqual([metrics.leads,metrics.opportunities,metrics.won,metrics.lost,metrics.open,metrics.completed,metrics.conversion],[1,2,1,1,0,1,.5]);assert.deepEqual(metrics.byStage,{won:1,lost:1});assert.deepEqual(metrics.byOrigin,{website:1});
  const timeline=await list("crm-activities");assert.ok(timeline.items.some(a=>a.action==="converted"));assert.ok(timeline.items.some(a=>a.action==="completed"));assert.ok(timeline.items.some(a=>a.action==="student_linked"));
  assert.equal((await list("crm-leads",otherUnit)).items.length,0);assert.equal((await list("crm-opportunities",other)).items.length,0);const otherMetrics=await list("crm-metrics",otherUnit);assert.ok("leads" in otherMetrics);assert.equal(otherMetrics.leads,0);
  await assert.rejects(()=>list("crm-leads",employee));
  await assert.rejects(()=>db.withContext(c,t=>t.query("DELETE FROM crm_lead WHERE id=$1",[lead.id])));
  await assert.rejects(()=>db.withContext(c,t=>t.query("INSERT INTO crm_activity(tenant_id,unit_id,entity_type,entity_id,action,actor_id) VALUES($1,$2,'lead',$3,'created',$4)",[c.tenantId,c.unitId,lead.id,c.actorId])));
  await assert.rejects(()=>db.withContext(otherUnit,t=>t.query("INSERT INTO crm_opportunity(tenant_id,unit_id,id,lead_id,title) VALUES($1,$2,$3,$4,$5)",[c.tenantId,otherUnit.unitId,randomUUID(),lead.id,"Oportunidade Demo X"])));
  const audit=await db.withContext(c,t=>t.query("SELECT entity,action FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity LIKE 'crm_%'",[c.tenantId,c.unitId]));
  assert.ok(audit.rows.length>=9);
 }finally{await db.close()}
});

test("CRM survives closing and reopening an explicit local fixture data directory",async()=>{
 const {mkdtemp,rm}=await import("node:fs/promises"),{tmpdir}=await import("node:os"),{join}=await import("node:path");
 const dir=await mkdtemp(join(tmpdir(),"athlyon-crm-test-"));let db:Awaited<ReturnType<typeof createDb>>|undefined;
 try{
  db=await createDb({dataDir:dir});const ids=await seedDemo(db);const c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
  const l=await db.withContext(c,t=>crmCreate(t,c,"crm-leads",{name:"Lead Demo Persistencia",origin:"other"}));
  await db.close();db=undefined;
  db=await createDb({dataDir:dir});const read=await db.withContext(c,t=>crmList(t,c,"crm-leads"));
  assert.equal(read.items.find(x=>x.id===l.id)?.name,"Lead Demo Persistencia");
 }finally{if(db)await db.close();await rm(dir,{recursive:true,force:true})}
});
