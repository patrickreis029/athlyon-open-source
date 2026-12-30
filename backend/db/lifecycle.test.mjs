import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as id} from 'node:crypto';
import {createDb,seedDemo} from './index.mjs';

test('Ciclo administrativo preserva contrato, finanças, vigência e bloqueio efetivo',async()=>{
 const db=await createDb({allowDevDomain:true});
 try{
 const d=await seedDemo(db),c={tenantId:d.tenantId,actorId:d.actorId,unitId:d.unitId},r={...c,actorId:d.receptionActorId},second={...c,unitId:d.secondUnitId};
 const q=(ctx,sql,params=[])=>db.withContext(ctx,tx=>tx.query(sql,params));
 const e=id(),ct=id(),inv=id(),x=id();
 await db.withContext(c,async tx=>{
 await tx.query('INSERT INTO enrollment(tenant_id,id,unit_id,student_id,plan_id,plan_version) VALUES($1,$2,$3,$4,$5,1)',[d.tenantId,e,d.unitId,d.studentId,d.planId]);
 await tx.query('INSERT INTO contract(tenant_id,id,unit_id,enrollment_id,template_version) VALUES($1,$2,$3,$4,1)',[d.tenantId,ct,d.unitId,e]);
 });
 await db.withDomainContext(c,async tx=>{
 await tx.query("UPDATE contract SET status='signed',acceptance_ref='fixture',signed_at=now() WHERE id=$1",[ct]);
 await tx.query("UPDATE enrollment SET status='pending_payment' WHERE id=$1",[e]);
 });
 await db.withContext(c,async tx=>{
 await tx.query("INSERT INTO invoice(tenant_id,id,unit_id,enrollment_id,amount_minor,due_on,cycle_key) VALUES($1,$2,$3,$4,9900,CURRENT_DATE,'initial')",[d.tenantId,inv,d.unitId,e]);
 await tx.query("INSERT INTO entitlement(tenant_id,id,unit_id,enrollment_id,invoice_id,valid_from,valid_until) VALUES($1,$2,$3,$4,$5,now(),now()+interval '1 month')",[d.tenantId,x,d.unitId,e,inv]);
 });
 const access=async()=> (await q(c,'SELECT effective_access($1,$2,$3) allowed',[d.tenantId,d.unitId,x])).rows[0].allowed;
 const getE=async()=> (await q(c,'SELECT * FROM enrollment WHERE id=$1',[e])).rows[0];
 const getX=async()=> (await q(c,'SELECT * FROM entitlement WHERE id=$1',[x])).rows[0];
 const manage=async(ctx,action,version)=>(await q(ctx,'SELECT * FROM manage_enrollment($1,$2,$3,$4,$5)',[d.tenantId,d.unitId,e,version,action])).rows[0];
 await assert.rejects(q(r,'UPDATE student SET access_blocked=true WHERE id=$1',[d.studentId]),/Owner required/);
 await q(c,'UPDATE student SET access_blocked=true WHERE id=$1',[d.studentId]);
 await db.withDomainContext(c,async tx=>{
 await tx.query("INSERT INTO payment_event(tenant_id,unit_id,invoice_id,event_id,type,amount_minor) VALUES($1,$2,$3,$4,'confirmed',9900)",[d.tenantId,d.unitId,inv,id()]);
 await tx.query("UPDATE invoice SET status='paid' WHERE id=$1",[inv]);
 await tx.query("UPDATE enrollment SET status='active' WHERE id=$1",[e]);
 await tx.query("UPDATE entitlement SET status='active',valid_from=now(),valid_until=now()+interval '1 month' WHERE id=$1",[x]);
 await tx.query("INSERT INTO payment(tenant_id,id,unit_id,invoice_id,amount_minor,merchant_account_ref,status) VALUES($1,$2,$3,$4,9900,'fixture','confirmed')",[d.tenantId,id(),d.unitId,inv]);
 });
 assert.equal(await access(),false); // payment does not change administrative block
 await q(c,'UPDATE student SET access_blocked=false WHERE id=$1',[d.studentId]);
 assert.equal(await access(),true);
 const original=await getX(),version=(await getE()).version;
 await assert.rejects(manage(r,'freeze',version),/Owner required/);
 await assert.rejects(manage(second,'freeze',version),/Owner required/);
 assert.equal((await manage(c,'freeze',version)).status,'frozen');
 assert.equal((await getX()).status,'suspended');
 assert.equal(await access(),false);
 await assert.rejects(manage(c,'reactivate',version),/query returned no rows/);
 await q(c,'UPDATE student SET access_blocked=true WHERE id=$1',[d.studentId]);
 await assert.rejects(manage(c,'reactivate',(await getE()).version),/eligible student/);
 await q(c,'UPDATE student SET access_blocked=false WHERE id=$1',[d.studentId]);
 assert.equal((await manage(c,'reactivate',(await getE()).version)).status,'active');
 assert.equal(await access(),true);
 assert.equal(String((await getX()).valid_until),String(original.valid_until));
 assert.equal(String((await getX()).valid_from),String(original.valid_from));
 assert.equal((await manage(c,'cancel',(await getE()).version)).status,'cancelled');
 assert.equal((await getX()).status,'revoked');
 assert.equal(await access(),false);
 await assert.rejects(manage(c,'reactivate',(await getE()).version),/Administrative transition|Terminal enrollment/);
 assert.equal((await q(c,'SELECT status FROM contract WHERE id=$1',[ct])).rows[0].status,'signed');
 assert.equal((await q(c,'SELECT status FROM invoice WHERE id=$1',[inv])).rows[0].status,'paid');
 assert.ok((await q(c,'SELECT id FROM audit_event WHERE entity_id=$1',[e])).rows.length>=5);
 }finally{await db.close()}
});
