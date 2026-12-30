import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createDb,seedDemo} from '../../db/index.mjs';
import {startLocalApi} from '../server.ts';
import {saasCommercialRoute} from './saas-commercial.ts';
test('company-scoped SaaS fixture, exact tier boundaries, rounding, accepted policy and immutable snapshots',async()=>{
 const db=await createDb();try{
 const ids=await seedDemo(db),c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId},otherUnit={...c,unitId:ids.secondUnitId},other={tenantId:ids.otherTenantId,unitId:ids.otherUnitId,actorId:ids.otherActorId};
 async function run(resource:string,m='GET',id?:string,a?:string,x:Record<string,unknown>={},ctx=c){return db.withContext(ctx,async tx=>{const f=saasCommercialRoute(m,'saascommercial-'+resource,id,a,new URLSearchParams())!;await f.authorize!(tx,ctx);return f.run(tx,ctx,x)})}
 const secondCompany=randomUUID(),thirdUnit=randomUUID();await db.query("INSERT INTO company(tenant_id,id,legal_name,cnpj) VALUES($1,$2,'Empresa Demo C','DEMO0000000003')",[c.tenantId,secondCompany]);await db.query("INSERT INTO unit(tenant_id,id,company_id,name) VALUES($1,$2,$3,'Unidade C')",[c.tenantId,thirdUnit,secondCompany]);const distinct={...c,unitId:thirdUnit};
 const facts=async()=>Promise.all(['student','enrollment','invoice','finance_posting','payment','entitlement'].map(t=>db.query('SELECT count(*) AS n FROM '+t).then(r=>r.rows[0].n)));const originalFacts=await facts();
 const distinctContext:any=await run('context','GET',undefined,undefined,{},distinct);assert.equal(distinctContext.companyId,secondCompany);assert.equal(distinctContext.unitCount,1);
 const context:any=await run('context');assert.equal(context.companyId,ids.companyId);assert.equal(context.unitCount,2);assert.deepEqual((await run('context','GET',undefined,undefined,{},otherUnit) as any).unitIds,context.unitIds);
 const p:any=await run('policies','POST',undefined,undefined,{monthlyFeeMinor:10000,effectiveFrom:'2027-01'});assert.equal(p.version,1);assert.equal(p.clauseHash,createHash("sha256").update(p.clauseText).digest("hex"));assert.equal(p.monthlyFeeMinor,10000);assert.equal(p.setupFeeMinor,0);assert.equal(context.monthlyFeeMinor,10000);assert.equal(context.setupFeeMinor,0);await assert.rejects(()=>run('policies','POST',undefined,undefined,{monthlyFeeMinor:null,effectiveFrom:'2027-01'}));await assert.rejects(()=>run('policies','POST',undefined,undefined,{monthlyFeeMinor:-1,effectiveFrom:'2027-01'}));
 const base={policyId:p.id,competence:'2027-01',grossMinor:1000001,taxMinor:0,refundMinor:0,discountMinor:0,deductionsDisjoint:true,unitActiveCounts:context.unitIds.map((unitId:string)=>({unitId,activeStudents:100}))};
 await assert.rejects(()=>run('calculations','POST',undefined,undefined,base));
 await assert.rejects(()=>run('policies','POST',p.id,'accept',{acceptanceRef:'DEMO-ACCEPT',clauseHash:'wrong'}));const accepted:any=await run('policies','POST',p.id,'accept',{acceptanceRef:'DEMO-ACCEPT',clauseHash:p.clauseHash});assert.equal(accepted.acceptedClauseHash,p.clauseHash);
 await assert.rejects(()=>run('calculations','POST',undefined,undefined,{...base,deductionsDisjoint:false}));
 const cases=[[1000000,0],[1000001,25],[1999999,25],[2000000,75],[2999999,75],[3000000,125],[4000000,125],[4000001,175]];
 for(const [i,[gross,rate]] of cases.entries()){
  const v:any=await run('calculations','POST',undefined,undefined,{...base,competence:'2027-'+String(i+1).padStart(2,'0'),grossMinor:gross,taxMinor:100,refundMinor:200,discountMinor:300},i===2?otherUnit:c);
  assert.equal(v.rateBps,rate);assert.equal(v.netMinor,gross-600);assert.equal(v.variableMinor,Math.floor(((gross-600)*rate+5000)/10000));assert.equal(v.fixedMinor,20000);assert.equal(v.totalMinor,20000+v.variableMinor);assert.equal(v.unitCount,2);assert.equal(v.charged,false);
 }
 await assert.rejects(()=>run('calculations','POST',undefined,undefined,base,otherUnit)); // same company competence duplicate
 const p2:any=await run('policies','POST',undefined,undefined,{monthlyFeeMinor:10000,effectiveFrom:'2027-09'},otherUnit);assert.equal(p2.version,2);
 await run('policies','POST',p2.id,'accept',{acceptanceRef:'DEMO-ACCEPT-2',clauseHash:p2.clauseHash},otherUnit);
 await assert.rejects(()=>run('calculations','POST',undefined,undefined,{...base,competence:'2027-09'}));
 const r:any=await run('calculations','POST',undefined,undefined,{...base,policyId:p2.id,competence:'2027-09',grossMinor:1000200,taxMinor:1000000});assert.equal(r.netMinor,200);assert.equal(r.rateBps,25);assert.equal(r.variableMinor,1);assert.equal(r.setupFeeMinor,0);assert.equal(r.fixedMinor,20000);assert.equal(r.totalMinor,20001);
 const zero:any=await run('calculations','POST',undefined,undefined,{...base,policyId:p2.id,competence:'2027-10',grossMinor:2000000,taxMinor:1900000,refundMinor:200000});assert.equal(zero.netMinor,0);assert.equal(zero.variableMinor,0);assert.equal(zero.totalMinor,20000);
 await assert.rejects(()=>run('calculations','POST',undefined,undefined,{...base,policyId:p2.id,competence:'2027-11',unitActiveCounts:[]}));
 const quoted:any=await run('calculations','POST',undefined,undefined,{...base,policyId:p2.id,competence:'2027-11',unitActiveCounts:context.unitIds.map((unitId:string,i:number)=>({unitId,activeStudents:i?101:100}))});assert.equal(quoted.fixedMinor,null);assert.equal(quoted.totalMinor,null);assert.equal(quoted.knownFixedMinor,10000);assert.equal(quoted.quotePendingUnitCount,1);assert.equal(quoted.unitActiveCounts.length,2);
 assert.notEqual(p.clauseHash,p2.clauseHash);await assert.rejects(()=>db.withContext(c,t=>t.query("UPDATE saas_commercial_policy SET clause_text='other' WHERE id=$1",[p.id])));
 const prior:any=(await run('calculations') as any).items.find((x:any)=>x.competence==='2027-01');assert.equal(prior.fixedMinor,20000);
 assert.equal((await run('calculations','GET',undefined,undefined,{},other) as any).items.length,0);
 await assert.rejects(()=>run('policies','GET',p.id,undefined,{},other));await assert.rejects(()=>run('policies','GET',p.id,undefined,{},distinct));
 const q:any=await run('policies','POST',undefined,undefined,{monthlyFeeMinor:12345,activeStudentLimitPerUnit:77,effectiveFrom:'2027-01'},distinct);await run('policies','POST',q.id,'accept',{acceptanceRef:'DEMO-DISTINCT',clauseHash:q.clauseHash},distinct);const distinctCalc:any=await run('calculations','POST',undefined,undefined,{...base,policyId:q.id,unitActiveCounts:distinctContext.unitIds.map((unitId:string)=>({unitId,activeStudents:1}))},distinct);assert.equal(distinctCalc.unitCount,1);assert.equal(distinctCalc.fixedMinor,12345);assert.equal(distinctCalc.cnpj,'DEMO0000000003');const customQuote:any=await run('calculations','POST',undefined,undefined,{...base,policyId:q.id,competence:'2027-02',unitActiveCounts:distinctContext.unitIds.map((unitId:string)=>({unitId,activeStudents:78}))},distinct);assert.equal(customQuote.quotePendingUnitCount,1);assert.equal(customQuote.totalMinor,null);assert.deepEqual(await facts(),originalFacts);

 await assert.rejects(()=>run('context','GET',undefined,undefined,{}, {...c,actorId:ids.receptionActorId}));
 await assert.rejects(()=>db.withContext(c,t=>t.query('UPDATE saas_commercial_calculation SET total_minor=0 WHERE id=$1',[r.id])));
 await assert.rejects(()=>db.withContext(c,t=>t.query('DELETE FROM saas_commercial_policy WHERE id=$1',[p.id])));
 // Pricing facts remain outside finance and student tables.
 const audits=await db.withContext(c,t=>t.query("SELECT entity FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity LIKE 'saas_commercial_%'",[c.tenantId,c.unitId]));assert.ok(audits.rows.length>=8);
 }finally{await db.close()}
});
test('HTTP local replay, owner only, company competence uniqueness and separate finance',async()=>{
 const app=await startLocalApi({port:0});try{
 const addr=app.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port,owner={'x-demo-session':'demo-a-owner'};
 const s=await fetch(base+'/dev/session',{headers:owner}).then(r=>r.json()),unit=base+'/api/v1/tenants/'+s.tenantId+'/units/'+s.unitIds[0],other=base+'/api/v1/tenants/'+s.tenantId+'/units/'+s.unitIds[1];
 async function post(path:string,body:object,status:number,key=randomUUID(),target=unit){const r=await fetch(target+path,{method:'POST',headers:{...owner,'content-type':'application/json','Idempotency-Key':key},body:JSON.stringify(body)});assert.equal(r.status,status);return r.json()}
 const key=randomUUID(),body={monthlyFeeMinor:10000,effectiveFrom:'2028-01'};
 const p=await post('/saascommercial-policies',body,201,key);assert.equal((await post('/saascommercial-policies',body,201,key)).id,p.id);await post('/saascommercial-policies',{...body,monthlyFeeMinor:500},409,key);const custom=await post('/saascommercial-policies',{...body,monthlyFeeMinor:12345,activeStudentLimitPerUnit:77},201);assert.equal(custom.monthlyFeeMinor,12345);assert.equal(custom.activeStudentLimitPerUnit,77);await post('/saascommercial-policies',{...body,monthlyFeeMinor:null},400);await post('/saascommercial-policies',{...body,setupFeeMinor:1},400);
 await post('/saascommercial-policies/'+p.id+'/accept',{acceptanceRef:'DEMO-HTTP',clauseHash:p.clauseHash},200,randomUUID(),other);
 const calc={policyId:p.id,competence:'2028-01',grossMinor:2500000,taxMinor:0,refundMinor:0,discountMinor:0,deductionsDisjoint:true,unitActiveCounts:s.unitIds.map((unitId:string)=>({unitId,activeStudents:100}))};
 const x=await post('/saascommercial-calculations',calc,201);assert.equal(x.variableMinor,18750);assert.equal(x.charged,false);assert.equal(x.setupFeeMinor,0);assert.equal(x.totalMinor,38750);await post('/saascommercial-calculations',calc,409,randomUUID(),other);
 const q=await fetch(other+'/saascommercial-calculations/'+x.id,{headers:owner});assert.equal(q.status,200);
 assert.equal((await fetch(unit+'/saascommercial-context',{headers:{'x-demo-session':'demo-a-reception'}})).status,403);
 }finally{await app.close()}
});
