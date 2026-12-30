import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDb,seedDemo} from '../../db/index.mjs';
import type {Tx} from '../domain.ts';
import {create,signed,get} from '../domain.ts';
import {publishContractTerms,acceptContractTerms} from './contract-terms.ts';
import {acceptSystemTerms,currentSystemTerms} from './system-terms.ts';
import {syntheticPayment} from '../payment.ts';
import {previewEnrollmentLifecycle,requestEnrollmentLifecycle,decideEnrollmentLifecycle,executeEnrollmentLifecycle} from './enrollment-lifecycle-request.ts';
const policy={title:'Modelo teste solicitação',rights:'Direitos fictícios',duties:'Deveres fictícios',conduct:'Conduta fictícia',durationDays:null,modalities:['Exemplo'],unitScope:'home_unit',renewal:'manual',initialFeeMinor:0,discountMinor:0,loyaltyDays:0,noticeDays:0,freezeAllowed:true,freezeMaxDays:7,cancellationRule:'none',cancellationFixedMinor:0,cancellationBasisPoints:0};
test('lifecycle requests preview, audit, explicit safe execution and financial immutability',async()=>{
 const db=await createDb({allowDevDomain:true}),ids=await seedDemo(db);
 try{
 const c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
 const run=<T>(f:(tx:Tx)=>Promise<T>):Promise<T>=>db.withContext(c,f);
 const today=(await run(tx=>tx.query("SELECT (now() AT TIME ZONE timezone)::date::text AS date FROM unit WHERE tenant_id=$1 AND id=$2",[c.tenantId,c.unitId]))).rows[0].date;
 const after=(n:number)=>new Date(Date.parse(today)+n*86400000).toISOString().slice(0,10);
 const plan=await run(tx=>create(tx,c,'plans',{name:'Plano Exemplo Ciclo',priceMinor:10000,currency:'BRL',period:'monthly'}));
 const s=await run(tx=>create(tx,c,'students',{name:'Aluno Exemplo Ciclo',memberRef:'DEMO-LIFE-STUDENT'}));
 await run(tx=>publishContractTerms(tx,c,plan.id,policy));
 const e=await run(tx=>create(tx,c,'enrollments',{studentId:s.id,planId:plan.id,planVersion:plan.version}));
 const contract=(await run(tx=>tx.query('SELECT id FROM contract WHERE tenant_id=$1 AND unit_id=$2 AND enrollment_id=$3',[c.tenantId,c.unitId,e.id]))).rows[0];
 const sys=await run(tx=>currentSystemTerms(tx,c));
 await run(tx=>acceptContractTerms(tx,c,e.id,{acceptanceRef:'DEMO-LIFE-ACADEMY'}));
 await run(tx=>acceptSystemTerms(tx,c,e.id,{acceptanceRef:'DEMO-LIFE-SYSTEM',systemTermsVersion:sys.version,academyRubricRef:'DEMO-LIFE-RUBRIC-A',systemRubricRef:'DEMO-LIFE-RUBRIC-S',signatureRef:'DEMO-LIFE-FINAL-SIGNATURE'}));
 await db.withDomainContext(c,tx=>signed(tx,c,contract.id,{acceptanceRef:'DEMO-LIFE-ACADEMY'}));
 const invoice=await run(tx=>create(tx,c,'invoices',{enrollmentId:e.id,dueDate:today}));
 const cancel={enrollmentId:e.id,kind:'cancel',effectiveDate:today,endsOn:null,reasonCode:'personal'};
 assert((await run(tx=>previewEnrollmentLifecycle(tx,c,e.id,cancel))).blockers.includes('financial_obligations_review'));
 const blocked=await run(tx=>requestEnrollmentLifecycle(tx,c,cancel));
 await assert.rejects(run(tx=>executeEnrollmentLifecycle(tx,c,blocked.id,{acknowledgeNoFinancialChanges:true})));
 await run(tx=>decideEnrollmentLifecycle(tx,c,blocked.id,{decision:'approved',reasonCode:'manual_review'}));
 await assert.rejects(run(tx=>executeEnrollmentLifecycle(tx,c,blocked.id,{acknowledgeNoFinancialChanges:true})));
 await run(tx=>decideEnrollmentLifecycle(tx,c,blocked.id,{decision:'declined',reasonCode:'request_withdrawn'}));
 await db.withDomainContext(c,tx=>syntheticPayment(tx,c,{invoiceId:invoice.id,eventId:'fixture-life-paid',type:'confirmed'}));
 const freeze={enrollmentId:e.id,kind:'freeze',effectiveDate:today,endsOn:after(5),reasonCode:'personal'};
 const preview=await run(tx=>previewEnrollmentLifecycle(tx,c,e.id,freeze));assert.equal(preview.safeToExecute,true);assert.equal(preview.finance.refunds,false);assert.equal(preview.validity.automaticReactivation,false);
 assert((await run(tx=>previewEnrollmentLifecycle(tx,c,e.id,{...freeze,endsOn:after(8)}))).blockers.includes('freeze_policy_not_met'));
 const req=await run(tx=>requestEnrollmentLifecycle(tx,c,freeze));assert.equal(req.status,'pending_review');
 await assert.rejects(run(tx=>requestEnrollmentLifecycle(tx,c,cancel)));
 await run(tx=>decideEnrollmentLifecycle(tx,c,req.id,{decision:'approved',reasonCode:'policy_confirmed'}));
 await assert.rejects(run(tx=>executeEnrollmentLifecycle(tx,c,req.id,{acknowledgeNoFinancialChanges:false})));
 const done=await run(tx=>executeEnrollmentLifecycle(tx,c,req.id,{acknowledgeNoFinancialChanges:true}));assert.equal(done.status,'executed');assert.deepEqual(done.history.map(h=>h.to_status),['pending_review','approved','executed']);
 assert.equal((await run(tx=>get(tx,c,'enrollments',e.id))).status,'frozen');assert.equal((await run(tx=>get(tx,c,'invoices',invoice.id))).status,'paid');
 assert.equal((await run(tx=>executeEnrollmentLifecycle(tx,c,req.id,{acknowledgeNoFinancialChanges:true}))).history.length,3);
 const cReq=await run(tx=>requestEnrollmentLifecycle(tx,c,cancel));await run(tx=>decideEnrollmentLifecycle(tx,c,cReq.id,{decision:'approved',reasonCode:'policy_confirmed'}));
 assert.equal((await run(tx=>executeEnrollmentLifecycle(tx,c,cReq.id,{acknowledgeNoFinancialChanges:true}))).status,'executed');assert.equal((await run(tx=>get(tx,c,'enrollments',e.id))).status,'cancelled');assert.equal((await run(tx=>get(tx,c,'invoices',invoice.id))).status,'paid');
 const reception={...c,actorId:ids.receptionActorId};await assert.rejects(db.withContext(reception,tx=>previewEnrollmentLifecycle(tx,reception,e.id,cancel)));
 const other={...c,unitId:ids.secondUnitId};await assert.rejects(db.withContext(other,tx=>previewEnrollmentLifecycle(tx,other,e.id,cancel)));
 const legacy=await run(tx=>create(tx,c,'enrollments',{studentId:ids.studentId,planId:ids.planId,planVersion:1}));const legacyPreview=await run(tx=>previewEnrollmentLifecycle(tx,c,legacy.id,{...cancel,enrollmentId:legacy.id}));assert.equal(legacyPreview.policy,null);assert(legacyPreview.blockers.includes('no_snapshot_policy'));
 }finally{await db.close()}
});

