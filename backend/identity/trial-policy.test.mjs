import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateTrialPolicy} from './trial-policy.mjs';
// Public RFB checksum examples, no real organization/account/payment lookup.
const cnpj='12.345.678/0001-95',canonical='12345678000195';
const start='2027-01-01T12:34:56.789Z',end='2027-01-08T12:34:56.789Z';
const submitted={id:'DEMO-SUBMIT',type:'candidate_submitted',cnpj,at:start,candidateRef:'DEMO-CANDIDATE',submissionRef:'DEMO-APPLICATION'};
const approved={id:'DEMO-APPROVE',type:'candidate_approved',cnpj,at:start,candidateRef:submitted.candidateRef,adminActorId:'10000000-0000-4000-8000-000000000099',reviewRef:'DEMO-REVIEW',auditRef:'DEMO-APPROVAL-AUDIT'};
const account={id:'DEMO-E1',type:'account_verified',cnpj,at:start,candidateRef:submitted.candidateRef,tenantId:'10000000-0000-4000-8000-000000000001',accountSubject:'10000000-0000-4000-8000-000000000002',verificationRef:'DEMO-CNPJ-VERIFIED'};
const signature={id:'DEMO-GOV-SIGNATURE',type:'gov_signature_verified',cnpj,at:start,candidateRef:submitted.candidateRef,accountSubject:account.accountSubject,verificationRef:account.verificationRef,ownerAuthorityRef:'DEMO-OWNER-AUTHORITY',representationMode:'individual_owner_authorized',contractVersion:1,contractHash:'b'.repeat(64),signatureReportRef:'DEMO-GOV-SIGNATURE-REPORT'};
const activation={id:'DEMO-E2',type:'trial_activated',cnpj:canonical,at:start,candidateRef:submitted.candidateRef,verificationRef:account.verificationRef,approvalAuditRef:approved.auditRef,activationRef:'DEMO-ACTIVATION',trialTermsAcceptanceRef:'DEMO-TRIAL-TERMS',trialTermsVersion:1,trialTermsHash:'b'.repeat(64),explicitTrialAcceptance:true,govSignatureReportRef:signature.signatureReportRef};
const contract={id:'DEMO-E3',type:'contract_accepted',cnpj,at:'2027-01-07T12:00:00.000Z',obligationRef:'DEMO-OBLIGATION',contractVersion:1,contractHash:'a'.repeat(64),acceptanceRef:'DEMO-TERMS-ACCEPTANCE',explicitAcceptance:true,amountMinor:10000,currency:'BRL',validFrom:end,validUntil:'2027-02-08T12:34:56.789Z'};
const payment={id:'DEMO-E4',type:'official_payment_confirmed',cnpj,at:'2027-01-08T12:34:56.790Z',obligationRef:contract.obligationRef,contractHash:contract.contractHash,paymentRef:'DEMO-PAYMENT',officialEvidenceRef:'DEMO-PSP-CONFIRM',amountMinor:10000,currency:'BRL',collectionMode:'manual',attemptRef:null};
const revoked={id:'DEMO-E5',type:'official_payment_revoked',cnpj,at:'2027-01-09T12:00:00.000Z',obligationRef:contract.obligationRef,contractHash:contract.contractHash,paymentRef:payment.paymentRef,officialEvidenceRef:'DEMO-PSP-REVERSAL',reason:'refund'};
const raw=(events,asOf=end,c=cnpj)=>evaluateTrialPolicy({cnpj:c,events,asOf});
const evalAt=(events,asOf=end,c=cnpj)=>{
 const signed=events.some(e=>e.type==='account_verified')&&events.some(e=>e.type==='trial_activated')&&!events.some(e=>e.type==='gov_signature_verified')?events.flatMap((e,i)=>e.type==='account_verified'&&i===events.findIndex(x=>x.type==='account_verified')?[e,{...signature,cnpj:c}]:[e]):events;
 return raw(events.some(e=>e.type==='account_verified')?[{...submitted,cnpj:c},{...approved,cnpj:c},...signed]:signed,asOf,c);
};
test('verified account and activation distinct; precise seven-day UTC trial interval',()=>{
 assert.equal(evalAt([]).state,'awaiting_application');assert.equal(raw([submitted]).state,'awaiting_approval');assert.equal(raw([submitted,approved]).state,'awaiting_account');
 assert.equal(evalAt([account]).state,'awaiting_gov_signature');assert.equal(evalAt([account,signature]).state,'awaiting_trial_activation');
 const history=[account,activation];
 assert.equal(evalAt(history,start).state,'active_trial');
 const before=evalAt(history,'2027-01-08T12:34:56.788Z');
 assert.equal(before.state,'active_trial');assert.equal(before.trialEndsAt,end);assert.equal(before.trialUsed,true);
 const expired=evalAt(history,end);assert.equal(expired.state,'expired');
 assert.equal(expired.grantsRealAccess,false);assert.equal(expired.requiresProductionAuthorization,true);
 assert.equal(expired.commercialValidity,false);assert.equal(expired.synthetic,true);
 const delayed={...activation,at:'2027-01-02T12:34:56.789Z'};
 assert.equal(evalAt([account,delayed],end).trialEndsAt,'2027-01-09T12:34:56.789Z');
 const alpha='12.ABC.345/01DE-35';
 const a=evalAt([{...account,cnpj:alpha},{...activation,cnpj:'12abc34501de35'}],start,alpha);
 assert.equal(a.cnpj,'12ABC34501DE35');assert.equal(a.state,'active_trial');
});
test('one trial per canonical CNPJ history; exact replay does not reset; conflicting or repeated activation rejected',()=>{
 const history=[account,activation];
 const e=evalAt([...history,{...activation,cnpj}],end,canonical);assert.equal(e.trialEndsAt,end);assert.equal(e.state,'expired');
 assert.throws(()=>evalAt([...history,{...activation,at:'2027-01-02T00:00:00.000Z'}]),/replay/);
 assert.throws(()=>evalAt([...history,{...activation,id:'DEMO-NEW-ACTIVATION',activationRef:'DEMO-SECOND-TRIAL',at:'2027-01-02T00:00:00.000Z'}]),/already used/);
 assert.throws(()=>evalAt([...history,{...account,id:'DEMO-ACCOUNT-AGAIN',tenantId:'10000000-0000-4000-8000-000000000005'}]),/Repeated/);
 assert.throws(()=>evalAt([activation]),/Verified account/);
 assert.throws(()=>evalAt(history,end,'12.ABC.345/01DE-35'),/identity mismatch/);
});
test('explicit contract alone never yields paid access; confirmed matching official evidence required',()=>{
 const history=[account,activation,contract];
 assert.equal(evalAt(history,contract.at).state,'active_trial');
 const awaiting=evalAt(history,end);assert.equal(awaiting.state,'awaiting_payment');assert.equal(awaiting.contractAccepted,true);assert.equal(awaiting.officialPaymentRecorded,false);
 assert.throws(()=>evalAt([account,activation,{...contract,explicitAcceptance:false}]),/explicit contract/);
 assert.throws(()=>evalAt([account,activation,payment],payment.at),/matching accepted/);
 for(const change of [{amountMinor:1},{currency:'USD'},{obligationRef:'DEMO-OTHER'},{contractHash:'b'.repeat(64)},{officialEvidenceRef:''}])
  assert.throws(()=>evalAt([...history,{...payment,...change}],payment.at));
 const paid=evalAt([...history,payment],payment.at);assert.equal(paid.state,'active_paid');assert.equal(paid.paidStartsAt,payment.at);assert.equal(paid.paidEndsAt,contract.validUntil);assert.equal(paid.grantsRealAccess,false);
 assert.equal(evalAt([...history,payment,{...payment}],payment.at).state,'active_paid');
 assert.equal(evalAt([...history,payment],contract.validUntil).state,'expired');
 assert.equal(evalAt([...history,payment,revoked],revoked.at).state,'revoked');
});
test('no paid conversion before free trial ends; scheduled coverage and reversal fail closed',()=>{
 const early={...payment,at:'2027-01-07T13:00:00.000Z'};
 assert.throws(()=>evalAt([account,activation,contract,early],early.at),/matching accepted/);
 assert.throws(()=>evalAt([account,contract],contract.at),/explicit contract/);
 assert.throws(()=>evalAt([account,activation,{...contract,validFrom:contract.at}],contract.at),/coverage interval/);
 const future={...contract,validFrom:'2027-01-10T12:00:00.000Z'};
 const history=[account,activation,future,payment];
 assert.equal(evalAt(history,payment.at).state,'scheduled_paid');
 assert.equal(evalAt(history,future.validFrom).state,'active_paid');
 assert.equal(evalAt([...history,revoked],revoked.at).state,'revoked');
});
test('strict shape/date/order/non-production and evidence boundaries',()=>{
 for(const value of ['2027-01-01T12:34:56Z','2027-02-30T12:34:56.789Z','2027-01-01T09:34:56.789-03:00',start+' ',Date.now()])assert.throws(()=>evalAt([],value));
 assert.throws(()=>evalAt([account,activation],'2027-01-01T12:34:56.788Z'),/Future/);
 assert.throws(()=>evalAt([account,{...activation,at:'2027-01-01T12:34:56.788Z'}]),/Unordered/);
 assert.throws(()=>evalAt([{...account,role:'owner'}]),/Unexpected/);
 assert.throws(()=>evalAt([{...account,verificationRef:'REAL-LOOKUP'}]),/evidence/);
 assert.throws(()=>evalAt([account,{...activation,activationRef:account.verificationRef}]),/reused evidence/);
 assert.throws(()=>evalAt([] ,end,'00000000000000'),/Invalid CNPJ/);
 assert.throws(()=>evaluateTrialPolicy({cnpj,events:[],asOf:end,grantsRealAccess:true}),/Unexpected/);
 const old=process.env.NODE_ENV;try{process.env.NODE_ENV='production';assert.throws(()=>evalAt([]),/unavailable in production/)}finally{if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old}
});

