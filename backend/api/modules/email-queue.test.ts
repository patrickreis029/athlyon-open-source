import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {startLocalApi} from '../server.ts';
import {createDb} from '../../db/index.mjs';
test('offline receipt queue persists across restart, dedup and retries; owner scope, immutable history, no external delivery',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'athlyon-email-local-'));let api=await startLocalApi({port:0,dataDir:dir});
 try{
 const ids=api.ids;
 const a='/api/v1/tenants/'+ids.tenantId+'/units/'+ids.unitId;
 const other='/api/v1/tenants/'+ids.otherTenantId+'/units/'+ids.otherUnitId;
 const second='/api/v1/tenants/'+ids.tenantId+'/units/'+ids.secondUnitId;
 const dev='/dev/tenants/'+ids.tenantId+'/units/'+ids.unitId+'/payment-events';
 async function req(path:string,body?:object,key:string=randomUUID(),session='demo-a-owner'){
   const addr=api.server.address();assert(addr&&typeof addr!=='string');
   const r=await fetch('http://127.0.0.1:'+addr.port+path,{headers:{'x-demo-session':session,...(body?{'content-type':'application/json','idempotency-key':key}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()};
 }
 const ok=(r:{status:number;body:any},status:number)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body};
 async function paymentEvent(suffix:string){
  const before=ok(await req(a+'/emailqueue-events'),200).items;
  const beforeIds=new Set(before.map((e:any)=>e.eventId));
  const enroll=ok(await req(a+'/enrollments',{studentId:ids.studentId,planId:ids.planId,planVersion:1}),201);
  const contract=ok(await req(a+'/contracts'),200).items.find((x:any)=>x.enrollmentId===enroll.id);
  ok(await req(a+'/contracts/'+contract.id+'/sign',{acceptanceRef:'DEMO-EMAIL-'+suffix}),200);
  const invoice=ok(await req(a+'/invoices',{enrollmentId:enroll.id,dueDate:'2027-01-10'}),201);
  assert.equal(ok(await req(dev,{invoiceId:invoice.id,type:'confirmed',eventId:'DEMO-EMAIL-PAY-'+suffix}),200).invoice.status,'paid');
  const source=ok(await req(a+'/emailqueue-events'),200).items.find((e:any)=>!beforeIds.has(e.eventId));
  assert(source);return {eventId:source.eventId,invoiceId:invoice.id};
 }
 const p=await paymentEvent('ONE');
 const wrong=ok(await req(a+'/operations-events'),200).items.find((e:any)=>e.event_type==='invoice.created');
 assert(wrong);assert.equal((await req(a+'/emailqueue-records',{eventId:wrong.id})).status,404);
 const queued=ok(await req(a+'/emailqueue-records',{eventId:p.eventId},'enqueue'),201);
 assert.equal(queued.status,'pending');assert.equal(queued.externalDelivery,false);assert.equal(queued.attempts,0);
 const same=ok(await req(a+'/emailqueue-records',{eventId:p.eventId},'alternate-enqueue'),201);assert.equal(same.id,queued.id);
 assert.equal(ok(await req(a+'/emailqueue-events'),200).items.some((e:any)=>e.eventId===p.eventId),false);
 const path=a+'/emailqueue-records/'+queued.id;
 assert.equal((await req(path,undefined,'x','demo-a-reception')).status,403);
 assert.equal((await req(second+'/emailqueue-records/'+queued.id)).status,404);
 assert.equal((await req(other+'/emailqueue-records/'+queued.id,undefined,'x','demo-b-owner')).status,404);
 assert.equal((await req(second+'/emailqueue-records',{eventId:p.eventId})).status,404);
 assert.equal((await req(path+'/process',{outcome:'live'})).status,400);
 assert.equal((await req(path+'/process',{outcome:'accepted',email:'outside@example.com'})).status,400);
 const retry=ok(await req(path+'/process',{outcome:'server_error'},'attempt-one'),200);
 assert.equal(retry.status,'retry_pending');assert.equal(retry.attempts,1);assert(retry.nextAttemptAt);
 assert.deepEqual(ok(await req(path+'/process',{outcome:'server_error'},'attempt-one'),200),retry);
 assert.equal((await req(path+'/process',{outcome:'accepted'},'too-soon')).status,409);
 await api.close();api=await startLocalApi({port:0,dataDir:dir});
 const loaded=ok(await req(path),200);assert.deepEqual(loaded,retry);
 await new Promise(r=>setTimeout(r,1150));
 const done=ok(await req(path+'/process',{outcome:'accepted'},'attempt-two'),200);
 assert.equal(done.status,'accepted_simulated');assert.equal(done.attempts,2);assert.equal(done.externalDelivery,false);
 assert.deepEqual(ok(await req(path+'/process',{outcome:'accepted'},'replay-terminal'),200),done);
 assert(!JSON.stringify(done).includes('athlyon.invalid'));assert(!JSON.stringify(done).includes('amount'));
 assert.equal(ok(await req(a+'/invoices/'+p.invoiceId),200).status,'paid');
 await api.close();api=await startLocalApi({port:0,dataDir:dir});
 assert.deepEqual(ok(await req(path),200),done);
 const p2=await paymentEvent('TWO'),q2=ok(await req(a+'/emailqueue-records',{eventId:p2.eventId}),201);
 assert.equal(ok(await req(dev,{invoiceId:p2.invoiceId,type:'refund',eventId:'DEMO-EMAIL-REFUND-TWO'}),200).invoice.status,'refunded');
 const blocked=ok(await req(a+'/emailqueue-records/'+q2.id+'/process',{outcome:'accepted'}),200);
 assert.equal(blocked.status,'manual_review');assert.equal(blocked.history[0].outcome,'blocked_source');assert.equal(blocked.externalDelivery,false);
 const p3=await paymentEvent('THREE'),q3=ok(await req(a+'/emailqueue-records',{eventId:p3.eventId}),201);
 const fail=ok(await req(a+'/emailqueue-records/'+q3.id+'/process',{outcome:'permanent_error'}),200);assert.equal(fail.status,'failed_permanent');assert.equal(fail.attempts,1);
 assert.deepEqual(ok(await req(a+'/emailqueue-records/'+q3.id+'/process',{outcome:'accepted'}),200),fail);
 const p4=await paymentEvent('FOUR'),q4=ok(await req(a+'/emailqueue-records',{eventId:p4.eventId}),201);
 const process4=a+'/emailqueue-records/'+q4.id+'/process';
 let capped=ok(await req(process4,{outcome:'unknown_outcome'}),200);assert.equal(capped.status,'retry_pending');
 await new Promise(r=>setTimeout(r,1150));
 capped=ok(await req(process4,{outcome:'server_error'}),200);assert.equal(capped.attempts,2);
 await new Promise(r=>setTimeout(r,2150));
 capped=ok(await req(process4,{outcome:'unknown_outcome'}),200);assert.equal(capped.status,'manual_review');assert.equal(capped.attempts,3);assert.equal(capped.nextAttemptAt,null);
 assert.deepEqual(ok(await req(process4,{outcome:'accepted'}),200),capped);
 const p5=await paymentEvent('FIVE'),q5=ok(await req(a+'/emailqueue-records',{eventId:p5.eventId}),201);
 const rate=ok(await req(a+'/emailqueue-records/'+q5.id+'/process',{outcome:'rate_limited'}),200);
 assert.equal(rate.status,'retry_pending');assert.equal(Date.parse(rate.nextAttemptAt)-Date.parse(rate.history[0].attemptedAt),60000);
 assert.equal((await req(a+'/emailqueue-records/'+q5.id+'/process',{outcome:'accepted'})).status,409);
 await api.close();
 const db=await createDb({dataDir:dir});try{
  const c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
  assert.equal(await db.withContext(c,async tx=>(await tx.query('SELECT count(*) AS n FROM email_queue_attempt_local WHERE queue_id=$1',[queued.id])).rows[0].n).then(Number),2);
  await assert.rejects(db.withContext(c,tx=>tx.query("UPDATE email_queue_local SET template_version=2 WHERE id=$1",[queued.id])));
  await assert.rejects(db.withContext(c,tx=>tx.query('DELETE FROM email_queue_attempt_local WHERE queue_id=$1',[queued.id])));
  assert.equal(await db.withContext({...c,unitId:ids.secondUnitId},async tx=>(await tx.query('SELECT count(*) AS n FROM email_queue_local WHERE id=$1',[queued.id])).rows[0].n).then(Number),0);
  // Audit is structural; no actual message payload or recipient written.
  const audits=(await db.query("SELECT entity FROM athlyon.audit_event WHERE entity IN ('email_queue_local','email_queue_attempt_local')")).rows;assert(audits.length>=7);
 }finally{await db.close();}
 }finally{await api.close().catch(()=>{});await rm(dir,{recursive:true,force:true});}
});
