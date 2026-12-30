// Pure non-production commercial entitlement projection, not an auth/RLS gate.
// Only trusted backend verification layers may construct these synthetic evidence
// events. Checksum is not Receita/KYC validation, and evidence references are not
// actual processor confirmations. Never accept this history from a browser.
// Real global canonical CNPJ uniqueness, event persistence, serialization,
// authoritative payment verification and legal acceptance are separate gates.
import {inspectCnpj} from './cnpj.mjs';
const DAY=24*60*60*1000;
const ref=/^DEMO-[A-Z0-9_-]{1,60}$/;
const uid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=/^[a-f0-9]{64}$/;
const common=['id','type','at','cnpj'];
const shape=Object.freeze({
 candidate_submitted:['candidateRef','submissionRef'],
 candidate_approved:['candidateRef','adminActorId','reviewRef','auditRef'],
 candidate_rejected:['candidateRef','adminActorId','reviewRef','auditRef'],
 account_verified:['tenantId','accountSubject','candidateRef','verificationRef'],
 gov_signature_verified:['candidateRef','accountSubject','verificationRef','ownerAuthorityRef','representationMode','contractVersion','contractHash','signatureReportRef'],
 trial_activated:['candidateRef','verificationRef','approvalAuditRef','activationRef','trialTermsAcceptanceRef','trialTermsVersion','trialTermsHash','explicitTrialAcceptance','govSignatureReportRef'],
 contract_accepted:['obligationRef','contractVersion','contractHash','acceptanceRef','explicitAcceptance','amountMinor','currency','validFrom','validUntil'],
 renewal_consent_signed:['candidateRef','accountSubject','contractVersion','contractHash','obligationRef','consentRef','signatureReportRef','ownerAuthorityRef','explicitAuthorization'],
 renewal_mandate_verified:['consentRef','obligationRef','contractHash','mandateRef','officialEvidenceRef','maxAmountMinor','currency','validFrom','validUntil'],
 renewal_mandate_revoked:['mandateRef','officialEvidenceRef'],
 trial_cancelled:['candidateRef','accountSubject','cancellationRef'],
 automatic_renewal_proposed:['obligationRef','contractHash','mandateRef','proposalRef'],
 automatic_renewal_attempt_proposed:['obligationRef','contractHash','mandateRef','proposalRef','attemptRef'],
 official_payment_confirmed:['obligationRef','contractHash','paymentRef','officialEvidenceRef','amountMinor','currency','collectionMode','attemptRef'],
 official_payment_revoked:['obligationRef','contractHash','paymentRef','officialEvidenceRef','reason'],
});
function requireValue(ok,message){if(!ok)throw new Error(message)}
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const isRef=x=>typeof x==='string'&&ref.test(x);
const isUid=x=>typeof x==='string'&&uid.test(x);
const isHash=x=>typeof x==='string'&&hash.test(x);
const isPositive=x=>Number.isSafeInteger(x)&&x>0;
function exactObject(x,fields){
 requireValue(isObject(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k)),'Unexpected or missing field');
}
function time(v){
 // Canonical UTC millisecond timestamp only; reject timezone ambiguities,
 // impossible calendar dates, normalized overflows and invalid values.
 requireValue(typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v),'Canonical UTC timestamp required');
 const n=Date.parse(v);requireValue(Number.isFinite(n)&&new Date(n).toISOString()===v,'Invalid timestamp');return n;
}
const iso=n=>new Date(n).toISOString();
const currency=x=>x==='BRL';
function eventShape(e,canonical){
 requireValue(isObject(e)&&Object.hasOwn(shape,e.type),'Unknown event');
 exactObject(e,[...common,...shape[e.type]]);
 requireValue(isRef(e.id)&&inspectCnpj(e.cnpj)?.canonical===canonical,'Event identity mismatch');
 return time(e.at);
}
function fingerprint(e){return JSON.stringify(Object.keys(e).sort().map(k=>[k,e[k]]))}
export function evaluateTrialPolicy(input){
 requireValue(process.env.NODE_ENV!=='production','Trial policy fixture unavailable in production');
 exactObject(input,['cnpj','events','asOf']);
 const identity=inspectCnpj(input.cnpj);
 requireValue(identity!==null,'Invalid CNPJ checksum');
 const now=time(input.asOf);
 requireValue(Array.isArray(input.events)&&input.events.length<=1000,'Bounded complete event history required');
 let candidate=null,decision=null,account=null,signature=null,trial=null,contract=null,consent=null,mandate=null,mandateRevocation=null,cancellation=null,proposal=null,attempt=null,payment=null,revocation=null,last=-Infinity;
 const seen=new Map(),evidence=new Set();
 const mandateValidAt=at=>!!(contract&&consent&&mandate&&!mandateRevocation&&at>=mandate.from&&at<mandate.until&&mandate.maxAmount>=contract.amountMinor);
 const dueForProposal=at=>!!(trial&&contract&&!payment&&!cancellation&&at>=trial.end&&at>=contract.from&&at<contract.until&&mandateValidAt(at));
 const remember=x=>{requireValue(isRef(x)&&!evidence.has(x),'Invalid or reused evidence reference');evidence.add(x)};
 for(const e of input.events){
  const at=eventShape(e,identity.canonical),fp=fingerprint({...e,cnpj:identity.canonical});
  requireValue(at<=now,'Future event unavailable');
  if(seen.has(e.id)){requireValue(seen.get(e.id)===fp,'Conflicting event replay');continue}
  requireValue(at>=last,'Unordered event history');last=at;seen.set(e.id,fp);
  if(e.type==='candidate_submitted'){
   requireValue(!candidate,'Candidate history already exists');
   remember(e.candidateRef);remember(e.submissionRef);
   candidate={ref:e.candidateRef,at};
  }else if(e.type==='candidate_approved'||e.type==='candidate_rejected'){
   requireValue(candidate&&!decision&&e.candidateRef===candidate.ref&&isUid(e.adminActorId),'Matching undecided candidate and audited admin decision required');
   remember(e.reviewRef);remember(e.auditRef);
   decision={approved:e.type==='candidate_approved',at,auditRef:e.auditRef,adminActorId:e.adminActorId};
  }else if(e.type==='account_verified'){
   requireValue(candidate&&decision?.approved&&e.candidateRef===candidate.ref,'Approved candidate required before account verification');
   requireValue(!account&&isUid(e.tenantId)&&isUid(e.accountSubject),'Repeated or invalid account verification');
   remember(e.verificationRef);account={tenantId:e.tenantId,accountSubject:e.accountSubject,verificationRef:e.verificationRef,at};
  }else{
   requireValue(account!==null,'Verified account required');
   if(e.type==='gov_signature_verified'){
    // Trusted verification receipt only: no cryptographic GOV.BR verification
    // occurs here. Joint representation requires a separate verified workflow.
    requireValue(!signature&&candidate&&decision?.approved&&e.candidateRef===candidate.ref&&e.accountSubject===account.accountSubject&&e.verificationRef===account.verificationRef,'Verified signer/account and approved candidate must match');
    requireValue(e.representationMode==='individual_owner_authorized'&&isPositive(e.contractVersion)&&isHash(e.contractHash),'Individually authorized owner and exact contract version required');
    remember(e.ownerAuthorityRef);remember(e.signatureReportRef);
    signature={reportRef:e.signatureReportRef,version:e.contractVersion,hash:e.contractHash,at};
   }else if(e.type==='trial_activated'){
    requireValue(candidate&&decision?.approved&&e.candidateRef===candidate.ref&&e.approvalAuditRef===decision.auditRef,'Approved candidate evidence required');
    requireValue(!trial&&!payment&&e.verificationRef===account.verificationRef,'Trial unavailable or already used');
    requireValue(e.explicitTrialAcceptance===true&&isPositive(e.trialTermsVersion)&&isHash(e.trialTermsHash),'Explicit trial terms acceptance required');
    requireValue(signature&&e.govSignatureReportRef===signature.reportRef&&e.trialTermsVersion===signature.version&&e.trialTermsHash===signature.hash,'Verified GOV.BR signature report and exact trial contract required');
    remember(e.trialTermsAcceptanceRef);remember(e.activationRef);
    const end=at+7*DAY;requireValue(iso(end).length===24,'Trial time out of range');
    trial={at,end,activationRef:e.activationRef};
   }else if(e.type==='contract_accepted'){
    requireValue(trial&&!contract&&e.explicitAcceptance===true&&isPositive(e.contractVersion)&&isHash(e.contractHash)&&isPositive(e.amountMinor)&&currency(e.currency),'Valid explicit contract acceptance required');
    remember(e.acceptanceRef);remember(e.obligationRef);
    const from=time(e.validFrom),until=time(e.validUntil);
    requireValue(from>=at&&from>=trial.end&&until>from,'Invalid accepted coverage interval');
    contract={at,from,until,hash:e.contractHash,version:e.contractVersion,obligationRef:e.obligationRef,amountMinor:e.amountMinor,currency:e.currency,acceptanceRef:e.acceptanceRef};
   }else if(e.type==='renewal_consent_signed'){
    requireValue(trial&&contract&&!consent&&!cancellation&&at<trial.end&&e.explicitAuthorization===true&&e.candidateRef===candidate.ref&&e.accountSubject===account.accountSubject&&e.contractVersion===contract.version&&e.contractHash===contract.hash&&e.obligationRef===contract.obligationRef,'Prior separately signed renewal consent required');
    // Report and authority evidence are separately recorded; this engine does
    // not cryptographically verify documents or represent actual banking consent.
    remember(e.consentRef);remember(e.signatureReportRef);remember(e.ownerAuthorityRef);
    consent={at,ref:e.consentRef};
   }else if(e.type==='renewal_mandate_verified'){
    requireValue(trial&&contract&&consent&&!mandate&&!cancellation&&at<trial.end&&e.consentRef===consent.ref&&e.obligationRef===contract.obligationRef&&e.contractHash===contract.hash&&isPositive(e.maxAmountMinor)&&e.currency===contract.currency,'Matching prior valid mandate evidence required');
    remember(e.mandateRef);remember(e.officialEvidenceRef);
    const from=time(e.validFrom),until=time(e.validUntil);
    requireValue(until>from&&until>at,'Invalid mandate validity interval');
    mandate={at,ref:e.mandateRef,from,until,maxAmount:e.maxAmountMinor};
   }else if(e.type==='renewal_mandate_revoked'){
    requireValue(mandate&&!mandateRevocation&&e.mandateRef===mandate.ref,'No matching active mandate to revoke');
    remember(e.officialEvidenceRef);mandateRevocation={at};
   }else if(e.type==='trial_cancelled'){
    requireValue(trial&&!cancellation&&at<trial.end&&!payment&&e.candidateRef===candidate.ref&&e.accountSubject===account.accountSubject,'Trial cancellation must be requested before expiry by matching verified account');
    remember(e.cancellationRef);cancellation={at,ref:e.cancellationRef};
   }else if(e.type==='automatic_renewal_proposed'){
    requireValue(dueForProposal(at)&&!proposal&&e.obligationRef===contract.obligationRef&&e.contractHash===contract.hash&&e.mandateRef===mandate.ref,'First renewal proposal is blocked or already recorded');
    remember(e.proposalRef);proposal={at,ref:e.proposalRef};
   }else if(e.type==='automatic_renewal_attempt_proposed'){
    requireValue(dueForProposal(at)&&proposal&&!attempt&&e.proposalRef===proposal.ref&&e.obligationRef===contract.obligationRef&&e.contractHash===contract.hash&&e.mandateRef===mandate.ref,'Renewal attempt proposal is blocked or already recorded');
    remember(e.attemptRef);attempt={at,ref:e.attemptRef};
   }else if(e.type==='official_payment_confirmed'){
    requireValue(trial&&at>=trial.end&&contract&&!cancellation&&!payment&&e.obligationRef===contract.obligationRef&&e.contractHash===contract.hash&&e.amountMinor===contract.amountMinor&&e.currency===contract.currency&&at<contract.until,'No matching accepted contract/payment obligation');
    requireValue((e.collectionMode==='manual'&&e.attemptRef===null&&!attempt)||(e.collectionMode==='automatic'&&attempt&&e.attemptRef===attempt.ref&&dueForProposal(at)),'Confirmed payment does not match an authorized collection path');
    remember(e.paymentRef);remember(e.officialEvidenceRef);
    payment={at,ref:e.paymentRef,effectiveFrom:Math.max(at,contract.from)};
   }else if(e.type==='official_payment_revoked'){
    requireValue(contract&&payment&&!revocation&&e.obligationRef===contract.obligationRef&&e.contractHash===contract.hash&&e.paymentRef===payment.ref&&['refund','chargeback','confirmation_reversed'].includes(e.reason),'No matching confirmed payment to revoke');
    remember(e.officialEvidenceRef);revocation={at,reason:e.reason};
   }
  }
 }
 let state=!candidate?'awaiting_application':!decision?'awaiting_approval':!decision.approved?'rejected':'awaiting_account';
 if(account){
  // A reversed paid entitlement fails closed; it cannot revive a free trial.
  if(revocation)state='revoked';
  else if(payment&&now>=contract.until)state='expired';
  else if(payment&&now>=payment.effectiveFrom)state='active_paid';
  else if(trial&&now>=trial.at&&now<trial.end)state='active_trial';
  else if(payment)state='scheduled_paid';
  else if(cancellation)state='expired';
  else if(contract)state='awaiting_payment';
  else if(trial)state='expired';
  else state=signature?'awaiting_trial_activation':'awaiting_gov_signature';
 }
 let renewalState='awaiting_trial';
 if(trial){
  if(cancellation)renewalState='cancelled';
  else if(revocation)renewalState='payment_reversed';
  else if(payment)renewalState='payment_recorded';
  else if(mandateRevocation)renewalState='mandate_revoked';
  else if(now<trial.end)renewalState='not_due';
  else if(!contract)renewalState='awaiting_contract';
  else if(now>=contract.until)renewalState='coverage_expired';
  else if(now<contract.from)renewalState='scheduled_contract';
  else if(!consent)renewalState='awaiting_signed_consent';
  else if(!mandate)renewalState='awaiting_mandate';
  else if(!mandateValidAt(now))renewalState='mandate_invalid';
  else if(attempt)renewalState='attempt_proposed';
  else if(proposal)renewalState='proposal_recorded';
  else renewalState='eligible_for_proposal';
 }
 return Object.freeze({
  cnpj:identity.canonical,state,asOf:input.asOf,candidateStatus:!candidate?'not_submitted':!decision?'pending':decision.approved?'approved':'rejected',accountVerified:account!==null,govSignatureRecorded:signature!==null,
  trialUsed:trial!==null,trialStartedAt:trial?iso(trial.at):null,trialEndsAt:trial?iso(trial.end):null,
  contractAccepted:contract!==null,officialPaymentRecorded:payment!==null,paidStartsAt:payment?iso(payment.effectiveFrom):null,
  paidEndsAt:payment?iso(contract.until):null,paymentRevoked:revocation!==null,
  renewalState,trialCancelled:cancellation!==null,cancelledAt:cancellation?iso(cancellation.at):null,
  signedRenewalConsentRecorded:consent!==null,mandateRecorded:mandate!==null,mandateRevoked:mandateRevocation!==null,
  automaticRenewalProposalEligible:renewalState==='eligible_for_proposal',
  automaticRenewalAttemptProposalEligible:renewalState==='proposal_recorded',
  proposalRef:proposal?.ref??null,attemptRef:attempt?.ref??null,
  actualCollectionEnabled:false,deductionSourceConfirmed:false,
  synthetic:true,commercialValidity:false,grantsRealAccess:false,requiresProductionAuthorization:true
 });
}
