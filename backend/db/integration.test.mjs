import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as id} from 'node:crypto';
import {createDb,seedDemo} from './index.mjs';

test('Central de integrações: inventário, checklist local imutável e auditoria sem conexão',async()=>{
 const db=await createDb();
 try{
 const d=await seedDemo(db),owner={tenantId:d.tenantId,actorId:d.actorId,unitId:d.unitId},
 other={tenantId:d.otherTenantId,actorId:d.otherActorId,unitId:d.otherUnitId},
 second={...owner,unitId:d.secondUnitId},recep={...owner,actorId:d.receptionActorId};
 const q=(ctx,sql,params=[])=>db.withContext(ctx,tx=>tx.query(sql,params));
 const registryId=id(),diag1=id(),diag2=id();
 const insert='INSERT INTO integration_registry(tenant_id,id,unit_id,provider) VALUES($1,$2,$3,$4) RETURNING status';
 const diagnostic='INSERT INTO integration_diagnostic(tenant_id,id,unit_id,registry_id) VALUES($1,$2,$3,$4) RETURNING result';
 assert.equal((await q(owner,insert,[d.tenantId,registryId,d.unitId,'stone'])).rows[0].status,'not_started');
 assert.equal((await q(owner,diagnostic,[d.tenantId,diag1,d.unitId,registryId])).rows[0].result,'local_checklist_incomplete');
 assert.equal((await q(owner,'UPDATE integration_registry SET requirements_reviewed=true WHERE id=$1 RETURNING status',[registryId])).rows[0].status,'local_checklist');
 assert.equal((await q(owner,'UPDATE integration_registry SET sandbox_plan_reviewed=true,data_scope_reviewed=true WHERE id=$1 RETURNING status',[registryId])).rows[0].status,'awaiting_homologation');
 assert.equal((await q(owner,diagnostic,[d.tenantId,diag2,d.unitId,registryId])).rows[0].result,'local_checklist_complete');
 assert.equal((await q(owner,'SELECT result FROM integration_diagnostic WHERE id=$1',[diag1])).rows[0].result,'local_checklist_incomplete');
 assert.equal((await q(other,'SELECT id FROM integration_registry')).rows.length,0);
 assert.equal((await q(second,'SELECT id FROM integration_registry')).rows.length,0);
 assert.equal((await q(recep,'SELECT id FROM integration_registry')).rows.length,0);
 await assert.rejects(q(recep,insert,[d.tenantId,id(),d.unitId,'pagarme']),/row-level security/);
 assert.equal((await q(recep,'UPDATE integration_registry SET requirements_reviewed=false WHERE id=$1 RETURNING id',[registryId])).rows.length,0);
 assert.equal((await q(owner,'SELECT entity FROM audit_event WHERE entity_id IN($1,$2,$3) AND entity IN(\'integration_registry\',\'integration_diagnostic\')',[registryId,diag1,diag2])).rows.length,5);
 await assert.rejects(q(owner,'DELETE FROM integration_diagnostic WHERE id=$1',[diag1]),/permission denied/);
 assert.equal((await q(owner,'UPDATE integration_registry SET requirements_reviewed=false WHERE id=$1 RETURNING status',[registryId])).rows[0].status,'local_checklist');
 assert.equal((await q(owner,'SELECT result FROM integration_diagnostic WHERE id=$1',[diag2])).rows[0].result,'local_checklist_complete');
 }finally{await db.close()}
});
