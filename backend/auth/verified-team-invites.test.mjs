import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth} from './session.mjs';
import {createAuthAdapter} from './adapter.mjs';
import {startVerifiedTeamInviteApi} from './verified-team-invites.mjs';
import {teamList} from '../api/team.ts';
test('signed bound invitation, explicit identity and unit, replay denial and custom access only',async()=>{
 const db=await createDb();let api;
 try{
  const d=await seedDemo(db),actors=[d.actorId,d.employeeActorId,d.otherEmployeeActorId,d.receptionActorId,d.otherActorId],subjects=[];
  for(const actor of actors)subjects.push((await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[actor])).rows[0].auth_subject);
  const auth=await createSyntheticAuth({subjects}),tokens=await Promise.all(subjects.map(subject=>auth.issueFixtureSession(subject,{assurance:'aal2'})));
  const [owner,employee,otherEmployee,reception,otherOwner]=tokens.map(t=>t.authorization),weak=(await auth.issueFixtureSession(subjects[1])).authorization;
  api=await startVerifiedTeamInviteApi({db,verifySession:auth.verifySession});const base='http://127.0.0.1:'+api.server.address().port+'/api/v1/tenants/';
  const path=base+d.tenantId+'/units/'+d.unitId+'/bound-invites',second=base+d.tenantId+'/units/'+d.secondUnitId+'/bound-invites',other=base+d.otherTenantId+'/units/'+d.otherUnitId+'/bound-invites';
  const profile=randomUUID(),profile2=randomUUID();
  await db.withContext({tenantId:d.tenantId,actorId:d.actorId},async tx=>{for(const [id,unit] of [[profile,d.unitId],[profile2,d.secondUnitId]])await tx.query("INSERT INTO team_profile(tenant_id,id,unit_id,name,permissions) VALUES($1,$2,$3,'Demo recepção limitada',ARRAY['read','student.write'])",[d.tenantId,id,unit])});
  const req=async(url,token,method='POST',payload={},extra={})=>fetch(url,{method,headers:{...(token?{authorization:token}:{}),...(method==='POST'?{'content-type':'application/json'}:{}),...extra},...(method==='POST'?{body:JSON.stringify(payload)}:{})});
  const create={targetPrincipalId:d.employeeActorId,profileId:profile,requestRef:randomUUID()};
  assert.equal((await req(path,undefined,'POST',create)).status,401);assert.equal((await req(path,reception,'POST',create)).status,403);assert.equal((await req(path,owner,'POST',create,{'x-demo-session':'demo-a-owner'})).status,401);
  assert.equal((await req(path,otherOwner,'POST',create)).status,403);assert.equal((await req(path,owner,'POST',{...create,targetPrincipalId:d.actorId})).status,403);assert.equal((await req(path,owner,'POST',{...create,targetPrincipalId:d.otherEmployeeActorId})).status,403);
  const made=await req(path,owner,'POST',create);assert.equal(made.status,201,await made.clone().text());const invite=await made.json();assert.equal(invite.targetPrincipalId,d.employeeActorId);assert.equal(invite.status,'pending');
  assert.equal((await (await req(path,owner,'POST',create)).json()).id,invite.id);
  assert.equal((await req(path+'/'+invite.id,employee,'GET')).status,403);
  assert.equal((await req(path+'/'+invite.id+'/accept',weak)).status,403);assert.equal((await req(path+'/'+invite.id+'/accept',otherEmployee)).status,403);
  assert.equal((await req(second+'/'+invite.id+'/accept',employee)).status,403);assert.equal((await req(other+'/'+invite.id+'/accept',employee)).status,403);
  const attempts=await Promise.all([req(path+'/'+invite.id+'/accept',employee),req(path+'/'+invite.id+'/accept',employee)]);assert.deepEqual(attempts.map(r=>r.status).sort(),[200,403]);const accepted=attempts.find(r=>r.status===200);const receipt=await accepted.json();
  assert.equal(receipt.status,'accepted');assert.ok(receipt.membershipId);assert.equal(receipt.targetPrincipalId,undefined);
  assert.equal((await req(path+'/'+invite.id+'/accept',employee)).status,403);
  assert.equal((await req(path+'/'+invite.id+'/revoke',owner)).status,403);
  const a=createAuthAdapter({db,verifySession:auth.verifySession});
  const context={tenantId:d.tenantId,unitId:d.unitId};assert.equal(await a.withVerifiedContext(employee,context,async tx=>(await tx.query("SELECT can_unit($1,$2,'student.write') AS ok",[d.tenantId,d.unitId])).rows[0].ok),true);
  assert.equal(await a.withVerifiedContext(employee,context,async tx=>(await tx.query("SELECT can_unit($1,$2,'invoice.write') AS ok",[d.tenantId,d.unitId])).rows[0].ok),false);
  await assert.rejects(()=>a.withVerifiedContext(employee,{...context,unitId:d.secondUnitId},async()=>true));
  const revoked=await (await req(second,owner,'POST',{...create,profileId:profile2,requestRef:randomUUID()})).json();assert.equal((await req(second+'/'+revoked.id+'/revoke',owner)).status,200);assert.equal((await req(second+'/'+revoked.id+'/accept',employee)).status,403);
  const expired=await (await req(second,owner,'POST',{...create,profileId:profile2,requestRef:randomUUID()})).json();
  await db.query("UPDATE athlyon.team_bound_invite SET created_at=now()-interval '8 days',expires_at=now()-interval '1 day' WHERE tenant_id=$1 AND id=$2",[d.tenantId,expired.id]);
  assert.equal((await (await req(second+'/'+expired.id,owner,'GET')).json()).status,'expired');assert.equal((await req(second+'/'+expired.id+'/accept',employee)).status,403);
  const conflict=await (await req(path,owner,'POST',{...create,requestRef:randomUUID()})).json();
  assert.equal((await req(path+'/'+conflict.id+'/accept',employee)).status,409);
  assert.equal((await (await req(path+'/'+conflict.id,owner,'GET')).json()).status,'pending'); // rollback both acceptance and membership
  const disabled=await (await req(second,owner,'POST',{...create,profileId:profile2,requestRef:randomUUID()})).json();
  await db.withContext({tenantId:d.tenantId,actorId:d.actorId},t=>t.query('UPDATE team_profile SET enabled=false WHERE tenant_id=$1 AND id=$2',[d.tenantId,profile2]));
  assert.equal((await req(second+'/'+disabled.id+'/accept',employee)).status,403);
  assert.equal((await (await req(second+'/'+disabled.id,owner,'GET')).json()).status,'pending');
  auth.revokeFixtureSession(tokens[1].sessionId);assert.equal((await req(path+'/'+invite.id+'/accept',employee)).status,401);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM athlyon.membership WHERE principal_id=$1 AND role_name='custom' AND enabled",[d.employeeActorId])).rows[0].n,1);
  assert.ok((await db.query("SELECT count(*)::int AS n FROM athlyon.audit_event WHERE entity='team_bound_invite'")).rows[0].n>=4);
  const audit=await db.withContext({tenantId:d.tenantId,actorId:d.actorId},tx=>teamList(tx,{tenantId:d.tenantId,actorId:d.actorId,unitId:d.unitId},'team-audit',[]));
  assert.ok(audit.items.some(x=>x.entity==='team_bound_invite'&&x.entityId===invite.id&&x.action==='INSERT'));
  assert.ok(audit.items.some(x=>x.entity==='team_bound_invite'&&x.entityId===invite.id&&x.action==='UPDATE'));
  assert.equal(audit.items.some(x=>x.entityId===revoked.id),false);

 }finally{if(api)await api.close();await db.close()}
});
