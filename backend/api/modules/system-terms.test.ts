import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDb,seedDemo} from '../../db/index.mjs';
import type {Tx} from '../domain.ts';
import {create,signed} from '../domain.ts';
import {publishContractTerms,acceptContractTerms,enrollmentContractTerms} from './contract-terms.ts';
import {currentSystemTerms,enrollmentSystemTerms,acceptSystemTerms} from './system-terms.ts';
const policy={title:'Academia fictícia',rights:'Direitos exemplo',duties:'Deveres exemplo',conduct:'Regras exemplo',durationDays:null,modalities:['Exemplo'],unitScope:'home_unit',renewal:'none',initialFeeMinor:0,discountMinor:0,loyaltyDays:0,noticeDays:0,freezeAllowed:false,freezeMaxDays:null,cancellationRule:'none',cancellationFixedMinor:0,cancellationBasisPoints:0};
test('system document snapshot requires two distinct rubrics and explicit matching final signature; legacy preserved',async()=>{
 const db=await createDb({allowDevDomain:true}),ids=await seedDemo(db);try{
 const c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
 const run=<T>(f:(tx:Tx)=>Promise<T>):Promise<T>=>db.withContext(c,f);
 const system=await run(tx=>currentSystemTerms(tx,c));assert.equal(system.version,1);assert.match(system.documentHash,/^[a-f0-9]{64}$/);assert(system.text.includes('sem validade jurídica'));
 const plan=await run(tx=>create(tx,c,'plans',{name:'Plano Exemplo Sistema',priceMinor:10000,currency:'BRL',period:'monthly'}));
 const student=await run(tx=>create(tx,c,'students',{name:'Aluno Exemplo Sistema',memberRef:'DEMO-SYSTEM-STUDENT'}));
 const legacy=await run(tx=>create(tx,c,'enrollments',{studentId:student.id,planId:plan.id,planVersion:plan.version}));
 assert.equal((await run(tx=>enrollmentSystemTerms(tx,c,legacy.id))).term,null);
 await run(tx=>publishContractTerms(tx,c,plan.id,policy));
 const e=await run(tx=>create(tx,c,'enrollments',{studentId:student.id,planId:plan.id,planVersion:plan.version}));
 const academy=await run(tx=>enrollmentContractTerms(tx,c,e.id)),detail=await run(tx=>enrollmentSystemTerms(tx,c,e.id));
 assert.equal(detail.term!.version,system.version);assert.equal(detail.document.academyDocumentHash,academy.documentHash);assert.notEqual(detail.documentHash,academy.documentHash);assert.equal(detail.acceptance,null);
 const contract=(await run(tx=>tx.query('SELECT id FROM contract WHERE tenant_id=$1 AND unit_id=$2 AND enrollment_id=$3',[c.tenantId,c.unitId,e.id]))).rows[0];
 const payload={acceptanceRef:'DEMO-SYSTEM-ACCEPT',systemTermsVersion:system.version,academyRubricRef:'DEMO-RUBRIC-ACADEMY',systemRubricRef:'DEMO-RUBRIC-SYSTEM',signatureRef:'DEMO-FINAL-SIGNATURE'};
 await assert.rejects(run(tx=>acceptSystemTerms(tx,c,e.id,payload))); // academy first
 await run(tx=>acceptContractTerms(tx,c,e.id,{acceptanceRef:'DEMO-ACADEMY-ACCEPT'}));
 await assert.rejects(run(tx=>acceptSystemTerms(tx,c,e.id,{...payload,systemTermsVersion:99})));
 await assert.rejects(run(tx=>acceptSystemTerms(tx,c,e.id,{...payload,academyRubricRef:undefined})));
 await assert.rejects(run(tx=>acceptSystemTerms(tx,c,e.id,{...payload,signatureRef:payload.systemRubricRef})));
 await assert.rejects(run(tx=>acceptSystemTerms(tx,c,e.id,{...payload,signatureRef:'DEMO-ACADEMY-ACCEPT'})));
 await assert.rejects(db.withDomainContext(c,tx=>signed(tx,c,contract.id,{acceptanceRef:'DEMO-ACADEMY-ACCEPT'})));
 const accepted=await run(tx=>acceptSystemTerms(tx,c,e.id,payload));assert.equal(accepted.acceptance!.documentHash,detail.documentHash);assert.equal(accepted.acceptance!.academyDocumentHash,academy.documentHash);assert.equal(accepted.acceptance!.studentId,student.id);assert.equal(accepted.acceptance!.legalSignature,false);assert.equal(accepted.acceptance!.logicalPages,2);
 assert.deepEqual(accepted.acceptance!.rubrics.map(r=>[r.document,r.pageIndex,r.pageCount]),[['academy',1,1],['system',1,1]]);
 assert.equal((await run(tx=>acceptSystemTerms(tx,c,e.id,payload))).acceptance!.id,accepted.acceptance!.id);
 await assert.rejects(run(tx=>acceptSystemTerms(tx,c,e.id,{...payload,signatureRef:'DEMO-DIFFERENT-SIG'})));
 assert.equal((await db.withDomainContext(c,tx=>signed(tx,c,contract.id,{acceptanceRef:'DEMO-ACADEMY-ACCEPT'}))).status,'signed');
 const oldContract=(await run(tx=>tx.query('SELECT id FROM contract WHERE tenant_id=$1 AND unit_id=$2 AND enrollment_id=$3',[c.tenantId,c.unitId,legacy.id]))).rows[0];
 assert.equal((await db.withDomainContext(c,tx=>signed(tx,c,oldContract.id,{acceptanceRef:'legacy-fixture'}))).status,'signed');
 const rec=await run(tx=>tx.query("SELECT entity FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity IN('enrollment_system_term','system_term_acceptance')",[c.tenantId,c.unitId]));assert.equal(rec.rows.length,2);
 await assert.rejects(run(tx=>tx.query("UPDATE system_term_acceptance SET signature_ref='DEMO-ALTER' WHERE enrollment_id=$1",[e.id])));
 const other={...c,unitId:ids.secondUnitId};await assert.rejects(db.withContext(other,tx=>enrollmentSystemTerms(tx,other,e.id)));
 const reception={...c,actorId:ids.receptionActorId};await assert.rejects(db.withContext(reception,tx=>currentSystemTerms(tx,reception)));
 }finally{await db.close()}
});
