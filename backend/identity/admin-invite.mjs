// Local synthetic administrator-invitation control plane. No SDK, SMTP,
// public signup, actual identity, password storage, URL, ERP activation,
// trial, billing or real provider transport. Not mounted, not durable.
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {AuthBoundaryError,isUuid} from '../auth/session.mjs';
const local=()=>{if(process.env.NODE_ENV==='production')throw Error('Admin invite fixture disabled in production');};
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const ref=v=>typeof v==='string'&&/^DEMO-[A-Z0-9_-]{1,80}$/.test(v)&&!/[\p{Cc}\p{Cf}]/u.test(v);
const sha=v=>createHash('sha256').update(v).digest('hex');
const opaque=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const same=(a,b)=>isUuid(a)&&isUuid(b)&&a.toLowerCase()===b.toLowerCase();
const asISO=n=>new Date(n).toISOString();
export const ADMIN_INVITE_FIXTURE_TTL_MS=60*60*1000;
const MAX_RECORDS=1000;
const providers=new WeakSet();
function now(clock){const v=clock();if(!Number.isSafeInteger(v)||v<1||v>8.64e15-ADMIN_INVITE_FIXTURE_TTL_MS)throw Error('Invalid fixture clock');return v;}
/** Mock Auth provider with a one-time opaque token. The token is NOT a
 * password, real credential or URL. It is delivered only to an injected
 * trusted TEST callback (memory), never persisted/returned to the service.
 * The provider stores only a digest and nonsecret fixtures. */
