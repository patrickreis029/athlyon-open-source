// Pure production policy candidate for pre-tenant application status and
// post-approval identity messages. No dispatch, credentials, address, token,
// database mutation, HTTP route or dependency on the offline 0037 queue.
import {createHash} from 'node:crypto';
export const ONBOARDING_EMAIL_KINDS=['application_received','application_approved','application_rejected','account_verification_requested','account_activation_ready','trial_started','trial_ending','trial_expired'] as const;
export type OnboardingEmailKind=typeof ONBOARDING_EMAIL_KINDS[number];
type SenderEvidence={
 approvedDomain:string|null; approvedAthlyonOwnership:boolean; providerDomain:string|null; providerDomainVerified:boolean;
 senderDomain:string|null; sendingKeyDomain:string|null; sendingOnly:boolean;
 dmarcReviewed:boolean; trackingDisabled:boolean; supportMailboxReady:boolean;
 suppressionsReady:boolean; signedWebhooksReady:boolean; durableWorkerValidated:boolean; releaseApproved:boolean;
};
const host=(s:unknown)=>typeof s==='string'&&s.length<=253&&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s);
const uuid=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
export function assessTransactionalSender(e:Partial<SenderEvidence>={}){
 // Evidence must originate from trusted operator/admin verification, never
 // applicant or tenant input. A structurally good record is not live proof.
 const blockers:string[]=[];
 if(!host(e.approvedDomain)||e.approvedAthlyonOwnership!==true)blockers.push('athlyon_domain_not_approved');
 if(e.providerDomain!==e.approvedDomain||e.providerDomainVerified!==true)blockers.push('provider_domain_not_verified');
 if(e.senderDomain!==e.approvedDomain)blockers.push('sender_domain_mismatch');
 if(e.sendingKeyDomain!==e.approvedDomain||e.sendingOnly!==true)blockers.push('sending_key_scope_not_verified');
 if(e.dmarcReviewed!==true||e.trackingDisabled!==true||e.supportMailboxReady!==true)blockers.push('sender_configuration_incomplete');
 if(e.suppressionsReady!==true||e.signedWebhooksReady!==true)blockers.push('delivery_governance_incomplete');
 if(e.durableWorkerValidated!==true)blockers.push('durable_worker_not_validated');
 if(e.releaseApproved!==true)blockers.push('release_not_approved');
 return {prerequisitesRepresented:blockers.length===0,blockers,liveDispatchEnabled:false};
}
type EligibilityFacts={
 // Service-side evidence. No recipient email or verification token.
 applicationId:string; eventId:string; kind:OnboardingEmailKind;
 state:'pending_review'|'approved'|'rejected';
 requestedContactAuthorized:boolean; contactSuppressed:boolean; currentSource:boolean;
 manualReviewRecorded:boolean; officialCompanyVerified:boolean;
 authRequestBoundToApprovedApplicant:boolean; authActionExpiresAt?:number;
 identityVerified:boolean; provisioningReady:boolean; accessReady:boolean;
 trialStartsAt?:number; trialEndsAt?:number; trialActive:boolean;
};
const time=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>0;
export function assessOnboardingEmail(f:EligibilityFacts,now:number){
 if(!f||!uuid(f.applicationId)||!uuid(f.eventId)||!ONBOARDING_EMAIL_KINDS.includes(f.kind)||!time(now))return {eligible:false,reason:'invalid_event'} as const;
 if(f.currentSource!==true)return {eligible:false,reason:'stale_source'} as const;
 if(f.requestedContactAuthorized!==true||f.contactSuppressed!==false)return {eligible:false,reason:'contact_not_eligible'} as const;
 const approved=f.state==='approved'&&f.manualReviewRecorded===true&&f.officialCompanyVerified===true;
 const ready=approved&&f.identityVerified===true&&f.provisioningReady===true&&f.accessReady===true;
 const trialTime=time(f.trialStartsAt)&&time(f.trialEndsAt)&&f.trialEndsAt===f.trialStartsAt+7*24*60*60*1000;
 let eligible=false;
 switch(f.kind){
  case 'application_received': eligible=f.state==='pending_review';break;
  case 'application_approved': eligible=approved;break;
  case 'application_rejected': eligible=f.state==='rejected'&&f.manualReviewRecorded===true;break;
  case 'account_verification_requested': eligible=approved&&f.authRequestBoundToApprovedApplicant===true&&time(f.authActionExpiresAt)&&now<f.authActionExpiresAt&&f.identityVerified===false;break;
  case 'account_activation_ready': eligible=ready;break;
  case 'trial_started': eligible=ready&&trialTime&&f.trialActive===true&&f.trialStartsAt!<=now&&now<f.trialEndsAt!;break;
  case 'trial_ending': eligible=ready&&trialTime&&f.trialActive===true&&f.trialEndsAt!-24*60*60*1000<=now&&now<f.trialEndsAt!;break;
  case 'trial_expired': eligible=approved&&f.identityVerified===true&&trialTime&&f.trialActive===false&&now>=f.trialEndsAt!;break;
 }
 return eligible?{eligible:true,reason:'source_matches'} as const:{eligible:false,reason:'source_transition_not_ready'} as const;
}
// Template version or retry must never change the semantic delivery key.
// Deduplication also requires durable unique application/event/kind and
// immutable serialized payload fingerprint; a new key can't fix a mismatch.
export function onboardingIdempotencyKey(applicationId:string,eventId:string,kind:OnboardingEmailKind){
 if(!uuid(applicationId)||!uuid(eventId)||!ONBOARDING_EMAIL_KINDS.includes(kind))throw Error('Invalid onboarding email identity');
 return 'athlyon/onboarding/'+kind+'/'+createHash('sha256').update(applicationId.toLowerCase()+'\0'+eventId.toLowerCase()).digest('hex');
}
type Outcome='accepted_provider'|'unknown_outcome'|'rate_limited'|'provider_temporary'|'concurrent_request'|'manual_review'|'blocked_provider'|'failed_permanent';
export type NormalizedResendOutcome={state:Outcome;providerId:string|null;retryAfterSeconds:number|null};
type ResendObservation={status?:number;errorCode?:string;emailId?:string;retryAfterSeconds?:number;networkUnknown?:boolean};
export function classifyResendObservation(observed:ResendObservation):NormalizedResendOutcome{
 const seconds=Number.isSafeInteger(observed?.retryAfterSeconds)&&observed.retryAfterSeconds!>=0?observed.retryAfterSeconds!:null;
 const out=(state:Outcome,providerId:string|null=null):NormalizedResendOutcome=>({state,providerId,retryAfterSeconds:seconds});
 if(!observed||observed.networkUnknown===true)return out('unknown_outcome');
 const code=observed.errorCode,status=observed.status;
 if(typeof status==='number'&&Number.isInteger(status)&&status>=200&&status<300){
   return !code&&uuid(observed.emailId)?out('accepted_provider',observed.emailId!):out('unknown_outcome');
 }
 if(status===409)return code==='concurrent_idempotent_requests'?out('concurrent_request'):out('manual_review');
 if(status===429){
   if(code==='rate_limit_exceeded')return out('rate_limited');
   // daily/monthly quota (or unknown 429) must pause/notify operator, not
   // autonomously upgrade/overage or hammer retry.
   return out('blocked_provider');
 }
 if(status===401||status===403)return out('blocked_provider');
 if(status===400||status===404||status===405||status===422)return out('failed_permanent');
 if(typeof status==='number'&&status>=500&&status<600)return out('provider_temporary');
 return out('unknown_outcome');
}
export const RETRY_POLICY=Object.freeze({maxAttempts:3,maxAgeMs:12*60*60*1000,providerIdempotencyMs:24*60*60*1000,sendTimeoutMs:15_000,leaseMs:60_000});
export type DurableEmailJobPolicy={
 key:string; payloadFingerprint:string; createdAt:number;
 firstAttemptAt:number|null; attemptCount:number; nextAttemptAt:number|null;
 expiresAt:number|null; priorState:'pending'|'retry_pending'|'leased'|'manual_review'|'accepted_provider'|'failed_permanent'|'blocked_provider';
};
// Production store must reserve/fence a lease and persist firstAttemptAt
// BEFORE transport; claim and result writes are CAS by lease ID/version.
// This helper never claims storage or invokes provider. A recovered lease
// always uses identical persisted key/body; unknown after deadline => review.
export function nextOnboardingAttempt(job:DurableEmailJobPolicy,now:number,sourceEligible:boolean,payloadFingerprint:string){
 if(!job||!time(now)||!time(job.createdAt)||now<job.createdAt||typeof job.key!=='string'||!/^athlyon\/onboarding\/[a-z_]+\/[a-f0-9]{64}$/.test(job.key)||!/^([a-f0-9]{64})$/.test(job.payloadFingerprint)||
 !Number.isInteger(job.attemptCount)||job.attemptCount<0||job.attemptCount>RETRY_POLICY.maxAttempts||
 job.attemptCount===0&&job.firstAttemptAt!==null||job.attemptCount>0&&(!time(job.firstAttemptAt)||job.firstAttemptAt<job.createdAt||job.firstAttemptAt>now)||
 job.nextAttemptAt!==null&&!time(job.nextAttemptAt)||job.expiresAt!==null&&!time(job.expiresAt))return {action:'manual_review',reason:'invalid_job'} as const;
 if(!['pending','retry_pending'].includes(job.priorState))return {action:'no_attempt',reason:'not_claimable'} as const;
 if(payloadFingerprint!==job.payloadFingerprint)return {action:'manual_review',reason:'payload_changed'} as const;
 if(sourceEligible!==true)return {action:'manual_review',reason:'source_or_contact_blocked'} as const;
 const deadline=Math.min(job.createdAt+RETRY_POLICY.maxAgeMs,job.firstAttemptAt===null?Infinity:job.firstAttemptAt+RETRY_POLICY.providerIdempotencyMs,job.expiresAt??Infinity);
 if(job.attemptCount>=RETRY_POLICY.maxAttempts||now+RETRY_POLICY.sendTimeoutMs>=deadline)return {action:'manual_review',reason:'attempt_or_expiry_limit'} as const;
 if(job.nextAttemptAt!==null&&now<job.nextAttemptAt)return {action:'wait',reason:'retry_not_due'} as const;
 return {action:'claim_required',reason:'eligible',key:job.key,deadline} as const;
}
// Persist this proposal only with matching lease and fingerprint. Jitter is
// explicit input (0..1) so policy is testable. Respect retry-after; expiration
// is absolute. Acceptance is not inbox delivery.
export function outcomePolicy(job:DurableEmailJobPolicy,observed:NormalizedResendOutcome,now:number,jitter:number){
 if(!time(now)||!time(job.createdAt)||now<job.createdAt||!Number.isFinite(jitter)||jitter<0||jitter>1||job.priorState!=='leased'||!time(job.firstAttemptAt)||job.firstAttemptAt<job.createdAt||job.firstAttemptAt>now||job.attemptCount<1||job.attemptCount>RETRY_POLICY.maxAttempts)throw Error('Invalid leased job result');
 if(observed.state==='accepted_provider'&&uuid(observed.providerId))return {state:'accepted_provider',providerId:observed.providerId,nextAttemptAt:null,delivered:false} as const;
 if(['failed_permanent','blocked_provider','manual_review'].includes(observed.state))return {state:observed.state,nextAttemptAt:null,delivered:false};
 const delay=Math.ceil(Math.max(1000,Math.min(5*60*1000,30_000*2**(job.attemptCount-1))*(1+jitter),1000*(observed.retryAfterSeconds??0)));
 const next=now+delay,deadline=Math.min(job.createdAt+RETRY_POLICY.maxAgeMs,job.firstAttemptAt+RETRY_POLICY.providerIdempotencyMs,job.expiresAt??Infinity);
 if(job.attemptCount>=RETRY_POLICY.maxAttempts||next+RETRY_POLICY.sendTimeoutMs>=deadline)return {state:'manual_review',nextAttemptAt:null,delivered:false} as const;
 return {state:'retry_pending',nextAttemptAt:next,delivered:false} as const;
}
