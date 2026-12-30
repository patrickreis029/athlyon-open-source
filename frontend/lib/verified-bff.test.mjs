import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {createVerifiedBff} from './verified-bff.ts';
import {createDb,seedDemo} from '../../backend/db/index.mjs';
import {createSyntheticAuth} from '../../backend/auth/session.mjs';
import {createAuthAdapter} from '../../backend/auth/adapter.mjs';
import {startVerifiedOperationalApi} from '../../backend/auth/verified-operations.mjs';

const appOrigin='http://127.0.0.1:3101',prefix='/api/verified-bff/';
const opaque=()=>randomBytes(32).toString('base64url'),sha=x=>createHash('sha256').update(x).digest('hex');
const validUntil=()=>Math.floor(Date.now()/1000)+240;
function browser(path,{session,method='GET',body,origin=appOrigin,csrf,headers={}}={}){
 const h={...(session?{cookie:'__Host-athlyon-session='+session.handle}:{}),...(origin!==null?{origin}:{}),'sec-fetch-site':'same-origin',...(csrf?{'x-athlyon-csrf':csrf}:{}),...(body!==undefined?{'content-type':'application/json'}:{}),...headers};
 return new Request(appOrigin+prefix+path,{method,headers:h,...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{})});
}
const checkPrivate=r=>{assert.match(r.headers.get('cache-control'),/no-store/);assert.equal(r.headers.get('set-cookie'),null);assert.equal(r.headers.get('access-control-allow-origin'),null);};
const ok=async(r,status)=>{checkPrivate(r);const body=await r.json();assert.equal(r.status,status,JSON.stringify(body));return body;};