export function createFakeAdminInviteProvider({clock=Date.now,onFixtureDelivery=()=>{},outcomes=[]}={}){
 local();if(typeof clock!=='function'||typeof onFixtureDelivery!=='function'||!Array.isArray(outcomes)||outcomes.some(x=>!['issued','unknown_after_issue','unavailable'].includes(x)))throw Error('Invalid mock provider configuration');
 const scenarios=[...outcomes],records=new Map(),contactIndex=new Map(),proofs=new Map();let issuanceCalls=0;
 const provider=Object.freeze({
  issueFixture(input){
   local();issuanceCalls++;
   if(!exact(input,['applicationId','provisioningRef','requestKey','accountSubject','recipientRef','issuedAt','expiresAt'])||!['applicationId','provisioningRef','requestKey','accountSubject'].every(k=>isUuid(input[k]))||!ref(input.recipientRef)||input.expiresAt!==input.issuedAt+ADMIN_INVITE_FIXTURE_TTL_MS||now(clock)>=input.expiresAt||records.size>=MAX_RECORDS)fail(400,'Invalid mock provider request');
   if(contactIndex.has(input.recipientRef))fail(409,'Existing fixture contact requires manual review');
   const scenario=scenarios.shift()??'issued';
   if(scenario==='unavailable')fail(503,'Mock provider unavailable');
   const providerInviteId=randomUUID(),token=randomBytes(32).toString('base64url');
   const record={...input,providerInviteId,tokenDigest:sha(token),state:'issued_fixture',redeemedAt:null,proofRef:null};
   records.set(providerInviteId,record);contactIndex.set(input.recipientRef,providerInviteId);
   // Local test callback is intentionally the only location seeing token.
   // Application/API DTOs never receive it; no network, email or URL.
   onFixtureDelivery(Object.freeze({providerInviteId,accountSubject:input.accountSubject,token}));
   if(scenario==='unknown_after_issue')fail(503,'Mock provider outcome unknown');
   return {providerInviteId,accountSubject:input.accountSubject,expiresAt:input.expiresAt};
  },
  redeemFixtureForTesting(input){
   local();
   if(!exact(input,['providerInviteId','accountSubject','token'])||!isUuid(input.providerInviteId)||!isUuid(input.accountSubject)||!opaque(input.token))fail(400,'Invalid mock invite proof');
   const r=records.get(input.providerInviteId),at=now(clock);
   if(!r||r.state!=='issued_fixture'||at<r.issuedAt||at>=r.expiresAt||!same(r.accountSubject,input.accountSubject)||!timingSafeEqual(Buffer.from(r.tokenDigest,'hex'),Buffer.from(sha(input.token),'hex')))fail(403,'Mock invite unavailable');
   // Consume once even before setup; never regenerate a token.
   r.state='redeemed_fixture';r.redeemedAt=at;r.tokenDigest=null;
   return {synthetic:true,emailConfirmedFixture:true,accountSubject:r.accountSubject};
  },
  completeSetupFixtureForTesting(input){
   local();
   if(!exact(input,['providerInviteId','accountSubject','passwordConfigured','mfaVerified'])||!isUuid(input.providerInviteId)||!isUuid(input.accountSubject)||input.passwordConfigured!==true||input.mfaVerified!==true)fail(400,'Fixture setup incomplete');
   const r=records.get(input.providerInviteId),at=now(clock);
   if(!r||!same(r.accountSubject,input.accountSubject)||!['redeemed_fixture','setup_complete_fixture'].includes(r.state)||at<r.redeemedAt||at>=r.expiresAt)fail(403,'Mock invite unavailable');
   if(r.proofRef)return {verificationRef:r.proofRef};
   r.state='setup_complete_fixture';r.proofRef=randomUUID();
   proofs.set(r.proofRef,{providerInviteId:r.providerInviteId,accountSubject:r.accountSubject,redeemedAt:r.redeemedAt,completedAt:at,emailConfirmed:true,passwordConfigured:true,mfaVerified:true});
   return {verificationRef:r.proofRef};
  },
  readVerificationFixture(verificationRef){
   local();const p=proofs.get(verificationRef);
   if(!p||records.get(p.providerInviteId)?.state!=='setup_complete_fixture')return null;
   return {...p};
  },
  revokeFixture(providerInviteId){
   local();const r=records.get(providerInviteId);if(!r)return false;
   r.state='revoked_fixture';r.tokenDigest=null;if(r.proofRef)proofs.delete(r.proofRef);return true;
  },
  statsForTesting(){local();return {issuanceCalls,records:records.size,proofs:proofs.size,externalDelivery:false};}
 });
 providers.add(provider);return provider;
}
const targetKeys=['synthetic','applicationId','reviewerSubject','provisioningRef','accountSubject','tenantId','principalId','membershipId','recipientRef','status','reviewEvidencePersisted','contactAuthorized','provisioningRecorded','ownerEnabled','realAccessEnabled'];
function validateTarget(v,applicationId){
 if(!exact(v,targetKeys)||v.synthetic!==true||!same(v.applicationId,applicationId)||!['reviewerSubject','provisioningRef','accountSubject','tenantId','principalId','membershipId'].every(k=>isUuid(v[k]))||same(v.reviewerSubject,v.accountSubject)||!ref(v.recipientRef)||v.status!=='approved_fixture'||v.reviewEvidencePersisted!==true||v.contactAuthorized!==true||v.provisioningRecorded!==true||v.ownerEnabled!==false||v.realAccessEnabled!==false)fail(409,'Approved, authorized and provisioned inactive fixture required');
 return Object.freeze({...v});
}
const fingerprint=v=>sha(JSON.stringify(targetKeys.map(k=>[k,v[k]])));
const projection=(r,at)=>{
 const status=['issued_fixture','issuing_fixture'].includes(r.status)&&at>=r.expiresAt?'expired_fixture':r.status;
 const confirmed=r.confirmedAt!==null;
 return {synthetic:true,inviteId:r.inviteId,applicationId:r.applicationId,provisioningRef:r.provisioningRef,requestKey:r.requestKey,adminSubject:r.adminSubject,accountSubject:r.accountSubject,
  providerInviteId:r.providerInviteId,issuedAt:asISO(r.issuedAt),expiresAt:asISO(r.expiresAt),status,verificationRef:r.verificationRef,
  confirmedAt:confirmed?asISO(r.confirmedAt):null,revokedAt:r.revokedAt===null?null:asISO(r.revokedAt),
  emailConfirmed:confirmed,passwordConfigured:confirmed,mfaVerified:confirmed,providerRevocationConfirmedFixture:r.providerRevocationConfirmedFixture,
  externalDelivery:false,realAccessEnabled:false,trialStarted:false,billingCreated:false,legalSignature:false};
};
/** In-memory fixture service. loadTarget and isPlatformAdmin are trusted
 * server-only read callbacks (not request data); the production equivalent
 * must persist source snapshots, transitions and idempotency transactionally.
 * No provider except the locally branded mock may be injected. */
