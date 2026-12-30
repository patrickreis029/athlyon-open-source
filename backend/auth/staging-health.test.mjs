import test from 'node:test';
import assert from 'node:assert/strict';
import {stagingConnection,probeStaging,createStagingHealthServer} from './staging-health.mjs';
const env={ATHLYON_STAGING_HEALTH_ENABLED:'1',ATHLYON_STAGING_DATABASE_URL:'postgresql://athlyon_staging_db_user:fixture-secret@staging-db.example.invalid:5432/athlyon_staging_db'};
test('staging requires exact internal DB, user and opt-in, rejects external and injected parameters',()=>{
 assert.equal(stagingConnection(env).ssl.rejectUnauthorized,false);
 for(const v of [undefined,'https://staging.invalid','postgresql://other:fake@staging-db.example.invalid/athlyon_staging_db',env.ATHLYON_STAGING_DATABASE_URL.replace('staging-db.example.invalid','example.invalid'),env.ATHLYON_STAGING_DATABASE_URL.replace('/athlyon_staging_db','/other_db'),env.ATHLYON_STAGING_DATABASE_URL+'?options=-c%20role=owner',env.ATHLYON_STAGING_DATABASE_URL+'?sslmode=disable'])assert.throws(()=>stagingConnection({...env,ATHLYON_STAGING_DATABASE_URL:v}));
 assert.throws(()=>stagingConnection({...env,ATHLYON_STAGING_HEALTH_ENABLED:'0'}));
});
test('probe checks current database, PG17 and read-only transaction without data access or leaked failure',async()=>{
 const calls=[];
 function mock(row){return()=>({connect:async()=>{},query:async sql=>{calls.push(sql);return {rows:sql.startsWith('SELECT')?[row]:[]}},end:async()=>{}})}
 assert.equal(await probeStaging(stagingConnection(env),mock({db:'athlyon_staging_db',version:'170005',locked:'on'})),true);
 assert.equal(calls[0],'BEGIN READ ONLY');assert.equal(calls[2],'ROLLBACK');
 assert.equal(await probeStaging(stagingConnection(env),mock({db:'other_db',version:'170005',locked:'on'})),false);
 assert.equal(await probeStaging(stagingConnection(env),mock({db:'athlyon_staging_db',version:'170005',locked:'off'})),false);
 assert.equal(await probeStaging(stagingConnection(env),()=>({connect:async()=>{throw new Error('fixture secret not returned')},end:async()=>{}})),false);
});
test('health endpoint exposes only generic readiness and denies all other paths/methods, loopback test',async()=>{
 const s=createStagingHealthServer(async()=>true);await new Promise(r=>s.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+s.address().port;
 try{const ok=await fetch(base+'/healthz');assert.equal(ok.status,200);assert.equal(await ok.text(),'ready');assert.equal(ok.headers.get('cache-control'),'no-store');assert.equal((await fetch(base+'/healthz',{method:'POST'})).status,404);assert.equal((await fetch(base+'/healthz?debug=1')).status,404);assert.equal((await fetch(base+'/api/v1/health')).status,404)}finally{await new Promise(r=>s.close(r))}
});
