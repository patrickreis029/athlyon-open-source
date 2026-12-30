import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as id} from 'node:crypto';
import {createDb,seedDemo} from './index.mjs';

test('Perfis e convites de equipe: concessão local, escopo, revogação, trilha e cadastro separado',async()=>{
const db=await createDb();
try{
const d=await seedDemo(db),owner={tenantId:d.tenantId,actorId:d.actorId},employee={tenantId:d.tenantId,actorId:d.employeeActorId,unitId:d.unitId},recep={tenantId:d.tenantId,actorId:d.receptionActorId},other={tenantId:d.otherTenantId,actorId:d.otherActorId};
const q=(ctx,sql,params=[])=>db.withContext(ctx,tx=>tx.query(sql,params));
const profileId=id(),membershipId=id(),inviteId=id();
const createProfile='INSERT INTO team_profile(tenant_id,id,unit_id,name,permissions) VALUES($1,$2,$3,$4,$5)';
const grant="INSERT INTO membership(tenant_id,id,unit_id,principal_id,role_name,profile_id) VALUES($1,$2,$3,$4,'custom',$5)";
await assert.rejects(db.withContext(employee,()=>{}),/denied/i);
await q(owner,createProfile,[d.tenantId,profileId,d.unitId,'Atendimento limitado',['read','student.write']]);
await assert.rejects(q(recep,createProfile,[d.tenantId,id(),d.unitId,'Não permitido',['read']]),/row-level security/);
await assert.rejects(q(owner,createProfile,[d.tenantId,id(),d.unitId,'Inválido',['read','domain.simulate']]),/check constraint/);
assert.equal((await q(other,'SELECT id FROM team_profile')).rows.length,0);
assert.equal((await q(other,'SELECT principal_id FROM team_principal WHERE principal_id=$1',[d.employeeActorId])).rows.length,0);
await assert.rejects(q(owner,grant,[d.tenantId,id(),d.unitId,d.otherEmployeeActorId,profileId]),/row-level security/);
await assert.rejects(q(owner,grant,[d.tenantId,id(),d.unitId,d.actorId,profileId]),/row-level security/);
await q(owner,grant,[d.tenantId,membershipId,d.unitId,d.employeeActorId,profileId]);
assert.equal((await q(employee,"SELECT can_unit($1,$2,'student.write') AS allowed",[d.tenantId,d.unitId])).rows[0].allowed,true);
assert.equal((await q(employee,"SELECT can_unit($1,$2,'plan.write') AS allowed",[d.tenantId,d.unitId])).rows[0].allowed,false);
assert.equal((await q(employee,'SELECT id FROM student')).rows.length,1);
assert.equal((await q(employee,"INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,'Colaborador cadastrou') RETURNING id",[d.tenantId,id(),d.unitId])).rows.length,1);
await assert.rejects(db.withContext({...employee,unitId:d.secondUnitId},()=>{}),/denied/i);
await q(owner,"UPDATE team_profile SET permissions=ARRAY['read','invoice.read'] WHERE id=$1",[profileId]);
assert.equal((await q(employee,"SELECT can_unit($1,$2,'student.write') AS allowed",[d.tenantId,d.unitId])).rows[0].allowed,false);
assert.equal((await q(employee,"SELECT can_unit($1,$2,'invoice.read') AS allowed",[d.tenantId,d.unitId])).rows[0].allowed,true);
await q(owner,"INSERT INTO team_invite(tenant_id,id,unit_id,profile_id,recipient_ref) VALUES($1,$2,$3,$4,'fixture-local')",[d.tenantId,inviteId,d.unitId,profileId]);
assert.equal((await q(owner,'SELECT status FROM team_invite WHERE id=$1',[inviteId])).rows[0].status,'pending');
await assert.rejects(q(owner,"UPDATE team_invite SET status='accepted' WHERE id=$1",[inviteId]),/row-level security|check constraint/);
assert.equal((await q(owner,"UPDATE team_invite SET status='revoked' WHERE id=$1 RETURNING id",[inviteId])).rows.length,1);
assert.equal((await q(recep,'SELECT id FROM team_invite')).rows.length,0);
await q(owner,'UPDATE membership SET enabled=false WHERE id=$1',[membershipId]);
await assert.rejects(db.withContext(employee,()=>{}),/denied/i);
assert.equal((await q(owner,"SELECT entity FROM audit_event WHERE entity_id=$1 AND entity='membership'",[membershipId])).rows.length,2);
const newMembership=id();
await q(owner,grant,[d.tenantId,newMembership,d.unitId,d.employeeActorId,profileId]);
assert.equal((await q(employee,"SELECT can_unit($1,$2,'invoice.read') AS allowed",[d.tenantId,d.unitId])).rows[0].allowed,true);
await q(owner,"UPDATE team_profile SET enabled=false WHERE id=$1",[profileId]);
await assert.rejects(db.withContext(employee,()=>{}),/denied/i);

}finally{await db.close()}
});
