// Private staging readiness design, not an ERP runtime adapter.
// Render internal Postgres currently documents no verify-ca/verify-full.
// No driver construction/default connection, operational query API or CLI.
// A future trusted server harness may inject an approved pg.Client factory.
import {X509Certificate} from 'node:crypto';
import {checkServerIdentity} from 'node:tls';
const TARGET=Object.freeze({
 host:'staging-db.example.invalid',database:'athlyon_staging_db',
 user:'athlyon_staging_runtime',port:5432,major:17
});
const K='ATHLYON_STAGING_RUNTIME_';
const allowed=new Set(['READINESS_ENABLED','CONFIRM','HOST','DATABASE','USER','PASSWORD','TRUSTED_CA_PEM'].map(k=>K+k));
const issuedConfigs=new WeakSet();
const fail=message=>{throw new Error(message)};
const invariant=(v,message)=>{if(!v)fail(message)};
function trustedCa(pem){
 // Explicit one-CA trust anchor obtained out of band (not the peer's
 // downloaded certificate, not TOFU). The real provider must confirm it.
 if(typeof pem!=='string'||pem.length>20000||!/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----\r?\n?$/.test(pem))fail('Trusted staging CA required');
 let x;try{x=new X509Certificate(pem)}catch{fail('Invalid staging CA')};
 if(!x.ca||Date.parse(x.validFrom)>Date.now()||Date.parse(x.validTo)<=Date.now())fail('Invalid or expired staging CA');
 return x.toString();
}
/** Pure config only, never connects. No health/migration role fallback, URI,
 * TLS-disable environment or arbitrary host. The password and CA stay in
 * the server process; callers must not serialize or log this result.
 */
export function stagingRuntimeConnection(env){
 if(!env||env[K+'READINESS_ENABLED']!=='1'||env[K+'CONFIRM']!==TARGET.database)fail('Staging runtime readiness disabled');
 if(Object.keys(env).some(k=>env[k]&&(k.startsWith('PG')||k.startsWith(K)&&!allowed.has(k)||['DATABASE_URL','ATHLYON_STAGING_DATABASE_URL','ATHLYON_STAGING_HEALTH_ENABLED','NODE_TLS_REJECT_UNAUTHORIZED'].includes(k))))fail('Implicit or shared DB configuration forbidden');
 if(env[K+'HOST']!==TARGET.host||env[K+'DATABASE']!==TARGET.database||env[K+'USER']!==TARGET.user)fail('Staging runtime target invalid');
 const password=env[K+'PASSWORD'];
 if(typeof password!=='string'||password.length<24||password.length>1024||/[\u0000-\u001f\u007f]/.test(password))fail('Dedicated runtime credential required');
 const ca=trustedCa(env[K+'TRUSTED_CA_PEM']);
 const config=Object.freeze({
 host:TARGET.host,port:TARGET.port,database:TARGET.database,user:TARGET.user,password,
 ssl:Object.freeze({rejectUnauthorized:true,minVersion:'TLSv1.2',ca,servername:TARGET.host,
   checkServerIdentity:(_servername,certificate)=>checkServerIdentity(TARGET.host,certificate)}),
 options:'',connectionTimeoutMillis:4000,statement_timeout:5000,query_timeout:6000,
 application_name:'athlyon-private-runtime-readiness'
 });
 issuedConfigs.add(config);return config;
}
const identitySql=`SELECT current_database() database,current_user username,session_user login,
 current_setting('server_version_num')::int server_version,current_setting('transaction_read_only') read_only,
 r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication,r.rolinherit,
 s.ssl,s.version tls_version
 FROM pg_catalog.pg_roles r JOIN pg_catalog.pg_stat_ssl s ON s.pid=pg_backend_pid()
 WHERE r.rolname=current_user`;
const membershipSql=`SELECT target.rolname role,m.admin_option,m.inherit_option,m.set_option,
 target.rolcanlogin,target.rolsuper,target.rolbypassrls,target.rolcreaterole,target.rolcreatedb,target.rolreplication,target.rolinherit,
 EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members n WHERE n.member=target.oid) nested
 FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles target ON target.oid=m.roleid
 JOIN pg_catalog.pg_roles actor ON actor.oid=m.member WHERE actor.rolname=current_user ORDER BY target.rolname`;
