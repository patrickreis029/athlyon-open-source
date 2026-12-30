import test from 'node:test';
import assert from 'node:assert/strict';
import {createDb,seedDemo} from './index.mjs';
test('IoT readiness local: gateway/dispositivo fictícios, heartbeat derivado, preferência não biométrica e escopo',async()=>{
 const db=await createDb();
 try{
 const d=await seedDemo(db),owner={tenantId:d.tenantId,unitId:d.unitId,actorId:d.actorId},recep={...owner,actorId:d.receptionActorId},other={tenantId:d.otherTenantId,unitId:d.otherUnitId,actorId:d.otherActorId},second={...owner,unitId:d.secondUnitId};
 const q=(ctx,sql,p=[])=>db.withContext(ctx,tx=>tx.query(sql,p));
 const node='INSERT INTO iot_fixture_node(tenant_id,unit_id,kind,alias,model_alias,gateway_id,modalities) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *';
 const gateway=(await q(owner,node,[d.tenantId,d.unitId,'gateway','DEMO-GATEWAY','DEMO-MODEL-A',null,[]])).rows[0];
 const device=(await q(owner,node,[d.tenantId,d.unitId,'device','DEMO-DEVICE','DEMO-READER',gateway.id,['facial','digital','qr','rfid']])).rows[0];
 assert.equal(device.readiness,'not_started');
 assert.equal((await q(owner,'SELECT iot_fixture_status($1,$2,$3,clock_timestamp()) AS status',[d.tenantId,d.unitId,device.id])).rows[0].status,'not_observed');
 assert.equal((await q(owner,'UPDATE iot_fixture_node SET documentation_reviewed=true WHERE id=$1 RETURNING readiness',[device.id])).rows[0].readiness,'local_checklist');
 assert.equal((await q(owner,'UPDATE iot_fixture_node SET privacy_reviewed=true,contingency_reviewed=true WHERE id=$1 RETURNING readiness',[device.id])).rows[0].readiness,'awaiting_homologation');
 const hb=(await q(owner,'INSERT INTO iot_fixture_heartbeat(tenant_id,unit_id,node_id) VALUES($1,$2,$3) RETURNING id,recorded_at',[d.tenantId,d.unitId,device.id])).rows[0];
 const statusAt=async at=>(await q(owner,'SELECT iot_fixture_status($1,$2,$3,$4) AS status',[d.tenantId,d.unitId,device.id,at])).rows[0].status;
 assert.equal(await statusAt(hb.recorded_at),'fixture_recent');
 assert.equal(await statusAt(new Date(new Date(hb.recorded_at).getTime()+6*60*1000).toISOString()),'fixture_stale');
 assert.equal((await q(owner,'SELECT iot_fixture_status($1,$2,$3,clock_timestamp()) AS status',[d.tenantId,d.unitId,gateway.id])).rows[0].status,'not_observed');
 assert.equal((await q(second,'SELECT id FROM iot_fixture_node')).rows.length,0);
 assert.equal((await q(other,'SELECT id FROM iot_fixture_heartbeat')).rows.length,0);
 assert.equal((await q(recep,'SELECT id FROM iot_fixture_node')).rows.length,0);
 await assert.rejects(q(recep,node,[d.tenantId,d.unitId,'gateway','DEMO-NO','DEMO-MODEL',null,[]]),/row-level security/);
 await assert.rejects(q(owner,node,[d.tenantId,d.unitId,'gateway','REAL','DEMO-MODEL',null,[]]),/check constraint/);
 await assert.rejects(q(second,node,[d.tenantId,d.secondUnitId,'device','DEMO-CROSS','DEMO-MODEL',gateway.id,['qr']]),/same unit/);
 await assert.rejects(q(owner,node,[d.tenantId,d.unitId,'device','DEMO-BAD-PARENT','DEMO-MODEL',device.id,['qr']]),/same unit/);
 await assert.rejects(q(owner,'UPDATE iot_fixture_heartbeat SET recorded_at=now() WHERE id=$1',[hb.id]),/permission denied/);
 const p=(await q(owner,"INSERT INTO student_identification_preference(tenant_id,unit_id,student_id,preferred_method) VALUES($1,$2,$3,'rfid') RETURNING *",[d.tenantId,d.unitId,d.studentId])).rows[0];
 assert.equal(p.preferred_method,'rfid');assert.equal(p.alternative_method,'manual');
 await assert.rejects(q(owner,"UPDATE student_identification_preference SET preferred_method='facial' WHERE id=$1",[p.id]),/check constraint/);
 assert.equal((await q(owner,"UPDATE student_identification_preference SET preferred_method='qr' WHERE id=$1 RETURNING alternative_method",[p.id])).rows[0].alternative_method,'manual');
 assert.equal((await q(recep,'SELECT id FROM student_identification_preference')).rows.length,0);
 assert.equal((await q(owner,'SELECT count(*) n FROM audit_event WHERE entity_id=$1',[device.id])).rows[0].n,3);
 assert.equal((await q(owner,'SELECT count(*) n FROM audit_event WHERE entity_id=$1',[hb.id])).rows[0].n,1);
 }finally{await db.close()}
});
