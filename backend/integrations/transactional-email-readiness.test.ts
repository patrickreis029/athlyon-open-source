import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessTransactionalSender,assessOnboardingEmail,onboardingIdempotencyKey,classifyResendObservation,nextOnboardingAttempt,outcomePolicy,RETRY_POLICY} from './transactional-email-readiness.ts';
import type {DurableEmailJobPolicy} from './transactional-email-readiness.ts';
const now=Date.UTC(2027,0,1,12),day=86400000;
const original=Object.freeze({
 applicationId:randomUUID(),eventId:randomUUID(),kind:'application_received' as const,state:'pending_review' as const,
 requestedContactAuthorized:true,contactSuppressed:false,currentSource:true,
 manualReviewRecorded:false,officialCompanyVerified:false,authRequestBoundToApprovedApplicant:false,
 identityVerified:false,provisioningReady:false,accessReady:false,trialActive:false
});
test('sender prerequisites never enable live dispatch; exact approved domain and sender scope',()=>{
 const domain='mail.athlyon.invalid';
 const good={approvedDomain:domain,approvedAthlyonOwnership:true,providerDomain:domain,providerDomainVerified:true,senderDomain:domain,sendingKeyDomain:domain,sendingOnly:true,dmarcReviewed:true,trackingDisabled:true,supportMailboxReady:true,suppressionsReady:true,signedWebhooksReady:true,durableWorkerValidated:true,releaseApproved:true};
 assert.equal(assessTransactionalSender().liveDispatchEnabled,false);assert.equal(assessTransactionalSender().prerequisitesRepresented,false);
 assert.equal(assessTransactionalSender(good).prerequisitesRepresented,true);assert.equal(assessTransactionalSender(good).liveDispatchEnabled,false);
 for(const m of [{approvedAthlyonOwnership:false},{senderDomain:'other.invalid'},{sendingKeyDomain:'other.invalid'},{sendingOnly:false},{trackingDisabled:false},{providerDomainVerified:false},{releaseApproved:false}]){
  assert.equal(assessTransactionalSender({...good,...m}).prerequisitesRepresented,false);
 }
});
test('onboarding events are causally gated: review, identity verification, access ready, trial; no fixture review as real',()=>{
 assert.equal(assessOnboardingEmail(original,now).eligible,true);
 assert.equal(assessOnboardingEmail({...original,contactSuppressed:true},now).eligible,false);
 assert.equal(assessOnboardingEmail({...original,requestedContactAuthorized:false},now).eligible,false);
 assert.equal(assessOnboardingEmail({...original,currentSource:false},now).eligible,false);
 assert.equal(assessOnboardingEmail({...original,kind:'application_approved',state:'approved'},now).eligible,false);
 assert.equal(assessOnboardingEmail({...original,kind:'application_rejected',state:'rejected',manualReviewRecorded:true},now).eligible,true);
 const approved={...original,state:'approved' as const,manualReviewRecorded:true,officialCompanyVerified:true};
 assert.equal(assessOnboardingEmail({...approved,kind:'application_approved'},now).eligible,true);
 assert.equal(assessOnboardingEmail({...approved,kind:'application_received'},now).eligible,false);
 assert.equal(assessOnboardingEmail({...approved,kind:'account_verification_requested'},now).eligible,false);
 const request={...approved,kind:'account_verification_requested' as const,authRequestBoundToApprovedApplicant:true,authActionExpiresAt:now+100000};
 assert.equal(assessOnboardingEmail(request,now).eligible,true);assert.equal(assessOnboardingEmail(request,request.authActionExpiresAt).eligible,false);
 assert.equal(assessOnboardingEmail({...approved,kind:'account_activation_ready',identityVerified:true,provisioningReady:true},now).eligible,false);
 const ready={...approved,identityVerified:true,provisioningReady:true,accessReady:true};
 assert.equal(assessOnboardingEmail({...ready,kind:'account_activation_ready'},now).eligible,true);
 const trial={...ready,trialActive:true,trialStartsAt:now,trialEndsAt:now+7*day};
 assert.equal(assessOnboardingEmail({...trial,kind:'trial_started'},now).eligible,true);
 assert.equal(assessOnboardingEmail({...trial,kind:'trial_started',trialEndsAt:now+8*day},now).eligible,false);
 assert.equal(assessOnboardingEmail({...trial,kind:'trial_ending'},now).eligible,false);
 assert.equal(assessOnboardingEmail({...trial,kind:'trial_ending'},now+6*day).eligible,true);
 assert.equal(assessOnboardingEmail({...trial,kind:'trial_expired',trialActive:false},now+7*day).eligible,true);
});
test('stable onboarding idempotency key is scoped by application, event and kind, case canonicalized',()=>{
 const a=original.applicationId,e=original.eventId,k=original.kind;
 const key=onboardingIdempotencyKey(a,e,k);
 assert.equal(key,onboardingIdempotencyKey(a.toUpperCase(),e.toUpperCase(),k));
 assert.notEqual(key,onboardingIdempotencyKey(randomUUID(),e,k));
 assert.notEqual(key,onboardingIdempotencyKey(a,randomUUID(),k));
 assert.notEqual(key,onboardingIdempotencyKey(a,e,'application_approved'));
 assert.throws(()=>onboardingIdempotencyKey('invalid',e,k));
});
test('provider response policy distinguishes acceptance from delivery and avoids automatic quota/conflict workarounds',()=>{
 const id=randomUUID();
 assert.deepEqual(classifyResendObservation({status:200,emailId:id}),{state:'accepted_provider',providerId:id,retryAfterSeconds:null});
 assert.equal(classifyResendObservation({status:200}).state,'unknown_outcome');
 assert.equal(classifyResendObservation({networkUnknown:true}).state,'unknown_outcome');
 assert.equal(classifyResendObservation({status:409,errorCode:'concurrent_idempotent_requests'}).state,'concurrent_request');
 assert.equal(classifyResendObservation({status:409,errorCode:'invalid_idempotent_request'}).state,'manual_review');
 assert.equal(classifyResendObservation({status:429,errorCode:'rate_limit_exceeded',retryAfterSeconds:120}).retryAfterSeconds,120);
 for(const errorCode of ['daily_quota_exceeded','monthly_quota_exceeded','future_error'])assert.equal(classifyResendObservation({status:429,errorCode}).state,'blocked_provider');
 assert.equal(classifyResendObservation({status:401}).state,'blocked_provider');
 assert.equal(classifyResendObservation({status:403}).state,'blocked_provider');
 assert.equal(classifyResendObservation({status:422}).state,'failed_permanent');
 assert.equal(classifyResendObservation({status:503}).state,'provider_temporary');
});
test('claim and retry policy checks immutable fingerprint/source, attempts, wall clock, expiry and retry-after',()=>{
 const job:DurableEmailJobPolicy={key:onboardingIdempotencyKey(original.applicationId,original.eventId,original.kind),payloadFingerprint:'a'.repeat(64),createdAt:now,firstAttemptAt:null,attemptCount:0,nextAttemptAt:null,expiresAt:null,priorState:'pending'};
 assert.equal(nextOnboardingAttempt(job,now,true,job.payloadFingerprint).action,'claim_required');
 assert.equal(nextOnboardingAttempt(job,now,true,'b'.repeat(64)).action,'manual_review');
 assert.equal(nextOnboardingAttempt(job,now,false,job.payloadFingerprint).action,'manual_review');
 assert.equal(nextOnboardingAttempt(job,now+RETRY_POLICY.maxAgeMs,true,job.payloadFingerprint).action,'manual_review');
 const leased:DurableEmailJobPolicy={...job,priorState:'leased',firstAttemptAt:now,attemptCount:1};
 assert.equal(nextOnboardingAttempt(leased,now,true,job.payloadFingerprint).action,'no_attempt');
 assert.throws(()=>outcomePolicy(job,classifyResendObservation({networkUnknown:true}),now,0));
 const unknown=outcomePolicy(leased,classifyResendObservation({networkUnknown:true}),now,0);
 assert.equal(unknown.state,'retry_pending');assert.equal(unknown.delivered,false);assert.equal(unknown.nextAttemptAt,now+30000);
 const pending:DurableEmailJobPolicy={...leased,priorState:'retry_pending',nextAttemptAt:unknown.nextAttemptAt};
 assert.equal(nextOnboardingAttempt(pending,now,true,job.payloadFingerprint).action,'wait');
 assert.equal(nextOnboardingAttempt(pending,now+30000,true,job.payloadFingerprint).action,'claim_required');
 const rate=outcomePolicy(leased,classifyResendObservation({status:429,errorCode:'rate_limit_exceeded',retryAfterSeconds:120}),now,0);
 assert.equal(rate.nextAttemptAt,now+120000);
 assert.equal(outcomePolicy({...leased,expiresAt:now+120000},classifyResendObservation({status:429,errorCode:'rate_limit_exceeded',retryAfterSeconds:120}),now,0).state,'manual_review');
 assert.equal(outcomePolicy({...leased,attemptCount:3},classifyResendObservation({networkUnknown:true}),now,0).state,'manual_review');
 const accepted=outcomePolicy(leased,classifyResendObservation({status:200,emailId:randomUUID()}),now,0);
 assert.equal(accepted.state,'accepted_provider');assert.equal(accepted.delivered,false);assert.equal(accepted.nextAttemptAt,null);
 assert.equal(outcomePolicy(leased,classifyResendObservation({status:429,errorCode:'monthly_quota_exceeded'}),now,0).state,'blocked_provider');
});
