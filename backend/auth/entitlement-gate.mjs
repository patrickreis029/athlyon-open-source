// Contract for a future mandatory entitlement check behind createAuthAdapter.
// Only a trusted, freshly queried server repository may supply these records.
// This module does not persist evidence, verify GOV.BR/banking signatures, issue
// licenses, accept a client's claimed status or connect to any provider.
// Adapter integration remains local-only until authoritative storage, review,
// TLS, session verification and production readiness are independently approved.
import {inspectCnpj} from '../identity/cnpj.mjs';
import {AuthBoundaryError,isUuid} from './session.mjs';
const TRIAL_MS=168*60*60*1000;
const FRESH_MS=30000;
const ref=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{3,127}$/.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const count=x=>Number.isSafeInteger(x)&&x>0;
const exact=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function timestamp(x){
 if(typeof x!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x))return NaN;
 const t=Date.parse(x);return Number.isFinite(t)&&new Date(t).toISOString()===x?t:NaN;
}
const validT=t=>Number.isFinite(t);
const decision=(allowed,reason,validUntil=null)=>Object.freeze({allowed,reason,validUntil});
const denied=reason=>decision(false,reason);
const approvedKeys=['candidateRef','status','approvedAt','reviewRef'];
const verifiedKeys=['candidateRef','subjectId','status','createdByAdminId','adminProvisioningRef','createdAt','inviteAcceptanceRef','inviteAcceptedAt','verifiedAt','verificationRef'];
const signatureKeys=['candidateRef','subjectId','status','verifiedAt','authorityRef','reportRef','representationMode','contractHash','contractVersion'];
const trialKeys=['activationRef','activatedAt','endsAt','termsHash','termsVersion','termsAcceptanceRef','cancelledAt'];
const paidKeys=['status','contract','receipt','mandate'];
const contractKeys=['status','contractRef','obligationRef','scopeUnitId','cnpj','documentHash','version','acceptedAt','amountMinor','currency','validFrom','validUntil'];
const receiptKeys=['status','receiptRef','officialEvidenceRef','obligationRef','scopeUnitId','cnpj','documentHash','amountMinor','currency','confirmedAt','collectionMode'];
const mandateKeys=['status','mandateRef','officialEvidenceRef','signedConsentRef','signatureReportRef','authorityRef','subjectId','documentHash','version','consentVerifiedAt','mandateVerifiedAt','validFrom','validUntil','maxAmountMinor','currency','revokedAt'];
const snapshotKeys=['tenantId','unitId','companyId','cnpj','revision','observedAt','source','operationalStatus','candidate','account','signature','trial','paid'];
function verifyTrial(s,now){
 const c=s.candidate,a=s.account,g=s.signature,t=s.trial;
 if(!exact(c,approvedKeys)||!exact(a,verifiedKeys)||!exact(g,signatureKeys)||!exact(t,trialKeys))return null;
 if(c.status!=='approved'||a.status!=='verified'||g.status!=='verified'||g.representationMode!=='individual_owner_authorized'||
    !ref(c.candidateRef)||!ref(c.reviewRef)||a.candidateRef!==c.candidateRef||!isUuid(a.subjectId)||!isUuid(a.createdByAdminId)||!ref(a.adminProvisioningRef)||!ref(a.inviteAcceptanceRef)||!ref(a.verificationRef)||g.candidateRef!==c.candidateRef||g.subjectId!==a.subjectId||
    !ref(g.authorityRef)||!ref(g.reportRef)||!hash(g.contractHash)||!count(g.contractVersion)||!ref(t.activationRef)||!ref(t.termsAcceptanceRef)||
    t.termsHash!==g.contractHash||t.termsVersion!==g.contractVersion)return null;
 const [approval,created,invited,account,signature,activation,expiry]=[c.approvedAt,a.createdAt,a.inviteAcceptedAt,a.verifiedAt,g.verifiedAt,t.activatedAt,t.endsAt].map(timestamp);
 if(![approval,created,invited,account,signature,activation,expiry].every(validT)||!(approval<=created&&created<=invited&&invited<=account&&account<=signature&&signature<=activation&&activation<=now&&expiry===activation+TRIAL_MS))return null;
 let cancelled=null;
 if(t.cancelledAt!==null){
  cancelled=timestamp(t.cancelledAt);
  if(!validT(cancelled)||cancelled<activation||cancelled>=expiry||cancelled>now)return null;
 }
 return{activation,expiry,cancelled,ownerSubject:a.subjectId};
}
function verifyPaid(s,trial,now){
 const p=s.paid;
 if(!exact(p,paidKeys)||p.status!=='active'||!exact(p.contract,contractKeys)||!exact(p.receipt,receiptKeys))return null;
 const c=p.contract,r=p.receipt;
 if(c.status!=='accepted'||r.status!=='confirmed'||!ref(c.contractRef)||!ref(c.obligationRef)||!ref(r.receiptRef)||!ref(r.officialEvidenceRef)||
    c.scopeUnitId!==s.unitId||r.scopeUnitId!==s.unitId||c.cnpj!==s.cnpj||r.cnpj!==s.cnpj||!hash(c.documentHash)||!count(c.version)||
    r.obligationRef!==c.obligationRef||r.documentHash!==c.documentHash||!count(c.amountMinor)||r.amountMinor!==c.amountMinor||c.currency!=='BRL'||r.currency!==c.currency)return null;
 const [accepted,from,until,confirmed]=[c.acceptedAt,c.validFrom,c.validUntil,r.confirmedAt].map(timestamp);
 if(![accepted,from,until,confirmed].every(validT)||accepted<trial.activation||accepted>confirmed||
    from<trial.expiry||from<accepted||until<=from||confirmed<trial.expiry||confirmed>now||confirmed>=until)return null;
 if(r.collectionMode==='automatic'){
  const m=p.mandate;
  if(!exact(m,mandateKeys)||!['verified','revoked'].includes(m.status)||!ref(m.mandateRef)||!ref(m.officialEvidenceRef)||!ref(m.signedConsentRef)||
     !ref(m.signatureReportRef)||!ref(m.authorityRef)||m.subjectId!==trial.ownerSubject||m.documentHash!==c.documentHash||m.version!==c.version||
     !count(m.maxAmountMinor)||m.maxAmountMinor<c.amountMinor||m.currency!==c.currency)return null;
  const [consent,verified,mFrom,mUntil]=[m.consentVerifiedAt,m.mandateVerifiedAt,m.validFrom,m.validUntil].map(timestamp);
  if(![consent,verified,mFrom,mUntil].every(validT)||consent<accepted||verified<consent||verified>=trial.expiry||
     mUntil<=mFrom||confirmed<mFrom||confirmed>=mUntil||confirmed<from)return null;
  if(m.revokedAt===null){if(m.status!=='verified')return null;}
  else {
   const revoked=timestamp(m.revokedAt);
   // Revocation blocks new charges. A prior, lawfully confirmed paid cycle
   // stays covered until expiry unless settlement is separately reversed.
   if(m.status!=='revoked'||!validT(revoked)||revoked<=confirmed||revoked>now)return null;
  }
 }else if(r.collectionMode==='manual'){
  if(p.mandate!==null)return null;
 }else return null;
 return{start:Math.max(from,confirmed),until};
}
/**
 * Pure gate decision over one unit. A shape or state mismatch is always a
 * denial, not a partial grant. No sensitive evidence in the returned reason.
 * The caller must obtain a real authoritative record, not set a source label
 * on client data; a source string is only schema/version separation.
 */