test('manual Athlyon approval and explicit trial terms are required before access-ready activation',()=>{
 assert.throws(()=>raw([account,activation]),/Approved candidate/);
 assert.throws(()=>raw([submitted,account,activation]),/Approved candidate/);
 const rejected={...approved,type:'candidate_rejected',id:'DEMO-REJECT'};
 assert.equal(raw([submitted,rejected]).state,'rejected');
 assert.throws(()=>raw([submitted,rejected,account,activation]),/Approved candidate/);
 assert.throws(()=>raw([submitted,rejected,approved]),/undecided candidate/);
 assert.throws(()=>raw([approved,submitted,account,activation]),/undecided candidate/);
 assert.throws(()=>raw([submitted,{...approved,candidateRef:'DEMO-OTHER-CANDIDATE'}]),/Matching/);
 assert.throws(()=>raw([submitted,{...approved,cnpj:'12.ABC.345/01DE-35'}]),/identity mismatch/);
 assert.throws(()=>raw([submitted,approved,{...account,candidateRef:'DEMO-OTHER'}]),/Approved candidate/);
 assert.throws(()=>raw([submitted,approved,account,signature,{...activation,approvalAuditRef:'DEMO-OTHER'}]),/Approved candidate evidence/);
 assert.throws(()=>raw([submitted,approved,account,signature,{...activation,explicitTrialAcceptance:false}]),/trial terms/);
 assert.throws(()=>raw([submitted,approved,account,signature,{...activation,trialTermsAcceptanceRef:''}]),/evidence/);
 const delayed={...activation,at:'2027-01-04T12:00:00.000Z'};
 const actual=raw([submitted,approved,account,signature,delayed],delayed.at);
 assert.equal(actual.state,'active_trial');assert.equal(actual.candidateStatus,'approved');
 assert.equal(actual.trialEndsAt,'2027-01-11T12:00:00.000Z');assert.equal(actual.grantsRealAccess,false);
});

