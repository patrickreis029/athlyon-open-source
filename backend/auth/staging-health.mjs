// Separate, read-only connectivity probe for the dedicated Render staging DB.
// Never a production ERP, authentication service, migration runner or data API.
import pg from 'pg';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
const EXPECTED=Object.freeze({host:'staging-db.example.invalid',database:'athlyon_staging_db',user:'athlyon_staging_db_user',major:17});
export function stagingConnection(env){
 if(env.ATHLYON_STAGING_HEALTH_ENABLED!=='1')throw new Error('Staging probe disabled');
 let u;try{u=new URL(env.ATHLYON_STAGING_DATABASE_URL)}catch{throw new Error('Staging connection invalid')}
 // Exact private host and dedicated database. Reject public DNS, other
 // databases/roles, injected options and any credential-free URL.
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!==EXPECTED.host||u.pathname!=='/'+EXPECTED.database||u.username!==EXPECTED.user||!u.password||!['','5432'].includes(u.port)||u.hash||[...u.searchParams.keys()].some(k=>k!=='sslmode')||u.searchParams.getAll('sslmode').length>1||!['',null,'require'].includes(u.searchParams.get('sslmode')))throw new Error('Staging connection invalid');
 // The documented Render internal endpoint is private. TLS is required;
 // Render internal PostgreSQL uses a self-signed certificate, so hostname/CA
 // verification is not available on this route; the exact host restriction
 // and private network remain mandatory. No external connection is allowed.
 u.search='';
 return {connectionString:u.toString(),ssl:{rejectUnauthorized:false},connectionTimeoutMillis:3000,statement_timeout:3000,query_timeout:4000,application_name:'athlyon-staging-health'};
}
export async function probeStaging(config,clientFactory=x=>new pg.Client(x)){
 let client;
 try{
  client=clientFactory(config);await client.connect();
  await client.query('BEGIN READ ONLY');
  const r=await client.query("SELECT current_database() AS db, current_setting('server_version_num') AS version, current_setting('transaction_read_only') AS locked");
  await client.query('ROLLBACK');
  const row=r.rows[0];return r.rows.length===1&&row.db===EXPECTED.database&&Math.floor(Number(row.version)/10000)===EXPECTED.major&&row.locked==='on';
 }catch{return false}
 finally{if(client)await client.end().catch(()=>{})}
}
export function createStagingHealthServer(probe){
 if(typeof probe!=='function')throw new Error('Probe required');
 let pending=null,lastAt=0,lastResult=false;
 const check=()=>{if(pending)return pending;if(Date.now()-lastAt<15000)return Promise.resolve(lastResult);pending=Promise.resolve().then(probe).then(x=>x===true,()=>false).then(ok=>{lastAt=Date.now();lastResult=ok;pending=null;return ok});return pending};
 return createServer(async(req,res)=>{
  res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Robots-Tag','noindex, nofollow');
  if(req.url!=='/healthz'||!['GET','HEAD'].includes(req.method)){res.statusCode=404;return res.end('not found')}
  const ok=await check();res.statusCode=ok?200:503;return res.end(req.method==='HEAD'?undefined:ok?'ready':'not ready');
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const cfg=stagingConnection(process.env),port=Number(process.env.PORT??10000);
  if(!Number.isSafeInteger(port)||port<1024||port>65535)throw new Error('Invalid port');
  const server=createStagingHealthServer(()=>probeStaging(cfg));server.requestTimeout=7000;server.headersTimeout=5000;
  server.on('error',()=>{console.error('Staging health service failed');process.exitCode=1});
  server.listen(port,'0.0.0.0',()=>console.log('Staging read-only health service ready'));
 }catch{console.error('Staging health service unavailable');process.exitCode=1}
}
