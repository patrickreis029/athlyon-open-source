import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {createDb,seedDemo} from '../db/index.mjs';
import {seedPlatformFixture} from '../admin/platform.mjs';
import {createSyntheticAuth} from '../auth/session.mjs';
import {createCompanyApplicationService,seedApplicationApplicantFixture,APPLICATION_NOTICE_VERSION} from '../admin/company-application.mjs';
import {createCompanyProvisioningService} from '../admin/company-provisioning.mjs';
import {applicationReviewChecklist} from '../admin/company-review-policy.mjs';
import {createAdminInviteFixture,createFakeAdminInviteProvider,supabaseAdminInviteReadiness,ADMIN_INVITE_FIXTURE_TTL_MS} from './admin-invite.mjs';

const status=n=>e=>e?.status===n;
const payload=()=>({requestKey:randomUUID(),cnpj:'DEMO0000000162',legalName:'Empresa Exemplo Teste',tradeName:'Academia Exemplo Teste',addressLine:'Endereco Exemplo Demo',city:'Cidade Exemplo Demo',region:'RJ',postalCode:'00000000',contactEmail:'demo-teste@example.invalid',representativeName:'Representante Exemplo Demo',representativeRole:'owner',declaredUnits:1,noticeVersion:APPLICATION_NOTICE_VERSION,consentAcknowledged:true});
const approval=app=>{const c=applicationReviewChecklist(app);return {decision:'approved_fixture',reasonCode:'company_checks_fixture_complete',companyChecksFixtureComplete:true,requestKey:randomUUID(),evidence:{policyVersion:c.policyVersion,applicationFingerprint:c.applicationFingerprint,checks:c.required.map((r,i)=>({checkId:r.checkId,source:r.source,result:'confirmed_fixture',evidenceRef:'DEMO-INVITE-'+i,evidenceSha256:createHash('sha256').update(app.id+':'+i).digest('hex')}))}}};
test('approved application + persisted review/provisioning -> admin AAL2 invitation -> one-time provider proof, signed identity; no ERP/trial',async t=>{
 const db=await createDb();t.after(()=>db.close());await seedDemo(db);
 const [applicant,reviewer,outsider]=Array.from({length:3},()=>randomUUID());
 await seedApplicationApplicantFixture(db,applicant);await seedPlatformFixture(db,reviewer);await seedPlatformFixture(db,outsider);
 const synthetic=await createSyntheticAuth({subjects:[applicant,reviewer,outsider]});
 const auth=async(subject,assurance='aal2')=>(await synthetic.issueFixtureSession(subject,{assurance})).authorization;
 const [a,r,o,aLow,rLow]=await Promise.all([auth(applicant),auth(reviewer),auth(outsider),auth(applicant,'aal1'),auth(reviewer,'aal1')]);
 const svc=createCompanyApplicationService({db,verifySession:synthetic.verifySession}),provision=createCompanyProvisioningService({db,verifySession:synthetic.verifySession});
 // Privileged fixture SELECT, not runtime-approved DB role/production
 // resolver. This test reads existing durable 0043/0044/0046 sources.
 const loadTarget=async id=>{
  const q=(await db.query(`SELECT a.id application_id,a.consent_acknowledged,review.decision,e.complete,
   rp.auth_subject reviewer_subject,p.request_key provisioning_ref,p.verified_subject account_subject,p.tenant_id,p.principal_id,p.membership_id,
   pr.enabled principal_enabled,m.enabled membership_enabled
   FROM athlyon_platform.company_application_fixture a
   JOIN athlyon_platform.company_application_review_fixture review ON review.application_id=a.id
   JOIN athlyon_platform.company_application_assessment_fixture e ON e.application_id=a.id AND e.reviewer_id=review.reviewer_id AND e.outcome=review.decision
   JOIN athlyon_platform.company_provisioning_fixture p ON p.application_id=a.id AND p.reviewer_id=review.reviewer_id
   JOIN athlyon_platform.admin_principal rp ON rp.id=review.reviewer_id
   JOIN athlyon.principal pr ON pr.id=p.principal_id AND pr.auth_subject=p.verified_subject
   JOIN athlyon.membership m ON m.tenant_id=p.tenant_id AND m.id=p.membership_id AND m.principal_id=p.principal_id
   WHERE a.id=$1 AND rp.enabled AND e.complete AND EXISTS(SELECT 1 FROM jsonb_array_elements(e.checks) x WHERE x->>'checkId'='contact_channel' AND x->>'result'='confirmed_fixture')`,[id])).rows[0];
  return q?{synthetic:true,applicationId:q.application_id,reviewerSubject:q.reviewer_subject,provisioningRef:q.provisioning_ref,accountSubject:q.account_subject,tenantId:q.tenant_id,principalId:q.principal_id,membershipId:q.membership_id,recipientRef:'DEMO-'+id.toUpperCase(),status:q.decision,reviewEvidencePersisted:q.complete,contactAuthorized:q.consent_acknowledged,provisioningRecorded:true,ownerEnabled:q.principal_enabled||q.membership_enabled,realAccessEnabled:false}:null;
 };
 const isPlatformAdmin=async subject=>(await db.query('SELECT id FROM athlyon_platform.admin_principal WHERE auth_subject=$1 AND enabled',[subject])).rows.length===1;
 let delivered;let now=Date.now();const clock=()=>now;
 const provider=createFakeAdminInviteProvider({clock,onFixtureDelivery:x=>{delivered=x}});
 const invite=createAdminInviteFixture({verifySession:synthetic.verifySession,loadTarget,isPlatformAdmin,provider,clock});
 const pending=await svc.submit(a,payload()),req={applicationId:pending.id,requestKey:randomUUID()};
 await assert.rejects(()=>invite.issue(r,req),status(409));
 await svc.decide(r,pending.id,1,approval(pending));
 await assert.rejects(()=>invite.issue(r,req),status(409)); // review not sufficient without provision
 const provisioned=await provision.provision(r,{applicationId:pending.id,requestKey:randomUUID(),expectedVersion:2});
 const counts=async()=> (await db.query('SELECT (SELECT count(*) FROM athlyon.tenant) tenants,(SELECT count(*) FROM athlyon.principal) principals,(SELECT count(*) FROM athlyon.membership) memberships,(SELECT count(*) FROM athlyon.saas_license_obligation) licenses,(SELECT count(*) FROM athlyon.invoice) invoices')).rows[0];
 const before=await counts();
 await assert.rejects(()=>invite.issue(a,req),status(403));
 await assert.rejects(()=>invite.issue(rLow,req),status(403));
 await assert.rejects(()=>invite.issue(o,req),status(403));
 await assert.rejects(()=>invite.issue(r,{...req,email:'fake@example.invalid'}),status(400));
 await assert.rejects(()=>invite.issue(r,{...req,password:'forbidden'}),status(400));
 assert.equal(provider.statsForTesting().issuanceCalls,0);
 const first=await invite.issue(r,req);
 assert.equal(first.status,'issued_fixture');assert.equal(first.accountSubject,applicant);assert.equal(first.externalDelivery,false);
 assert.equal(Date.parse(first.expiresAt)-Date.parse(first.issuedAt),ADMIN_INVITE_FIXTURE_TTL_MS);
 assert(!JSON.stringify(first).includes(delivered.token));assert(!JSON.stringify(first).includes('tokenDigest'));
 assert.deepEqual(await invite.issue(r,req),first);assert.equal(provider.statsForTesting().issuanceCalls,1);
 await assert.rejects(()=>invite.issue(r,{...req,requestKey:randomUUID()}),status(409));
 await assert.rejects(()=>invite.get(o,first.inviteId),status(403));
 await assert.rejects(()=>invite.confirm(a,{inviteId:first.inviteId,verificationRef:randomUUID()}),status(403));
 assert.throws(()=>provider.redeemFixtureForTesting({...delivered,accountSubject:outsider}),status(403));
 assert.throws(()=>provider.redeemFixtureForTesting({...delivered,token:randomBytes(32).toString('base64url')}),status(403));
 assert.throws(()=>provider.completeSetupFixtureForTesting({providerInviteId:first.providerInviteId,accountSubject:applicant,passwordConfigured:true,mfaVerified:true}),status(403));
 assert.equal(provider.redeemFixtureForTesting(delivered).emailConfirmedFixture,true);
 assert.throws(()=>provider.redeemFixtureForTesting(delivered),status(403));
 assert.throws(()=>provider.completeSetupFixtureForTesting({providerInviteId:first.providerInviteId,accountSubject:applicant,passwordConfigured:true,mfaVerified:false}),status(400));
 const proof=provider.completeSetupFixtureForTesting({providerInviteId:first.providerInviteId,accountSubject:applicant,passwordConfigured:true,mfaVerified:true});
 const confirmation={inviteId:first.inviteId,...proof};
 await assert.rejects(()=>invite.confirm(aLow,confirmation),status(403));
 await assert.rejects(()=>invite.confirm(o,confirmation),status(403));
 const verified=await invite.confirm(a,confirmation);
 assert.equal(verified.status,'confirmed_fixture');assert.equal(verified.emailConfirmed,true);assert.equal(verified.passwordConfigured,true);assert.equal(verified.mfaVerified,true);
 for(const k of ['externalDelivery','realAccessEnabled','trialStarted','billingCreated','legalSignature'])assert.equal(verified[k],false);
 assert.deepEqual(await invite.confirm(a,confirmation),verified);
 assert.deepEqual(await counts(),before);
 assert.equal((await db.query('SELECT enabled FROM athlyon.principal WHERE id=$1',[provisioned.principalId])).rows[0].enabled,false);
 assert.equal((await db.query('SELECT enabled FROM athlyon.membership WHERE tenant_id=$1 AND id=$2',[provisioned.tenantId,provisioned.membershipId])).rows[0].enabled,false);
 await assert.rejects(()=>invite.revoke(o,{inviteId:first.inviteId}),status(403));
 const revoked=await invite.revoke(r,{inviteId:first.inviteId});assert.equal(revoked.status,'revoked_fixture');assert.equal(revoked.providerRevocationConfirmedFixture,true);
 assert.deepEqual(await invite.revoke(r,{inviteId:first.inviteId}),revoked);
 await assert.rejects(()=>invite.confirm(a,confirmation),status(409));
 await db.query('UPDATE athlyon_platform.admin_principal SET enabled=false WHERE auth_subject=$1',[reviewer]);
 await assert.rejects(()=>invite.get(r,first.inviteId),status(403));
});

