import test from 'node:test';
import assert from 'node:assert/strict';
import {createDb,seedDemo} from '../../db/index.mjs';
import {startLocalApi} from '../server.ts';
import {addWeekdays,calculateIncidentDeadlines,riskIndicator} from './privacy-incident.ts';

test('informational civil deadlines: triggering day excluded, weekends, small-agent flag, exact 48h',()=>{
 assert.equal(addWeekdays('2027-01-08',3),'2027-01-13'); // Friday -> Wednesday
 assert.equal(addWeekdays('2027-01-08',6),'2027-01-18');
 const c:any={agentRole:'controller',affectedData:'yes',significantImpact:'yes',categories:['financial'],
  controllerAwareAt:'2027-01-08T15:00:00.000Z',detectedAt:'2027-01-08T12:00:00.000Z',
  smallAgentStatus:'unverified',totalpassStatus:'applicable_fixture',totalpassAwareAt:'2027-01-08T12:00:00.000Z',createdAt:'2027-01-08T16:00:00.000Z'};
 const reviews:any[]=[{reviewType:'risk',decision:'relevant',id:'risk'},{reviewType:'anpd',decision:'required',id:'anpd'},{reviewType:'subjects',decision:'required',id:'subjects'},{reviewType:'totalpass',decision:'required',id:'tp'}];
 const notices:any[]=[{destination:'anpd',reviewId:'anpd',simulatedAt:'2027-01-11T12:00:00.000Z'}];
 const d=calculateIncidentDeadlines(c,reviews,notices,new Date('2027-01-12T12:00:00.000Z'),'America/Sao_Paulo');
 assert.equal(d.anpd.dueDate,'2027-01-13');assert.equal(d.anpd.status,'recorded_fixture');
 assert.equal(d.subjects.dueDate,'2027-01-13');assert.equal(d.subjectsDeclaration.dueDate,'2027-01-18');
 assert.equal(d.anpdComplement.dueDate,addWeekdays('2027-01-11',20));
 assert.equal(d.totalpass.dueAt,'2027-01-10T12:00:00.000Z');assert.equal(d.totalpass.status,'past_estimate');
 assert.equal(d.retentionUntil,'2032-01-08');assert.equal(d.calendar,'weekdays_only_no_holidays');
 const small=calculateIncidentDeadlines({...c,smallAgentStatus:'confirmed_fixture'},reviews,notices,new Date('2027-01-12T12:00:00.000Z'),'America/Sao_Paulo');
 assert.equal(small.anpd.dueDate,'2027-01-18');assert.equal(small.anpdComplement.dueDate,addWeekdays('2027-01-11',40));
 assert.equal(riskIndicator(c),'potential_relevant');
 assert.equal(riskIndicator({...c,categories:['other']}),'not_indicated');
 const operator=calculateIncidentDeadlines({...c,agentRole:'operator'},[],[],new Date('2027-01-12T12:00:00.000Z'),'America/Sao_Paulo');
 assert.equal(operator.anpd.status,'not_applicable');assert.equal(operator.controller.status,'inform_immediately');assert.equal(operator.controller.dueAt,null);
});

test('incident database scope, audit and append-only evidence',async t=>{
 const db=await createDb();t.after(()=>db.close());const ids=await seedDemo(db);
 const c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId},caseId='90000000-0000-4000-8000-000000000001',ev='90000000-0000-4000-8000-000000000002';
 const now=new Date(Date.now()-1000).toISOString();
 await db.withContext(c,async tx=>{
  await tx.query("INSERT INTO incident_case(tenant_id,unit_id,id,case_ref,agent_role,incident_kind,detected_at) VALUES($1,$2,$3,'DEMO-DB','operator','availability',$4)",[c.tenantId,c.unitId,caseId,now]);
  await tx.query("INSERT INTO incident_evidence(tenant_id,unit_id,id,case_id,evidence_ref,evidence_kind) VALUES($1,$2,$3,$4,'DEMO-EVIDENCE','mitigation')",[c.tenantId,c.unitId,ev,caseId]);
  const audit=(await tx.query("SELECT entity,entity_id,action FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity_id IN($3,$4)",[c.tenantId,c.unitId,caseId,ev])).rows;
  assert(audit.some(r=>r.entity==='incident_case'&&r.action==='INSERT'));
  assert(audit.some(r=>r.entity==='incident_evidence'&&r.action==='INSERT'));
 });
 await db.withContext({...c,unitId:ids.secondUnitId},async tx=>assert.equal((await tx.query('SELECT * FROM incident_case')).rows.length,0));
 await db.withContext({...c,tenantId:ids.otherTenantId,unitId:ids.otherUnitId,actorId:ids.otherActorId},async tx=>assert.equal((await tx.query('SELECT * FROM incident_case')).rows.length,0));
 await db.withContext({...c,actorId:ids.receptionActorId},async tx=>assert.equal((await tx.query('SELECT * FROM incident_case')).rows.length,0));
 await assert.rejects(()=>db.withContext(c,async tx=>tx.query('DELETE FROM incident_evidence')));
 await assert.rejects(()=>db.withContext(c,async tx=>tx.query("UPDATE incident_review SET decision='required'")));
});

