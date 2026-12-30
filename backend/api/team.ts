// Local personnel-management commands. All recipients and actors are fixtures;
// no sending messages, identity creation, real invitations or authentication.
import {randomUUID} from 'node:crypto';
import {fail,string,uuid} from './http.ts';
import type {Context,Tx,Row} from './domain.ts';
export const teamKinds=new Set(['team-profiles','team-members','team-invites','team-candidates','team-permissions','team-audit']);
export const teamFields:Record<string,string[]>={
  'team-profiles':['name','permissions'],
  'team-members':['principalId','profileId'],
  'team-invites':['recipientRef','profileId']
};
const asDate=(value:unknown)=>value instanceof Date?value.toISOString():String(value);
const base=(r:Row)=>({id:r.id,tenantId:r.tenant_id,unitId:r.unit_id});
const profile=(r:Row)=>({...base(r),name:r.name,permissions:r.permissions,enabled:r.enabled});
const member=(r:Row)=>({...base(r),principalId:r.principal_id,profileId:r.profile_id,roleName:r.role_name,enabled:r.enabled});
const invite=(r:Row)=>({...base(r),profileId:r.profile_id,recipientRef:r.recipient_ref,
  status:r.status,expiresAt:asDate(r.expires_at)});
export const catalog=[
  {key:'read',label:'Consultar alunos, planos, matrículas, contratos e direitos de acesso'},
  {key:'student.write',label:'Cadastrar alunos'},
  {key:'plan.write',label:'Cadastrar planos'},
  {key:'enrollment.write',label:'Criar matrículas'},
  {key:'invoice.read',label:'Consultar financeiro'},
  {key:'invoice.write',label:'Gerar faturas'},
];
const allowed=new Set(catalog.map(c=>c.key));
const existing=(rows:Row[])=>rows[0]??fail(404,'Team record not found');
export type Candidate={principalId:string;displayName:string};
const table:Record<string,string>={'team-profiles':'team_profile','team-members':'membership','team-invites':'team_invite'};
const serializer:Record<string,(r:Row)=>Row>={'team-profiles':profile,'team-members':member,'team-invites':invite};
const clause=(resource:string)=>resource==='team-members'?" AND role_name<>'owner'":"";
export async function teamList(tx:Tx,c:Context,resource:string,candidates:Candidate[]) {
  if(resource==='team-permissions') return {items:catalog,page:{nextCursor:null}};
  if(resource==='team-candidates') {
    const rows=(await tx.query('SELECT principal_id,display_name FROM team_principal WHERE tenant_id=$1 ORDER BY principal_id',[c.tenantId])).rows;
    return {items:rows.filter(r=>candidates.some(c=>c.principalId===r.principal_id)).map(r=>({principalId:r.principal_id,displayName:r.display_name})),page:{nextCursor:null}};
  }
  if(resource==='team-audit') {
    const rows=(await tx.query("SELECT id,principal_id,entity,entity_id,action,occurred_at FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity IN ('team_profile','team_invite','team_bound_invite','membership') ORDER BY id DESC LIMIT 100",[c.tenantId,c.unitId])).rows;
    return {items:rows.map(r=>({id:String(r.id),actorId:r.principal_id,entity:r.entity,entityId:r.entity_id,action:r.action,occurredAt:asDate(r.occurred_at)})),page:{nextCursor:null}};
  }
  if(!table[resource]) fail(404,'Unknown team resource');
  const result=await tx.query(`SELECT * FROM ${table[resource]} WHERE tenant_id=$1 AND unit_id=$2${clause(resource)} ORDER BY id LIMIT 101`,[c.tenantId,c.unitId]);
  if(result.rows.length>100) fail(409,'Fixture roster limit reached');
  return {items:result.rows.map(serializer[resource]),page:{nextCursor:null}};
}
async function activeProfile(tx:Tx,c:Context,id:string) {
  const r=existing((await tx.query('SELECT * FROM team_profile WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[c.tenantId,c.unitId,id])).rows);
  if(!r.enabled) fail(409,'Profile disabled');
  return r;
}
export async function teamCreate(tx:Tx,c:Context,resource:string,input:Record<string,unknown>,candidates:Candidate[]) {
  const id=randomUUID();
  if(resource==='team-profiles') {
    const name=string(input.name,'name',100);
    if(!Array.isArray(input.permissions)||input.permissions.length===0||input.permissions.length>allowed.size||
      input.permissions.some(x=>typeof x!=='string'||!allowed.has(x))||new Set(input.permissions).size!==input.permissions.length)
      fail(400,'Unknown or duplicate permission');
    const permissions=[...(input.permissions as string[])].sort();
    if(!permissions.includes('read')||permissions.includes('invoice.write')&&!permissions.includes('invoice.read')) fail(400,'Permission prerequisites are missing');
    const row=existing((await tx.query('INSERT INTO team_profile(tenant_id,id,unit_id,name,permissions) VALUES ($1,$2,$3,$4,$5::text[]) RETURNING *',[c.tenantId,id,c.unitId,name,permissions])).rows);
    return profile(row);
  }
  if(resource==='team-members') {
    const principalId=uuid(input.principalId,'principalId'), profileId=uuid(input.profileId,'profileId');
    if(!candidates.some(x=>x.principalId===principalId)||principalId===c.actorId) fail(404,'Fixture candidate not found');
    await activeProfile(tx,c,profileId);
    const r=existing((await tx.query("INSERT INTO membership(tenant_id,id,unit_id,principal_id,role_name,profile_id) VALUES ($1,$2,$3,$4,'custom',$5) RETURNING *",[c.tenantId,id,c.unitId,principalId,profileId])).rows);
    return member(r);
  }
  if(resource==='team-invites') {
    const recipient=string(input.recipientRef,'recipientRef',80), profileId=uuid(input.profileId,'profileId');
    if(!/^DEMO-[A-Z0-9_-]{1,70}$/.test(recipient)) fail(400,'Use a synthetic DEMO- recipient reference');
    await activeProfile(tx,c,profileId);
    const row=existing((await tx.query("INSERT INTO team_invite(tenant_id,id,unit_id,profile_id,recipient_ref,expires_at) VALUES ($1,$2,$3,$4,$5,now()+interval '7 days') RETURNING *",[c.tenantId,id,c.unitId,profileId,recipient])).rows);
    return invite(row);
  }
  fail(404,'Team command unavailable');
}
export async function teamRevoke(tx:Tx,c:Context,resource:string,id:string) {
  if(resource==='team-members') {
    const r=existing((await tx.query("UPDATE membership SET enabled=false WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND role_name<>'owner' AND principal_id<>$4 RETURNING *",[c.tenantId,c.unitId,id,c.actorId])).rows);
    return member(r);
  }
  if(resource==='team-invites') {
    const old=existing((await tx.query('SELECT * FROM team_invite WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[c.tenantId,c.unitId,id])).rows);
    if(old.status==='revoked') return invite(old);
    if(old.status!=='pending') fail(409,'Invite is not pending');
    const r=existing((await tx.query("UPDATE team_invite SET status='revoked' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND status IN ('pending','revoked') RETURNING *",[c.tenantId,c.unitId,id])).rows);
    return invite(r);
  }
  if(resource==='team-profiles') {
    const r=existing((await tx.query("UPDATE team_profile SET enabled=false WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 RETURNING *",[c.tenantId,c.unitId,id])).rows);
    return profile(r);
  }
  fail(404,'Team revocation unavailable');
}
