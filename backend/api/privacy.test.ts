import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDb,seedDemo} from '../db/index.mjs';
import {privacyRead,privacyCreate,privacyAction,privacyPolicy} from './modules/privacy.ts';
test('privacy requires synthetic reference, verification and explicit review/recording; no real data mutation',async()=>{
 const db=await createDb(),ids=await seedDemo(db);try{
 const c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
 const create=(i:Record<string,unknown>)=>db.withContext(c,tx=>privacyCreate(tx,c,i));
 const action=(id:string,a:string,i:Record<string,unknown>)=>db.withContext(c,tx=>privacyAction(tx,c,id,a,i));
 const read=(id?:string)=>db.withContext(c,tx=>privacyRead(tx,c,id));
 const base={subjectRef:'DEMO-LGPD-1',right:'deletion',representation:'representative',targetDays:10};
 const students=await db.withContext(c,async tx=>(await tx.query('SELECT id,status FROM student WHERE tenant_id=$1 ORDER BY id',[c.tenantId])).rows);
 await assert.rejects(create({...base,subjectRef:'Not synthetic'}));
 const req=await create(base);assert.equal(req.status,'submitted');assert.equal(new Date(req.dueAt).getTime()-new Date(req.createdAt).getTime(),10*86400000);
 await assert.rejects(action(req.id,'review',{decision:'approved',retention:'no_hold_identified',reasonCode:'scope_confirmed'}));
 await assert.rejects(action(req.id,'execute',{}));
 assert.equal((await action(req.id,'verify',{identityVerified:true,representativeVerified:false})).status,'verification_failed');
 assert.equal((await action(req.id,'close',{})).status,'closed');
 const r2=await create({...base,subjectRef:'DEMO-LGPD-2'});
 assert.equal((await action(r2.id,'verify',{identityVerified:true,representativeVerified:true})).status,'verified');
 await assert.rejects(action(r2.id,'review',{decision:'approved',retention:'legal_hold',reasonCode:'legal_retention'}));
 assert.equal((await action(r2.id,'review',{decision:'partially_approved',retention:'legal_hold',reasonCode:'legal_retention'})).status,'partially_approved');
 assert.equal((await action(r2.id,'execute',{})).status,'executed_simulated');
 await assert.rejects(action(r2.id,'execute',{}));
 assert.equal((await action(r2.id,'close',{})).status,'closed');
 const detail=await read(r2.id);assert.equal(detail.history.length,5);assert.deepEqual(detail.history.map((h:any)=>h.to_status),['submitted','verified','partially_approved','executed_simulated','closed']);
 assert(detail.executedAt);assert(detail.closedAt);
 const st=await db.withContext(c,async tx=>(await tx.query('SELECT id,status FROM student WHERE tenant_id=$1 ORDER BY id',[c.tenantId])).rows);assert.deepEqual(st,students);
 const other={tenantId:ids.otherTenantId,unitId:ids.otherUnitId,actorId:ids.otherActorId};
 assert.equal((await db.withContext(other,tx=>privacyRead(tx,other))).items.length,0);
 await assert.rejects(db.withContext(other,tx=>privacyRead(tx,other,r2.id)));
 const second={...c,unitId:ids.secondUnitId};assert.equal((await db.withContext(second,tx=>privacyRead(tx,second))).items.length,0);
 const reception={...c,actorId:ids.receptionActorId};await assert.rejects(db.withContext(reception,tx=>privacyRead(tx,reception)));
 const audit=await db.withContext(c,async tx=>(await tx.query("SELECT action FROM audit_event WHERE entity='privacy_request_local' AND entity_id=$1",[r2.id])).rows);assert.equal(audit.length,5);
 assert.equal(privacyPolicy().legalReviewPending,true);
 }finally{await db.close()}
});

test('HTTP privacy workflow is idempotent and unit-bound; all five rights register',async()=>{
 const {startLocalApi}=await import('./server.ts');const {randomUUID}=await import('node:crypto');
 const api=await startLocalApi({port:0});try{
  const addr=api.server.address();assert(addr&&typeof addr!=='string');const origin='http://127.0.0.1:'+addr.port;
  const s=await fetch(origin+'/dev/session',{headers:{'x-demo-session':'demo-a-owner'}}).then(r=>r.json());
  const base=origin+'/api/v1/tenants/'+s.tenantId+'/units/';
  const request=(path:string,body?:object,key=randomUUID(),unit=s.unitIds[0],session='demo-a-owner')=>fetch(base+unit+'/'+path,{headers:{'x-demo-session':session,...(body?{'content-type':'application/json','Idempotency-Key':key}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  const payload={subjectRef:'DEMO-HTTP-ACCESS',right:'access',representation:'self',targetDays:0};
  let r=await request('privacy-requests',payload,'http-privacy');assert.equal(r.status,201);const item=await r.json();
  r=await request('privacy-requests',payload,'http-privacy');assert.equal(r.status,201);assert.equal((await r.json()).id,item.id);
  r=await request('privacy-requests',{...payload,right:'export'},'http-privacy');assert.equal(r.status,409);
  r=await request('privacy-requests/'+item.id,undefined,randomUUID(),s.unitIds[1]);assert.equal(r.status,404);
  r=await request('privacy-requests',undefined,randomUUID(),s.unitIds[0],'demo-a-reception');assert.equal(r.status,403);
  r=await request('privacy-requests/'+item.id+'/verify',{identityVerified:true,representativeVerified:false});assert.equal(r.status,200);
  r=await request('privacy-requests/'+item.id+'/review',{decision:'approved',retention:'not_applicable',reasonCode:'scope_confirmed'});assert.equal(r.status,200);
  r=await request('privacy-requests/'+item.id+'/execute',{});assert.equal(r.status,200);
  r=await request('privacy-requests/'+item.id+'/close',{});assert.equal(r.status,200);assert.equal((await r.json()).history.length,5);
  for(const right of ['correction','export','blocking','deletion']){
   r=await request('privacy-requests',{...payload,right,subjectRef:'DEMO-HTTP-'+right.toUpperCase(),targetDays:10});assert.equal(r.status,201);
  }
  assert.equal((await request('privacy-requests').then(r=>r.json())).items.length,5);
 }finally{await api.close()}
});
