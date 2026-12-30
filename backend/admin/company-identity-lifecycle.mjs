// Administrative receipt history. Local synthetic only, no auth provider calls.
import {AuthBoundaryError,isUuid} from '../auth/session.mjs';
const local=()=>{if(process.env.NODE_ENV==='production')throw new Error('Identity lifecycle fixture disabled in production')};
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const states=['invited','revoked','accepted','identity_reviewed','signature_pending','activation_pending'];
const boundary={synthetic:true,actualLoginCreated:false,ownerEnabled:false,realAccessEnabled:false,trialStarted:false,billingCreated:false,identityVerified:false,officialSignatureVerified:false,contractAccepted:false};
const receipt=r=>({...boundary,id:r.id,applicationId:r.application_id,reviewerId:r.reviewer_id,requestKey:r.request_key,version:r.sequence,state:r.state,previousEvidenceRef:r.previous_evidence_ref,evidenceRef:r.evidence_ref,evidenceSha256:r.evidence_sha256,createdAt:new Date(r.created_at).toISOString()});
export function createCompanyIdentityLifecycleService({db,verifySession}={}){
 local();if(!db?.transaction||typeof verifySession!=='function')throw new Error('Trusted fixture transaction and verifier required');
 const scoped=async(authorization,run)=>{
  local();const identity=await verifySession(authorization);
  if(!isUuid(identity?.subject)||!isUuid(identity?.sessionId)||identity.assurance!=='aal2'||!Number.isSafeInteger(identity.expiresAt)||identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError(403);
  return db.transaction(async tx=>{
   await tx.exec('SET LOCAL ROLE athlyon_platform_admin; SET LOCAL search_path=athlyon_platform,pg_catalog');
   await tx.query("SELECT set_config('athlyon.platform_subject',$1,true)",[identity.subject]);
   const r=await tx.query('SELECT id FROM admin_principal WHERE auth_subject=$1 AND enabled',[identity.subject]);
   if(r.rows.length!==1||identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError(403);
   return run(tx,r.rows[0].id);
  });
 };
 const available=async(tx,id)=>{
  const r=await tx.query(`SELECT p.application_id FROM company_provisioning_fixture p
   JOIN company_application_assessment_fixture a ON a.application_id=p.application_id AND a.outcome='approved_fixture' AND a.complete
   JOIN company_application_review_fixture r ON r.application_id=p.application_id AND r.reviewer_id=a.reviewer_id AND r.decision=a.outcome AND r.company_checks_fixture_complete
   JOIN athlyon.principal pi ON pi.id=p.principal_id AND NOT pi.enabled
   JOIN athlyon.membership m ON m.tenant_id=p.tenant_id AND m.id=p.membership_id AND m.principal_id=p.principal_id AND m.role_name='owner' AND NOT m.enabled
   WHERE p.application_id=$1`,[id]);
  if(r.rows.length!==1)fail(409,'Inactive provisioned identity and persisted approval required');
 };
 return Object.freeze({
  history(authorization,id){if(!isUuid(id))fail(400,'Invalid application');return scoped(authorization,async tx=>{await available(tx,id);const items=(await tx.query('SELECT * FROM company_identity_event_fixture WHERE application_id=$1 ORDER BY sequence',[id])).rows.map(receipt);return {...boundary,applicationId:id,state:items.at(-1)?.state??'provisioned',version:items.at(-1)?.version??0,items};})},
  async append(authorization,id,input){
   if(!isUuid(id)||!exact(input,['requestKey','expectedVersion','state','previousEvidenceRef','evidenceRef','evidenceSha256'])||!isUuid(input.requestKey)||!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<0||input.expectedVersion>99||!states.includes(input.state)||!(input.previousEvidenceRef===null||isUuid(input.previousEvidenceRef))||!isUuid(input.evidenceRef)||typeof input.evidenceSha256!=='string'||!(/^[a-f0-9]{64}$/).test(input.evidenceSha256))fail(400,'Invalid identity fixture receipt');
   const i={...input,requestKey:input.requestKey.toLowerCase(),evidenceRef:input.evidenceRef.toLowerCase(),previousEvidenceRef:input.previousEvidenceRef?.toLowerCase()??null};
   try{return await scoped(authorization,async(tx,reviewer)=>{
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('company-identity-lifecycle:'||$1::uuid::text,0))",[id]);await available(tx,id);
    const existing=(await tx.query('SELECT * FROM company_identity_event_fixture WHERE application_id=$1 AND request_key=$2',[id,i.requestKey])).rows[0];
    if(existing){if(existing.reviewer_id!==reviewer||existing.expected_version!==i.expectedVersion||existing.state!==i.state||existing.previous_evidence_ref!==i.previousEvidenceRef||existing.evidence_ref!==i.evidenceRef||existing.evidence_sha256!==i.evidenceSha256)fail(409,'Receipt replay conflict');return receipt(existing)}
    const r=await tx.query('INSERT INTO company_identity_event_fixture(application_id,reviewer_id,request_key,expected_version,state,previous_evidence_ref,evidence_ref,evidence_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[id,reviewer,i.requestKey,i.expectedVersion,i.state,i.previousEvidenceRef,i.evidenceRef,i.evidenceSha256]);return receipt(r.rows[0]);
   });}catch(e){if(['23514','23505','23503'].includes(e?.code))fail(409,'Invalid or conflicting fixture transition');if(e?.code==='42501')fail(403,'Administrative receipt denied');throw e;}
  }
 });
}
