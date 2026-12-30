// Isolated fixture service: not mounted on any HTTP server or production route.
import {AuthBoundaryError,isUuid} from '../auth/session.mjs';
const local=()=>{if(process.env.NODE_ENV==='production')throw new Error('Fixture provisioning disabled in production')};
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
export function createCompanyProvisioningService({db,verifySession}={}){
 local();if(!db?.transaction||typeof verifySession!=='function')throw new Error('Trusted fixture database and verifier required');
 return Object.freeze({async provision(authorization,input){
  local();
  if(!input||Object.keys(input).length!==3||!isUuid(input.applicationId)||!isUuid(input.requestKey)||input.expectedVersion!==2)fail(400,'Exact approved fixture request required');
  const identity=await verifySession(authorization);
  if(!isUuid(identity?.subject)||!isUuid(identity?.sessionId)||identity.assurance!=='aal2'||!Number.isSafeInteger(identity.expiresAt)||identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError(403);
  try{return await db.transaction(async tx=>{
   await tx.exec('SET LOCAL ROLE athlyon_company_provision_executor; SET LOCAL search_path=athlyon_platform,pg_catalog');
   await tx.query("SELECT set_config('athlyon.platform_subject',$1,true)",[identity.subject]);
   if(identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError(403);
   const result=await tx.query('SELECT provision_company_fixture($1,$2) AS receipt',[input.applicationId,input.requestKey]);
   return result.rows[0].receipt;
  });}catch(e){if(e?.code==='42501')fail(403,'Provisioning denied');if(['23514','23505','23503'].includes(e?.code))fail(409,'Fixture provisioning conflict or unavailable approval');throw e;}
 }});
}