export function evaluateEntitlementGate(snapshot,scope,asOf){
 if(process.env.NODE_ENV==='production')return denied('gate_not_activated');
 const now=timestamp(asOf);
 if(!validT(now)||!exact(scope,['tenantId','unitId'])||!isUuid(scope.tenantId)||!isUuid(scope.unitId))return denied('invalid_scope_or_clock');
 if(!exact(snapshot,snapshotKeys)||snapshot.source!=='authoritative_entitlement_repository_v1'||
    snapshot.tenantId!==scope.tenantId||snapshot.unitId!==scope.unitId||!isUuid(snapshot.companyId)||!count(snapshot.revision))return denied('entitlement_unavailable');
 const cnpj=inspectCnpj(snapshot.cnpj);
 if(!cnpj||cnpj.canonical!==snapshot.cnpj)return denied('entitlement_unavailable');
 const observed=timestamp(snapshot.observedAt);
 if(!validT(observed)||observed>now||now-observed>FRESH_MS)return denied('stale_entitlement');
 if(snapshot.operationalStatus!=='enabled')return denied('operational_status_denied');
 const trial=verifyTrial(snapshot,observed);
 if(!trial)return denied('trial_evidence_unavailable');
 if(now<trial.expiry)return snapshot.paid===null?decision(true,'active_trial',snapshot.trial.endsAt):denied('unexpected_paid_evidence_during_trial');
 if(trial.cancelled!==null)return denied('trial_cancelled');
 const paid=verifyPaid(snapshot,trial,observed);
 if(!paid)return denied('paid_coverage_unavailable');
 if(now<paid.start||now>=paid.until)return denied('paid_coverage_outside_interval');
 return decision(true,'active_paid',new Date(paid.until).toISOString());
}
/**
 * Separate local wrapper around the EXISTING verified authentication adapter.
 * The loader must read real authoritative entitlement state in the SAME scoped
 * transaction, using a reviewed least-privilege repository; this is not wired.
 * Network requests need exact inventory of authorized units, and each must
 * pass. No network fallback to the first unit. No entitlement header/body.
 */
