import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth} from '../auth/session.mjs';
import {seedPlatformFixture,createPlatformService} from './platform.mjs';
import {startPlatformLocalApi} from './server.mjs';
import {handlePlatformBff} from '../../frontend/lib/platform-bff.ts';

test('BFF local: token de fixture só no processo, consulta e alterações HTTP reais, sem fallback',async()=>{
 const old={NODE_ENV:process.env.NODE_ENV,ATHLYON_PLATFORM_DEMO_PORT:process.env.ATHLYON_PLATFORM_DEMO_PORT,ATHLYON_PLATFORM_DEMO_AUTHORIZATION:process.env.ATHLYON_PLATFORM_DEMO_AUTHORIZATION};
 process.env.NODE_ENV='development';
 delete process.env.ATHLYON_PLATFORM_DEMO_PORT;delete process.env.ATHLYON_PLATFORM_DEMO_AUTHORIZATION;
 const db=await createDb();
 let api;
 try{
 const d=await seedDemo(db),subject=randomUUID();
 await seedPlatformFixture(db,subject);
 const fixture=await createSyntheticAuth({subjects:[subject]});
 const session=await fixture.issueFixtureSession(subject,{assurance:'aal2'});
 api=await startPlatformLocalApi({service:createPlatformService({db,verifySession:fixture.verifySession})});
 const page='http://127.0.0.1:3000',path=page+'/api/platform-demo';
 const get=(suffix='',headers={})=>handlePlatformBff(new Request(path+suffix,{headers}));
 const patch=(input,origin=page)=>handlePlatformBff(new Request(path,{method:'PATCH',headers:{'content-type':'application/json',origin},body:JSON.stringify(input)}));
 // Even a running fixture backend is unavailable until explicitly configured.
 assert.equal((await get()).status,503);
 process.env.ATHLYON_PLATFORM_DEMO_PORT=String(api.server.address().port);
 process.env.ATHLYON_PLATFORM_DEMO_AUTHORIZATION=session.authorization;
 let r=await get();assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');const text=await r.text();
 assert.equal(text.includes(session.authorization),false);const data=JSON.parse(text);
 assert.equal(data.synthetic,true);assert.equal(data.items.length,2);assert.ok(data.items.every(o=>o.unitCount===2&&o.localStatus==='draft'));
 assert.equal((await get('',{authorization:'Bearer browser-supplied'})).status,403);
 assert.equal((await get('',{'x-demo-session':'demo-a-owner'})).status,403);
 assert.equal((await handlePlatformBff(new Request('http://elsewhere.invalid/api/platform-demo'))).status,403);
 const update={tenantId:d.tenantId,version:1,localStatus:'ready_for_review',modules:['team','students'],billingReadiness:'awaiting_homologation'};
 assert.equal((await patch(update,'http://elsewhere.invalid')).status,403);
 assert.equal((await handlePlatformBff(new Request(path,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(update)}))).status,403);
 assert.equal((await handlePlatformBff(new Request(path,{method:'PATCH',headers:{'content-type':'application/json','sec-fetch-site':'cross-site','x-athlyon-fixture-intent':'platform'},body:JSON.stringify(update)}))).status,403);
 r=await handlePlatformBff(new Request(path,{method:'PATCH',headers:{'content-type':'application/json','sec-fetch-site':'same-origin','x-athlyon-fixture-intent':'platform'},body:JSON.stringify(update)}));assert.equal(r.status,200);assert.equal((await r.json()).version,2);
 assert.equal((await patch(update)).status,412);
 r=await get('?tenantId='+d.tenantId);assert.equal(r.status,200);assert.equal((await r.json()).items.length,2);
 assert.equal((await patch({...update,version:2,billingReadiness:'connected'})).status,400);
 process.env.NODE_ENV='production';assert.equal((await get()).status,404);process.env.NODE_ENV='development';
 fixture.revokeFixtureSession(session.sessionId);r=await get();assert.equal(r.status,503);assert.equal((await r.text()).includes(session.authorization),false);
 }finally{
 if(api)await api.close();await db.close();
 for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
 }
});
