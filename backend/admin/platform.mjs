import {randomUUID} from 'node:crypto';
import {AuthBoundaryError,isUuid} from '../auth/session.mjs';
import {createCandidateOnboardingActions} from './candidate-onboarding.mjs';
const localOnly=()=>{if(process.env.NODE_ENV==='production')throw new Error('Platform fixture service unavailable in production');};
const statuses=new Set(['draft','ready_for_review','paused','archived']);
const readiness=new Set(['not_configured','requirements_reviewed','awaiting_homologation']);
const modules=new Set(['students','plans','finance','crm','agenda','inventory','training','operations','team','integrations','api','webhooks']);
const allowedFields=new Set(['localStatus','modules','billingReadiness']);
export class PlatformRequestError extends Error {
 constructor(status,message){super(message);this.status=status;}
}
export async function seedPlatformFixture(db,subject){
 localOnly();
 if(!isUuid(subject))throw new Error('Explicit synthetic platform admin subject required');
 // Trusted fixture creation, not a route. Separate identity; even a gym
 // principal must not be silently enrolled in the control plane.
 const id=randomUUID();
 await db.transaction(async tx=>{
   if((await tx.query('SELECT id FROM athlyon.principal WHERE auth_subject=$1',[subject])).rows.length)throw new Error('Platform fixture must have distinct subject');
   await tx.query('INSERT INTO athlyon_platform.admin_principal(id,auth_subject) VALUES($1,$2)',[id,subject]);
   await tx.exec('SET LOCAL ROLE athlyon_platform_admin; SET LOCAL search_path=athlyon_platform,pg_catalog');
   await tx.query("SELECT set_config('athlyon.platform_subject',$1,true)",[subject]);
   await tx.query('INSERT INTO organization_control(tenant_id) SELECT id FROM athlyon.tenant ON CONFLICT DO NOTHING');
 });
 return id;
}
const dto=r=>({tenantId:r.tenant_id,name:r.name,unitCount:Number(r.unit_count),localStatus:r.local_status,modules:r.modules,billingReadiness:r.billing_readiness,version:Number(r.version),updatedAt:r.updated_at});
const SELECT=`SELECT t.id AS tenant_id,t.name,(SELECT count(*) FROM athlyon.unit u WHERE u.tenant_id=t.id) unit_count,
 c.local_status,c.modules,c.billing_readiness,c.version,c.updated_at FROM athlyon.tenant t JOIN organization_control c ON c.tenant_id=t.id`;
export function createPlatformService({db,verifySession}={}){
 localOnly();
 if(!db?.transaction||typeof verifySession!=='function')throw new Error('Local DB and trusted signed-session verifier required');
 async function scoped(authorization,callback){
  localOnly();
  const identity=await verifySession(authorization);
  if(!isUuid(identity?.subject)||!isUuid(identity?.sessionId)||identity?.assurance!=='aal2'||!Number.isSafeInteger(identity?.expiresAt)||identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError(403);
  return db.transaction(async tx=>{
   await tx.exec('SET LOCAL ROLE athlyon_platform_admin; SET LOCAL search_path=athlyon_platform,pg_catalog');
   await tx.query("SELECT set_config('athlyon.platform_subject',$1,true)",[identity.subject]);
   const auth=await tx.query('SELECT id FROM admin_principal WHERE auth_subject=$1 AND enabled',[identity.subject]);
   if(auth.rows.length!==1)throw new AuthBoundaryError(403);
   if(identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError();
   return callback(tx);
  });
 }
 function validateTenant(id){if(!isUuid(id))throw new PlatformRequestError(400,'Invalid organization');}
 return Object.freeze({
  ...createCandidateOnboardingActions(scoped,PlatformRequestError),
  list:authorization=>scoped(authorization,async tx=>({synthetic:true,items:(await tx.query(SELECT+' ORDER BY t.id LIMIT 100')).rows.map(dto)})),
  update:(authorization,tenantId,expectedVersion,input)=>{
   validateTenant(tenantId);
   if(!Number.isSafeInteger(expectedVersion)||expectedVersion<1)throw new PlatformRequestError(428,'Expected version required');
   if(!input||typeof input!=='object'||Array.isArray(input)||!Object.keys(input).length||Object.keys(input).some(x=>!allowedFields.has(x)))throw new PlatformRequestError(400,'Invalid control fields');
   if(Object.hasOwn(input,'localStatus')&&!statuses.has(input.localStatus)||Object.hasOwn(input,'billingReadiness')&&!readiness.has(input.billingReadiness)||
    Object.hasOwn(input,'modules')&&(!Array.isArray(input.modules)||input.modules.length>12||input.modules.some(x=>!modules.has(x))||new Set(input.modules).size!==input.modules.length))throw new PlatformRequestError(400,'Invalid control value');
   return scoped(authorization,async tx=>{
    const prior=(await tx.query('SELECT local_status,modules,billing_readiness,version FROM organization_control WHERE tenant_id=$1',[tenantId])).rows[0];
    if(!prior)throw new PlatformRequestError(404,'Organization not found');
    if(Number(prior.version)!==expectedVersion)throw new PlatformRequestError(412,'Version conflict');
    const updated=await tx.query('UPDATE organization_control SET local_status=$3,modules=$4,billing_readiness=$5 WHERE tenant_id=$1 AND version=$2 RETURNING version',[tenantId,expectedVersion,input.localStatus??prior.local_status,input.modules??prior.modules,input.billingReadiness??prior.billing_readiness]);
    if(updated.rows.length!==1)throw new PlatformRequestError(412,'Version conflict');
    return {synthetic:true,...dto((await tx.query(SELECT+' WHERE t.id=$1',[tenantId])).rows[0])};
   });
  },
  history:(authorization,tenantId)=>{
   validateTenant(tenantId);
   return scoped(authorization,async tx=>({synthetic:true,items:(await tx.query('SELECT id,tenant_id,admin_id,action,local_status,billing_readiness,modules,version,occurred_at FROM control_audit WHERE tenant_id=$1 ORDER BY id DESC LIMIT 100',[tenantId])).rows.map(r=>({id:String(r.id),tenantId:r.tenant_id,adminId:r.admin_id,action:r.action,localStatus:r.local_status,billingReadiness:r.billing_readiness,modules:r.modules,version:Number(r.version),occurredAt:r.occurred_at}))}));
  }
 });
}