test('HTTP incidents local: triage, independent decisions, deadline/notice evidence and closure',async t=>{
 const app=await startLocalApi({port:0});t.after(()=>app.close());
 const addr=app.server.address();assert(addr&&typeof addr!=='string');
 const base='http://127.0.0.1:'+addr.port;
 const a='/api/v1/tenants/'+app.ids.tenantId+'/units/'+app.ids.unitId+'/incidents-cases';
 const other='/api/v1/tenants/'+app.ids.tenantId+'/units/'+app.ids.secondUnitId+'/incidents-cases';
 const b='/api/v1/tenants/'+app.ids.otherTenantId+'/units/'+app.ids.otherUnitId+'/incidents-cases';
 const now=(hours:number)=>new Date(Date.now()-hours*3600000).toISOString();
 const detected=now(72),aware=now(70),tpAware=now(72);
 async function call(p:string,{method='GET',payload,key,session='demo-a-owner'}:{method?:string;payload?:unknown;key?:string;session?:string}={}){
  const headers:Record<string,string>={'x-demo-session':session};if(key)headers['idempotency-key']=key;
  if(payload!==undefined)headers['content-type']='application/json';
  const r=await fetch(base+p,{method,headers,...(payload!==undefined?{body:JSON.stringify(payload)}:{})});
  return {status:r.status,body:await r.json()};
 }
 const ok=(r:{status:number;body:any},status:number)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
 const post=(p:string,payload:unknown,key:string,session='demo-a-owner')=>call(p,{method:'POST',payload,key,session});
 const initial={caseRef:'DEMO-INCIDENT-1',agentRole:'controller',incidentKind:'confidentiality',detectedAt:detected};
 assert.equal((await post(a,{...initial,secret:'extra-forbidden'},'invalid')).status,400);
 assert.equal((await post(a,initial,'forbidden','demo-a-reception')).status,403);
 let c=ok(await post(a,initial,'create'),201);
 assert.equal(c.state,'reported');assert.equal(c.riskIndicator,'unknown');
 assert.equal(ok(await post(a,initial,'create'),201).id,c.id);
 const route=a+'/'+c.id;
 assert.equal((await call(other+'/'+c.id)).status,404);
 assert.equal((await call(b+'/'+c.id,{session:'demo-b-owner'})).status,404);
 assert.equal((await call(a,{session:'demo-a-finance'})).status,403);
 assert.equal((await post(route+'/close',{},'premature-close')).status,409);
 const triage={affectedData:'yes',severity:'critical',significantImpact:'yes',categories:['sensitive','financial'],affectedCount:10,controllerAwareAt:aware,smallAgentStatus:'not_applicable',totalpassStatus:'applicable_fixture',totalpassAwareAt:tpAware};
 c=ok(await post(route+'/triage',triage,'triage'),200);
 assert.equal(c.state,'triage');assert.equal(c.riskIndicator,'potential_relevant');
 assert.equal(c.reviews.length,0);assert.equal(c.deadlines.anpd.status,'pending_review');
 assert.equal(c.deadlines.totalpass.status,'past_estimate');
 assert.equal((await post(route+'/triage',{...triage,controllerAwareAt:now(60)},'change-awareness')).status,409);
 const evidence=async(kind:string,ref:string)=>ok(await post(route+'/evidence',{evidenceRef:'DEMO-'+ref,evidenceKind:kind},'evidence-'+ref),201);
 const decisionEvidence=await evidence('decision','ASSESSMENT');
 const noticeEvidence=await evidence('notification_record','NOTICE');
 assert.equal((await post(route+'/notice',{destination:'anpd',evidenceId:noticeEvidence.id,simulatedAt:now(1)},'no-decision')).status,409);
 const review=async(reviewType:string,decision:string,reasonCode:string)=>ok(await post(route+'/review',{reviewType,decision,reasonCode,evidenceId:decisionEvidence.id},'review-'+reviewType),201);
 await review('risk','relevant','criteria_met');
 await review('anpd','required','criteria_met');await review('subjects','required','criteria_met');
 await review('controller','not_required','controller_role');await review('totalpass','required','contract_applies');
 c=ok(await call(route),200);
 assert.equal(c.deadlines.anpd.status==='running'||c.deadlines.anpd.status==='past_estimate',true);
 assert.equal((await post(route+'/contain',{},'no-mitigation')).status,403);
 await evidence('mitigation','MITIGATION');c=ok(await post(route+'/contain',{},'contain'),200);
 assert.equal(c.state,'contained');
 await evidence('closure_review','CLOSE-REVIEW');
 c=ok(await post(route+'/triage',{...triage,severity:'high'},'triage-revised-contained'),200);
 assert.equal(c.state,'contained');
 assert.equal((await post(route+'/notice',{destination:'anpd',evidenceId:noticeEvidence.id,simulatedAt:now(1)},'stale-review')).status,409);
 assert.equal((await post(route+'/close',{},'stale-close')).status,403);
 for(const [reviewType,decision,reasonCode] of [['risk','relevant','criteria_met'],['anpd','required','criteria_met'],['subjects','required','criteria_met'],['controller','not_required','controller_role'],['totalpass','required','contract_applies']])
   ok(await post(route+'/review',{reviewType,decision,reasonCode,evidenceId:decisionEvidence.id},'revised-review-'+reviewType),201);
 assert.equal((await post(route+'/close',{},'missing-notices')).status,403);
 const notice=async(destination:string)=>ok(await post(route+'/notice',{destination,evidenceId:noticeEvidence.id,simulatedAt:now(1)},'notice-'+destination),201);
 await notice('anpd');await notice('subjects');await notice('totalpass');
 c=ok(await call(route),200);
 assert.equal(c.deadlines.totalpass.status,'recorded_fixture');
 assert.equal(c.deadlines.totalpass.lateEstimate,true);
 assert.equal(c.deadlines.anpd.status,'recorded_fixture');
 assert(c.deadlines.anpdComplement.dueDate);
 c=ok(await post(route+'/close',{},'close'),200);assert.equal(c.state,'closed');
 assert.equal((await post(route+'/evidence',{evidenceRef:'DEMO-LATE',evidenceKind:'assessment'},'late-closed')).status,409);
 assert.equal(ok(await call(a),200).items.length,1);assert.equal(ok(await call(a),200).synthetic,true);
});