export function createEntitlementGate({adapter,loadEntitlement,clock=()=>new Date().toISOString()}={}){
 if(process.env.NODE_ENV==='production')throw new Error('Entitlement gate integration unavailable in production pending authoritative repository review');
 if(!adapter?.withVerifiedContext||typeof loadEntitlement!=='function'||typeof clock!=='function')throw new Error('Trusted auth and entitlement repository required');
 return Object.freeze({
  async withVerifiedContext(authorization,route,callback,options={}){
   if(process.env.NODE_ENV==='production')throw new Error('Entitlement gate integration unavailable in production pending authoritative repository review');
   if(typeof callback!=='function')throw new Error('Trusted operation required');
   return adapter.withVerifiedContext(authorization,route,async(tx,context,auth)=>{
    let snapshots,units,now;
    try{
     if(!isUuid(context.tenantId)||!isUuid(context.actorId))throw new Error();
     if(context.unitId!==undefined){if(!isUuid(context.unitId))throw new Error();units=[context.unitId]}
     else{
      if(!auth?.owner||options.allowTenantScope!==true)throw new Error();
      if(options.networkReadOnly!==true)throw new Error(); // explicit trusted caller declaration
      const inventory=await tx.query('SELECT id FROM unit WHERE tenant_id=$1 ORDER BY id',[context.tenantId]);
      units=inventory.rows.map(r=>r.id);
     }
     if(!Array.isArray(units)||!units.length||units.length>10000||units.some(u=>!isUuid(u))||new Set(units).size!==units.length)throw new Error();
     snapshots=[];
     for(const unitId of units)snapshots.push(await loadEntitlement(tx,Object.freeze({...context,unitId}),auth));
     now=clock();
    }catch{throw new AuthBoundaryError(503)}
    const decisions=snapshots.map((record,i)=>evaluateEntitlementGate(record,{tenantId:context.tenantId,unitId:units[i]},now));
    if(decisions.some(x=>!x.allowed))throw new AuthBoundaryError(403);
    // A network read must not combine divergent trial starts for the same
    // company/CNPJ. Global uniqueness across requests still belongs to the
    // future authoritative transactional repository.
    const companies=new Map();
    for(const s of snapshots){
     const identity=JSON.stringify([s.companyId,s.candidate.candidateRef,s.account.subjectId,s.signature.reportRef,s.trial.activationRef,s.trial.activatedAt,s.trial.endsAt,s.trial.cancelledAt]);
     if(companies.has(s.cnpj)&&companies.get(s.cnpj)!==identity)throw new AuthBoundaryError(403);
     companies.set(s.cnpj,identity);
    }
    const value=await callback(tx,context,auth);
    if(context.unitId===undefined){
     // Additional local guard against a unit added during this read. A real
     // network integration must also use a stable transaction snapshot to
     // prevent a concurrent phantom; no external effects in callback.
     const inventory=await tx.query('SELECT id FROM unit WHERE tenant_id=$1 ORDER BY id',[context.tenantId]);
     if(JSON.stringify(inventory.rows.map(r=>r.id))!==JSON.stringify(units))throw new AuthBoundaryError(403);
    }
    return value;
   },options);
  }
 });
}
