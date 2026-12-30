import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth} from './session.mjs';
import {createAuthAdapter} from './adapter.mjs';
import {startVerifiedOperationalApi} from './verified-operations.mjs';
test('signed local operational API requires verified identity, elevated assurance for writes, live owner scope and no demo fallback',async()=>{
 const db=await createDb();let api;
 try{
 const d=await seedDemo(db),subject=async actor=>(await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[actor])).rows[0].auth_subject;
 const ownerSub=await subject(d.actorId),otherSub=await subject(d.otherActorId),receptionSub=await subject(d.receptionActorId);
 const fixture=await createSyntheticAuth({subjects:[ownerSub,otherSub,receptionSub]});
 const owner=await fixture.issueFixtureSession(ownerSub,{assurance:'aal2'}),weak=await fixture.issueFixtureSession(ownerSub),reception=await fixture.issueFixtureSession(receptionSub,{assurance:'aal2'});
 api=await startVerifiedOperationalApi({adapter:createAuthAdapter({db,verifySession:fixture.verifySession})});
 const base='http://127.0.0.1:'+api.server.address().port+'/api/v1/tenants/';
 const path=d.tenantId+'/units/'+d.unitId+'/';
 const call=async(resource,token,payload,override=path,extra={})=>fetch(base+override+resource,{method:payload?'POST':'GET',headers:{...(token?{authorization:token}:{}),...(payload?{'content-type':'application/json','idempotency-key':randomUUID()}:{}),...extra},...(payload?{body:JSON.stringify(payload)}:{})});
 assert.equal((await call('operations-overview',undefined)).status,401);
 assert.equal((await call('operations-overview',owner.authorization,undefined,path,{'x-demo-session':'demo-a-owner'})).status,401);
 assert.equal((await call('operations-overview',owner.authorization)).status,200);
 assert.equal((await call('operations-overview',owner.authorization,undefined,d.otherTenantId+'/units/'+d.otherUnitId+'/')).status,403);
 assert.equal((await call('operations-overview',reception.authorization)).status,403);
 const draft={rows:[{name:'Aluno Exemplo Verified',memberRef:'DEMO-VERIFIED-01'}]};
 assert.equal((await call('operations-imports',weak.authorization,draft)).status,403);
 const created=await call('operations-imports',owner.authorization,draft);assert.equal(created.status,201);const batch=await created.json();
 assert.equal((await call('operations-imports/'+batch.id+'/commit',owner.authorization,{})).status,200);
 const list=await call('students',owner.authorization);assert.equal(list.status,200);assert.ok((await list.json()).items.some(x=>x.memberRef==='DEMO-VERIFIED-01'));
 fixture.revokeFixtureSession(owner.sessionId);assert.equal((await call('operations-overview',owner.authorization)).status,401);
 }finally{if(api)await api.close();await db.close()}
});
