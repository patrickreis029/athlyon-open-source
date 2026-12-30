import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as id} from 'node:crypto';
import {createDb,seedDemo} from './index.mjs';

test('Política comercial: lotação reservada, snapshot, dias/horários e prévia de frequência',async()=>{
 const db=await createDb();
 try {
 const d=await seedDemo(db),c={tenantId:d.tenantId,actorId:d.actorId,unitId:d.unitId},r={...c,actorId:d.receptionActorId},second={...c,unitId:d.secondUnitId};
 const q=(ctx,sql,params=[])=>db.withContext(ctx,tx=>tx.query(sql,params));
 const create='INSERT INTO enrollment(tenant_id,id,unit_id,student_id,plan_id,plan_version) VALUES($1,$2,$3,$4,$5,$6) RETURNING *';
 const e=id(),e2=id(),e3=id();
 const p=(await q(c,"UPDATE plan SET contract_type='recurring',max_enrollments=2,entry_limit=3,entry_period='week',schedule_days=ARRAY[1,3]::smallint[],schedule_start='08:00',schedule_end='12:00' WHERE id=$1 RETURNING version",[d.planId])).rows[0];
 const first=(await q(r,create,[d.tenantId,e,d.unitId,d.studentId,d.planId,p.version])).rows[0];
 assert.equal(first.contract_type_snapshot,'recurring');assert.equal(first.capacity_snapshot,2);assert.equal(first.entry_limit_snapshot,3);
 const preview=(at,used)=>q(c,'SELECT policy_usage_preview($1,$2,$3,$4,$5) allowed',[d.tenantId,d.unitId,e,at,used]).then(x=>x.rows[0].allowed);
 assert.equal(await preview('2026-12-28T12:00:00Z',2),true); // Monday, local 09:00
 assert.equal(await preview('2026-12-28T12:00:00Z',3),false);
 assert.equal(await preview('2026-12-29T12:00:00Z',0),false);
 assert.equal(await preview('2026-12-28T15:00:00Z',0),false); // end-exclusive
 await q(r,create,[d.tenantId,e2,d.unitId,d.studentId,d.planId,p.version]);
 await assert.rejects(q(r,create,[d.tenantId,e3,d.unitId,d.studentId,d.planId,p.version]),/capacity exhausted/);
 await assert.rejects(q(c,'UPDATE plan SET max_enrollments=1 WHERE id=$1',[d.planId]),/Capacity below/);
 assert.equal((await q(second,'SELECT id FROM enrollment WHERE id=$1',[e])).rows.length,0);
 await q(c,"SELECT * FROM manage_enrollment($1,$2,$3,$4,'cancel')",[d.tenantId,d.unitId,e2,1]);
 const p2=(await q(c,"UPDATE plan SET max_enrollments=3,entry_limit=5,schedule_days=ARRAY[1,2,3]::smallint[] WHERE id=$1 RETURNING version",[d.planId])).rows[0];
 const third=(await q(r,create,[d.tenantId,e3,d.unitId,d.studentId,d.planId,p2.version])).rows[0];
 assert.equal(third.entry_limit_snapshot,5);
 assert.equal((await q(c,'SELECT entry_limit_snapshot FROM enrollment WHERE id=$1',[e])).rows[0].entry_limit_snapshot,3);
 assert.equal(await preview('2026-12-29T12:00:00Z',0),false);
 assert.equal(await preview('2026-12-28T12:00:00Z',3),false);
 } finally {await db.close()}
});
