import test from 'node:test';
import assert from 'node:assert/strict';
import {readNativeManifest,localGateConfig,applyNativeMigrations,verifyRuntime} from './pg-native-gate.mjs';
const env={ATHLYON_NATIVE_DATABASE:'athlyon_test_gate',ATHLYON_NATIVE_CONFIRM:'athlyon_test_gate',ATHLYON_NATIVE_USER:'athlyon_dev_migrator',ATHLYON_NATIVE_PASSWORD:'synthetic-gate-password',ATHLYON_NATIVE_PORT:'55432'};
const cfg=localGateConfig('apply',env),runtime=localGateConfig('runtime-check',{...env,ATHLYON_NATIVE_USER:'athlyon_dev_runtime'});
const migrations=[{name:'0001_demo.sql',checksum:'one',sql:'DDL ONE'},{name:'0002_demo.sql',checksum:'two',sql:'DDL TWO'}];
function fixture(config,{history=[],schemas=[],failure='',identity={},members,acl}={}){
 const calls=[];let currentRole=config.user;
 const client={query:async(sql,params)=>{calls.push({sql,params});if(sql===failure)throw Object.assign(new Error('fixture hidden message'),{code:'42501'});
 if(sql.includes('current_database() AS database'))return{rows:[{database:config.database,username:config.user,login:config.user,addr:'127.0.0.1/32',version:170002,rolsuper:false,rolbypassrls:false,rolcreatedb:false,rolreplication:false,rolcreaterole:config.user===cfg.user,rolinherit:false,...identity}]};
 if(sql.includes('SELECT nspname FROM'))return{rows:schemas.map(nspname=>({nspname}))};
 if(sql.includes('SELECT name,checksum FROM'))return{rows:history};
 if(sql.includes('FROM pg_catalog.pg_auth_members'))return{rows:members??['athlyon_app','athlyon_auth_lookup'].map(role=>({role,admin_option:false,inherit_option:false,set_option:true}))};
 if(sql.includes('has_database_privilege'))return{rows:[acl??{database_create:false,database_temp:false,public_create:false,metadata_usage:false,app_create:false,platform_usage:false,owns_objects:false}]};
 if(sql.startsWith('SET LOCAL ROLE '))currentRole=sql.slice(15);
 if(sql==='SELECT current_user AS role')return{rows:[{role:currentRole}]};
 return{rows:[]}}};
 return {client,calls};
}
test('CLI manifest reads actual contiguous SQL files and unique SHA256 checksums, no database',async()=>{
 const m=await readNativeManifest();assert.ok(m.length>=34);assert.equal(m[0].name,'0001_foundation.sql');assert.ok(m.every(v=>/^[a-f0-9]{64}$/.test(v.checksum)));assert.equal(new Set(m.map(x=>x.name)).size,m.length);
});
test('config requires explicit disposable name, confirmation, local port and dedicated role; production and implicit URI refused',()=>{
 assert.equal(cfg.host,'127.0.0.1');assert.equal(cfg.ssl,false);assert.notEqual(cfg.user,runtime.user);
 for(const change of [{NODE_ENV:'production'},{ATHLYON_NATIVE_DATABASE:'athlyon_staging_db'},{ATHLYON_NATIVE_CONFIRM:'other'},{ATHLYON_NATIVE_USER:'athlyon_dev_runtime'},{ATHLYON_NATIVE_PORT:'0'},{ATHLYON_NATIVE_HOST:'example.invalid'},{DATABASE_URL:'postgres://example.invalid'},{PGHOST:'example.invalid'},{PGOPTIONS:'-c role=bad'}])assert.throws(()=>localGateConfig('apply',{...env,...change}));
});
test('migration gate mock validates identity, locks once, applies ordered files and metadata in one transaction',async()=>{
 const {client,calls}=fixture(cfg);const v=await applyNativeMigrations(client,cfg,migrations);assert.equal(v.applied,2);const sql=calls.map(c=>c.sql);
 assert.ok(sql.indexOf('BEGIN')<sql.findIndex(x=>x.includes('pg_advisory_xact_lock')));assert.ok(sql.indexOf('DDL ONE')<sql.indexOf('DDL TWO'));assert.equal(sql.at(-1),'COMMIT');assert.deepEqual(calls.filter(c=>c.sql.includes('INSERT INTO athlyon_meta')).map(c=>c.params),[['0001_demo.sql','one'],['0002_demo.sql','two']]);
 const repeat=fixture(cfg,{history:migrations.map(({name,checksum})=>({name,checksum})),schemas:['athlyon','athlyon_meta']});assert.equal((await applyNativeMigrations(repeat.client,cfg,migrations)).applied,0);assert.ok(!repeat.calls.some(c=>c.sql.startsWith('DDL')));
});
test('migration rejects drift, gaps, unmanaged schema, wrong identity and rolls back failure',async()=>{
 for(const input of [
 {history:[{name:'0001_demo.sql',checksum:'wrong'}],schemas:['athlyon_meta']},
 {history:[{name:'0002_demo.sql',checksum:'two'}],schemas:['athlyon_meta']},
 {schemas:['athlyon']},
 {schemas:['athlyon','athlyon_meta']},
 {failure:'DDL TWO'},
 ]){const f=fixture(cfg,input);await assert.rejects(()=>applyNativeMigrations(f.client,cfg,migrations));assert.equal(f.calls.at(-1).sql,'ROLLBACK');assert.ok(!f.calls.some(c=>c.sql==='COMMIT'))}
 for(const identity of [{database:'r7_db'},{addr:'10.0.0.1'},{rolsuper:true},{version:160000},{rolcreaterole:false}]){const f=fixture(cfg,{identity});await assert.rejects(()=>applyNativeMigrations(f.client,cfg,migrations));assert.ok(!f.calls.some(c=>c.sql==='BEGIN'))}
});
test('runtime mock checks exactly two SET-only grants, rejects ownership, superuser, inheritance and broad membership',async()=>{
 const f=fixture(runtime);assert.equal((await verifyRuntime(f.client,runtime)).verified,true);assert.equal(f.calls.at(-1).sql,'ROLLBACK');
 for(const input of [{identity:{rolinherit:true}},{identity:{rolbypassrls:true}},{members:[{role:'athlyon_domain',admin_option:false,inherit_option:false,set_option:true}]},{acl:{database_create:true}}]){const f=fixture(runtime,input);await assert.rejects(()=>verifyRuntime(f.client,runtime));assert.ok(!f.calls.some(c=>c.sql.startsWith('SET LOCAL ROLE')))}
});
