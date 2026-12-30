import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startLocalApi} from '../server.ts';

test('P0 integrated profile, contract document versions and atomic enrollment replay',async()=>{
 const app=await startLocalApi({port:0});
 try{
  const address=app.server.address();assert.ok(address&&typeof address!=='string');
  const base='http://127.0.0.1:'+address.port,owner={'x-demo-session':'demo-a-owner'};
  const scope=await (await fetch(base+'/dev/session',{headers:owner})).json();
  const unit=base+'/api/v1/tenants/'+scope.tenantId+'/units/'+scope.unitIds[0];
  const second=base+'/api/v1/tenants/'+scope.tenantId+'/units/'+scope.unitIds[1];
  async function req(path:string,{method='GET',data,key=randomUUID(),expect=200,root=unit,headers=owner}:{method?:string,data?:object,key?:string,expect?:number,root?:string,headers?:Record<string,string>}={}){
   const r=await fetch(root+path,{method,headers:{...headers,...(data?{'content-type':'application/json','Idempotency-Key':key}:{})},...(data?{body:JSON.stringify(data)}:{})});
   const b=await r.json();assert.equal(r.status,expect,path+' '+JSON.stringify(b));return b;
  }
  const salt=randomUUID().slice(0,8).toUpperCase();
  const input={name:'Aluno Exemplo '+salt,memberRef:'DEMO-REF-'+salt,email:'demo-'+salt.toLowerCase()+'@example.invalid',phone:'DEMO-PHONE-'+salt,birthDate:'1990-01-01',documentRef:'DEMO-DOC-'+salt,address:'DEMO-RUA '+salt,emergencyName:'DEMO-CONTATO '+salt,emergencyPhone:'DEMO-EMERGENCIA-'+salt};
  const keyProfile=randomUUID();
  const p=await req('/student-profiles',{method:'POST',data:input,key:keyProfile,expect:201});
  assert.equal((await req('/student-profiles',{method:'POST',data:input,key:keyProfile,expect:201})).studentId,p.studentId);
  const changed=await req('/student-profiles/'+p.studentId,{method:'PATCH',data:{expectedVersion:p.version,preferredName:'DEMO-PREFERIDO '+salt}});
  assert.equal(changed.email,input.email);assert.equal(changed.phone,input.phone);assert.equal(changed.version,p.version+1);
  assert.equal((await req('/student-profiles/'+p.studentId)).preferredName,changed.preferredName);
  await req('/student-profiles/'+p.studentId,{root:second,expect:404});
  await req('/student-profiles/'+p.studentId,{headers:{'x-demo-session':'demo-a-finance'},expect:403});
  const guardian=await req('/student-profiles',{method:'POST',data:{name:'Aluno Exemplo Responsavel '+salt,memberRef:'DEMO-RESP-'+salt},expect:201});
  const rel=await req('/student-relations',{method:'POST',data:{studentId:p.studentId,relatedStudentId:guardian.studentId,role:'legal_guardian',startsOn:'2020-01-01'},expect:201});
  assert.equal((await req('/student-relations?studentId='+p.studentId)).items[0].id,rel.id);
  await req('/student-relations/'+rel.id+'/revoke',{method:'POST',data:{}});
  assert.equal((await req('/student-relations/'+rel.id)).status,'revoked');
  const plan=await req('/plans',{method:'POST',data:{name:'Plano DEMO '+salt,currency:'BRL',period:'monthly',priceMinor:13250,maxEnrollments:1},expect:201});
  const policy={title:'DEMO Termo v1 '+salt,rights:'DEMO direitos',duties:'DEMO deveres',conduct:'DEMO convivência',durationDays:null,modalities:['DEMO treinamento'],unitScope:'home_unit',renewal:'manual',initialFeeMinor:0,discountMinor:0,loyaltyDays:0,noticeDays:0,freezeAllowed:false,freezeMaxDays:null,cancellationRule:'none',cancellationFixedMinor:0,cancellationBasisPoints:0};
  const term=await req('/contractterms-plans/'+plan.id+'/publish',{method:'POST',data:policy,expect:201});
  const system=await req('/systemterms-current');
  const journey={studentId:p.studentId,planId:plan.id,planVersion:plan.version,termsVersion:term.term.version,acceptanceRef:'DEMO-ACEITE-'+salt,terms:true,systemTermsVersion:system.term.version,systemTerms:true,systemAcceptanceRef:'DEMO-SYSTEM-'+salt,academyRubricRef:'DEMO-RUBRICA-A-'+salt,systemRubricRef:'DEMO-RUBRICA-S-'+salt,signatureRef:'DEMO-SIGN-'+salt};
  await req('/enrollmentflow-journey',{method:'POST',data:{...journey,systemTerms:false},expect:400});
  await req('/enrollmentflow-journey',{method:'POST',data:{...journey,terms:false},expect:400});
  await req('/enrollmentflow-journey',{method:'POST',data:{...journey,systemTermsVersion:system.term.version+1},expect:409});
  await req('/enrollmentflow-journey',{method:'POST',data:{...journey,academyRubricRef:''},expect:400});
  await req('/enrollmentflow-journey',{method:'POST',data:{...journey,signatureRef:journey.academyRubricRef},expect:400});
  assert.equal((await req('/enrollments?limit=100')).items.filter((x:any)=>x.studentId===p.studentId&&x.planId===plan.id).length,0);
  const key=randomUUID();
  const a1=await req('/enrollmentflow-journey',{method:'POST',data:journey,key,expect:201});
  assert.equal(a1.studentId,p.studentId);assert.equal(a1.invoice.amountMinor,13250);assert.equal(a1.effectiveAllowed,false);
  const systemSnap=await req('/systemterms-enrollments/'+a1.enrollmentId);
  assert.equal(systemSnap.term.version,system.term.version);assert.equal(systemSnap.acceptance.documentHash,systemSnap.documentHash);assert.notEqual(systemSnap.documentHash,(await req('/contractterms-enrollments/'+a1.enrollmentId)).documentHash);
  assert.equal(systemSnap.acceptance.academyDocumentHash,(await req('/contractterms-enrollments/'+a1.enrollmentId)).documentHash);
  assert.equal(systemSnap.acceptance.academyRubricRef,journey.academyRubricRef);assert.equal(systemSnap.acceptance.systemRubricRef,journey.systemRubricRef);assert.equal(systemSnap.acceptance.signatureRef,journey.signatureRef);assert.equal(systemSnap.acceptance.legalSignature,false);
  assert.equal((await req('/plans/'+plan.id)).seatsAvailable,0);
  const replay=await req('/enrollmentflow-journey',{method:'POST',data:journey,key,expect:201});
  assert.equal(replay.enrollmentId,a1.enrollmentId);assert.equal(replay.invoiceId,a1.invoiceId);
  await req('/enrollmentflow-journey',{method:'POST',data:journey,expect:409});
  const snap=await req('/contractterms-enrollments/'+a1.enrollmentId);
  assert.equal(snap.term.version,term.term.version);assert.equal(snap.document.priceMinor,13250);
  assert.equal(snap.document.policy.title,policy.title);assert.match(snap.documentHash,/^[a-f0-9]{64}$/);
  assert.equal(snap.acceptance.documentHash,snap.documentHash);assert.equal(snap.acceptance.legalSignature,false);
  await req('/contractterms-plans/'+plan.id+'/publish',{method:'POST',data:{...policy,title:'DEMO Termo v2 '+salt},expect:201});
  assert.deepEqual(await req('/contractterms-enrollments/'+a1.enrollmentId),snap);
  const replayAfterVersion=await req('/enrollmentflow-journey',{method:'POST',data:journey,key,expect:201});
  assert.equal(replayAfterVersion.enrollmentId,a1.enrollmentId);
  const recovered=await req('/enrollmentflow-journey/'+a1.enrollmentId+'?invoiceId='+a1.invoiceId);
  assert.equal(recovered.invoiceId,a1.invoiceId);assert.equal(recovered.effectiveAllowed,false);
  assert.equal((await req('/enrollments?limit=100')).items.filter((x:any)=>x.studentId===p.studentId&&x.planId===plan.id).length,1);
  assert.equal((await req('/invoices?limit=100')).items.filter((x:any)=>x.enrollmentId===a1.enrollmentId).length,1);
  assert.equal((await req('/contracts?limit=100')).items.filter((x:any)=>x.enrollmentId===a1.enrollmentId).length,1);
 }finally{await app.close()}
});
