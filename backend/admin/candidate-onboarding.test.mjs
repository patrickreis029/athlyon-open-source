import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth} from '../auth/session.mjs';
import {seedPlatformFixture,createPlatformService} from './platform.mjs';
import {startPlatformLocalApi} from './server.mjs';
test('platform candidate HTTP: signed AAL2, per-unit proposal threshold, review history, no provision or billing',async()=>{
 const db=await createDb();let api;
 try{
  const d=await seedDemo(db),platformSubject=randomUUID();
  const ownerSubject=(await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[d.actorId])).rows[0].auth_subject;
  const adminId=await seedPlatformFixture(db,platformSubject);
  const fixture=await createSyntheticAuth({subjects:[platformSubject,ownerSubject]});
  const admin=await fixture.issueFixtureSession(platformSubject,{assurance:'aal2'});
  const low=await fixture.issueFixtureSession(platformSubject,{assurance:'aal1'});
  const owner=await fixture.issueFixtureSession(ownerSubject,{assurance:'aal2'});
  const service=createPlatformService({db,verifySession:fixture.verifySession});api=await startPlatformLocalApi({service});
  const base='http://127.0.0.1:'+api.server.address().port+'/platform/v1/candidates';
  const counts=async()=>{const r=await db.query(`SELECT
    (SELECT count(*) FROM athlyon.tenant) tenants,(SELECT count(*) FROM athlyon.company) companies,
    (SELECT count(*) FROM athlyon.unit) units,(SELECT count(*) FROM athlyon.principal) principals,
    (SELECT count(*) FROM athlyon.membership) memberships,(SELECT count(*) FROM athlyon.invoice) invoices,
    (SELECT count(*) FROM athlyon.saas_license_obligation) license_obligations,
    (SELECT count(*) FROM athlyon_platform.organization_control) organizations`);return r.rows[0]};
  const before=await counts();
  const payload={candidateRef:'DEMO-CANDIDATE-501',academyName:'Academia Exemplo Triagem',declaredUnits:2,declaredStudents:800,maxStudentsPerUnit:501};
  async function req(suffix='',{method='GET',body,token=admin.authorization,version,headers={}}={}){
   const h={...(token?{authorization:token}:{}),...(body!==undefined?{'content-type':'application/json'}:{}),...(version!==undefined?{'if-match':'"'+version+'"'}:{}),...headers};
   const r=await fetch(base+suffix,{method,headers:h,...(body!==undefined?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json(),etag:r.headers.get('etag'),cache:r.headers.get('cache-control')};
  }
  const post=(suffix,body,version,token=admin.authorization)=>req(suffix,{method:'POST',body,version,token});
  const ok=(r,status)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
  assert.equal((await req('',{token:null})).status,401);assert.equal((await req('',{token:low.authorization})).status,403);assert.equal((await req('',{token:owner.authorization})).status,403);
  assert.equal((await post('',payload,undefined,low.authorization)).status,403);
  assert.equal((await post('',payload,undefined,owner.authorization)).status,403);
  assert.equal((await req('',{headers:{'x-demo-session':'demo-a-owner'}})).status,401);
  assert.equal((await post('',{...payload,cnpj:'00000000000000'})).status,400);
  assert.equal((await post('',{...payload,academyName:'Academia Não Sintética'})).status,400);
  assert.equal((await post('',{...payload,candidateRef:'DEMO-TEST\n'})).status,400);
  assert.equal((await post('',{...payload,maxStudentsPerUnit:300})).status,400);
  assert.equal((await post('',{...payload,maxStudentsPerUnit:801})).status,400);
  assert.equal((await post('',{...payload,declaredUnits:0})).status,400);
  const created=ok(await post('',payload),201),id='/'+created.id;
  assert.equal(created.status,'draft');assert.equal(created.version,1);assert.equal(created.documentPlaceholder,'DEMO-CNPJ-NOT-COLLECTED');
  assert.equal(created.proposalStatus,'proposal_pending');assert.equal(created.history[0].reasonCode,'registered');assert.equal(created.history[0].adminId,adminId);
  assert.deepEqual(ok(await post('',payload),201),created);assert.equal((await post('',{...payload,declaredStudents:801})).status,409);
  assert.equal((await post(id+'/decision',{decision:'approved_fixture',reasonCode:'scope_review_required'},1)).status,409);
  assert.equal((await post(id+'/submit',{})).status,428);
  assert.equal((await post(id+'/submit',{},2)).status,412);
  let r=await post(id+'/submit',{},1);assert.equal(r.etag,'"2"');assert.equal(r.body.status,'pending_review');
  assert.equal((await post(id+'/decision',{decision:'approved_fixture',reasonCode:'criteria_reviewed'},2)).status,400);
  r=await post(id+'/decision',{decision:'approved_fixture',reasonCode:'scope_review_required'},2);assert.equal(r.etag,'"3"');const approved=ok(r,200);
  assert.equal(approved.status,'approved_fixture');assert.equal(approved.proposalStatus,'proposal_pending');assert.equal(approved.tenantCreated,false);assert.equal(approved.identityCreated,false);assert.equal(approved.licenseEnabled,false);assert.equal(approved.billingCreated,false);
  assert.deepEqual(approved.history.map(h=>h.status),['draft','pending_review','approved_fixture']);
  assert.equal((await post(id+'/decision',{decision:'rejected_fixture',reasonCode:'declined_fixture'},3)).status,409);
  assert.equal((await post(id+'/decision',{decision:'approved_fixture',reasonCode:'scope_review_required'},2)).status,412);
  assert.deepEqual(ok(await req(id),200),approved);
  const balanced=ok(await post('',{...payload,candidateRef:'DEMO-CANDIDATE-500',declaredStudents:1000,maxStudentsPerUnit:500}),201);
  assert.equal(balanced.proposalStatus,'not_calculated');assert.equal(balanced.maxStudentsPerUnit,500);
  ok(await post('/'+balanced.id+'/submit',{},1),200);
  assert.equal(ok(await post('/'+balanced.id+'/decision',{decision:'approved_fixture',reasonCode:'criteria_reviewed'},2),200).proposalStatus,'not_calculated');
  const rejected=ok(await post('',{...payload,candidateRef:'DEMO-CANDIDATE-REJECTED'}),201);ok(await post('/'+rejected.id+'/submit',{},1),200);
  assert.equal(ok(await post('/'+rejected.id+'/decision',{decision:'rejected_fixture',reasonCode:'incomplete_scope'},2),200).status,'rejected_fixture');
  assert.equal(ok(await req(),200).items.length,3);assert.equal((await req(id)).cache,'no-store');
  assert.deepEqual(await counts(),before);
  const acl=(await db.query(`SELECT
   has_table_privilege('athlyon_app','athlyon_platform.candidate_onboarding','SELECT') app_read,
   has_table_privilege('athlyon_platform_admin','athlyon_platform.candidate_onboarding','UPDATE') update_candidate,
   has_table_privilege('athlyon_platform_admin','athlyon_platform.candidate_onboarding_history','DELETE') delete_history,
   has_table_privilege('athlyon_platform_admin','athlyon.tenant','INSERT') tenant_insert`)).rows[0];
  assert.deepEqual(acl,{app_read:false,update_candidate:false,delete_history:false,tenant_insert:false});
  fixture.revokeFixtureSession(admin.sessionId);assert.equal((await req(id)).status,401);
 }finally{if(api)await api.close();await db.close();}
});