test('expiry, source/consent change, unknown outcome, no retry or second invite, strict mock-only provider',async()=>{
 let now=Date.now();const clock=()=>now;const [reviewer,subject,other]=Array.from({length:3},()=>randomUUID());
 const fixture=await createSyntheticAuth({subjects:[reviewer,subject,other]});
 const issue=async s=>(await fixture.issueFixtureSession(s,{assurance:'aal2'})).authorization;
 const [r,a]=await Promise.all([issue(reviewer),issue(subject)]);
 const target=()=>({synthetic:true,applicationId:randomUUID(),reviewerSubject:reviewer,provisioningRef:randomUUID(),accountSubject:subject,tenantId:randomUUID(),principalId:randomUUID(),membershipId:randomUUID(),recipientRef:'DEMO-'+randomUUID().toUpperCase(),status:'approved_fixture',reviewEvidencePersisted:true,contactAuthorized:true,provisioningRecorded:true,ownerEnabled:false,realAccessEnabled:false});
 const [firstTarget,unknownTarget,changedTarget,unavailableTarget]=Array.from({length:4},target);
 const targets=new Map([firstTarget,unknownTarget,changedTarget,unavailableTarget].map(t=>[t.applicationId,t]));
 let last;const provider=createFakeAdminInviteProvider({clock,onFixtureDelivery:x=>{last=x},outcomes:['issued','unknown_after_issue','issued','unavailable']});
 const cfg={verifySession:fixture.verifySession,loadTarget:async id=>targets.get(id)??null,isPlatformAdmin:async id=>id===reviewer,provider,clock};
 const svc=createAdminInviteFixture(cfg);
 assert.throws(()=>createAdminInviteFixture({...cfg,provider:{issueFixture(){throw Error('not allowed')}}}));
 assert.equal(supabaseAdminInviteReadiness().enabled,false);
 const req1={applicationId:firstTarget.applicationId,requestKey:randomUUID()};
 const i1=await svc.issue(r,req1),token1=last;
 await assert.rejects(()=>svc.issue(r,{applicationId:unknownTarget.applicationId,requestKey:req1.requestKey}),status(409));
 now+=ADMIN_INVITE_FIXTURE_TTL_MS;
 assert.equal((await svc.get(r,i1.inviteId)).status,'expired_fixture');
 assert.throws(()=>provider.redeemFixtureForTesting(token1),status(403));
 assert.equal((await svc.issue(r,req1)).status,'expired_fixture');
 const req2={applicationId:unknownTarget.applicationId,requestKey:randomUUID()},i2=await svc.issue(r,req2);
 assert.equal(i2.status,'delivery_unknown_fixture');assert.equal(i2.providerInviteId,null);
 assert.deepEqual(await svc.issue(r,req2),i2);assert.equal(provider.statsForTesting().issuanceCalls,2);
 const ambiguousRevocation=await svc.revoke(r,{inviteId:i2.inviteId});assert.equal(ambiguousRevocation.status,'revoked_fixture');assert.equal(ambiguousRevocation.providerRevocationConfirmedFixture,false);
 const req3={applicationId:changedTarget.applicationId,requestKey:randomUUID()},i3=await svc.issue(r,req3);
 provider.redeemFixtureForTesting(last);
 const proof=provider.completeSetupFixtureForTesting({providerInviteId:i3.providerInviteId,accountSubject:subject,passwordConfigured:true,mfaVerified:true});
 targets.set(changedTarget.applicationId,{...changedTarget,contactAuthorized:false});
 await assert.rejects(()=>svc.confirm(a,{inviteId:i3.inviteId,...proof}),status(409));
 assert.equal((await svc.revoke(r,{inviteId:i3.inviteId})).status,'revoked_fixture');
 const req4={applicationId:unavailableTarget.applicationId,requestKey:randomUUID()},i4=await svc.issue(r,req4);
 assert.equal(i4.status,'delivery_unknown_fixture');assert.equal(i4.externalDelivery,false);
 assert.deepEqual(await svc.issue(r,req4),i4);assert.equal(provider.statsForTesting().issuanceCalls,4);
 const before=process.env.NODE_ENV;try{process.env.NODE_ENV='production';assert.throws(()=>createAdminInviteFixture(cfg));await assert.rejects(()=>svc.issue(r,req4));}
 finally{if(before===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=before;}
});
