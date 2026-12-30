import test from 'node:test';
import assert from 'node:assert/strict';
import {startLocalApi} from './server.ts';

test('owner manages scoped fixture profiles, invite records, effective grants and revocation',async t=>{
  const app=await startLocalApi({port:0});
  t.after(()=>app.close());
  const address=app.server.address();
  assert(address&&typeof address!=='string');
  const base='http://127.0.0.1:'+address.port;
  const a='/api/v1/tenants/'+app.ids.tenantId+'/units/'+app.ids.unitId;
  const a2='/api/v1/tenants/'+app.ids.tenantId+'/units/'+app.ids.secondUnitId;
  const b='/api/v1/tenants/'+app.ids.otherTenantId+'/units/'+app.ids.otherUnitId;
  async function get(path:string,session='demo-a-owner') {
    const res=await fetch(base+path,{headers:{'x-demo-session':session}});
    return {status:res.status,body:await res.json()};
  }
  async function post(path:string,payload:unknown,key:string,session='demo-a-owner') {
    const res=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','x-demo-session':session,'Idempotency-Key':key},body:JSON.stringify(payload)});
    return {status:res.status,body:await res.json()};
  }
  const ok=(r:{status:number;body:any},status:number)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
  const employee='demo-a-employee';
  assert.equal((await get(a+'/students',employee)).status,403);
  assert.equal((await get(a+'/team-profiles','demo-a-reception')).status,403);
  const candidates=ok(await get(a+'/team-candidates'),200).items;
  assert(candidates.some((x:any)=>x.principalId===app.ids.employeeActorId));
  assert(!candidates.some((x:any)=>x.principalId===app.ids.otherEmployeeActorId||x.principalId===app.ids.actorId));
  const keys=ok(await get(a+'/team-permissions'),200).items.map((x:any)=>x.key);
  assert(keys.includes('invoice.read'));
  assert(!keys.includes('domain.simulate'));
  assert.equal((await post(a+'/team-profiles',{name:'Owner prohibited',permissions:['read','domain.simulate']},'invalid-key')).status,400);
  assert.equal((await post(a+'/team-profiles',{name:'No prerequisites',permissions:['invoice.write']},'missing-prerequisites')).status,400);
  const input={name:'Cadastro apenas',permissions:['read','student.write']};
  const profile=ok(await post(a+'/team-profiles',input,'profile-one'),201);
  assert.deepEqual(profile.permissions,['read','student.write']);
  assert.deepEqual(ok(await post(a+'/team-profiles',input,'profile-one'),201),profile);
  assert.equal((await post(a+'/team-members',{principalId:app.ids.otherEmployeeActorId,profileId:profile.id},'cross-target')).status,404);
  assert.equal((await post(a+'/team-members',{principalId:app.ids.actorId,profileId:profile.id},'owner-target')).status,404);
  assert.equal((await post(a2+'/team-members',{principalId:app.ids.employeeActorId,profileId:profile.id},'other-unit-profile')).status,404);
  const grant=ok(await post(a+'/team-members',{principalId:app.ids.employeeActorId,profileId:profile.id},'grant-one'),201);
  assert.equal(grant.enabled,true);
  assert.equal(grant.roleName,'custom');
  assert.equal((await get(a+'/students',employee)).status,200);
  const created=ok(await post(a+'/students',{name:'Aluno sintético por colaborador',memberRef:'TEAM-1'},'team-student',employee),201);
  assert.equal(created.name,'Aluno sintético por colaborador');
  assert.equal((await get(a+'/invoices',employee)).status,403);
  assert.equal((await get(a2+'/students',employee)).status,403);
  assert.equal((await get(b+'/students',employee)).status,404);
  assert.equal((await post(a+'/team-profiles',input,'employee-profile',employee)).status,403);
  const invite=ok(await post(a+'/team-invites',{recipientRef:'DEMO-TEST-1',profileId:profile.id},'invite'),201);
  assert.equal(invite.status,'pending');
  assert.equal((await post(a+'/team-invites',{recipientRef:'not-a-demo-reference',profileId:profile.id},'invalid-invite')).status,400);
  assert.equal(ok(await post(a+'/team-invites/'+invite.id+'/revoke',{},'invite-revoke'),200).status,'revoked');
  assert.equal(ok(await post(a+'/team-invites/'+invite.id+'/revoke',{},'invite-revoke-two'),200).status,'revoked');
  assert.equal(ok(await post(a+'/team-members/'+grant.id+'/revoke',{},'revoke-grant'),200).enabled,false);
  assert.equal((await get(a+'/students',employee)).status,403);
  assert.equal((await post(a+'/students',{name:'Aluno sintético por colaborador',memberRef:'TEAM-1'},'team-student',employee)).status,403); // auth before idem replay
  const audit=ok(await get(a+'/team-audit'),200).items;
  assert(audit.some((x:any)=>x.entity==='membership'&&x.entityId===grant.id&&x.action==='UPDATE'));
  assert(audit.some((x:any)=>x.entity==='team_profile'&&x.entityId===profile.id&&x.action==='INSERT'));
  assert(audit.some((x:any)=>x.entity==='team_invite'&&x.entityId===invite.id&&x.action==='UPDATE'));
  assert.equal((await get(a+'/team-audit',employee)).status,403);
  const financial=ok(await post(a+'/team-profiles',{name:'Leitura financeira',permissions:['read','invoice.read']},'finance-profile'),201);
  const newGrant=ok(await post(a+'/team-members',{principalId:app.ids.employeeActorId,profileId:financial.id},'financial-grant'),201);
  assert.notEqual(newGrant.id,grant.id);
  assert.equal((await get(a+'/invoices',employee)).status,200);
  assert.equal((await post(a+'/students',{name:'Sem autorização',memberRef:'TEAM-2'},'denied-write',employee)).status,403);
  assert.equal(ok(await post(a+'/team-profiles/'+financial.id+'/revoke',{},'disable-profile'),200).enabled,false);
  assert.equal((await get(a+'/invoices',employee)).status,403);
});
