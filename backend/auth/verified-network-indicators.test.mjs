import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth} from './session.mjs';
import {createAuthAdapter} from './adapter.mjs';
import {startVerifiedOperationalApi} from './verified-operations.mjs';
import {networkSummary} from '../api/modules/network-summary.ts';
import {resolveModuleCommand} from '../api/module-router.ts';
test('signed network report and unit indicators use same SQL, owner only, scope and no-store',async()=>{
 const db=await createDb();let api;
 try{
  const d=await seedDemo(db);
  const ownerContext={tenantId:d.tenantId,unitId:d.unitId,actorId:d.actorId};
  // Distinct registered students in both units, but a shared identity counts
  // once in network total. Other tenant fixture remains isolated.
  await db.withContext(ownerContext,async tx=>{
   await tx.query("INSERT INTO student(tenant_id,id,home_unit_id,display_name,member_ref) VALUES($1,$2,$3,'Aluno Exemplo Rede','DEMO-VERIFIED-NETWORK')",[d.tenantId,randomUUID(),d.unitId]);
  });
  await db.withContext({tenantId:d.tenantId,actorId:d.actorId},async tx=>{
   await tx.query("INSERT INTO student_unit(tenant_id,student_id,unit_id) VALUES($1,$2,$3)",[d.tenantId,d.studentId,d.secondUnitId]);
  });
  const actors=[d.actorId,d.receptionActorId,d.financeActorId,d.otherActorId],subjects=[];
  for(const actor of actors)subjects.push((await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[actor])).rows[0].auth_subject);
  const fixture=await createSyntheticAuth({subjects});
  const sessions=await Promise.all(subjects.map(subject=>fixture.issueFixtureSession(subject)));
  const [owner,reception,finance,otherOwner]=sessions.map(s=>s.authorization);
  api=await startVerifiedOperationalApi({adapter:createAuthAdapter({db,verifySession:fixture.verifySession})});
  const base='http://127.0.0.1:'+api.server.address().port+'/api/v1/tenants/';
  const anchor=base+d.tenantId+'/units/'+d.unitId+'/',otherAnchor=base+d.tenantId+'/units/'+d.secondUnitId+'/',foreign=base+d.otherTenantId+'/units/'+d.otherUnitId+'/',wrong=base+d.tenantId+'/units/'+d.otherUnitId+'/';
  const report='network-summary?start=2027-01-01&end=2027-01-31';
  const request=(prefix,resource,token,extra={})=>fetch(prefix+resource,{headers:{...(token?{authorization:token}:{}),...extra}});
  for(const resource of [report,'operations-overview']){
   assert.equal((await request(anchor,resource)).status,401);
   assert.equal((await request(anchor,resource,owner,{'x-demo-session':'demo-a-owner'})).status,401);
   assert.equal((await request(anchor,resource,reception)).status,403);
   assert.equal((await request(anchor,resource,finance)).status,403);
   assert.equal((await request(foreign,resource,owner)).status,403);
   assert.equal((await request(anchor,resource,otherOwner)).status,403);
   assert.equal((await request(wrong,resource,owner)).status,403);
  }
  const expected=await db.withContext({tenantId:d.tenantId,actorId:d.actorId},tx=>networkSummary(tx,ownerContext,'2027-01-01','2027-01-31'));
  const res=await request(anchor,report,owner);assert.equal(res.status,200,await res.clone().text());assert.equal(res.headers.get('cache-control'),'no-store');
  const network=await res.json();
  const stripTime=({asOf,...x})=>x;
  assert.deepEqual(stripTime(network),stripTime(expected));assert.equal(network.synthetic,true);assert.equal(network.scope,'tenant_network');
  assert.equal(network.units.length,2);assert.equal(network.totals.students.registered,2);assert.equal(network.units.reduce((n,u)=>n+u.students.registered,0),3);
  assert.ok(network.units.every(u=>u.unitId!==d.otherUnitId));
  const alternate=await request(otherAnchor,report,owner);assert.equal(alternate.status,200);assert.deepEqual(stripTime(await alternate.json()),stripTime(network));
  const cmd=await resolveModuleCommand('GET','operations-overview',undefined,undefined,new URLSearchParams());
  const clean=({checkedAt,...x})=>x;
  for(const [prefix,unit] of [[anchor,d.unitId],[otherAnchor,d.secondUnitId]]){
   const ctx={...ownerContext,unitId:unit};
   const expectedUnit=await db.withContext(ctx,tx=>cmd.run(tx,ctx,{}));
   const r=await request(prefix,'operations-overview',owner);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
   assert.deepEqual(clean(await r.json()),clean(expectedUnit));
  }
  assert.equal((await request(anchor,'network-summary?start=2027-02-01&end=2027-01-31',owner)).status,400);
  assert.equal((await request(anchor,'network-summary?start=2027-01-01&start=2027-01-02&end=2027-01-31',owner)).status,400);
  assert.equal((await request(anchor,'operations-overview?bad=1',owner)).status,400);
  assert.equal((await fetch(anchor+'network-summary',{method:'POST',headers:{authorization:owner,'content-type':'application/json'},body:'{}'})).status,403); // write requires AAL2 before routing
  const elevated=(await fixture.issueFixtureSession(subjects[0],{assurance:'aal2'})).authorization;
  assert.equal((await fetch(anchor+'network-summary',{method:'POST',headers:{authorization:elevated,'content-type':'application/json'},body:'{}'})).status,404);
  fixture.revokeFixtureSession(sessions[0].sessionId);assert.equal((await request(anchor,report,owner)).status,401);assert.equal((await request(anchor,'operations-overview',owner)).status,401);
 }finally{if(api)await api.close();await db.close()}
});
