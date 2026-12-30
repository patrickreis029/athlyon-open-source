import test from 'node:test';
import assert from 'node:assert/strict';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth} from './session.mjs';
import {createAuthAdapter} from './adapter.mjs';
import {startVerifiedReadApi} from './verified-server.mjs';

test('HTTP loopback real: JWT assinado protege leitura padrão, sem fallback demo',async()=>{
 const db=await createDb();
 let api;
 try{
 const d=await seedDemo(db);
 const subject=async actor=>(await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[actor])).rows[0].auth_subject;
 const a=await subject(d.actorId),r=await subject(d.receptionActorId),b=await subject(d.otherActorId);
 const fixture=await createSyntheticAuth({subjects:[a,r,b]});
 const owner=await fixture.issueFixtureSession(a),reception=await fixture.issueFixtureSession(r),other=await fixture.issueFixtureSession(b);
 api=await startVerifiedReadApi({adapter:createAuthAdapter({db,verifySession:fixture.verifySession})});
 const base='http://127.0.0.1:'+api.server.address().port;
 const route='/api/v1/tenants/'+d.tenantId+'/units/'+d.unitId;
 const call=(path,authorization,extra={})=>fetch(base+path,{headers:{...(authorization?{authorization}:{}),...extra}});
 let response=await call(route+'/students',owner.authorization);
 assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual((await response.json()).items.map(x=>x.id),[d.studentId]);
 response=await call(route+'/scope',reception.authorization);
 assert.equal(response.status,200);assert.equal((await response.json()).owner,false);
 response=await call(route+'/students/'+d.studentId,reception.authorization);
 assert.equal(response.status,200);assert.equal((await response.json()).id,d.studentId);
 assert.equal((await call(route+'/students')).status,401);
 assert.equal((await call(route+'/students',undefined,{'x-demo-session':'demo-a-owner'})).status,401);
 assert.equal((await call(route+'/students',owner.authorization,{'x-demo-session':'demo-a-owner'})).status,401);
 assert.equal((await call(route+'/students',other.authorization)).status,403);
 const forbidden='/api/v1/tenants/'+d.tenantId+'/units/'+d.secondUnitId+'/students';
 assert.equal((await call(forbidden,reception.authorization)).status,403);
 assert.equal((await fetch(base+route+'/students',{method:'POST',headers:{authorization:owner.authorization}})).status,404);
 fixture.revokeFixtureSession(owner.sessionId);
 assert.equal((await call(route+'/students',owner.authorization)).status,401);
 }finally{if(api)await api.close();await db.close();}
});
