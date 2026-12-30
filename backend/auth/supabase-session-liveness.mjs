// Server-only adapter for createSupabaseSessionVerifier({isSessionActive}).
// No Supabase client, DSN, token, secret, driver construction, public RPC,
// session listing, writes or automatic connection. The caller must inject a
// verified primary connection pool for the distinct least-privilege login.
import {AuthBoundaryError,isUuid} from './session.mjs';
const ROLE='athlyon_session_liveness';
const QUERY='SELECT athlyon_auth_private.session_is_active($1::uuid,$2::uuid) AS active';
const IDENTITY_SQL=`SELECT current_user AS role,session_user AS login,current_setting('transaction_read_only') AS read_only,
 NOT pg_is_in_recovery() AS primary
 FROM pg_catalog.pg_roles r WHERE r.rolname=current_user
   AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolinherit)
   AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid)
   AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
     WHERE (n.nspname='auth' AND c.relname='sessions' OR n.nspname='athlyon_auth_private' AND c.relname='session_liveness_policy')
       AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')))
   AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('auth','athlyon_auth_private') AND has_schema_privilege(current_user,n.oid,'CREATE'))`;
const serverOnly=()=>{if(typeof window!=='undefined')throw new Error('Session liveness is server-only');};
const unavailable=()=>new AuthBoundaryError(503);
export function createSupabaseSessionLiveness({readOnlyPool,timeoutMs=2500}={}){
 serverOnly();
 if(!readOnlyPool||typeof readOnlyPool.connect!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>5000)throw Error('Explicit dedicated read-only pool and bounded timeout required');
 return async function isSessionActive(input){
  serverOnly();
  // Both values are from already verified JWT, not browser request params.
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==2||!Object.hasOwn(input,'subject')||!Object.hasOwn(input,'sessionId')||!isUuid(input.subject)||!isUuid(input.sessionId))return false;
  const params=[input.subject.toLowerCase(),input.sessionId.toLowerCase()];
  let client,completed=false,disposed=false,timedOut=false,timer;
  const dispose=(destroy)=>{
   if(disposed||!client)return false;
   disposed=true;
   // node-postgres release(true) destroys uncertain connections. Never
   // return a connection with unknown transaction state to the pool.
   try{client.release(destroy);return true;}catch{if(!destroy)try{client.release(true);}catch{}return false;}
  };
  const operation=(async()=>{
   try{
    const acquired=await readOnlyPool.connect();
    client=acquired;
    if(!client||typeof client.query!=='function'||typeof client.release!=='function')throw unavailable();
    if(timedOut){dispose(true);throw unavailable();}
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout='1500ms'; SET LOCAL lock_timeout='500ms'; SET LOCAL idle_in_transaction_session_timeout='3000ms'; SET LOCAL search_path=pg_catalog");
    const ids=await client.query(IDENTITY_SQL);
    if(timedOut||ids?.rows?.length!==1||ids.rows[0].role!==ROLE||ids.rows[0].login!==ROLE||ids.rows[0].read_only!=='on'||ids.rows[0].primary!==true)throw unavailable();
    const r=await client.query(QUERY,params);
    if(timedOut||r?.rows?.length!==1||typeof r.rows[0]?.active!=='boolean'||Object.keys(r.rows[0]).length!==1)throw unavailable();
    const active=r.rows[0].active;
    await client.query('ROLLBACK');
    if(timedOut)throw unavailable();
    if(!dispose(false))throw unavailable();
    completed=true;
    return active;
   }catch{
    // Destroy on every uncertain or failed protocol path rather than
    // attempting asynchronous rollback after losing the time budget.
    dispose(true);throw unavailable();
   }
  })();
  const deadline=new Promise((_,reject)=>{
   timer=setTimeout(()=>{timedOut=true;dispose(true);reject(unavailable());},timeoutMs);
  });
  try{
   return await Promise.race([operation,deadline]);
  }finally{
   clearTimeout(timer);
   if(!completed&&client)dispose(true);
   // When connect resolves after timeout, operation detects timedOut and
   // destroys that late connection without issuing a query.
  }
 };
}