test('GOV.BR report is mandatory, bound to approved candidate, verified owner and exact accepted trial document',()=>{
 const ready=[submitted,approved,account];
 assert.equal(raw(ready).state,'awaiting_gov_signature');
 assert.throws(()=>raw([...ready,activation]),/Verified GOV.BR/);
 assert.throws(()=>raw([submitted,approved,signature,account]),/Verified account/);
 for(const changes of [
  {candidateRef:'DEMO-OTHER'}, {accountSubject:'10000000-0000-4000-8000-000000000003'},
  {verificationRef:'DEMO-OTHER-VERIFICATION'}, {representationMode:'joint'}, {representationMode:'unknown'},
  {ownerAuthorityRef:''},{signatureReportRef:'UNVERIFIED'},{contractVersion:0},{contractHash:'invalid'},
  {cnpj:'12.ABC.345/01DE-35'}
 ])assert.throws(()=>raw([...ready,{...signature,...changes},activation]));
 const signed=[...ready,signature];
 assert.equal(raw(signed).state,'awaiting_trial_activation');
 for(const changes of [{trialTermsVersion:2},{trialTermsHash:'c'.repeat(64)},{govSignatureReportRef:'DEMO-OTHER-REPORT'}])
  assert.throws(()=>raw([...signed,{...activation,...changes}]),/exact trial contract/);
 assert.throws(()=>raw([...signed,{...signature,id:'DEMO-NEW-SIGNATURE'}]),/must match/);
 const result=raw([...signed,{...signature},activation],start);
 assert.equal(result.govSignatureRecorded,true);assert.equal(result.state,'active_trial');assert.equal(result.grantsRealAccess,false);
});

