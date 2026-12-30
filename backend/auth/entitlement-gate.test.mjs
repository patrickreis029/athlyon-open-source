import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateEntitlementGate as decide,createEntitlementGate} from './entitlement-gate.mjs';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth} from './session.mjs';
import {createAuthAdapter} from './adapter.mjs';
const uid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const start='2027-01-01T12:34:56.789Z',expiry='2027-01-08T12:34:56.789Z',before='2027-01-08T12:34:56.788Z',after='2027-01-08T12:34:56.790Z',end='2027-02-08T12:34:56.789Z';
const scope={tenantId:uid(1),unitId:uid(5)};
const cnpj='12345678000195'; // published checksum example, no real lookup
function fixture(now=before,overrideScope=scope){
 return{...overrideScope,companyId:uid(3),cnpj,revision:1,observedAt:now,source:'authoritative_entitlement_repository_v1',operationalStatus:'enabled',
  candidate:{candidateRef:'DEMO-CANDIDATE',status:'approved',approvedAt:start,reviewRef:'DEMO-APPROVED-REVIEW'},
  account:{candidateRef:'DEMO-CANDIDATE',subjectId:uid(30),status:'verified',createdByAdminId:uid(99),adminProvisioningRef:'DEMO-ADMIN-PROVISION',createdAt:start,inviteAcceptanceRef:'DEMO-INVITE-ACCEPTANCE',inviteAcceptedAt:start,verifiedAt:start,verificationRef:'DEMO-ACCOUNT-VERIFIED'},
  signature:{candidateRef:'DEMO-CANDIDATE',subjectId:uid(30),status:'verified',verifiedAt:start,authorityRef:'DEMO-OWNER-AUTHORITY',reportRef:'DEMO-REPORT',representationMode:'individual_owner_authorized',contractHash:'a'.repeat(64),contractVersion:1},
  trial:{activationRef:'DEMO-ACTIVATION',activatedAt:start,endsAt:expiry,termsHash:'a'.repeat(64),termsVersion:1,termsAcceptanceRef:'DEMO-TRIAL-TERMS',cancelledAt:null},paid:null};
}
function paidFixture(now=after,automatic=false,overrideScope=scope){
 const s=fixture(now,overrideScope);
 s.paid={status:'active',contract:{status:'accepted',contractRef:'DEMO-PAID-CONTRACT',obligationRef:'DEMO-OBLIGATION',scopeUnitId:s.unitId,cnpj,documentHash:'b'.repeat(64),version:2,acceptedAt:'2027-01-07T12:00:00.000Z',amountMinor:10000,currency:'BRL',validFrom:expiry,validUntil:end},
 receipt:{status:'confirmed',receiptRef:'DEMO-RECEIPT',officialEvidenceRef:'DEMO-OFFICIAL-REPORT',obligationRef:'DEMO-OBLIGATION',scopeUnitId:s.unitId,cnpj,documentHash:'b'.repeat(64),amountMinor:10000,currency:'BRL',confirmedAt:after,collectionMode:automatic?'automatic':'manual'},
 mandate:automatic?{status:'verified',mandateRef:'DEMO-MANDATE',officialEvidenceRef:'DEMO-MANDATE-REPORT',signedConsentRef:'DEMO-SIGNED-CONSENT',signatureReportRef:'DEMO-CONSENT-SIGNATURE',authorityRef:'DEMO-CONSENT-AUTHORITY',subjectId:uid(30),documentHash:'b'.repeat(64),version:2,consentVerifiedAt:'2027-01-07T13:00:00.000Z',mandateVerifiedAt:'2027-01-07T14:00:00.000Z',validFrom:'2027-01-07T14:00:00.000Z',validUntil:end,maxAmountMinor:10000,currency:'BRL',revokedAt:null}:null};
 return s;
}
const allowed=(s,now=s.observedAt,x=scope)=>decide(s,x,now).allowed;
test('exact seven-day authorization interval, fresh authoritative evidence and scope',()=>{
 assert.equal(allowed(fixture(start)),true);assert.equal(allowed(fixture(before)),true);assert.equal(allowed(fixture(expiry)),false);
 const s=fixture(before);assert.deepEqual(decide(s,scope,before),{allowed:true,reason:'active_trial',validUntil:expiry});
 for(const change of [{cnpj:'12.345.678/0001-95'},{cnpj:'DEMO0000000001'},{tenantId:uid(2)},{unitId:uid(6)},{companyId:'unknown'},{source:'fixture'},{revision:0},{operationalStatus:'suspended'},{operationalStatus:'closed'},{observedAt:'2027-01-08T12:34:26.787Z'},{observedAt:expiry},{synthetic:true}])assert.equal(allowed({...s,...change},before),false);
 assert.equal(decide({grantsRealAccess:false,state:'active_trial'},scope,before).allowed,false);
 assert.equal(decide(null,scope,before).allowed,false);assert.equal(decide(s,scope,'2027-01-01').allowed,false);
 assert.equal(decide(s,{...scope,actorId:uid(9)},before).allowed,false);
});
test('approval and authoritative signature evidence required; invalid trial timestamps and cancellation fail closed',()=>{
 const s=fixture(before);
 for(const [field,change] of [
  ['candidate',{status:'pending'}],['candidate',{status:'rejected'}],['account',{status:'pending'}],['account',{subjectId:uid(31)}],['account',{candidateRef:'DEMO-OTHER'}],['account',{createdByAdminId:null}],['account',{adminProvisioningRef:''}],['account',{inviteAcceptanceRef:''}],['account',{inviteAcceptedAt:after}],['account',{createdAt:after}],
  ['signature',{candidateRef:'DEMO-OTHER'}],['signature',{representationMode:'joint'}],['signature',{status:'unverified'}],
  ['signature',{verifiedAt:after}],['signature',{reportRef:''}],['signature',{contractHash:'wrong'}],
  ['trial',{endsAt:'2027-01-08T12:34:56.790Z'}],['trial',{termsVersion:2}],['trial',{termsHash:'b'.repeat(64)}],['trial',{termsAcceptanceRef:''}],['trial',{activatedAt:after}],['trial',{cancelledAt:expiry}]
 ])assert.equal(allowed({...s,[field]:{...s[field],...change}},before),false);
 const cancelled={...s,trial:{...s.trial,cancelledAt:before}};assert.equal(allowed(cancelled,before),true);
 assert.equal(allowed({...cancelled,observedAt:expiry},expiry),false);
 const paid=paidFixture(after);paid.trial.cancelledAt=before;assert.equal(allowed(paid),false);
});
test('paid only after official full receipt scoped to accepted obligation, within coverage, no early debit or refunded access',()=>{
 const p=paidFixture(after);
 assert.deepEqual(decide(p,scope,after),{allowed:true,reason:'active_paid',validUntil:end});
 assert.equal(allowed({...p,observedAt:before},before),false);assert.equal(allowed({...p,observedAt:expiry},expiry),false);
 assert.equal(allowed({...p,observedAt:end},end),false);
 for(const change of [{status:'pending'},{status:'refunded'},{status:'chargeback'},{status:'disputed'},{amountMinor:9999},{currency:'USD'},{scopeUnitId:uid(6)},{cnpj:'12ABC34501DE35'},{documentHash:'d'.repeat(64)},{obligationRef:'DEMO-WRONG'},{confirmedAt:before},{officialEvidenceRef:''}])assert.equal(allowed({...p,paid:{...p.paid,receipt:{...p.paid.receipt,...change}}}),false);
 for(const change of [{status:'draft'},{acceptedAt:'2026-12-31T00:00:00.000Z'},{validFrom:before},{validUntil:expiry},{scopeUnitId:uid(6)},{amountMinor:0}])assert.equal(allowed({...p,paid:{...p.paid,contract:{...p.paid.contract,...change}}}),false);
 assert.equal(allowed({...p,paid:{...p.paid,status:'suspended'}}),false);
});
test('automatic receipt requires prior signed, scoped mandate valid on confirmed instant; no collection here',()=>{
 const s=paidFixture(after,true);assert.equal(allowed(s),true);
 assert.equal(allowed({...s,paid:{...s.paid,mandate:null}}),false);
 for(const change of [{documentHash:'c'.repeat(64)},{version:3},{subjectId:uid(31)},{maxAmountMinor:9999},{currency:'USD'},{signatureReportRef:''},{consentVerifiedAt:expiry},{mandateVerifiedAt:expiry},{validFrom:end},{validUntil:expiry},{status:'revoked',revokedAt:before},{status:'revoked',revokedAt:after}])
  assert.equal(allowed({...s,paid:{...s.paid,mandate:{...s.paid.mandate,...change}}}),false);
 const later='2027-01-09T00:00:00.000Z';
 const revoked={...s,observedAt:later,paid:{...s.paid,mandate:{...s.paid.mandate,status:'revoked',revokedAt:later}}};
 assert.equal(allowed(revoked),true); // not a new collection; prior settled cycle
 revoked.paid.receipt.status='refunded';assert.equal(allowed(revoked),false);
});
test('mandatory wrapper uses existing signed context and exact network inventory; no call on denied, no demo session fallback',async()=>{
 const db=await createDb();
 try{
  const d=await seedDemo(db),sub=async actor=>(await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[actor])).rows[0].auth_subject;
  const [ownerSub,staffSub,otherSub]=await Promise.all([sub(d.actorId),sub(d.receptionActorId),sub(d.otherActorId)]);
  const auth=await createSyntheticAuth({subjects:[ownerSub,staffSub,otherSub]});
  const [owner,staff,other]=await Promise.all([ownerSub,staffSub,otherSub].map(s=>auth.issueFixtureSession(s)));
  const adapter=createAuthAdapter({db,verifySession:auth.verifySession});
  let now=before,failUnit=null,divergent=false,calls=0,reads=0;
  const gate=createEntitlementGate({adapter,clock:()=>now,
   loadEntitlement:async(tx,c)=>{
    reads++;assert.equal((await tx.query('SELECT ctx_actor() AS id')).rows[0].id,c.actorId);
    if(c.unitId===failUnit)return null;
    const s=fixture(now,{tenantId:c.tenantId,unitId:c.unitId});
    if(divergent&&c.unitId===d.secondUnitId)s.trial.activationRef='DEMO-DIVERGENT';
    return s;
   }
  });
  const callback=async(tx,c)=>{calls++;return (await tx.query('SELECT ctx_actor() AS actor')).rows[0].actor};
  const route={tenantId:d.tenantId,unitId:d.unitId},network={tenantId:d.tenantId};
  assert.equal(await gate.withVerifiedContext(owner.authorization,route,callback),d.actorId);
  assert.equal(await gate.withVerifiedContext(staff.authorization,route,callback),d.receptionActorId);
  assert.equal(await gate.withVerifiedContext(owner.authorization,network,callback,{allowTenantScope:true,networkReadOnly:true}),d.actorId);
  const goodCalls=calls,goodReads=reads;
  for(const [token,r,o] of [[undefined,route,{}],['demo-a-owner',route,{}],[other.authorization,route,{}],[staff.authorization,network,{allowTenantScope:true,networkReadOnly:true}],[staff.authorization,{...route,unitId:d.secondUnitId},{}],[owner.authorization,network,{}]])await assert.rejects(()=>gate.withVerifiedContext(token,r,callback,o));
  assert.equal(calls,goodCalls);assert.equal(reads,goodReads);
  failUnit=d.secondUnitId;await assert.rejects(()=>gate.withVerifiedContext(owner.authorization,network,callback,{allowTenantScope:true,networkReadOnly:true}),e=>e.status===403);
  failUnit=null;divergent=true;await assert.rejects(()=>gate.withVerifiedContext(owner.authorization,network,callback,{allowTenantScope:true,networkReadOnly:true}),e=>e.status===403);
  divergent=false;now=expiry;await assert.rejects(()=>gate.withVerifiedContext(owner.authorization,route,callback),e=>e.status===403);
  assert.equal(calls,goodCalls);
  auth.revokeFixtureSession(owner.sessionId);await assert.rejects(()=>gate.withVerifiedContext(owner.authorization,route,callback),e=>e.status===401);
 }finally{await db.close()}
});
test('production and missing trusted repository fail closed',()=>{
 assert.throws(()=>createEntitlementGate({}),/Trusted auth/);
 const old=process.env.NODE_ENV;try{process.env.NODE_ENV='production';assert.equal(allowed(fixture(before)),false);assert.throws(()=>createEntitlementGate({}),/unavailable in production/)}finally{if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old}
});
