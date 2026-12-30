import {AuthBoundaryError,isUuid} from './session.mjs';

function validateScope(route){
 if(!route||!isUuid(route.tenantId)||(route.unitId!==undefined&&!isUuid(route.unitId)))throw new AuthBoundaryError(403);
 // Tenant and unit are request targets, never authority. No role or actor input.
 return {tenantId:route.tenantId,...(route.unitId?{unitId:route.unitId}:{})};
}

/** Runs through one private lookup role then ordinary DB transaction/RLS.
 * db.transaction is used only here for a fixed parameterized identity lookup.
 * Caller only supplies verified session adapter and target ids.
 */
export function createAuthAdapter({db,verifySession}={}){
 if(!db?.transaction||!db?.withContext||typeof verifySession!=='function')throw new Error('DB and trusted session verifier required');
 return Object.freeze({
  async withVerifiedContext(authorization,route,callback,{requireAal2=false,allowTenantScope=false}={}){
   if(typeof callback!=='function')throw new Error('Trusted operation required');
   const scope=validateScope(route);
   if(!scope.unitId&&!allowTenantScope)throw new AuthBoundaryError(403);
   const identity=await verifySession(authorization);
   if(!isUuid(identity?.subject)||!isUuid(identity?.sessionId)||!['aal1','aal2'].includes(identity?.assurance)||!Number.isSafeInteger(identity?.expiresAt)||identity.expiresAt<=Math.floor(Date.now()/1000))
    throw new AuthBoundaryError();
   if(requireAal2&&identity.assurance!=='aal2')throw new AuthBoundaryError(403);
   let actorId;
   try{
    actorId=await db.transaction(async tx=>{
     await tx.exec('SET LOCAL ROLE athlyon_auth_lookup; SET LOCAL search_path=athlyon,pg_catalog');
     await tx.query("SELECT set_config('athlyon.verified_subject',$1,true),set_config('athlyon.tenant',$2,true),set_config('athlyon.unit',$3,true)",[identity.subject,scope.tenantId,scope.unitId??'']);
     const p=await tx.query('SELECT id FROM principal WHERE auth_subject=$1 AND enabled',[identity.subject]);
     if(p.rows.length!==1)return null;
     const m=await tx.query('SELECT role_name,unit_id FROM membership WHERE tenant_id=$1 AND principal_id=$2 AND enabled',[scope.tenantId,p.rows[0].id]);
     if(!m.rows.length||!scope.unitId&&!m.rows.some(x=>x.role_name==='owner'&&x.unit_id===null))return null;
     return p.rows[0].id;
    });
   }catch{throw new AuthBoundaryError(503);}
   if(!actorId)throw new AuthBoundaryError(403);
   const context={...scope,actorId};
   // RLS re-checks live tenant/unit membership. Reconfirm immutable mapping in
   // transaction, authorization is derived only from current database roles.
   return db.withContext(context,async tx=>{
    if(identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError();
    const p=await tx.query('SELECT id FROM principal WHERE id=$1 AND auth_subject=$2 AND enabled',[actorId,identity.subject]);
    if(p.rows.length!==1)throw new AuthBoundaryError(403);
    const roles=(await tx.query('SELECT role_name,unit_id FROM membership WHERE tenant_id=$1 AND principal_id=$2 AND enabled AND ($3::uuid IS NULL OR unit_id IS NULL OR unit_id=$3)',[scope.tenantId,actorId,scope.unitId??null])).rows;
    const owner=roles.some(x=>x.role_name==='owner'&&x.unit_id===null);
    if(!roles.length||!scope.unitId&&!owner)throw new AuthBoundaryError(403);
    const auth=Object.freeze({assurance:identity.assurance,owner});
    return callback(tx,Object.freeze(context),auth);
   });
  }
 });
}