test('HTTP lifecycle request replay and owner/unit authorization',async()=>{
 const {startLocalApi}=await import('../server.ts');
 const api=await startLocalApi({port:0});try{
 const address=api.server.address();assert(address&&typeof address!=='string');const origin='http://127.0.0.1:'+address.port;
 const session=await fetch(origin+'/dev/session',{headers:{'x-demo-session':'demo-a-owner'}}).then(r=>r.json());
 const prefix=origin+'/api/v1/tenants/'+session.tenantId+'/units/';
 const req=(path:string,body?:object,key?:string,unit=session.unitIds[0],label='demo-a-owner')=>fetch(prefix+unit+'/'+path,{headers:{'x-demo-session':label,...(body?{'Content-Type':'application/json','Idempotency-Key':key!}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 const plans=await req('plans?limit=100').then(r=>r.json()),students=await req('students?limit=100').then(r=>r.json());
 const p=plans.items[0],s=students.items[0];
 let r=await req('enrollments',{studentId:s.id,planId:p.id,planVersion:p.version},'http-life-enroll');assert.equal(r.status,201);const e=await r.json();
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
 const data={enrollmentId:e.id,kind:'cancel',effectiveDate:today,endsOn:null,reasonCode:'personal'};
 r=await req('enrollmentlifecycle-requests',data,'life-request');assert.equal(r.status,201);const x=await r.json();assert(x.preview.blockers.includes('no_snapshot_policy'));
 r=await req('enrollmentlifecycle-requests',data,'life-request');assert.equal(r.status,201);assert.equal((await r.json()).id,x.id);
 r=await req('enrollmentlifecycle-requests',{...data,reasonCode:'other'},'life-request');assert.equal(r.status,409);
 assert.equal((await req('enrollmentlifecycle-requests/'+x.id,undefined,undefined,session.unitIds[1])).status,404);
 assert.equal((await req('enrollmentlifecycle-requests',undefined,undefined,session.unitIds[0],'demo-a-reception')).status,403);
 r=await req('enrollmentlifecycle-requests/'+x.id+'/decide',{decision:'approved',reasonCode:'manual_review'},'life-decide');assert.equal(r.status,200);
 assert.equal((await req('enrollmentlifecycle-requests/'+x.id+'/execute',{acknowledgeNoFinancialChanges:true},'life-execute')).status,409);

 // New modeled enrollment: only lifecycle request may decide execution.
 const createdPlan=await req('plans',{name:'Plano Exemplo Guard',priceMinor:10000,currency:'BRL',period:'monthly'},'guard-plan');
 assert.equal(createdPlan.status,201);const model=await createdPlan.json();
 assert.equal((await req('contractterms-plans/'+model.id+'/publish',policy,'guard-term')).status,201);
 const enrollmentResponse=await req('enrollments',{studentId:s.id,planId:model.id,planVersion:model.version},'guard-enrollment');
 assert.equal(enrollmentResponse.status,201);const modeled=await enrollmentResponse.json();
 const command=async(id:string,action:string,version:number,key:string)=>fetch(prefix+session.unitIds[0]+'/enrollments/'+id+'/'+action,{method:'POST',headers:{'x-demo-session':'demo-a-owner','Content-Type':'application/json','Idempotency-Key':key,'If-Match':'"'+version+'"'},body:'{}'});
 for(const action of ['freeze','cancel']) {
   const blocked=await command(modeled.id,action,modeled.version,'guard-'+action);assert.equal(blocked.status,409);assert.equal((await blocked.json()).title,'Modeled contract requires lifecycle request');
 }
 const access=await req('students/'+s.id+'/access-state').then(r=>r.json());
 assert.equal(access.enrollments.find((row:{id:string})=>row.id===modeled.id).requiresLifecycleRequest,true);
 assert.equal(access.enrollments.find((row:{id:string})=>row.id===e.id).requiresLifecycleRequest,false);
 assert.equal((await command(e.id,'cancel',e.version,'guard-legacy-cancel')).status,200);
 }finally{await api.close()}
});
