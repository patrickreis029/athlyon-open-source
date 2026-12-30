// Native PostgreSQL gate for a disposable, loopback-only fixture database.
// Does not provision roles, seed data, connect to hosted databases or enable production.
import {createHash} from 'node:crypto';
import {nativeMigrationSql,nativeTriggerAccessSql} from './pg-native-compat.mjs';
import {readdir,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const MIGRATIONS=new URL('./migrations/',import.meta.url);
const namesPattern=/^\d{4}_[a-z0-9_]+\.sql$/;
const testDatabase=/^athlyon_test_[a-z0-9_]{1,40}$/;
const ROLE={apply:'athlyon_dev_migrator','runtime-check':'athlyon_dev_runtime'};
const prefix='ATHLYON_NATIVE_';
const invariant=(condition,message)=>{if(!condition)throw new Error(message)};
export async function readNativeManifest(dir=MIGRATIONS){
 const names=(await readdir(dir)).filter(n=>n.endsWith('.sql')).sort();
 invariant(names.length>0&&names.every(n=>namesPattern.test(n)),'Unrecognized migration filename');
 invariant(names.every((n,i)=>Number(n.slice(0,4))===i+1),'Migration sequence must be contiguous');
 return Promise.all(names.map(async name=>{const sql=await readFile(new URL(name,dir),'utf8');return{name,sql,checksum:createHash('sha256').update(sql).digest('hex')}}));
}
export function localGateConfig(action,env=process.env){
 invariant(env.NODE_ENV!=='production','Native fixture gate disabled in production');
 invariant(Object.hasOwn(ROLE,action),'Unknown native gate action');
 const database=env[prefix+'DATABASE'],username=env[prefix+'USER'],password=env[prefix+'PASSWORD'],port=Number(env[prefix+'PORT']);
 invariant(typeof database==='string'&&testDatabase.test(database)&&env[prefix+'CONFIRM']===database,'Explicit disposable test database confirmation required');
 invariant(username===ROLE[action]&&typeof password==='string'&&password.length>=16,'Separate fixture identity and password required');
 invariant(Number.isInteger(port)&&port>=1024&&port<=65535,'Explicit local TCP port required');
 // Reject URI/host options, even if the caller assumes they would be ignored.
 invariant(!env[prefix+'DSN']&&!env[prefix+'HOST']&&!env.DATABASE_URL&&!env.PGHOST&&!env.PGSERVICE&&!env.PGOPTIONS,'Remote/implicit connection overrides are not allowed');
 return {host:'127.0.0.1',port,database,user:username,password,ssl:false,options:'',connectionTimeoutMillis:4000,statement_timeout:30000,application_name:'athlyon-native-fixture-gate'};
}
async function verifyIdentity(client,config,action){
 const {rows}=await client.query(`SELECT current_database() AS database,current_user AS username,session_user AS login,
 inet_server_addr()::text AS addr,current_setting('server_version_num')::integer AS version,
 r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication,r.rolinherit
 FROM pg_catalog.pg_roles r WHERE r.rolname=current_user`);
 const r=rows[0];
 invariant(r&&r.database===config.database&&r.username===config.user&&r.login===config.user&&['127.0.0.1/32','127.0.0.1'].includes(r.addr),'Connection is not the explicit loopback fixture identity');
 invariant(r.version>=170000&&r.version<180000,'PostgreSQL 17 required for this gate');
 invariant(!r.rolsuper&&!r.rolbypassrls&&!r.rolcreatedb&&!r.rolreplication,'Excessive privilege for fixture identity');
 invariant(action==='apply'?r.rolcreaterole:!r.rolcreaterole&&!r.rolinherit,'Wrong role administration privilege');
 return r;
}
function checkPrefix(applied,manifest){
 invariant(applied.length<=manifest.length,'Unexpected migration history');
 for(let i=0;i<applied.length;i++){
  invariant(applied[i].name===manifest[i].name,'Unknown/gapped migration history');
  invariant(applied[i].checksum===manifest[i].checksum,'Migration checksum mismatch: '+manifest[i].name);
 }
}
export async function applyNativeMigrations(client,config,manifest){
 await verifyIdentity(client,config,'apply');
 await client.query('BEGIN');
 let committed=false;
 try{
  await client.query("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='120s'; SET LOCAL search_path=pg_catalog; SET LOCAL createrole_self_grant='set'");
  await client.query('SELECT pg_catalog.pg_advisory_xact_lock(170129,20261229)');
  // Never overwrite unrelated schema or adopt an untracked Athlyon schema.
  const prior=(await client.query("SELECT nspname FROM pg_catalog.pg_namespace WHERE nspname IN ('athlyon_meta','athlyon','athlyon_platform')")).rows.map(x=>x.nspname);
  invariant(prior.includes('athlyon_meta')||prior.length===0,'Untracked Athlyon schema present');
  if(!prior.includes('athlyon_meta')){
   await client.query('CREATE SCHEMA athlyon_meta; REVOKE ALL ON SCHEMA athlyon_meta FROM PUBLIC; CREATE TABLE athlyon_meta.migration(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now()); REVOKE ALL ON athlyon_meta.migration FROM PUBLIC;');
  }
  const applied=(await client.query('SELECT name,checksum FROM athlyon_meta.migration ORDER BY name')).rows;
  checkPrefix(applied,manifest);
  invariant(applied.length!==0||!prior.includes('athlyon')&&!prior.includes('athlyon_platform'),'Untracked application schema');
  const pending=manifest.slice(applied.length);
  const bootstrapTriggerAcl=nativeTriggerAccessSql(manifest.slice(0,applied.length),true);
  if(pending.length&&bootstrapTriggerAcl)await client.query(bootstrapTriggerAcl);
  // DDL files are repository-trusted and reviewed; no external SQL passed to CLI.
  for(const migration of pending){
   try{await client.query(nativeMigrationSql(migration));await client.query('INSERT INTO athlyon_meta.migration(name,checksum) VALUES($1,$2)',[migration.name,migration.checksum])}
   catch(error){const e=new Error('Migration failed: '+migration.name+(typeof error.code==='string'&&/^[0-9A-Z]{5}$/.test(error.code)?' ('+error.code+')':''));throw e}
  }
  const cleanupTriggerAcl=nativeTriggerAccessSql(manifest,false);
  if(cleanupTriggerAcl)await client.query(cleanupTriggerAcl);
  await client.query('COMMIT');committed=true;
  return {applied:pending.length,previous:applied.length,manifestCount:manifest.length,synthetic:true};
 }finally{if(!committed)await client.query('ROLLBACK').catch(()=>{})}
}
export async function verifyRuntime(client,config){
 await verifyIdentity(client,config,'runtime-check');
 const rows=(await client.query(`SELECT r.rolname AS role, m.admin_option,m.inherit_option,m.set_option
 FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.roleid
 JOIN pg_catalog.pg_roles u ON u.oid=m.member WHERE u.rolname=current_user ORDER BY r.rolname`)).rows;
 invariant(rows.length===2&&rows.map(r=>r.role).join(',')==='athlyon_app,athlyon_auth_lookup'&&rows.every(r=>!r.admin_option&&!r.inherit_option&&r.set_option),'Runtime must have exactly two SET-only fixture role memberships');
 const acl=(await client.query(`SELECT
 has_database_privilege(current_user,current_database(),'CREATE') AS database_create,
 has_database_privilege(current_user,current_database(),'TEMP') AS database_temp,
 has_schema_privilege(current_user,'public','CREATE') AS public_create,
 has_schema_privilege(current_user,'athlyon_meta','USAGE') AS metadata_usage,
 has_schema_privilege(current_user,'athlyon','CREATE') AS app_create,
 has_schema_privilege(current_user,'athlyon_platform','USAGE') AS platform_usage,
 EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_roles r ON r.oid=c.relowner WHERE n.nspname IN ('athlyon','athlyon_meta','athlyon_platform') AND r.rolname=current_user) AS owns_objects`)).rows[0];
 invariant(acl&&Object.values(acl).every(v=>v===false),'Runtime ownership or direct schema/database privilege detected');
 // Prove the expected role switches, then clear transaction-local role.
 await client.query('BEGIN');
 try{for(const role of ['athlyon_app','athlyon_auth_lookup']){
  await client.query('SET LOCAL ROLE '+role);
  const r=(await client.query('SELECT current_user AS role')).rows[0];invariant(r?.role===role,'Runtime role switch failed');
 }}finally{await client.query('ROLLBACK')}
 return{verified:true,roles:rows.map(r=>r.role),synthetic:true};
}
async function cli(){
 const action=process.argv[2];
 if(action==='manifest'){
  const manifest=await readNativeManifest();console.log(JSON.stringify(manifest.map(m=>({name:m.name,checksum:m.checksum,nativeChecksum:createHash('sha256').update(nativeMigrationSql(m)).digest('hex')})),null,2));return;
 }
 const config=localGateConfig(action);
 const require=createRequire(new URL('../auth/package.json',import.meta.url));
 const {Client}=require('pg');const client=new Client(config);
 try{await client.connect();const result=action==='apply'?await applyNativeMigrations(client,config,await readNativeManifest()):await verifyRuntime(client,config);console.log(JSON.stringify(result))}
 finally{await client.end().catch(()=>{})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)cli().catch(e=>{console.error('Native fixture gate failed:',e instanceof Error&&/^(Migration failed|Migration checksum mismatch|Native fixture gate disabled|Explicit disposable|Separate fixture|Unknown native|Explicit local|Remote\/implicit|Connection is not|PostgreSQL 17|Excessive privilege|Wrong role|Untracked|Unknown\/gapped|Unexpected migration|Runtime must|Runtime ownership|Runtime role switch)/.test(e.message)?e.message:'Database operation unavailable; inspect local secure logs.');process.exitCode=1});
