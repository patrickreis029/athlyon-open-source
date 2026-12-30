// Separate local-only, signed synthetic invitation endpoint. No real identity
// issuance, delivery, public registration, password, URL token or owner grant.
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {AuthBoundaryError,isUuid} from './session.mjs';
import {createAuthAdapter} from './adapter.mjs';
import {body,respond,failure,fail,uuid} from '../api/http.ts';
const dto=r=>({id:r.id,unitId:r.unit_id,profileId:r.profile_id,status:r.status==='pending'&&new Date(r.expires_at)<=new Date()?'expired':r.status,expiresAt:r.expires_at,acceptedAt:r.accepted_at,membershipId:r.membership_id,synthetic:true});
const owned=(r,principal)=>({...dto(r),targetPrincipalId:r.target_principal_id,requestRef:r.request_ref,inviterId:principal});
const parseIdentity=identity=>{if(!isUuid(identity?.subject)||!isUuid(identity?.sessionId)||identity.assurance!=='aal2'||!Number.isSafeInteger(identity.expiresAt)||identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError(403);return identity};
async function accept(db,verifySession,authorization,{tenantId,unitId,id}){
 const identity=parseIdentity(await verifySession(authorization));
 return db.transaction(async tx=>{
  await tx.exec('SET LOCAL ROLE athlyon_invite_acceptor; SET LOCAL search_path=athlyon,pg_catalog');
  await tx.query("SELECT set_config('athlyon.verified_subject',$1,true),set_config('athlyon.verified_session',$2,true),set_config('athlyon.tenant',$3,true),set_config('athlyon.unit',$4,true)",[identity.subject,identity.sessionId,tenantId,unitId]);
  const p=(await tx.query('SELECT id FROM principal WHERE auth_subject=$1 AND enabled',[identity.subject])).rows[0];
  if(!p||identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError(403);
  await tx.query("SELECT set_config('athlyon.actor',$1,true)",[p.id]);
  const memberId=randomUUID();
  const result=(await tx.query("UPDATE team_bound_invite SET status='accepted',accepted_at=now(),accepted_session_id=$4,membership_id=$5 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND status='pending' AND expires_at>now() RETURNING *",[tenantId,unitId,id,identity.sessionId,memberId])).rows[0];
  if(!result)throw new AuthBoundaryError(403); // indistinguishable expired/revoked/wrong scope
  await tx.query("INSERT INTO membership(tenant_id,id,unit_id,principal_id,role_name,profile_id) VALUES($1,$2,$3,$4,'custom',$5)",[tenantId,memberId,unitId,p.id,result.profile_id]);
  return dto(result);
 });
}
export async function startVerifiedTeamInviteApi({db,verifySession,port=0}={}){
 if(process.env.NODE_ENV==='production')throw new Error('Verified invitation fixture unavailable in production');
 if(!db?.transaction||typeof verifySession!=='function'||!Number.isInteger(port)||port<0||port>65535)throw new Error('Fixture configuration required');
 const adapter=createAuthAdapter({db,verifySession});
 async function handle(req,res){
  if(req.headers['x-demo-session']!==undefined)throw new AuthBoundaryError();
  const url=new URL(req.url,'http://127.0.0.1'),r=url.pathname.match(/^\/api\/v1\/tenants\/([^/]+)\/units\/([^/]+)\/bound-invites(?:\/([^/]+)(?:\/(accept|revoke))?)?$/);
  if(!r)return respond(res,404,{error:'Route unavailable'});
  const [,tenantId,unitId,id,action]=r;
  if(!isUuid(tenantId)||!isUuid(unitId)||(id&&!isUuid(id))||url.search)fail(400,'Invalid target');
  if(req.method==='POST'&&id&&action==='accept'){await body(req,[]);return respond(res,200,await accept(db,verifySession,req.headers.authorization,{tenantId,unitId,id}))}
  if(!(req.method==='POST'&&(!id||action==='revoke')||req.method==='GET'&&id&&!action))return respond(res,404,{error:'Route unavailable'});
  const x=req.method==='POST'?await body(req,id?[]:['targetPrincipalId','profileId','requestRef']):{};
  const value=await adapter.withVerifiedContext(req.headers.authorization,{tenantId},async(tx,c,auth)=>{
   if(!auth.owner)throw new AuthBoundaryError(403);
   if(!id){
    const target=uuid(x.targetPrincipalId,'targetPrincipalId'),profile=uuid(x.profileId,'profileId'),ref=uuid(x.requestRef,'requestRef');
    const created=(await tx.query("INSERT INTO team_bound_invite(tenant_id,id,unit_id,profile_id,target_principal_id,inviter_id,request_ref) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(tenant_id,unit_id,request_ref) DO NOTHING RETURNING *",[tenantId,randomUUID(),unitId,profile,target,c.actorId,ref])).rows[0];
    const existing=created??(await tx.query("SELECT * FROM team_bound_invite WHERE tenant_id=$1 AND unit_id=$2 AND request_ref=$3",[tenantId,unitId,ref])).rows[0];
    if(!existing||existing.target_principal_id!==target||existing.profile_id!==profile||existing.inviter_id!==c.actorId)fail(409,'Conflicting invitation reference');
    return owned(existing,c.actorId);
   }
   if(action==='revoke'){
    const revoked=(await tx.query("UPDATE team_bound_invite SET status='revoked' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND status='pending' RETURNING *",[tenantId,unitId,id])).rows[0];
    if(!revoked)throw new AuthBoundaryError(403);return owned(revoked,revoked.inviter_id);
   }
   const found=(await tx.query("SELECT * FROM team_bound_invite WHERE tenant_id=$1 AND unit_id=$2 AND id=$3",[tenantId,unitId,id])).rows[0];
   if(!found)throw new AuthBoundaryError(403);return owned(found,found.inviter_id);
  },{requireAal2:true,allowTenantScope:true});
  return respond(res,id?200:201,value);
 }
 const server=createServer((req,res)=>handle(req,res).catch(e=>e instanceof AuthBoundaryError?respond(res,e.status,{error:'Invitation unavailable',synthetic:true}):failure(res,e)));
 server.headersTimeout=5000;server.requestTimeout=10000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.off('error',reject);resolve()})});
 return{server,close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}