test('actual signed local API + PGlite: opaque cookie, live server scope and safe student read/create/edit',async t=>{
 const db=await createDb();const d=await seedDemo(db);
 const subj=async id=>(await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[id])).rows[0].auth_subject;
 const ownerSub=await subj(d.actorId),receptionSub=await subj(d.receptionActorId),otherSub=await subj(d.otherActorId);
 const signed=await createSyntheticAuth({subjects:[ownerSub,receptionSub,otherSub]});
 const adapter=createAuthAdapter({db,verifySession:signed.verifySession});
 const api=await startVerifiedOperationalApi({adapter,port:0});t.after(async()=>{await api.close();await db.close()});
 const store=new Map(),selections=new Map();
 const session=async(subject,tenantId,unitId,assurance='aal2')=>{
   const issuance=await signed.issueFixtureSession(subject,{assurance}),handle=opaque(),csrf=opaque();
   const verified=await signed.verifySession(issuance.authorization);
   store.set(handle,{authorization:issuance.authorization,csrfHash:sha(csrf),subject,sessionId:issuance.sessionId,expiresAt:verified.expiresAt});
   selections.set(issuance.sessionId,{tenantId,unitId});
   return {handle,csrf,sessionId:issuance.sessionId};
 };
 const owner=await session(ownerSub,d.tenantId,d.unitId),reception=await session(receptionSub,d.tenantId,d.unitId),other=await session(otherSub,d.otherTenantId,d.otherUnitId),weak=await session(ownerSub,d.tenantId,d.unitId,'aal1');
 let upstreamCalls=0;
 const handler=createVerifiedBff({enabled:true,mode:'verified-local',appOrigin,backendOrigin:'http://127.0.0.1:'+api.server.address().port,
   loadSession:async handle=>store.get(handle)??null,
   verifySession:signed.verifySession,
   resolveAuthorizedScope:async(identity,authorization)=>{
     const selected=selections.get(identity.sessionId);if(!selected)return null;
     return adapter.withVerifiedContext(authorization,selected,(_tx,context)=>({...selected,subject:identity.subject,sessionId:identity.sessionId}));
   },
   fetchImpl:async(url,init)=>{upstreamCalls++;assert.match(String(url),/^http:\/\/127\.0\.0\.1:\d+\/api\/v1\/tenants\//);assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');assert(!Object.keys(init.headers).some(k=>['cookie','x-demo-session','x-tenant-id','x-unit-id','x-athlyon-csrf'].includes(k)));return fetch(url,init)}
 });
 const call=(path,options)=>handler(browser(path,options));
 assert.equal((await call('students')).status,401);
 assert.equal((await call('students',{session:{handle:opaque()}})).status,401);
 assert.equal((await call('students',{session:owner,headers:{'x-demo-session':'demo-a-owner'}})).status,403);
 assert.equal((await call('students',{session:owner,headers:{authorization:store.get(owner.handle).authorization}})).status,403);
 assert.equal((await call('students',{session:owner,headers:{'x-unit-id':d.secondUnitId}})).status,403);
 assert.equal((await call('students?tenantId='+d.otherTenantId,{session:owner})).status,400);
 assert.equal((await call('payment',{session:owner})).status,404);
 assert.equal(upstreamCalls,0);
 const initial=await ok(await call('students?limit=1',{session:owner}),200);
 assert.equal(initial.synthetic,true);assert.equal(initial.items.length,1);assert.equal(initial.items[0].id,d.studentId);
 const outsider=await ok(await call('students',{session:other}),200);assert.equal(outsider.items[0].id,d.otherStudentId);
 assert.equal((await call('students/'+d.otherStudentId,{session:owner})).status,404);
 const plans=await ok(await call('plans',{session:owner}),200);assert.equal(plans.items[0].id,d.planId);
 const key=randomUUID(),body={name:'Aluno Exemplo BFF Assinado',memberRef:'DEMO-BFF-001'};
 const post=(s,opt={})=>call('students',{session:s,method:'POST',body,csrf:s.csrf,headers:{'idempotency-key':key},...opt});
 for(const r of [
   await post(owner,{origin:null}),
   await post(owner,{origin:'http://127.0.0.1:3102'}),
   await post(owner,{csrf:undefined}),
   await post(owner,{csrf:reception.csrf}),
   await post(owner,{headers:{'idempotency-key':key,'sec-fetch-site':'cross-site'}}),
   await post(weak),
 ])assert.equal(r.status,403);
 assert.equal((await post(reception,{body:{...body,unitId:d.secondUnitId}})).status,400);
 assert.equal((await post(reception,{body:{...body,name:'not synthetic'}})).status,400);
 const created=await post(reception);const etag=created.headers.get('etag');
 const student=await ok(created,201);assert.equal(student.unitId,d.unitId);assert.equal(student.tenantId,d.tenantId);
 assert.equal(etag,'"'+student.version+'"');
 const repeat=await ok(await post(reception),201);assert.equal(student.id,repeat.id);
 assert.equal((await post(reception,{body:{...body,name:'Aluno Exemplo Conflito'}})).status,409);
 const patch=(s,etagValue,keyValue=randomUUID())=>call('students/'+student.id,{session:s,method:'PATCH',body:{name:'Aluno Exemplo Corrigido'},csrf:s.csrf,headers:{'idempotency-key':keyValue,...(etagValue?{'if-match':etagValue}:{})}});
 assert.equal((await patch(reception,etag)).status,403);
 assert.equal((await patch(owner,null)).status,428);
 const updated=await ok(await patch(owner,etag),200);assert.equal(updated.name,'Aluno Exemplo Corrigido');assert(updated.version>student.version);
 assert.equal((await patch(owner,etag)).status,412);
 // Changing server-side selected scope is allowed only if live membership permits.
 selections.set(owner.sessionId,{tenantId:d.tenantId,unitId:d.secondUnitId});
 assert.equal((await call('students/'+student.id,{session:owner})).status,404);
 assert.deepEqual((await ok(await call('students',{session:owner}),200)).items,[]);
 selections.set(reception.sessionId,{tenantId:d.tenantId,unitId:d.secondUnitId});
 assert.equal((await call('students',{session:reception})).status,403);
 selections.set(reception.sessionId,{tenantId:d.tenantId,unitId:d.unitId});
 await db.query('UPDATE membership SET enabled=false WHERE tenant_id=$1 AND principal_id=$2 AND unit_id=$3',[d.tenantId,d.receptionActorId,d.unitId]);
 assert.equal((await post(reception)).status,403);
 signed.revokeFixtureSession(reception.sessionId);assert.equal((await call('students',{session:reception})).status,401);
});

test('disabled/unconfigured, origin, cookie and malformed upstream responses fail closed with no fallback',async()=>{
 const session={handle:opaque(),csrf:opaque()},subject=randomUUID(),sessionId=randomUUID(),tenantId=randomUUID(),unitId=randomUUID(),studentId=randomUUID();
 const token='Bearer test.signature.payload',identity={subject,sessionId,assurance:'aal2',expiresAt:validUntil()};
 const stored={authorization:token,csrfHash:sha(session.csrf),subject,sessionId,expiresAt:validUntil()};
 const scope={subject,sessionId,tenantId,unitId};
 const row={id:studentId,tenantId,unitId,version:1,createdAt:'2027-01-01T00:00:00Z',name:'Aluno Exemplo Mock',memberRef:'DEMO-BFF-MOCK',status:'registered',accessBlocked:false};
 const backendOrigin='http://127.0.0.1:8799';
 let calls=0;
 const base={enabled:true,mode:'verified-local',appOrigin,backendOrigin,
 loadSession:async()=>stored,verifySession:async()=>identity,resolveAuthorizedScope:async()=>scope,
 fetchImpl:async()=>{calls++;return Response.json({items:[{...row,authorization:token,privateField:'private'}],page:{nextCursor:null},debug:'hidden'},{headers:{'set-cookie':'backend=secret'}})}};
 let handler=createVerifiedBff({...base,enabled:false});
 assert.equal((await handler(browser('students',{session}))).status,404);assert.equal(calls,0);
 const previous=process.env.NODE_ENV;
 try{process.env.NODE_ENV='production';const blocked=createVerifiedBff(base);assert.equal((await blocked(browser('students',{session}))).status,404);}
 finally{if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;}
 assert.equal(calls,0);
 for(const unsafe of ['https://example.invalid','http://127.0.0.1:8799/path','http://127.0.0.1:8799?x=1','http://user@127.0.0.1:8799','http://localhost:8799',appOrigin])assert.throws(()=>createVerifiedBff({...base,backendOrigin:unsafe}));
 handler=createVerifiedBff(base);
 assert.equal((await handler(browser('students',{session,headers:{cookie:'__Host-athlyon-session='+session.handle+'; __Host-athlyon-session='+opaque()}}))).status,401);
 assert.equal((await handler(browser('students',{session,headers:{'sec-fetch-site':'same-site'}}))).status,403);
 assert.equal((await handler(browser('students',{session,origin:'http://127.0.0.1:3102'}))).status,403);
 assert.equal((await handler(browser('students?limit=5&limit=6',{session}))).status,400);
 assert.equal((await handler(browser('students',{session,method:'POST',csrf:session.csrf,headers:{'idempotency-key':randomUUID()},body:'x'.repeat(8193)}))).status,413);
 assert.equal(calls,0);
 const r=await ok(await handler(browser('students',{session})),200);
 assert.equal(r.items[0].id,studentId);assert.equal(r.items[0].authorization,undefined);assert.equal(r.items[0].privateField,undefined);assert.equal(r.debug,undefined);
 assert.equal(calls,1);
 for(const override of [
 {loadSession:async()=>null},
 {verifySession:async()=>{throw Object.assign(Error('leak'),{status:401})}},
 {verifySession:async()=>({...identity,subject:randomUUID()})},
 {resolveAuthorizedScope:async()=>({...scope,sessionId:randomUUID()})},
 {resolveAuthorizedScope:async()=>null}
 ]){
 const h=createVerifiedBff({...base,...override});const rr=await h(browser('students',{session}));assert([401,403].includes(rr.status));assert(!(await rr.text()).includes('leak'));
 }
 assert.equal(calls,1);
 for(const fetchImpl of [
  async()=>Response.json({items:[{...row,tenantId:randomUUID()}],page:{nextCursor:null}}),
  async()=>Response.json({items:[{...row,unitId:randomUUID()}],page:{nextCursor:null}}),
  async()=>Response.json({items:[row,row],page:{nextCursor:null}}),
  async()=>Response.json({items:[row],page:{nextCursor:randomUUID()}}),
  async()=>new Response('private',{status:503}),
  async()=>Response.redirect('http://127.0.0.1:8798/private'),
  async()=>{throw Error('leak backend token '+token)}
 ]){
  const h=createVerifiedBff({...base,fetchImpl});const rr=await h(browser('students',{session}));checkPrivate(rr);assert.equal(rr.status,503);const data=await rr.text();assert(!data.includes('leak'));assert(!data.includes(token));
 }
});
