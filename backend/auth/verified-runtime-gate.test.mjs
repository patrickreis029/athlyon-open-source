import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth} from './session.mjs';
import {createVerifiedRuntimeGate} from './verified-runtime-gate.mjs';
import {publishContractTerms} from '../api/modules/contract-terms.ts';
const start='2027-01-01T12:34:56.789Z',expiry='2027-01-08T12:34:56.789Z',before='2027-01-08T12:34:56.788Z';
const uid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const origin='http://127.0.0.1:3199';
function snapshot(context,now,operationalStatus='enabled'){
 return{tenantId:context.tenantId,unitId:context.unitId,companyId:uid(3),cnpj:'12345678000195',revision:1,observedAt:now,source:'authoritative_entitlement_repository_v1',operationalStatus,
  candidate:{candidateRef:'DEMO-CANDIDATE',status:'approved',approvedAt:start,reviewRef:'DEMO-APPROVED-REVIEW'},
  account:{candidateRef:'DEMO-CANDIDATE',subjectId:uid(30),status:'verified',createdByAdminId:uid(99),adminProvisioningRef:'DEMO-ADMIN-PROVISION',createdAt:start,inviteAcceptanceRef:'DEMO-INVITE-ACCEPTANCE',inviteAcceptedAt:start,verifiedAt:start,verificationRef:'DEMO-ACCOUNT-VERIFIED'},
  signature:{candidateRef:'DEMO-CANDIDATE',subjectId:uid(30),status:'verified',verifiedAt:start,authorityRef:'DEMO-OWNER-AUTHORITY',reportRef:'DEMO-REPORT',representationMode:'individual_owner_authorized',contractHash:'a'.repeat(64),contractVersion:1},
  trial:{activationRef:'DEMO-ACTIVATION',activatedAt:start,endsAt:expiry,termsHash:'a'.repeat(64),termsVersion:1,termsAcceptanceRef:'DEMO-TRIAL-TERMS',cancelledAt:null},paid:null};
}
const policy={title:'DEMO Termo',rights:'DEMO direitos',duties:'DEMO deveres',conduct:'DEMO conduta',durationDays:null,modalities:['DEMO treino'],unitScope:'home_unit',renewal:'manual',initialFeeMinor:0,discountMinor:0,loyaltyDays:0,noticeDays:0,freezeAllowed:false,freezeMaxDays:null,cancellationRule:'none',cancellationFixedMinor:0,cancellationBasisPoints:0};
test('local signed operational composition gates canonical, generic, enrollment, agenda and network paths before read/write/replay',async()=>{
 const db=await createDb();let api;
 try{
  const d=await seedDemo(db),c={tenantId:d.tenantId,unitId:d.unitId,actorId:d.actorId},route={tenantId:d.tenantId,unitId:d.unitId};
  await db.withContext(c,tx=>publishContractTerms(tx,c,d.planId,policy));
  const subject=async actor=>(await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[actor])).rows[0].auth_subject;
  const subs=await Promise.all([d.actorId,d.receptionActorId,d.otherActorId].map(subject));
  const auth=await createSyntheticAuth({subjects:subs});
  const [owner,staff,other,weak]=await Promise.all([...subs.map(s=>auth.issueFixtureSession(s,{assurance:'aal2'})),auth.issueFixtureSession(subs[0])]);
  let now=before,state='enabled',missingUnit=null,reads=0,bffSession=owner.authorization;
  const trusted={db,verifySession:auth.verifySession,clock:()=>now,bffOrigin:origin,resolveServerAuthorization:async()=>bffSession,
   loadEntitlement:async(tx,ctx)=>{
    reads++;assert.equal((await tx.query('SELECT ctx_actor() AS id')).rows[0].id,ctx.actorId);
    if(state==='unavailable')throw new Error('Local mock repository unavailable');
    if(state==='missing'||ctx.unitId===missingUnit)return null;
    return snapshot(ctx,now,state);
   }
  };
  assert.throws(()=>createVerifiedRuntimeGate({...trusted,loadEntitlement:undefined}),/authoritative entitlement loader/);
  assert.throws(()=>createVerifiedRuntimeGate({...trusted,resolveServerAuthorization:undefined}),/BFF session resolver/);
  assert.throws(()=>createVerifiedRuntimeGate({...trusted,bffOrigin:'https://example.invalid'}),/local BFF origin/);
  const runtime=createVerifiedRuntimeGate(trusted);api=await runtime.start();
  const base='http://127.0.0.1:'+api.server.address().port+'/api/v1/tenants/';
  const path=base+d.tenantId+'/units/'+d.unitId+'/',otherUnit=base+d.tenantId+'/units/'+d.secondUnitId+'/',foreign=base+d.otherTenantId+'/units/'+d.otherUnitId+'/';
  const query='verified-enrollments?studentId='+d.studentId+'&planId='+d.planId;
  const report='network-summary?start=2027-01-01&end=2027-01-31';
  const resources=['students','plans','operations-overview','verified-agenda-sessions',query,report];
  const req=(resource,session=owner,{prefix=path,method='GET',payload,key,headers={}}={})=>fetch(prefix+resource,{method,headers:{...(session?{authorization:session.authorization}:{}),...(payload?{'content-type':'application/json'}:{}),...(key?{'idempotency-key':key}:{}),...headers},...(payload?{body:JSON.stringify(payload)}:{})});
  for(const resource of resources){
   const r=await req(resource);assert.equal(r.status,200,resource+': '+await r.clone().text());assert.equal(r.headers.get('cache-control'),'no-store');
   assert.equal((await req(resource,null)).status,401);
   assert.equal((await req(resource,owner,{headers:{'x-demo-session':'demo-a-owner'}})).status,401);
   assert.equal((await req(resource,other)).status,403);
  }
  assert.equal((await req('students',staff,{prefix:otherUnit})).status,403);
  assert.equal((await req('students',owner,{prefix:foreign})).status,403);
  const studentPayload={name:'Aluno Exemplo Runtime Gate',memberRef:'DEMO-GATE-STUDENT'},key=randomUUID();
  assert.equal((await req('students',weak,{method:'POST',payload:studentPayload,key})).status,403);
  const created=await req('students',staff,{method:'POST',payload:studentPayload,key});assert.equal(created.status,201);
  const student=await created.json();assert.equal((await (await req('students',staff,{method:'POST',payload:studentPayload,key})).json()).id,student.id);
  const modalityKey=randomUUID(),modalityPayload={name:'DEMO Runtime Gate'};
  assert.equal((await req('verified-agenda-modalities',owner,{method:'POST',payload:modalityPayload,key:modalityKey})).status,201);
  const quote=await(await req(query)).json(),enrollmentKey=randomUUID();
  const enrollment={studentId:d.studentId,planId:d.planId,planVersion:quote.plan.version,termsVersion:quote.academy.version,academyDocumentHash:quote.academy.documentHash,systemTermsVersion:quote.system.version,systemDocumentHash:quote.system.documentHash,terms:true,systemTerms:true,acceptanceRef:'DEMO-ACADEMY',systemAcceptanceRef:'DEMO-SYSTEM',academyRubricRef:'DEMO-RUBRIC-A',systemRubricRef:'DEMO-RUBRIC-S',signatureRef:'DEMO-SIGN'};
  assert.equal((await req('verified-enrollments',owner,{method:'POST',payload:enrollment,key:enrollmentKey})).status,201);
  const facts=async()=>Promise.all(['student','agenda_modality','enrollment','invoice','payment'].map(async table=>Number((await db.query('SELECT count(*) AS n FROM athlyon.'+table)).rows[0].n)));
  const oldFacts=await facts();
  now=expiry; // SAME still-signed session: entitlement expiration, not token expiry.
  for(const resource of resources)assert.equal((await req(resource)).status,403,resource);
  assert.equal((await req('students',staff,{method:'POST',payload:studentPayload,key})).status,403); // even idempotent receipt
  assert.equal((await req('verified-agenda-modalities',owner,{method:'POST',payload:modalityPayload,key:modalityKey})).status,403);
  assert.equal((await req('verified-enrollments',owner,{method:'POST',payload:enrollment,key:enrollmentKey})).status,403);
  assert.deepEqual(await facts(),oldFacts);
  now=before;state='suspended';for(const resource of resources)assert.equal((await req(resource)).status,403);
  state='missing';assert.equal((await req('students')).status,403);
  state='unavailable';assert.equal((await req('students')).status,503);
  state='enabled';missingUnit=d.secondUnitId;assert.equal((await req(report)).status,403);assert.equal((await req('students')).status,200);missingUnit=null;
  // BFF obtains bearer ONLY from server-side resolver; scope still checked by
  // same adapter, exact target, no browser role override or cross-origin write.
  let callbacks=0;const work=async(tx,ctx)=>{callbacks++;return (await tx.query('SELECT ctx_actor() AS id')).rows[0].id};
  const request=(method='GET',headers={},url=origin+'/private/workspace')=>new Request(url,{method,headers});
  assert.equal(await runtime.withBffRequest(request(),route,work),d.actorId);
  assert.equal(await runtime.withBffRequest(request('PATCH',{origin}),route,work),d.actorId);
  assert.equal(await runtime.withBffRequest(request(),{tenantId:d.tenantId},work),d.actorId);
  const prior=callbacks;
  for(const r of [request('PATCH'),request('PATCH',{origin:'http://example.invalid'}),request('GET',{'x-demo-session':'demo-a-owner'}),request('GET',{authorization:owner.authorization}),request('GET',{'x-role':'owner'}),request('GET',{},'http://127.0.0.1:3200/private/workspace')])await assert.rejects(()=>runtime.withBffRequest(r,route,work),e=>e.status===403);
  await assert.rejects(()=>runtime.withBffRequest(request(),{...route,actorId:d.actorId},work),e=>e.status===403);
  await assert.rejects(()=>runtime.withBffRequest(request('PATCH',{origin}),{tenantId:d.tenantId},work),e=>e.status===403);
  bffSession=weak.authorization;await assert.rejects(()=>runtime.withBffRequest(request('PATCH',{origin}),route,work),e=>e.status===403);
  bffSession=other.authorization;await assert.rejects(()=>runtime.withBffRequest(request(),route,work),e=>e.status===403);
  bffSession=undefined;await assert.rejects(()=>runtime.withBffRequest(request(),route,work),e=>e.status===401);
  bffSession=owner.authorization;now=expiry;await assert.rejects(()=>runtime.withBffRequest(request(),route,work),e=>e.status===403);
  assert.equal(callbacks,prior);
  now=before;auth.revokeFixtureSession(owner.sessionId);assert.equal((await req('students')).status,401);
  await assert.rejects(()=>runtime.withBffRequest(request(),route,work),e=>e.status===401);
  assert.ok(reads>0);
 }finally{if(api)await api.close();await db.close()}
});
test('composition refuses production and never accepts a caller-provided adapter shortcut',()=>{
 assert.throws(()=>createVerifiedRuntimeGate({adapter:{withVerifiedContext:()=>true}}),/Trusted identity/);
 const old=process.env.NODE_ENV;try{process.env.NODE_ENV='production';assert.throws(()=>createVerifiedRuntimeGate({}),/unavailable in production/)}finally{if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old}
});
