import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth} from '../auth/session.mjs';
import {createAuthAdapter} from '../auth/adapter.mjs';
import {seedPlatformFixture,createPlatformService} from './platform.mjs';
import {startPlatformLocalApi} from './server.mjs';

test('Control plane separado: admin assinado, agregados, readiness, auditoria e owner sem privilégio',async()=>{
 const db=await createDb();
 let api;
 try{
 const d=await seedDemo(db),platformSubject=randomUUID();
 const ownerSubject=(await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[d.actorId])).rows[0].auth_subject;
 await assert.rejects(seedPlatformFixture(db,ownerSubject),/distinct subject/);
 const adminId=await seedPlatformFixture(db,platformSubject);
 const fixture=await createSyntheticAuth({subjects:[platformSubject,ownerSubject]});
 const admin=await fixture.issueFixtureSession(platformSubject,{assurance:'aal2'});
 const low=await fixture.issueFixtureSession(platformSubject,{assurance:'aal1'});
 const owner=await fixture.issueFixtureSession(ownerSubject,{assurance:'aal2'});
 const service=createPlatformService({db,verifySession:fixture.verifySession});
 const tenantAdapter=createAuthAdapter({db,verifySession:fixture.verifySession});
 await assert.rejects(tenantAdapter.withVerifiedContext(admin.authorization,{tenantId:d.tenantId,unitId:d.unitId},()=>true),e=>e.status===403);
 api=await startPlatformLocalApi({service});
 const base='http://127.0.0.1:'+api.server.address().port+'/platform/v1/organizations';
 const get=(suffix='',token=admin.authorization,headers={})=>fetch(base+suffix,{headers:{authorization:token,...headers}});
 const patch=(v,input,token=admin.authorization)=>fetch(base+'/'+d.tenantId,{method:'PATCH',headers:{authorization:token,'content-type':'application/json','if-match':'"'+v+'"'},body:JSON.stringify(input)});
 let res=await get();assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
 const all=await res.json();assert.equal(all.synthetic,true);assert.equal(all.items.length,2);assert.ok(all.items.every(x=>x.unitCount===2&&x.localStatus==='draft'));
 assert.ok(all.items.every(x=>Object.keys(x).sort().join(',')==='billingReadiness,localStatus,modules,name,tenantId,unitCount,updatedAt,version'));
 assert.equal((await get('',owner.authorization)).status,403);
 assert.equal((await get('',low.authorization)).status,403);
 assert.equal((await fetch(base)).status,401);
 assert.equal((await get('',admin.authorization,{'x-demo-session':'demo-a-owner'})).status,401);
 res=await patch(1,{localStatus:'ready_for_review',modules:['students','team'],billingReadiness:'awaiting_homologation'});
 assert.equal(res.status,200);assert.equal(res.headers.get('etag'),'"2"');const updated=await res.json();
 assert.equal(updated.billingReadiness,'awaiting_homologation');assert.deepEqual(updated.modules,['students','team']);
 assert.equal((await patch(1,{localStatus:'paused'})).status,412);
 assert.equal((await patch(2,{billingReadiness:'connected'})).status,400);
 assert.equal((await patch(2,{price:499})).status,400);
 assert.equal((await patch(2,{modules:['team','team']})).status,400);
 assert.equal((await patch(2,{localStatus:'paused'},owner.authorization)).status,403);
 res=await get('/'+d.tenantId+'/audit');assert.equal(res.status,200);const audit=await res.json();
 assert.equal(audit.items.length,2);assert.equal(audit.items[0].version,2);assert.equal(audit.items[0].adminId,adminId);
 const acl=await db.query("SELECT has_table_privilege('athlyon_platform_admin','athlyon.student','SELECT') students,has_table_privilege('athlyon_platform_admin','athlyon.invoice','SELECT') invoices,has_table_privilege('athlyon_app','athlyon_platform.organization_control','SELECT') app_control,has_table_privilege('athlyon_platform_admin','athlyon_platform.control_audit','UPDATE') edit_audit");
 assert.deepEqual(acl.rows[0],{students:false,invoices:false,app_control:false,edit_audit:false});
 // Control plane flags do not actuate or change tenant data/access.
 const op=await db.withContext({tenantId:d.tenantId,unitId:d.unitId,actorId:d.actorId},tx=>tx.query('SELECT id FROM student'));
 assert.equal(op.rows.length,1);
 fixture.revokeFixtureSession(admin.sessionId);
 assert.equal((await get()).status,401);
 }finally{if(api)await api.close();await db.close();}
});
