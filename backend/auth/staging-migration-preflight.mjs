// Proposed short-lived, non-public read-only preflight for dedicated STAGING only.
// Not a migration runner. No writes, DDL, PII queries, runtime or credentials in logs.
// Invocation on the hosted database requires specific reviewed approval including cost.
import pg from 'pg';
import {pathToFileURL} from 'node:url';
import {readNativeManifest} from '../db/pg-native-gate.mjs';
import {nativeMigrationSql} from '../db/pg-native-compat.mjs';
import {createHash} from 'node:crypto';

const target=Object.freeze({host:'staging-db.example.invalid',database:'athlyon_staging_db',user:'athlyon_staging_db_user'});
const rolesPattern='^athlyon_';
const authorizedConfigs=new WeakSet;
const fail=()=>{throw new Error('Staging preflight not authorized or outside scope')};
const utc=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
export function stagingPreflightConfig(env,now=Date.now()){
 const {ATHLYON_PREFLIGHT_ENABLED:enabled,ATHLYON_PREFLIGHT_CONFIRM:confirmed,ATHLYON_PREFLIGHT_WINDOW_START:from,ATHLYON_PREFLIGHT_WINDOW_END:until,ATHLYON_PREFLIGHT_DATABASE_URL:raw}=env??{};
 if(enabled!=='1'||confirmed!==target.database||!utc(from)||!utc(until)||!Number.isFinite(now)||Date.parse(until)-Date.parse(from)>20*60*1000||now<Date.parse(from)||now>=Date.parse(until))fail();
 if(Object.keys(env).some(k=>env[k]&&(k.startsWith('PG')||['DATABASE_URL','ATHLYON_STAGING_DATABASE_URL','ATHLYON_STAGING_HEALTH_ENABLED','NODE_TLS_REJECT_UNAUTHORIZED'].includes(k))))fail();
 let u;try{u=new URL(raw)}catch{fail()}
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!==target.host||u.pathname!=='/'+target.database||u.username!==target.user||!u.password||!['','5432'].includes(u.port)||u.hash||[...u.searchParams.keys()].some(k=>k!=='sslmode')||u.searchParams.getAll('sslmode').length>1||![null,'require'].includes(u.searchParams.get('sslmode')))fail();
 u.search='';
 // Render's documented private TLS require transport, not verified peer identity.
 // Only approved synthetic staging capability preflight; never for app/user data.
 const config=Object.freeze({connectionString:u.toString(),ssl:Object.freeze({rejectUnauthorized:false,minVersion:'TLSv1.2'}),connectionTimeoutMillis:3000,statement_timeout:3000,query_timeout:4000,application_name:'athlyon-staging-migration-preflight'});
 authorizedConfigs.add(config);
 return config;
}
const sql=`SELECT current_database() db,current_user username,session_user login,
 current_setting('server_version_num')::int version,current_setting('transaction_read_only') readonly,
 r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication,
 has_database_privilege(current_user,current_database(),'CREATE') db_create,
 EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname IN ('athlyon_meta','athlyon','athlyon_platform')) app_schema_exists,
 EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname ~ $1 AND rolname <> current_user) namespace_role_exists,
 EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND c.relkind IN ('r','p','m','v','f') AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e')) user_relation_exists,
 s.ssl,s.version tls
 FROM pg_catalog.pg_roles r JOIN pg_catalog.pg_stat_ssl s ON s.pid=pg_backend_pid()
 WHERE r.rolname=current_user`;
export async function runStagingPreflight(config,clientFactory,manifestDigest){
 if(!authorizedConfigs.has(config)||typeof clientFactory!=='function'||!/^[a-f0-9]{64}$/.test(manifestDigest))fail();
 let c,transaction=false;
 try{
  c=clientFactory(config);await c.connect();await c.query('BEGIN READ ONLY');transaction=true;
  const rows=(await c.query(sql,[rolesPattern])).rows,r=rows[0];
  const scope=rows.length===1&&r.db===target.database&&r.username===target.user&&r.login===target.user&&Math.floor(r.version/10000)===17&&r.readonly==='on'&&r.ssl===true&&['TLSv1.2','TLSv1.3'].includes(r.tls);
  if(!scope)throw new Error('Scope invalid');
  const empty=r.app_schema_exists===false&&r.namespace_role_exists===false&&r.user_relation_exists===false;
  const canProvision=r.rolsuper===false&&r.rolbypassrls===false&&r.rolcreaterole===true&&r.rolcreatedb===false&&r.rolreplication===false&&r.db_create===true;
  await c.query('ROLLBACK');transaction=false;
  return {readOnly:true,scopeVerified:true,encryptedTransport:true,peerIdentityVerified:false,stagingEmpty:empty,provisioningRoleCandidate:canProvision,roleCapabilities:{createRole:r.rolcreaterole===true,createSchema:r.db_create===true,superuser:r.rolsuper===true,bypassRls:r.rolbypassrls===true,createDb:r.rolcreatedb===true,replication:r.rolreplication===true},manifestDigest,readyToApply:false};
 }catch{return {readOnly:true,scopeVerified:false,readyToApply:false,blocker:'Read-only preflight failed; inspect only approved diagnostics'}}
 finally{if(c){if(transaction)await c.query('ROLLBACK').catch(()=>{});await c.end().catch(()=>{})}}
}
export async function currentPreflightManifestDigest(){
 const m=await readNativeManifest();return createHash('sha256').update(JSON.stringify(m.map(x=>({name:x.name,checksum:x.checksum,nativeChecksum:createHash('sha256').update(nativeMigrationSql(x)).digest('hex')})))).digest('hex');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const cfg=stagingPreflightConfig(process.env),digest=await currentPreflightManifestDigest();
  if(process.env.ATHLYON_PREFLIGHT_MANIFEST_SHA256!==digest)fail();
  const result=await runStagingPreflight(cfg,config=>new pg.Client(config),digest);console.log(JSON.stringify(result));if(!result.scopeVerified)process.exitCode=1;
 }catch{console.error('Staging migration preflight unavailable');process.exitCode=1}
}