const aclSql=`SELECT
 has_database_privilege(current_user,current_database(),'CREATE') database_create,
 has_database_privilege(current_user,current_database(),'TEMP') database_temp,
 EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname='public' AND has_schema_privilege(current_user,n.oid,'CREATE')) public_create,
 EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('athlyon','athlyon_meta','athlyon_platform')
  AND (has_schema_privilege(current_user,n.oid,'USAGE') OR has_schema_privilege(current_user,n.oid,'CREATE'))) direct_schema,
 EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n JOIN pg_catalog.pg_roles r ON r.oid=n.nspowner WHERE n.nspname IN ('athlyon','athlyon_meta','athlyon_platform') AND r.rolname=current_user) schema_owner,
 EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_roles r ON r.oid=c.relowner WHERE n.nspname IN ('athlyon','athlyon_meta','athlyon_platform') AND r.rolname=current_user) relation_owner,
 EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace JOIN pg_catalog.pg_roles r ON r.oid=p.proowner WHERE n.nspname IN ('athlyon','athlyon_meta','athlyon_platform') AND r.rolname=current_user) routine_owner,
 EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('athlyon','athlyon_meta','athlyon_platform') AND c.relkind IN ('r','p','v','m','f') AND (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) table_acl,
 EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('athlyon','athlyon_meta','athlyon_platform') AND c.relkind='S' AND has_sequence_privilege(current_user,c.oid,'USAGE,SELECT,UPDATE')) sequence_acl,
 EXISTS(SELECT 1 FROM pg_catalog.pg_database d JOIN pg_catalog.pg_roles r ON r.oid=d.datdba WHERE d.datname=current_database() AND r.rolname=current_user) database_owner`;
const aclKeys=['database_create','database_temp','public_create','direct_schema','schema_owner','relation_owner','routine_owner','table_acl','sequence_acl','database_owner'];
const schemaSql=`SELECT
 EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='athlyon_meta' AND c.relname='migration' AND c.relkind='r') migration_metadata_present,
 EXISTS(SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname='athlyon') app_present,
 EXISTS(SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname='athlyon_platform') platform_present,
 NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('athlyon','athlyon_platform') AND c.relkind IN ('r','p') AND NOT (c.relrowsecurity AND c.relforcerowsecurity)) rls_forced`;
const missing=()=>({identityVerified:false,tlsVerified:false,rolesVerified:false,aclVerified:false,schemaObserved:false,manifestVerified:false,readyForOperations:false});
/** Only fixed catalog reads and role activation proofs, no application data,
 * writes or tenant context. A mock can test the protocol, but can't establish
 * host feasibility. An actual connection would require a separately approved
 * trusted CA and compatible certificate, not available on current endpoint.
 */
export async function probeStagingRuntimeReadiness(config,clientFactory){
 if(!issuedConfigs.has(config)||typeof clientFactory!=='function')fail('Explicit trusted readiness configuration and client factory required');
 let client,transaction=false;
 const result=missing();
 try{
   client=clientFactory(config);await client.connect();
   await client.query('BEGIN READ ONLY');transaction=true;
   const id=(await client.query(identitySql)).rows;
   const r=id[0];invariant(id.length===1&&r.database===TARGET.database&&r.username===TARGET.user&&r.login===TARGET.user&&r.server_version>=170000&&r.server_version<180000&&r.read_only==='on'&&['rolsuper','rolbypassrls','rolcreaterole','rolcreatedb','rolreplication','rolinherit'].every(k=>r[k]===false),'identity');
   result.identityVerified=true;
   // pg_stat_ssl only corroborates encrypted transport; peer verification
   // derives from explicit client TLS config, not this SQL value alone.
   invariant(r.ssl===true&&['TLSv1.2','TLSv1.3'].includes(r.tls_version),'tls');
   result.tlsVerified=true;
   const roles=(await client.query(membershipSql)).rows;
   invariant(roles.length===2&&roles.map(x=>x.role).join(',')==='athlyon_app,athlyon_auth_lookup'&&roles.every(x=>x.set_option===true&&['admin_option','inherit_option','rolcanlogin','rolsuper','rolbypassrls','rolcreaterole','rolcreatedb','rolreplication','rolinherit','nested'].every(k=>x[k]===false)),'roles');
   for(const role of ['athlyon_app','athlyon_auth_lookup']){
     await client.query('SET LOCAL ROLE '+role);
     invariant((await client.query('SELECT current_user role, session_user login')).rows[0]?.role===role,'role activation');
     await client.query('RESET ROLE');
   }
   result.rolesVerified=true;
   const acl=(await client.query(aclSql)).rows;
   invariant(acl.length===1&&aclKeys.every(k=>acl[0][k]===false),'acl');
   result.aclVerified=true;
   const schema=(await client.query(schemaSql)).rows;
   invariant(schema.length===1&&['migration_metadata_present','app_present','platform_present','rls_forced'].every(k=>schema[0][k]===true),'schema');
   result.schemaObserved=true;
   // Runtime MUST NOT read migration metadata. A trusted separate migration
   // audit must prove applied checksums before operational adapter creation.
   // There is deliberately no API to flip manifestVerified/readyForOperations.
   await client.query('ROLLBACK');transaction=false;
   return {...result,blocker:'Independent migration checksum attestation and staging TLS/role feasibility required'};
 }catch{return {...result,blocker:'Staging readiness verification incomplete'}}
 finally{if(client){if(transaction)await client.query('ROLLBACK').catch(()=>{});await client.end().catch(()=>{})}}
}
