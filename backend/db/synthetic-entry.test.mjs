import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as id} from 'node:crypto';
import {createDb,seedDemo} from './index.mjs';

test('Contador sintético por período civil: entradas confirmadas, replay, rollback e escopo',async()=>{
 const db=await createDb({allowDevDomain:true});
 try{
 const d=await seedDemo(db),c={tenantId:d.tenantId,actorId:d.actorId,unitId:d.unitId};
 const recep={...c,actorId:d.receptionActorId},other={tenantId:d.otherTenantId,actorId:d.otherActorId,unitId:d.otherUnitId};
 const q=(ctx,sql,params=[])=>db.withContext(ctx,tx=>tx.query(sql,params));
 for(const [period,next] of [['day','2 days'],['week','8 days'],['month','40 days']]){
 const p=(await q(c,'UPDATE plan SET entry_limit=2,entry_period=$2 WHERE id=$1 RETURNING version',[d.planId,period])).rows[0];
 const e=id(),ct=id(),inv=id(),x=id();
 await db.withContext(c,async tx=>{
 await tx.query('INSERT INTO enrollment(tenant_id,id,unit_id,student_id,plan_id,plan_version) VALUES($1,$2,$3,$4,$5,$6)',[d.tenantId,e,d.unitId,d.studentId,d.planId,p.version]);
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
 await db.withDomainContext(c,async tx=>{
 await tx.query("INSERT INTO payment_event(tenant_id,unit_id,invoice_id,event_id,type,amount_minor) VALUES($1,$2,$3,$4,'confirmed',9900)",[d.tenantId,d.unitId,inv,id()]);
 await tx.query("UPDATE invoice SET status='paid' WHERE id=$1",[inv]);
 await tx.query("UPDATE enrollment SET status='active' WHERE id=$1",[e]);
 await tx.query("UPDATE entitlement SET status='active',valid_from=now(),valid_until=now()+interval '1 month' WHERE id=$1",[x]);
 await tx.query("INSERT INTO payment(tenant_id,id,unit_id,invoice_id,amount_minor,merchant_account_ref,status) VALUES($1,$2,$3,$4,9900,'fixture','confirmed')",[d.tenantId,id(),d.unitId,inv]);
 });
 const access=async()=> (await q(c,'SELECT effective_access($1,$2,$3) allowed',[d.tenantId,d.unitId,x])).rows[0].allowed;
 const count=async()=> Number((await q(c,'SELECT synthetic_period_count($1,$2,$3,now()) used',[d.tenantId,d.unitId,e])).rows[0].used);
 const cmd='SELECT * FROM record_synthetic_entry($1,$2,$3,$4,$5)';
 const event=(ref,kind)=>db.withDomainContext(c,async tx=>(await tx.query(cmd,[d.tenantId,d.unitId,x,ref,kind])).rows[0]);
 const first=id(),second=id();
 assert.equal(await access(),true);assert.equal(await count(),0);
 await assert.rejects(q(c,cmd,[d.tenantId,d.unitId,x,id(),'confirmed_entry']),/permission denied/);
 await event(id(),'decision');await event(id(),'exit');await event(id(),'denied');
 assert.equal(await count(),0);
 await assert.rejects(db.withDomainContext(c,async tx=>{await tx.query(cmd,[d.tenantId,d.unitId,x,id(),'confirmed_entry']);throw new Error('fixture rollback');}),/fixture rollback/);
 assert.equal(await count(),0);
 const a=await event(first,'confirmed_entry');
 assert.equal(await count(),1);
 assert.equal((await event(first,'confirmed_entry')).id,a.id);
 assert.equal(await count(),1);
 await assert.rejects(event(first,'exit'),/reference conflict/);
 await event(second,'confirmed_entry');
 assert.equal(await count(),2);assert.equal(await access(),false);
 assert.equal((await event(first,'confirmed_entry')).id,a.id); // replay at cap
 await assert.rejects(event(id(),'confirmed_entry'),/not eligible/);
 await event(id(),'denied');
 assert.equal(await count(),2);
 const after=(await q(c,"SELECT synthetic_period_count($1,$2,$3,now()+$4::interval) used",[d.tenantId,d.unitId,e,next])).rows[0].used;
 assert.equal(Number(after),0);
 assert.equal((await q(recep,'SELECT id FROM synthetic_entry_event WHERE enrollment_id=$1',[e])).rows.length,0);
 assert.equal((await q(other,'SELECT id FROM synthetic_entry_event WHERE enrollment_id=$1',[e])).rows.length,0);
 assert.equal((await q(c,'SELECT count(*) n FROM audit_event WHERE entity_id=$1 AND entity=\'synthetic_entry_event\'',[a.id])).rows[0].n,1);
 }
 }finally{await db.close()}
});
