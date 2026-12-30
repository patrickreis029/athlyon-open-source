import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth} from './session.mjs';
import {createAuthAdapter} from './adapter.mjs';
import {startVerifiedOperationalApi} from './verified-operations.mjs';

test('signed registration and versioned correction enforce live student scope, role, assurance, idempotency and no access side effects',async()=>{
 const db=await createDb();let api;
 try{
  const d=await seedDemo(db);
  const subject=async actor=>(await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[actor])).rows[0].auth_subject;
  const ownerSub=await subject(d.actorId),recSub=await subject(d.receptionActorId),finSub=await subject(d.financeActorId),otherSub=await subject(d.otherActorId);
  const fixture=await createSyntheticAuth({subjects:[ownerSub,recSub,finSub,otherSub]});
  const issue=s=>fixture.issueFixtureSession(s,{assurance:'aal2'});
  const [owner,reception,finance,other,weak]=await Promise.all([issue(ownerSub),issue(recSub),issue(finSub),issue(otherSub),fixture.issueFixtureSession(ownerSub)]);
  api=await startVerifiedOperationalApi({adapter:createAuthAdapter({db,verifySession:fixture.verifySession})});
  const origin='http://127.0.0.1:'+api.server.address().port;
  const route=(tenant=d.tenantId,unit=d.unitId)=>origin+'/api/v1/tenants/'+tenant+'/units/'+unit+'/students';
  const call=(url,session,method='GET',payload,key,etag,extra={})=>fetch(url,{method,headers:{...(session?{authorization:session.authorization}:{}),...(payload?{'content-type':'application/json'}:{}),...(key?{'idempotency-key':key}:{}),...(etag?{'if-match':etag}:{}),...extra},...(payload?{body:JSON.stringify(payload)}:{})});
  const data={name:'Aluno Exemplo Registro Assinado',memberRef:'DEMO-VERIFIED-REG-01'},key=randomUUID();
  assert.equal((await call(route(),null,'POST',data,key)).status,401);
  assert.equal((await call(route(),owner,'POST',data,key,undefined,{'x-demo-session':'demo-a-owner'})).status,401);
  for(const denied of [weak,finance,other])assert.equal((await call(route(),denied,'POST',data,key)).status,403);
  assert.equal((await call(route(d.tenantId,d.secondUnitId),reception,'POST',data,key)).status,403);
  assert.equal((await call(route(),owner,'POST',data)).status,400);
  assert.equal((await call(route(),owner,'POST',{...data,tenantId:d.otherTenantId},randomUUID())).status,400);
  assert.equal((await call(route(),owner,'POST',{name:'Nome sem marcador',memberRef:'DEMO-VALID'},randomUUID())).status,400);
  assert.equal((await call(route(),owner,'POST',{...data,memberRef:'123456789'},randomUUID())).status,400);
  const created=await call(route(),reception,'POST',data,key);assert.equal(created.status,201);assert.equal(created.headers.get('cache-control'),'no-store');
  const student=await created.json();assert.equal(student.status,'registered');assert.equal(student.tenantId,d.tenantId);assert.equal(student.unitId,d.unitId);
  assert.equal(created.headers.get('etag'),'"'+student.version+'"');
  const duplicate=await call(route(),reception,'POST',data,key);
  assert.equal(duplicate.status,201);assert.equal((await duplicate.json()).id,student.id);
  assert.equal((await call(route(),reception,'POST',{...data,name:'Aluno Exemplo Outro nome'},key)).status,409);
  const studentURL=route()+'/'+student.id;
  const read=await call(studentURL,owner);assert.equal(read.status,200);
  const etag=read.headers.get('etag');assert.equal(etag,'"'+student.version+'"');
  const change={name:'Aluno Exemplo Corrigido'},editKey=randomUUID();
  assert.equal((await call(studentURL,reception,'PATCH',change,editKey,etag)).status,403);
  assert.equal((await call(studentURL,owner,'PATCH',change,editKey)).status,428);
  assert.equal((await call(studentURL,owner,'PATCH',{status:'active'},editKey,etag)).status,400);
  assert.equal((await call(studentURL,owner,'PATCH',{name:'Nome sem marcador'},editKey,etag)).status,400);
  const edited=await call(studentURL,owner,'PATCH',change,editKey,etag);assert.equal(edited.status,200);const changed=await edited.json();assert.equal(changed.name,change.name);assert.ok(changed.version>student.version);
  const replay=await call(studentURL,owner,'PATCH',change,editKey,etag);assert.equal(replay.status,200);assert.deepEqual(await replay.json(),changed);
  assert.equal((await call(studentURL,owner,'PATCH',change,randomUUID(),etag)).status,412);
  assert.equal((await call(route(d.tenantId,d.secondUnitId)+'/'+student.id,owner,'PATCH',change,randomUUID(),etag)).status,404);
  assert.equal((await call(route(d.otherTenantId,d.otherUnitId)+'/'+student.id,owner,'PATCH',change,randomUUID(),etag)).status,403);
  assert.equal(Number((await db.query('SELECT COUNT(*) AS n FROM athlyon.student WHERE tenant_id=$1 AND member_ref=$2',[d.tenantId,data.memberRef])).rows[0].n),1);
  assert.equal(Number((await db.query('SELECT COUNT(*) AS n FROM athlyon.enrollment WHERE tenant_id=$1 AND student_id=$2',[d.tenantId,student.id])).rows[0].n),0);
  // Disable only this synthetic membership; an otherwise valid JWT must not
  // replay a receipt or create a new student after the authorization changes.
  await db.query('UPDATE athlyon.membership SET enabled=false WHERE tenant_id=$1 AND principal_id=$2 AND unit_id=$3',[d.tenantId,d.receptionActorId,d.unitId]);
  assert.equal((await call(route(),reception,'POST',data,key)).status,403);
  fixture.revokeFixtureSession(reception.sessionId);
  assert.equal((await call(route(),reception,'POST',data,key)).status,401);
 }finally{if(api)await api.close();await db.close()}
});
