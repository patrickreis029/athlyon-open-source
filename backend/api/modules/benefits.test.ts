import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startLocalApi} from '../server.ts';
import {createDb,seedDemo} from '../../db/index.mjs';
import {benefitsRoute} from './benefits.ts';
test('synthetic benefits scope, dedup, terminal denial, preserved resolution and zero private side effects',async()=>{
 const db=await createDb();try{
 const ids=await seedDemo(db),c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId},other={...c,unitId:ids.secondUnitId};
 const run=(m:string,id?:string,a?:string,x:Record<string,unknown>={},ctx=c)=>db.withContext(ctx,t=>benefitsRoute(m,'benefits-checkins',id,a,new URLSearchParams())!.run(t,ctx,x));
 const tables=['student','enrollment','invoice','entitlement','finance_posting'];
 async function counts(){return Promise.all(tables.map(t=>db.query('SELECT count(*) AS n FROM '+t).then(r=>r.rows[0].n)))}
 const before=await counts();
 await assert.rejects(()=>run('POST',undefined,undefined,{source:'wellhub',reference:'123456'}));
 const x:any=await run('POST',undefined,undefined,{source:'wellhub',reference:'DEMO-X'});
 assert.equal((await run('POST',undefined,undefined,{source:'wellhub',reference:'DEMO-X'}) as any).id,x.id);
 const y:any=await run('POST',undefined,undefined,{source:'totalpass',reference:'DEMO-X'});assert.notEqual(x.id,y.id);
 assert.equal((await run('POST',x.id,'validate') as any).status,'validated_fixture');
 const cancelled:any=await run('POST',x.id,'cancel');assert.equal(cancelled.resolution,'validated_fixture');assert.ok(cancelled.resolvedAt&&cancelled.cancelledAt);
 assert.equal((await run('POST',y.id,'deny') as any).status,'denied_fixture');await assert.rejects(()=>run('POST',y.id,'validate'));
 assert.equal(cancelled.access,'not_evaluated');assert.equal(cancelled.physicalEntry,'not_recorded');assert.equal(cancelled.settlement,'not_recorded');assert.equal(cancelled.privateContract,'not_created');
 assert.equal((await run('GET',undefined,undefined,{},other) as any).items.length,0);
 await assert.rejects(()=>run('GET',x.id,undefined,{},other));
 const anotherTenant={tenantId:ids.otherTenantId,unitId:ids.otherUnitId,actorId:ids.otherActorId};
 assert.equal((await run('GET',undefined,undefined,{},anotherTenant) as any).items.length,0);
 await assert.rejects(()=>run('POST',undefined,undefined,{source:'wellhub',reference:'DEMO-NO'},{...c,actorId:ids.receptionActorId}));
 assert.deepEqual(await counts(),before);
 const audit=await db.withContext(c,t=>t.query("SELECT action FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity='benefit_checkin'",[c.tenantId,c.unitId]));assert.equal(audit.rows.length,5);
 }finally{await db.close()}
});
test('loopback HTTP benefit replay and scope',async()=>{
 const app=await startLocalApi({port:0});try{
 const addr=app.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port,owner={'x-demo-session':'demo-a-owner'};
 const s=await fetch(base+'/dev/session',{headers:owner}).then(r=>r.json()),unit=base+'/api/v1/tenants/'+s.tenantId+'/units/'+s.unitIds[0];
 async function post(path:string,body:object,status:number,key=randomUUID()){const r=await fetch(unit+path,{method:'POST',headers:{...owner,'content-type':'application/json','Idempotency-Key':key},body:JSON.stringify(body)});assert.equal(r.status,status);return r.json()}
 const key=randomUUID(),body={source:'totalpass',reference:'DEMO-HTTP'};
 const x=await post('/benefits-checkins',body,201,key);assert.equal((await post('/benefits-checkins',body,201,key)).id,x.id);
 await post('/benefits-checkins',{...body,reference:'DEMO-OTHER'},409,key);
 assert.equal((await post('/benefits-checkins/'+x.id+'/deny',{},200)).status,'denied_fixture');await post('/benefits-checkins/'+x.id+'/validate',{},409);
 const r=await fetch(unit+'/benefits-checkins',{headers:{'x-demo-session':'demo-a-reception'}});assert.equal(r.status,403);
 }finally{await app.close()}
});
test('benefit fixture history survives database reopen',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const dir=await mkdtemp(join(tmpdir(),'athlyon-benefits-'));let db:Awaited<ReturnType<typeof createDb>>|undefined;
 try{db=await createDb({dataDir:dir});const ids=await seedDemo(db),c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
 const created:any=await db.withContext(c,t=>benefitsRoute('POST','benefits-checkins',undefined,undefined,new URLSearchParams())!.run(t,c,{source:'wellhub',reference:'DEMO-PERSIST'}));
 const resolved:any=await db.withContext(c,t=>benefitsRoute('POST','benefits-checkins',created.id,'validate',new URLSearchParams())!.run(t,c,{}));assert.equal(resolved.status,'validated_fixture');
 await db.close();db=undefined;db=await createDb({dataDir:dir});
 const found:any=await db.withContext(c,t=>benefitsRoute('GET','benefits-checkins',created.id,undefined,new URLSearchParams())!.run(t,c,{}));assert.equal(found.status,'validated_fixture');assert.ok(found.resolvedAt);
 }finally{if(db)await db.close();await rm(dir,{recursive:true,force:true})}
});
