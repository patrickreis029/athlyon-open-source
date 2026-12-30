import test from 'node:test';
import assert from 'node:assert/strict';
import {createDb,seedDemo} from '../../db/index.mjs';
import {startLocalApi} from '../server.ts';
import {projectSaasLicense} from './saas-license.ts';
test('fixture license civil month, inclusive start, exclusive end, refund and pending',()=>{
 const f='2027-01-01',u='2027-02-01';
 const d=(x:string)=>new Date(x+'T00:00:00Z');
 assert.equal(projectSaasLicense('confirmed_fixture',f,u,d('2026-12-31')),'scheduled_fixture');
 assert.equal(projectSaasLicense('confirmed_fixture',f,u,d('2027-01-01')),'active_fixture');
 assert.equal(projectSaasLicense('confirmed_fixture',f,u,d('2027-02-01')),'expired_fixture');
 assert.equal(projectSaasLicense('refunded_fixture',f,u,d('2027-01-15')),'revoked_fixture');
 assert.equal(projectSaasLicense('pending_fixture',f,u,d('2027-01-15')),'awaiting_payment_fixture');
});
test('HTTP SaaS fixture obligation amount, explicit events, replay, expiration and scope',async t=>{
 const app=await startLocalApi({port:0});t.after(()=>app.close());
 const addr=app.server.address();assert(addr&&typeof addr!=='string');
 const base='http://127.0.0.1:'+addr.port+'/api/v1/tenants/';
 const a=base+app.ids.tenantId+'/units/'+app.ids.unitId, sibling=base+app.ids.tenantId+'/units/'+app.ids.secondUnitId,other=base+app.ids.otherTenantId+'/units/'+app.ids.otherUnitId;
 async function call(url:string,payload?:unknown,key='fixture-key',session='demo-a-owner'){
 const headers:Record<string,string>={'x-demo-session':session};if(payload!==undefined){headers['content-type']='application/json';headers['idempotency-key']=key;}
 const r=await fetch(url,{headers,method:payload===undefined?'GET':'POST',...(payload===undefined?{}:{body:JSON.stringify(payload)})});return {status:r.status,body:await r.json()};
 }
 const ok=(r:any,status:number)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
 const policy=ok(await call(a+'/saascommercial-policies',{effectiveFrom:'2026-01'},'policy'),201);
 const accepted=ok(await call(a+'/saascommercial-policies/'+policy.id+'/accept',{acceptanceRef:'DEMO-LICENSE-ACCEPT',clauseHash:policy.clauseHash},'accept'),200);
 assert.equal(accepted.status,'accepted_fixture');
 const company=ok(await call(a+'/saascommercial-context'),200);
 const payload={policyId:policy.id,competence:'2026-01',grossMinor:0,taxMinor:0,refundMinor:0,discountMinor:0,deductionsDisjoint:true,unitActiveCounts:company.unitIds.map((unitId:string)=>({unitId,activeStudents:100}))};
 const calc=ok(await call(a+'/saascommercial-calculations',payload,'calc'),201);
 const quote=ok(await call(a+'/saascommercial-calculations',{...payload,competence:'2026-02',unitActiveCounts:company.unitIds.map((unitId:string,i:number)=>({unitId,activeStudents:i===0?101:100}))},'quote'),201);
 assert.equal(quote.totalMinor,null);
 const route=a+'/saaslicense-obligations';
 assert.equal((await call(route,{calculationId:quote.id},'quote-ob')).status,409);
 assert.equal((await call(route,{calculationId:calc.id,amountMinor:1},'bad-field')).status,400);
 assert.equal((await call(route,{calculationId:calc.id},'bad-role','demo-a-reception')).status,403);
 const ob=ok(await call(route,{calculationId:calc.id},'ob'),201);
 assert.equal(ob.amountMinor,10000*company.unitCount);assert.equal(ob.status,'pending_fixture');assert.equal(ob.grantsRealAccess,false);assert.equal(ob.validFrom,'2026-01-01');assert.equal(ob.validUntil,'2026-02-01');
 assert.equal(ok(await call(route,{calculationId:calc.id},'ob-new'),201).id,ob.id);
 const p=route+'/'+ob.id+'/payment';
 const refunded={eventRef:'DEMO-REFUND',kind:'refunded',amountMinor:ob.amountMinor},confirmed={eventRef:'DEMO-CONFIRM',kind:'confirmed',amountMinor:ob.amountMinor};
 assert.equal((await call(p,refunded,'too-soon')).status,409);
 assert.equal((await call(p,{...confirmed,amountMinor:1},'bad-value')).status,409);
 const c=ok(await call(p,confirmed,'confirmation'),200);
 assert.equal(c.status,'confirmed_fixture');assert.equal(c.licenseState,'expired_fixture');assert.equal(c.charged,false);assert.equal(c.events.length,1);
 const repeat=ok(await call(p,confirmed,'confirmation-new'),200);assert.equal(repeat.events.length,1);
 assert.equal((await call(p,{...confirmed,eventRef:'DEMO-SECOND'},'second')).status,409);
 const r=ok(await call(p,refunded,'refund'),200);assert.equal(r.licenseState,'revoked_fixture');assert.equal(r.events.length,2);
 assert.equal(ok(await call(sibling+'/saaslicense-obligations/'+ob.id),200).id,ob.id);
 assert.equal((await call(other+'/saaslicense-obligations/'+ob.id,undefined,'key','demo-b-owner')).status,404);
 assert.equal((await call(route,undefined,'key','demo-a-finance')).status,403);
 const invoice=ok(await call(a+'/invoices'),200);assert.equal(invoice.items.length,0);
 const ledger=ok(await call(a+'/finance-postings'),200);assert.equal(ledger.items.length,0);
});
test('DB license facts cannot be deleted or altered using scoped application role',async t=>{
 const db=await createDb();t.after(()=>db.close());const ids=await seedDemo(db);
 const c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
 await assert.rejects(()=>db.withContext(c,tx=>tx.query('DELETE FROM saas_license_obligation')));
 await assert.rejects(()=>db.withContext(c,tx=>tx.query('UPDATE saas_license_event SET amount_minor=1')));
});
