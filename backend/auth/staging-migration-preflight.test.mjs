import test from 'node:test';
import assert from 'node:assert/strict';
import {stagingPreflightConfig,runStagingPreflight,currentPreflightManifestDigest} from './staging-migration-preflight.mjs';
const now=Date.parse('2027-01-01T00:00:00.000Z');
const fixture={ATHLYON_PREFLIGHT_ENABLED:'1',ATHLYON_PREFLIGHT_CONFIRM:'athlyon_staging_db',ATHLYON_PREFLIGHT_WINDOW_START:'2026-12-31T23:55:00.000Z',ATHLYON_PREFLIGHT_WINDOW_END:'2027-01-01T00:05:00.000Z',ATHLYON_PREFLIGHT_DATABASE_URL:'postgresql://athlyon_staging_db_user:demo-secret@staging-db.example.invalid/athlyon_staging_db?sslmode=require'};
test('preflight connection restricted to approved staging and short time, no network',()=>{
 const c=stagingPreflightConfig(fixture,now);
 assert.equal(c.ssl.minVersion,'TLSv1.2');assert.equal(c.ssl.rejectUnauthorized,false);
 for(const extra of [{ATHLYON_PREFLIGHT_ENABLED:'0'},{ATHLYON_PREFLIGHT_CONFIRM:'other'},{ATHLYON_PREFLIGHT_WINDOW_END:'2027-01-02T00:00:00.000Z'},{ATHLYON_PREFLIGHT_DATABASE_URL:fixture.ATHLYON_PREFLIGHT_DATABASE_URL.replace('staging-db.example.invalid','unrelated')},{ATHLYON_PREFLIGHT_DATABASE_URL:fixture.ATHLYON_PREFLIGHT_DATABASE_URL+'%26options%3Dtest'},{PGHOST:'other'}])assert.throws(()=>stagingPreflightConfig({...fixture,...extra},now));
 assert.throws(()=>stagingPreflightConfig(fixture,Date.parse(fixture.ATHLYON_PREFLIGHT_WINDOW_END)));
});
test('catalog probe returns only booleans, rollback and no apply authorization',async()=>{
 const config=stagingPreflightConfig(fixture,now),calls=[];
 const row={db:'athlyon_staging_db',username:'athlyon_staging_db_user',login:'athlyon_staging_db_user',version:170012,readonly:'on',rolsuper:false,rolbypassrls:false,rolcreaterole:true,rolcreatedb:false,rolreplication:false,db_create:true,app_schema_exists:false,namespace_role_exists:false,user_relation_exists:false,ssl:true,tls:'TLSv1.3'};
 const client=(r)=>({connect:async()=>{},query:async(q,p)=>{calls.push([q,p]);return {rows:q.startsWith('SELECT')?[r]:[]}},end:async()=>{}});
 const result=await runStagingPreflight(config,()=>client(row),'a'.repeat(64));
 assert.equal(result.scopeVerified,true);assert.equal(result.stagingEmpty,true);assert.equal(result.provisioningRoleCandidate,true);assert.equal(result.peerIdentityVerified,false);assert.equal(result.readyToApply,false);
 assert.equal(calls[0][0],'BEGIN READ ONLY');assert.equal(calls[2][0],'ROLLBACK');assert.equal(calls.filter(([q])=>q.startsWith('SELECT')).length,1);
 const drift=await runStagingPreflight(config,()=>client({...row,app_schema_exists:true}),'a'.repeat(64));assert.equal(drift.stagingEmpty,false);assert.equal(drift.readyToApply,false);
 const wrong=await runStagingPreflight(config,()=>client({...row,db:'other'}),'a'.repeat(64));assert.equal(wrong.scopeVerified,false);assert.equal(wrong.readyToApply,false);
 await assert.rejects(runStagingPreflight({...config},()=>client(row),'a'.repeat(64)));
 assert.match(await currentPreflightManifestDigest(),/^[a-f0-9]{64}$/);
});
