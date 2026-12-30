import test from 'node:test';
import assert from 'node:assert/strict';
import {rootCertificates} from 'node:tls';
import {X509Certificate} from 'node:crypto';
import {stagingRuntimeConnection,probeStagingRuntimeReadiness} from './pg-staging.mjs';
import {createLocalPgDb} from './pg-local.mjs';
// Public root certificate solely for pure configuration tests. It is not
// trusted/authorized as the staging provider's CA and no network call occurs.
const ca=rootCertificates.find(pem=>{const x=new X509Certificate(pem);return x.ca&&Date.parse(x.validFrom)<=Date.now()&&Date.parse(x.validTo)>Date.now()});
const env={
 ATHLYON_STAGING_RUNTIME_READINESS_ENABLED:'1',
 ATHLYON_STAGING_RUNTIME_CONFIRM:'athlyon_staging_db',
 ATHLYON_STAGING_RUNTIME_HOST:'staging-db.example.invalid',
 ATHLYON_STAGING_RUNTIME_DATABASE:'athlyon_staging_db',
 ATHLYON_STAGING_RUNTIME_USER:'athlyon_staging_runtime',
 ATHLYON_STAGING_RUNTIME_PASSWORD:'synthetic-not-a-real-password-for-test',
 ATHLYON_STAGING_RUNTIME_TRUSTED_CA_PEM:ca
};
test('staging configuration pins exact private identity, refuses implicit DSN and requires CA/hostname verification',()=>{
 const c=stagingRuntimeConnection(env);assert.equal(c.host,env.ATHLYON_STAGING_RUNTIME_HOST);assert.equal(c.database,env.ATHLYON_STAGING_RUNTIME_DATABASE);assert.equal(c.user,'athlyon_staging_runtime');assert.equal(c.port,5432);
 assert.equal(c.ssl.rejectUnauthorized,true);assert.equal(c.ssl.minVersion,'TLSv1.2');assert.equal(c.ssl.servername,c.host);assert.equal(c.options,'');
 assert.equal(c.ssl.checkServerIdentity('ignored',{subjectaltname:'DNS:'+c.host}),undefined);
 assert(c.ssl.checkServerIdentity(c.host,{subjectaltname:'DNS:wrong.invalid'}));
 assert(c.ssl.checkServerIdentity(c.host,{subjectaltname:'DNS:wrong.invalid',subject:{CN:c.host}})); // SAN takes precedence
 for(const edit of [
 {ATHLYON_STAGING_RUNTIME_READINESS_ENABLED:'0'},
 {ATHLYON_STAGING_RUNTIME_CONFIRM:'different-db'},
 {ATHLYON_STAGING_RUNTIME_HOST:'db.example.invalid'},
 {ATHLYON_STAGING_RUNTIME_HOST:'127.0.0.1'},
 {ATHLYON_STAGING_RUNTIME_DATABASE:'unrelated_db'},
 {ATHLYON_STAGING_RUNTIME_USER:'athlyon_staging_db_user'},
 {ATHLYON_STAGING_RUNTIME_USER:'athlyon_dev_migrator'},
 {ATHLYON_STAGING_RUNTIME_PASSWORD:'short'},
 {ATHLYON_STAGING_RUNTIME_TRUSTED_CA_PEM:undefined},
 {ATHLYON_STAGING_RUNTIME_TRUSTED_CA_PEM:'untrusted'},
 {ATHLYON_STAGING_RUNTIME_TRUSTED_CA_PEM:ca+'\n'+ca},
 {ATHLYON_STAGING_RUNTIME_PORT:'5433'},
 {ATHLYON_STAGING_RUNTIME_SSLMODE:'require'},
 {ATHLYON_STAGING_RUNTIME_DSN:'postgresql://example.invalid'},
 {ATHLYON_STAGING_DATABASE_URL:'fixture-dsn'},
 {DATABASE_URL:'fixture-dsn'},
 {PGOPTIONS:'-c role=owner'},{PGHOST:'example.invalid'},
 {NODE_TLS_REJECT_UNAUTHORIZED:'0'}
 ])assert.throws(()=>stagingRuntimeConnection({...env,...edit}));
});
const id={database:'athlyon_staging_db',username:'athlyon_staging_runtime',login:'athlyon_staging_runtime',server_version:170012,read_only:'on',rolsuper:false,rolbypassrls:false,rolcreaterole:false,rolcreatedb:false,rolreplication:false,rolinherit:false,ssl:true,tls_version:'TLSv1.3'};
const role=(name)=>({role:name,admin_option:false,inherit_option:false,set_option:true,rolcanlogin:false,rolsuper:false,rolbypassrls:false,rolcreaterole:false,rolcreatedb:false,rolreplication:false,rolinherit:false,nested:false});
const goodRoles=[role('athlyon_app'),role('athlyon_auth_lookup')];
const goodAcl={database_create:false,database_temp:false,public_create:false,direct_schema:false,schema_owner:false,relation_owner:false,routine_owner:false,table_acl:false,sequence_acl:false,database_owner:false};
const goodSchema={migration_metadata_present:true,app_present:true,platform_present:true,rls_forced:true};
function fixture({identity=id,roles=goodRoles,acl=goodAcl,schema=goodSchema,failQuery,failConnect=false}={}){
 const calls=[];let current='athlyon_staging_runtime',ended=false;
 const factory=config=>({connect:async()=>{calls.push('connect');if(failConnect)throw new Error('fixture private error never returned');assert.equal(config.ssl.rejectUnauthorized,true);},
 query:async sql=>{
  calls.push(sql);if(failQuery&&sql.includes(failQuery))throw new Error('fixture private error never returned');
  if(sql.includes('pg_stat_ssl'))return {rows:[identity]};
  if(sql.includes('pg_auth_members'))return {rows:roles};
  if(sql.includes('has_database_privilege'))return {rows:[acl]};
  if(sql.includes('migration_metadata_present'))return {rows:[schema]};
  if(sql.startsWith('SET LOCAL ROLE '))current=sql.slice(15);
  if(sql==='RESET ROLE')current='athlyon_staging_runtime';
  if(sql==='SELECT current_user role, session_user login')return{rows:[{role:current,login:'athlyon_staging_runtime'}]};
  return {rows:[]};
 },end:async()=>{ended=true;calls.push('end')}});
 return {factory,calls,ended:()=>ended};
}
test('mock readiness observes role/catalog checks under read-only transaction, never declares runtime ready',async()=>{
 const c=stagingRuntimeConnection(env),f=fixture();const r=await probeStagingRuntimeReadiness(c,f.factory);
 assert.equal(r.identityVerified,true);assert.equal(r.tlsVerified,true);assert.equal(r.rolesVerified,true);assert.equal(r.aclVerified,true);assert.equal(r.schemaObserved,true);
 assert.equal(r.manifestVerified,false);assert.equal(r.readyForOperations,false);
 assert.equal(f.calls[1],'BEGIN READ ONLY');assert.deepEqual(f.calls.filter(s=>s.startsWith('SET LOCAL ROLE ')),['SET LOCAL ROLE athlyon_app','SET LOCAL ROLE athlyon_auth_lookup']);assert.equal(f.calls.at(-2),'ROLLBACK');assert.equal(f.calls.at(-1),'end');
 assert(!f.calls.some(sql=>/FROM athlyon\./.test(sql)));assert(!f.calls.some(sql=>sql==='COMMIT'));
 await assert.rejects(()=>probeStagingRuntimeReadiness({...c},f.factory)); // no arbitrary cloned config
});
test('mock readiness denies bad identity, ACL, schema, network failure and cleans up every transaction',async()=>{
 const c=stagingRuntimeConnection(env);
 for(const [mutation,field] of [
 [{identity:{...id,server_version:160000}},'identityVerified'],
 [{identity:{...id,username:'athlyon_staging_db_user'}},'identityVerified'],
 [{identity:{...id,rolsuper:true}},'identityVerified'],
 [{identity:{...id,read_only:'off'}},'identityVerified'],
 [{identity:{...id,ssl:false}},'tlsVerified'],
 [{identity:{...id,tls_version:'TLSv1.1'}},'tlsVerified'],
 [{roles:[role('athlyon_app'),{...role('athlyon_auth_lookup'),admin_option:true}]},'rolesVerified'],
 [{roles:[...goodRoles,role('athlyon_domain')]},'rolesVerified'],
 [{roles:[{...role('athlyon_app'),nested:true},role('athlyon_auth_lookup')]},'rolesVerified'],
 [{acl:{...goodAcl,table_acl:true}},'aclVerified'],
 [{acl:{...goodAcl,database_owner:true}},'aclVerified'],
 [{acl:{...goodAcl,direct_schema:true}},'aclVerified'],
 [{acl:{...goodAcl,routine_owner:true}},'aclVerified'],
 [{schema:{...goodSchema,migration_metadata_present:false}},'schemaObserved'],
 [{schema:{...goodSchema,rls_forced:false}},'schemaObserved'],
 [{failQuery:'pg_stat_ssl'},'identityVerified'],
 [{failConnect:true},'identityVerified'],
 ]){
 const f=fixture(mutation),r=await probeStagingRuntimeReadiness(c,f.factory);
 assert.equal(r[field],false);assert.equal(r.readyForOperations,false);assert.equal(r.manifestVerified,false);
 assert.equal(f.ended(),true);if(!mutation.failConnect)assert(f.calls.includes('ROLLBACK'));
 assert(!JSON.stringify(r).includes('fixture private error'));
 }
});
test('local adapter remains separate, staging target rejected by its configuration boundary',()=>{
 const c=stagingRuntimeConnection(env);
 assert.throws(()=>createLocalPgDb(c));
 assert.throws(()=>createLocalPgDb({port:5432,database:'athlyon_test_native',user:c.user,password:c.password}));
 const local=createLocalPgDb({port:55432,database:'athlyon_test_native',user:'athlyon_dev_runtime',password:'synthetic-not-real-password'});
 return local.close(); // pool never connected
});
