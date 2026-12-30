import {createClient} from '@supabase/supabase-js';
import {jwtVerify,SignJWT,generateKeyPair} from 'jose';
import {randomUUID} from 'node:crypto';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const isUuid=x=>typeof x==='string'&&uuid.test(x);
export class AuthBoundaryError extends Error {
  constructor(status=401){super(status===503?'Identity verification unavailable':status===403?'Access denied':'Authentication required');this.name='AuthBoundaryError';this.status=status;this.code=status===503?'AUTH_UNAVAILABLE':status===403?'AUTH_FORBIDDEN':'AUTH_REQUIRED';}
}
export function extractBearer(header){
  if(typeof header!=='string'||header.length>8192)throw new AuthBoundaryError();
  const m=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(header);
  if(!m)throw new AuthBoundaryError();
  return m[1];
}
function claimsResult(claims,{issuer,audience,maxAgeSeconds=900,now=Date.now()}){
 const t=Math.floor(now/1000);
 if(!claims||claims.iss!==issuer||
   !(claims.aud===audience||Array.isArray(claims.aud)&&claims.aud.length===1&&claims.aud[0]===audience)||
   !isUuid(claims.sub)||!isUuid(claims.session_id)||claims.role!=='authenticated'||claims.is_anonymous!==false||
   !Number.isSafeInteger(claims.exp)||!Number.isSafeInteger(claims.iat)||claims.exp<=t||claims.iat>t+5||
   claims.exp<=claims.iat||claims.exp-claims.iat>maxAgeSeconds||claims.iat<t-maxAgeSeconds||
   (claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf>t))||
   !['aal1','aal2'].includes(claims.aal))throw new AuthBoundaryError();
 // No email, app_metadata, user_metadata, roles or tenant IDs are propagated.
 return Object.freeze({subject:claims.sub,sessionId:claims.session_id,assurance:claims.aal,expiresAt:claims.exp});
}
const requireLocal=()=>{if(process.env.NODE_ENV==='production')throw new Error('Local fixture authentication disabled in production');};

/** Real cryptographic verification of short-lived local fixture tokens.
 * This is not a login endpoint, not a Supabase project and not a real-user session.
 * Keys and active sessions live solely in process memory.
 */
export async function createSyntheticAuth({subjects,maxAgeSeconds=300}={}){
 requireLocal();
 if(!Array.isArray(subjects)||!subjects.length||!subjects.every(isUuid)||!Number.isSafeInteger(maxAgeSeconds)||maxAgeSeconds<1||maxAgeSeconds>900)throw new Error('Explicit synthetic subjects and short expiry required');
 const allowed=new Set(subjects),sessions=new Map(),issuer='urn:athlyon:synthetic:'+randomUUID(),audience='authenticated';
 const {privateKey,publicKey}=await generateKeyPair('RS256',{modulusLength:2048,extractable:false});
 const kid=randomUUID();
 return Object.freeze({
  // Fixture-only test helper. No password, user real or automatic sign-up.
  async issueFixtureSession(subject,{assurance='aal1',ttlSeconds=maxAgeSeconds}={}){
   requireLocal();
   if(!allowed.has(subject)||!['aal1','aal2'].includes(assurance)||!Number.isSafeInteger(ttlSeconds)||ttlSeconds<1||ttlSeconds>maxAgeSeconds)throw new Error('Unknown synthetic subject or invalid fixture policy');
   const sessionId=randomUUID(),iat=Math.floor(Date.now()/1000),exp=iat+ttlSeconds;
   const token=await new SignJWT({session_id:sessionId,role:'authenticated',is_anonymous:false,aal:assurance})
    .setProtectedHeader({alg:'RS256',kid,typ:'JWT'}).setIssuer(issuer).setAudience(audience).setSubject(subject)
    .setIssuedAt(iat).setExpirationTime(exp).sign(privateKey);
   sessions.set(sessionId,{subject,exp});
   return {authorization:'Bearer '+token,sessionId};
  },
  revokeFixtureSession(sessionId){requireLocal();sessions.delete(sessionId);},
  async verifySession(authorization){
   requireLocal();
   const token=extractBearer(authorization);
   let verified;
   try{verified=await jwtVerify(token,publicKey,{algorithms:['RS256'],issuer,audience,requiredClaims:['iss','aud','sub','exp','iat','session_id'],maxTokenAge:maxAgeSeconds,clockTolerance:0});}
   catch{throw new AuthBoundaryError();}
   if(verified.protectedHeader.kid!==kid||verified.protectedHeader.typ!=='JWT')throw new AuthBoundaryError();
   const s=claimsResult(verified.payload,{issuer,audience,maxAgeSeconds});
   const active=sessions.get(s.sessionId);
   if(!active||active.subject!==s.subject||active.exp!==s.expiresAt)throw new AuthBoundaryError();
   return s;
  }
 });
}

/** Configuration-only official SDK adapter. Caller supplies a trusted project
 * URL and publishable key, never browser-supplied configuration. A strict
 * session-registry validator is required; getClaims alone cannot revoke a JWT.
 * No call is made by constructing this adapter.
 */
export function createSupabaseSessionVerifier({projectUrl,publishableKey,isSessionActive,maxAgeSeconds=900}={}){
 const u=new URL(projectUrl);
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/'||!u.hostname.endsWith('.supabase.co'))throw new Error('Expected explicitly configured HTTPS Supabase project URL');
 // Current publishable format only; secret/service keys rejected.
 if(typeof publishableKey!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)||typeof isSessionActive!=='function'||!Number.isSafeInteger(maxAgeSeconds)||maxAgeSeconds<60||maxAgeSeconds>3600)
   throw new Error('Publishable key, strict session lookup and short expiry required');
 const client=createClient(u.origin,publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const issuer=u.origin+'/auth/v1',audience='authenticated';
 return async authorization=>{
  const token=extractBearer(authorization);
  let claims,user;
  try {
   const a=await client.auth.getClaims(token);
   if(a.error||!a.data?.claims) {
    if(a.error?.status>=500)throw new AuthBoundaryError(503);
    throw new AuthBoundaryError();
   }
   claims=claimsResult(a.data.claims,{issuer,audience,maxAgeSeconds});
   const b=await client.auth.getUser(token);
   if(b.error||!b.data?.user) {
    if(b.error?.status>=500)throw new AuthBoundaryError(503);
    throw new AuthBoundaryError();
   }
   user=b.data.user;
   if(user.id!==claims.subject||user.is_anonymous!==false)throw new AuthBoundaryError();
   // Backend-only definitive session existence/ownership check; no client hint.
   if(await isSessionActive({subject:claims.subject,sessionId:claims.sessionId})!==true)throw new AuthBoundaryError();
   return claims;
  }catch(err){if(err instanceof AuthBoundaryError)throw err;throw new AuthBoundaryError(503);}
 };
}
