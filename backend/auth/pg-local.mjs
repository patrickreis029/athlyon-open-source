import pg from 'pg';
import {AuthBoundaryError,isUuid} from './session.mjs';

/** Separate development-only native PostgreSQL adapter. It expects an
 * already provisioned, disposable loopback database, migrations applied by
 * a distinct migration identity and a limited runtime login granted only
 * athlyon_auth_lookup and athlyon_app memberships. Never accepts a DSN,
 * production host, service role or migration credentials.
 * Native PostgreSQL not available in current workspace; no connection made.
 */
export function createLocalPgDb({port,database,user,password}={}){
 if(process.env.NODE_ENV==='production')throw new Error('Local PostgreSQL adapter unavailable in production');
 if(!Number.isInteger(port)||port<1||port>65535||typeof database!=='string'||!/^athlyon_test_[a-z0-9_]{1,40}$/.test(database)||
 user!=='athlyon_dev_runtime'||typeof password!=='string'||password.length<16)throw new Error('Explicit disposable loopback fixture DB configuration required');
 const pool=new pg.Pool({host:'127.0.0.1',port,database,user,password,max:4,connectionTimeoutMillis:4000,idleTimeoutMillis:5000,statement_timeout:15000,application_name:'athlyon-local-fixture'});
 async function transaction(callback){
  const client=await pool.connect();let destroyed=false;
  try{
   await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
   const check=await client.query("SELECT current_user AS username, session_user AS login, r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb FROM pg_roles r WHERE r.rolname=current_user");
   const acl=check.rows[0];
   if(!acl||acl.username!==user||acl.login!==user||acl.rolsuper||acl.rolbypassrls||acl.rolcreaterole||acl.rolcreatedb)throw new Error('Runtime login violates privilege boundary');
   // Only fixed internal code calls exec; user input is always query params.
   const tx={query:(sql,params=[])=>client.query(sql,params),exec:(sql)=>client.query(sql)};
   const result=await callback(tx);
   await client.query('COMMIT');
   return result;
  }catch(error){try{await client.query('ROLLBACK');}catch{destroyed=true;client.release(true);throw error;}throw error;}
  finally{if(!destroyed)client.release();}
 }
 return Object.freeze({
  transaction,
  async withContext({tenantId,unitId,actorId},callback){
   if(!isUuid(tenantId)||!isUuid(actorId)||(unitId!==undefined&&!isUuid(unitId)))throw new AuthBoundaryError(403);
   return transaction(async tx=>{
    await tx.exec('SET LOCAL ROLE athlyon_app; SET LOCAL search_path=athlyon,pg_catalog');
    await tx.query("SELECT set_config('athlyon.actor',$1,true),set_config('athlyon.tenant',$2,true),set_config('athlyon.unit',$3,true)",[actorId,tenantId,unitId??'']);
    if((await tx.query('SELECT id FROM tenant WHERE id=$1',[tenantId])).rows.length!==1)throw new AuthBoundaryError(403);
    if(unitId&&(await tx.query('SELECT id FROM unit WHERE tenant_id=$1 AND id=$2',[tenantId,unitId])).rows.length!==1)throw new AuthBoundaryError(403);
    return callback(tx);
   });
  },
  close:()=>pool.end()
 });
}
