import test from 'node:test';
import assert from 'node:assert/strict';
import {startLocalApi} from '../server.ts';
import {createDb,seedDemo} from '../../db/index.mjs';
import {randomUUID} from 'node:crypto';
const proposal={purpose:'registration',category:'identity',subjectKind:'student',agentRole:'controller',sourceKind:'subject',sharing:'none_declared',transfer:'domestic',safeguard:'access_restricted',basis:'contract',retentionStart:'contract_end',intendedDisposition:'manual_delete_review',retentionDays:365,hold:true};
test('ROPA HTTP local revisions, review and scoped fixtures',async t=>{
 const app=await startLocalApi({port:0});t.after(()=>app.close());const addr=app.server.address();assert(addr&&typeof addr!=='string');
 const origin='http://127.0.0.1:'+addr.port,base='/api/v1/tenants/'+app.ids.tenantId+'/units/'+app.ids.unitId+'/governance-operations';
 async function call(path:string,body?:object,session='demo-a-owner',key=randomUUID()){const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{'x-demo-session':session,...(body?{'content-type':'application/json','idempotency-key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,x:await r.json()};}
 const input={...proposal,reference:'DEMO-ROPA'};
 assert.equal((await call(base,input,'demo-a-reception')).status,403);
 assert.equal((await call(base,{...input,category:'biometric'})).status,400);
 const key=randomUUID();const first=await call(base,input,'demo-a-owner',key);assert.equal(first.status,201,JSON.stringify(first.x));const {id,revisions}=first.x;assert.equal((await call(base,input,'demo-a-owner',key)).x.id,id);assert.equal((await call(base,{...input,unexpected:'not-allowed'})).status,400);
 const route=base+'/'+id, review={revisionId:revisions[0].id,decision:'recorded_fixture',reason:'proposal_reviewed',evidenceRef:'DEMO-REVIEW'};
 const rev=await call(route+'/review',review);assert.equal(rev.status,201,JSON.stringify(rev.x));assert.equal(rev.x.reviews.length,1);
 assert.equal((await call(route+'/review',review)).status,409);
 const next=await call(route+'/revise',{...proposal,expectedRevision:1,retentionDays:400});assert.equal(next.status,200,JSON.stringify(next.x));assert.equal(next.x.revisions.length,2);
 assert.equal(next.x.revisions[1].retentionDays,365);assert.equal((await call(route+'/revise',{...proposal,expectedRevision:1})).status,409);
 assert.equal((await call(route+'/review',review)).status,409);
 const other=base.replace(app.ids.unitId,app.ids.secondUnitId);assert.equal((await call(other+'/'+id)).status,404);assert.equal((await call(other)).x.items.length,0);
 const b='/api/v1/tenants/'+app.ids.otherTenantId+'/units/'+app.ids.otherUnitId+'/governance-operations';assert.equal((await call(b+'/'+id,undefined,'demo-b-owner')).status,404);
});
test('ROPA DB append-only and actor provenance',async t=>{
 const db=await createDb();t.after(()=>db.close());const ids=await seedDemo(db),c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId},id=randomUUID(),rid=randomUUID();
 await db.withContext(c,async tx=>{await tx.query("INSERT INTO governance_operation(tenant_id,unit_id,id,reference) VALUES($1,$2,$3,'DEMO-DB')",[c.tenantId,c.unitId,id]);
 const out=await tx.query("INSERT INTO governance_revision(tenant_id,unit_id,id,operation_id,revision,purpose,category,subject_kind,agent_role,source_kind,sharing,transfer,safeguard,basis,retention_start,intended_disposition,hold) VALUES($1,$2,$3,$4,1,'registration','identity','student','unresolved','unresolved','unresolved','unresolved','unresolved','unresolved','unresolved','unresolved',true) RETURNING created_by",[c.tenantId,c.unitId,rid,id]);assert.equal(out.rows[0].created_by,c.actorId);});
 await db.withContext({...c,actorId:ids.receptionActorId},async tx=>assert.equal((await tx.query('SELECT * FROM governance_operation')).rows.length,0));
 await db.withContext({...c,unitId:ids.secondUnitId},async tx=>assert.equal((await tx.query('SELECT * FROM governance_revision')).rows.length,0));
 await assert.rejects(()=>db.withContext(c,tx=>tx.query('DELETE FROM governance_revision')));
 await assert.rejects(()=>db.withContext(c,tx=>tx.query("UPDATE governance_revision SET basis='contract'")));
 await assert.rejects(()=>db.withContext(c,tx=>tx.query("INSERT INTO governance_review(tenant_id,unit_id,id,operation_id,revision_id,decision,evidence_ref,reason) VALUES($1,$2,$3,$4,$5,'recorded_fixture','DEMO-R','proposal_reviewed')",[c.tenantId,c.unitId,randomUUID(),id,rid])));
});
