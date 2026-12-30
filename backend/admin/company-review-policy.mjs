// Pure synthetic diligence policy for the existing 0043 review transaction.
// Evidence references are local fixture attestations, never Receita/GOV records.
import {createHash} from 'node:crypto';
import {inspectCnpj} from '../identity/cnpj.mjs';
import {isUuid} from '../auth/session.mjs';
export const REVIEW_POLICY_VERSION='company-review-fixture-v1';
const requirements=Object.freeze([
 ['registry_status','fixture_registry','CNPJ e situação cadastral'],
 ['company_identity','fixture_constitutive_document','Razão social e identificação empresarial'],
 ['company_address','fixture_company_address','Endereço e unidade declarados'],
 ['contact_channel','fixture_contact_confirmation','Canal de contato autorizado'],
 ['representative_identity','fixture_identity_confirmation','Identidade do representante'],
 ['representation_powers','fixture_authority_document','Poderes de representação'],
 ['declared_scope','fixture_scope_review','Escopo de unidades declarado']
]);
const snapshotKeys=['id','cnpj','legalName','tradeName','addressLine','city','region','postalCode','contactEmail','representativeName','representativeRole','declaredUnits','noticeVersion','consentAcknowledged','submittedAt'];
const ref=/^DEMO-[A-Z0-9_-]{1,70}$/,hash=/^[a-f0-9]{64}$/;
const sha=x=>createHash('sha256').update(x).digest('hex');
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const assertion=(ok,msg='Invalid review fixture fields')=>{if(!ok)throw Object.assign(new Error(msg),{status:400})};
const local=()=>{if(process.env.NODE_ENV==='production')throw new Error('Review policy fixture disabled in production')};
// A hash binds the checklist to the submitted record; not identity or external verification.
export function applicationReviewChecklist(application){
 local();assertion(object(application)&&application.synthetic===true&&isUuid(application.id)&&snapshotKeys.every(k=>Object.hasOwn(application,k)),'Synthetic application required');const cnpj=inspectCnpj(application.cnpj);assertion(cnpj&&cnpj.canonical===application.cnpj&&cnpj.canonical.startsWith('DEMO'),'Canonical synthetic CNPJ required');
 assertion(application.consentAcknowledged===true&&application.noticeVersion==='application-fixture-v1'&&Number.isSafeInteger(application.declaredUnits)&&application.declaredUnits>0,'Invalid submitted fixture');
 const applicationFingerprint=sha(JSON.stringify({policyVersion:REVIEW_POLICY_VERSION,snapshot:snapshotKeys.map(k=>[k,application[k]])}));
 return Object.freeze({synthetic:true,policyVersion:REVIEW_POLICY_VERSION,applicationId:application.id,applicationFingerprint,required:requirements.map(([checkId,source,label])=>({checkId,source,label})),evidencePersisted:false,externalCompanyVerified:false});
}
export function evaluateApplicationReview(application,evidence){
 const checklist=applicationReviewChecklist(application);assertion(exact(evidence,['policyVersion','applicationFingerprint','checks'])&&evidence.policyVersion===REVIEW_POLICY_VERSION&&evidence.applicationFingerprint===checklist.applicationFingerprint&&Array.isArray(evidence.checks)&&evidence.checks.length<=requirements.length,'Evidence must match current synthetic application');
 const records=new Map(),refs=new Set(),digests=new Set();
 for(const check of evidence.checks){
  assertion(exact(check,['checkId','source','result','evidenceRef','evidenceSha256']));const r=requirements.find(x=>x[0]===check.checkId);
  assertion(r&&r[1]===check.source&&['confirmed_fixture','divergent_fixture','unavailable_fixture'].includes(check.result)&&typeof check.evidenceRef==='string'&&ref.test(check.evidenceRef)&&typeof check.evidenceSha256==='string'&&hash.test(check.evidenceSha256)&&!records.has(check.checkId)&&!refs.has(check.evidenceRef)&&!digests.has(check.evidenceSha256),'Distinct bounded fixture evidence required');
  records.set(check.checkId,check);refs.add(check.evidenceRef);digests.add(check.evidenceSha256);
 }
 const checks=checklist.required.map(r=>{const e=records.get(r.checkId);return {...r,result:e?.result??'missing_fixture'}});
 const divergences=checks.filter(x=>x.result!=='confirmed_fixture').map(x=>({checkId:x.checkId,code:x.result}));
 const reasonCodes=[...(divergences.some(x=>x.code==='missing_fixture')?['incomplete_fixture']:[]),...(divergences.some(x=>x.code==='unavailable_fixture')?['unable_to_verify_fixture']:[]),...(divergences.some(x=>x.code==='divergent_fixture')?['not_eligible_fixture']:[])];
 // Transient digest useful for future immutable storage; deliberately not persisted
 // in 0043 (which has no evidence column). Never return raw document values.
 const evidenceDigest=sha(JSON.stringify({policyVersion:REVIEW_POLICY_VERSION,applicationFingerprint:checklist.applicationFingerprint,checks:requirements.map(([id])=>records.has(id)?Object.fromEntries(Object.keys(records.get(id)).sort().map(k=>[k,records.get(id)[k]])):null)}));
 return Object.freeze({...checklist,checks,divergences,reasonCodes,evidenceDigest,approvalAllowed:divergences.length===0,status:divergences.length===0?'ready_fixture':'review_required_fixture',provisioningScopeReady:application.declaredUnits===1&&['owner','legal_representative'].includes(application.representativeRole),externalCompanyVerified:false,realAccessEnabled:false});
}