const signedConsent={id:'DEMO-RENEWAL-CONSENT',type:'renewal_consent_signed',cnpj,at:'2027-01-07T13:00:00.000Z',candidateRef:submitted.candidateRef,accountSubject:account.accountSubject,contractVersion:contract.contractVersion,contractHash:contract.contractHash,obligationRef:contract.obligationRef,consentRef:'DEMO-RENEWAL-CONSENT-REF',signatureReportRef:'DEMO-RENEWAL-SIGNATURE-REPORT',ownerAuthorityRef:'DEMO-RENEWAL-AUTHORITY',explicitAuthorization:true};
const mandate={id:'DEMO-MANDATE-VERIFIED',type:'renewal_mandate_verified',cnpj,at:'2027-01-07T14:00:00.000Z',consentRef:signedConsent.consentRef,obligationRef:contract.obligationRef,contractHash:contract.contractHash,mandateRef:'DEMO-MANDATE',officialEvidenceRef:'DEMO-MANDATE-REPORT',maxAmountMinor:10000,currency:'BRL',validFrom:'2027-01-07T14:00:00.000Z',validUntil:'2027-02-08T12:34:56.789Z'};
const proposal={id:'DEMO-RENEWAL-PROPOSAL',type:'automatic_renewal_proposed',cnpj,at:end,obligationRef:contract.obligationRef,contractHash:contract.contractHash,mandateRef:mandate.mandateRef,proposalRef:'DEMO-PROPOSAL'};
const attempt={id:'DEMO-RENEWAL-ATTEMPT',type:'automatic_renewal_attempt_proposed',cnpj,at:end,obligationRef:contract.obligationRef,contractHash:contract.contractHash,mandateRef:mandate.mandateRef,proposalRef:proposal.proposalRef,attemptRef:'DEMO-ATTEMPT'};
const cancellation={id:'DEMO-CANCELLATION',type:'trial_cancelled',cnpj,at:'2027-01-08T12:34:56.788Z',candidateRef:submitted.candidateRef,accountSubject:account.accountSubject,cancellationRef:'DEMO-CANCEL-REF'};
const mandateRevocation={id:'DEMO-REVOKE-MANDATE',type:'renewal_mandate_revoked',cnpj,at:cancellation.at,mandateRef:mandate.mandateRef,officialEvidenceRef:'DEMO-MANDATE-REVOCATION'};
const renewalHistory=[account,activation,contract,signedConsent,mandate];
test('automatic renewal proposes only at exact due instant with prior signed consent and valid mandate, no actual collection',()=>{
 const before=evalAt(renewalHistory,'2027-01-08T12:34:56.788Z');
 assert.equal(before.renewalState,'not_due');assert.equal(before.state,'active_trial');assert.equal(before.automaticRenewalProposalEligible,false);
 assert.throws(()=>evalAt([...renewalHistory,{...proposal,at:before.asOf}],before.asOf),/blocked/);
 const ready=evalAt(renewalHistory,end);assert.equal(ready.renewalState,'eligible_for_proposal');assert.equal(ready.state,'awaiting_payment');
 assert.equal(ready.automaticRenewalProposalEligible,true);assert.equal(ready.actualCollectionEnabled,false);assert.equal(ready.deductionSourceConfirmed,false);
 const p=evalAt([...renewalHistory,proposal,proposal],end);
 assert.equal(p.renewalState,'proposal_recorded');assert.equal(p.proposalRef,proposal.proposalRef);assert.equal(p.automaticRenewalAttemptProposalEligible,true);
 assert.throws(()=>evalAt([...renewalHistory,proposal,{...proposal,id:'DEMO-SECOND-PROPOSAL',proposalRef:'DEMO-OTHER-PROP'}],end),/already recorded/);
 assert.throws(()=>evalAt([...renewalHistory,proposal,{...proposal,proposalRef:'DEMO-CONFLICT'}],end),/replay/);
 const a=evalAt([...renewalHistory,proposal,attempt,attempt],end);
 assert.equal(a.renewalState,'attempt_proposed');assert.equal(a.attemptRef,attempt.attemptRef);assert.equal(a.state,'awaiting_payment');assert.equal(a.grantsRealAccess,false);
 assert.throws(()=>evalAt([...renewalHistory,attempt],end),/blocked/);
 const later={...contract,validFrom:'2027-01-10T12:00:00.000Z'};
 const future=[account,activation,later,signedConsent,mandate];
 assert.equal(evalAt(future,end).renewalState,'scheduled_contract');
 assert.throws(()=>evalAt([...future,proposal],end),/blocked/);
 assert.throws(()=>evalAt([...renewalHistory,proposal,attempt,{...attempt,id:'DEMO-SECOND-ATTEMPT',attemptRef:'DEMO-OTHER-ATT'}],end),/already recorded/);
 const automatic={...payment,collectionMode:'automatic',attemptRef:attempt.attemptRef};
 assert.throws(()=>evalAt([...renewalHistory,automatic],payment.at),/authorized collection/);
 assert.throws(()=>evalAt([...renewalHistory,proposal,attempt,{...automatic,attemptRef:'DEMO-WRONG'}],payment.at),/authorized collection/);
 const paid=evalAt([...renewalHistory,proposal,attempt,automatic],payment.at);
 assert.equal(paid.state,'active_paid');assert.equal(paid.renewalState,'payment_recorded');assert.equal(paid.grantsRealAccess,false);assert.equal(paid.actualCollectionEnabled,false);
});
test('unsigned, insufficient, expired/revoked mandate and cancellation cannot propose or debit',()=>{
 assert.equal(evalAt([account,activation,contract],end).renewalState,'awaiting_signed_consent');
 assert.equal(evalAt([account,activation,contract,signedConsent],end).renewalState,'awaiting_mandate');
 assert.throws(()=>evalAt([account,activation,contract,mandate],end),/prior valid mandate/);
 for(const change of [{explicitAuthorization:false},{accountSubject:'10000000-0000-4000-8000-000000000003'},{contractHash:'d'.repeat(64)},{signatureReportRef:''}])
  assert.throws(()=>evalAt([account,activation,contract,{...signedConsent,...change}],end));
 for(const change of [{maxAmountMinor:9999},{validUntil:end},{validFrom:'2027-01-08T12:34:56.790Z'}]){
  const h=[account,activation,contract,signedConsent,{...mandate,...change}];
  assert.equal(evalAt(h,end).renewalState,'mandate_invalid');
  assert.throws(()=>evalAt([...h,proposal],end),/blocked/);
 }
 const revokedHistory=[...renewalHistory,mandateRevocation];
 assert.equal(evalAt(revokedHistory,end).renewalState,'mandate_revoked');assert.throws(()=>evalAt([...revokedHistory,proposal],end),/blocked/);
 const stopped=[...renewalHistory,cancellation];
 assert.equal(evalAt(stopped,cancellation.at).state,'active_trial');assert.equal(evalAt(stopped,cancellation.at).renewalState,'cancelled');
 assert.equal(evalAt(stopped,end).state,'expired');assert.equal(evalAt(stopped,end).automaticRenewalProposalEligible,false);
 assert.throws(()=>evalAt([...stopped,proposal],end),/blocked/);assert.throws(()=>evalAt([...stopped,payment],payment.at),/matching accepted/);
 assert.throws(()=>evalAt([...renewalHistory,{...cancellation,at:end}],end),/before expiry/);
 assert.throws(()=>evalAt([...renewalHistory,{...cancellation,accountSubject:'10000000-0000-4000-8000-000000000003'}],end),/matching verified account/);
 const afterAttemptRevoke={...mandateRevocation,at:payment.at};
 assert.throws(()=>evalAt([...renewalHistory,proposal,attempt,afterAttemptRevoke,{...payment,collectionMode:'automatic',attemptRef:attempt.attemptRef}],payment.at),/authorized collection/);
});