export function createAdminInviteFixture({verifySession,loadTarget,isPlatformAdmin,provider,clock=Date.now}={}){
 local();
 if(typeof verifySession!=='function'||typeof loadTarget!=='function'||typeof isPlatformAdmin!=='function'||typeof clock!=='function'||!providers.has(provider))throw Error('Trusted local fixture services and mock provider required');
 const records=new Map(),byApplication=new Map(),byRequest=new Map();
 const auth=async authorization=>{
  local();const identity=await verifySession(authorization);
  if(!isUuid(identity?.subject)||!isUuid(identity?.sessionId)||identity.assurance!=='aal2'||!Number.isSafeInteger(identity.expiresAt)||identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError(403);
  return identity;
 };
 const admin=async authorization=>{const identity=await auth(authorization);if(await isPlatformAdmin(identity.subject)!==true)throw new AuthBoundaryError(403);return identity;};
 const current=async applicationId=>validateTarget(await loadTarget(applicationId),applicationId);
 const find=id=>{const r=records.get(id);if(!r)fail(404,'Invitation unavailable');return r;};
 const alive=identity=>{if(identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError();};
 const bound=(r,identity)=>{if(!same(r.adminSubject,identity.subject))throw new AuthBoundaryError(403);};
 return Object.freeze({
  async issue(authorization,input){
   local();if(!exact(input,['applicationId','requestKey'])||!isUuid(input.applicationId)||!isUuid(input.requestKey))fail(400,'Exact invitation request required');
   const applicationId=input.applicationId.toLowerCase(),requestKey=input.requestKey.toLowerCase();
   const identity=await admin(authorization),target=await current(applicationId);
   if(!same(identity.subject,target.reviewerSubject)||await isPlatformAdmin(identity.subject)!==true)throw new AuthBoundaryError(403);alive(identity);
   const fp=fingerprint(target),priorId=byApplication.get(applicationId),keyOwner=byRequest.get(requestKey);
   if(priorId){
    const prior=find(priorId);
    if(prior.requestKey!==requestKey||prior.targetFingerprint!==fp||!same(prior.adminSubject,identity.subject))fail(409,'Invitation request conflict');
    return projection(prior,now(clock));
   }
   if(keyOwner||records.size>=MAX_RECORDS)fail(409,'Invitation request conflict');
   const issuedAt=now(clock),expiresAt=issuedAt+ADMIN_INVITE_FIXTURE_TTL_MS,inviteId=randomUUID();
   // Reserve before invoking provider. Replay never issues a second invite,
   // including when provider response is ambiguous. Durable unique key
   // and transactional state reservation remain production work.
   const r={inviteId,applicationId,requestKey,provisioningRef:target.provisioningRef,accountSubject:target.accountSubject,adminSubject:identity.subject,targetFingerprint:fp,providerInviteId:null,issuedAt,expiresAt,status:'issuing_fixture',verificationRef:null,confirmedAt:null,revokedAt:null,providerRevocationConfirmedFixture:false};
   records.set(inviteId,r);byApplication.set(applicationId,inviteId);byRequest.set(requestKey,inviteId);
   try{
    const providerReceipt=provider.issueFixture({applicationId,provisioningRef:r.provisioningRef,requestKey,accountSubject:r.accountSubject,recipientRef:target.recipientRef,issuedAt,expiresAt});
    if(!exact(providerReceipt,['providerInviteId','accountSubject','expiresAt'])||!isUuid(providerReceipt.providerInviteId)||!same(providerReceipt.accountSubject,r.accountSubject)||providerReceipt.expiresAt!==expiresAt)throw Error('Mock provider response mismatch');
    r.providerInviteId=providerReceipt.providerInviteId;r.status='issued_fixture';
   }catch{r.status='delivery_unknown_fixture';}
   return projection(r,now(clock));
  },
  async confirm(authorization,input){
   local();if(!exact(input,['inviteId','verificationRef'])||!isUuid(input.inviteId)||!isUuid(input.verificationRef))fail(400,'Exact verified invitation receipt required');
   const actor=await auth(authorization),r=find(input.inviteId.toLowerCase());
   if(!same(actor.subject,r.accountSubject))throw new AuthBoundaryError(403);
   const target=await current(r.applicationId);alive(actor);
   if(fingerprint(target)!==r.targetFingerprint)fail(409,'Invitation source changed');
   if(r.status==='confirmed_fixture'){
    if(!same(input.verificationRef,r.verificationRef))fail(409,'Invitation confirmation conflict');
    return projection(r,now(clock));
   }
   const at=now(clock);
   if(r.status!=='issued_fixture'||at<r.issuedAt||at>=r.expiresAt)fail(409,'Invitation unavailable');
   const proof=provider.readVerificationFixture(input.verificationRef);
   if(!proof||!same(proof.providerInviteId,r.providerInviteId)||!same(proof.accountSubject,r.accountSubject)||proof.emailConfirmed!==true||proof.passwordConfigured!==true||proof.mfaVerified!==true||!Number.isSafeInteger(proof.redeemedAt)||!Number.isSafeInteger(proof.completedAt)||proof.redeemedAt<r.issuedAt||proof.completedAt<proof.redeemedAt||proof.completedAt>at||proof.completedAt>=r.expiresAt)fail(403,'Fixture identity proof unavailable');
   r.status='confirmed_fixture';r.verificationRef=input.verificationRef;r.confirmedAt=at;
   return projection(r,at);
  },
  async revoke(authorization,input){
   local();if(!exact(input,['inviteId'])||!isUuid(input.inviteId))fail(400,'Exact invitation request required');
   const identity=await admin(authorization),r=find(input.inviteId.toLowerCase());bound(r,identity);alive(identity);
   if(r.status==='revoked_fixture')return projection(r,now(clock));
   // Local revocation denies future confirmations. It does not revoke
   // actual Auth sessions, and an unknown provider cannot be claimed revoked.
   r.providerRevocationConfirmedFixture=r.providerInviteId!==null&&provider.revokeFixture(r.providerInviteId)===true;
   r.status='revoked_fixture';r.revokedAt=now(clock);return projection(r,r.revokedAt);
  },
  async get(authorization,inviteId){
   local();if(!isUuid(inviteId))fail(400,'Invalid invite identifier');
   const identity=await admin(authorization),r=find(inviteId.toLowerCase());bound(r,identity);alive(identity);return projection(r,now(clock));
  }
 });
}
// Intentionally no live Supabase adapter: Admin invitation needs protected
// server credential + permitted dedicated project + delivery/homologation.
// This flag is never flipped by environment variables or browser input.
export function supabaseAdminInviteReadiness(){return {enabled:false,providerConfigured:false,externalDelivery:false,blockers:['dedicated_auth_project_not_validated','admin_secret_scope_not_authorized','sender_domain_not_verified','durable_outbox_and_liveness_not_validated','managed_invite_homologation_required']};}
