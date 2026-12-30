import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {AuthBoundaryError,isUuid} from './session.mjs';
import {list,get} from '../api/domain.ts';
import {respond, failure} from '../api/http.ts';

function authFailure(res,error){
 if(error instanceof AuthBoundaryError||error?.code==='DB_SCOPE_DENIED'){
  const status=error?.code==='DB_SCOPE_DENIED'?403:error.status;
  if(status===401)res.setHeader('WWW-Authenticate','Bearer');
  res.statusCode=status;
  res.setHeader('Content-Type','application/problem+json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  return res.end(JSON.stringify({type:'about:blank',title:status===403?'Access denied':status===503?'Identity verification unavailable':'Authentication required',status,traceId:randomUUID()}));
 }
 return failure(res,error);
}
/** Private loopback development entry point only: standard list/read via
 * domain.ts and RLS behind actual signed-session verification. A supplied
 * adapter is trusted server configuration. No token issuance, writes, demo
 * fallback, device/financial simulation or production startup.
 */
export async function startVerifiedReadApi({adapter,port=0}={}){
 if(process.env.NODE_ENV==='production')throw new Error('Verified fixture read API unavailable in production');
 if(!adapter?.withVerifiedContext||!Number.isInteger(port)||port<0||port>65535)throw new Error('Configured verified auth adapter and valid local port required');
 async function handle(req,res){
  if(req.headers['x-demo-session']!==undefined)throw new AuthBoundaryError();
  if(req.method!=='GET'||typeof req.url!=='string')return respond(res,404,{error:'Route unavailable'});
  const url=new URL(req.url,'http://127.0.0.1');
  const route=url.pathname.match(/^\/api\/v1\/tenants\/([^/]+)\/units\/([^/]+)\/(scope|students)(?:\/([^/]+))?$/);
  if(!route)return respond(res,404,{error:'Route unavailable'});
  const [,tenantId,unitId,resource,itemId]=route;
  if(!isUuid(tenantId)||!isUuid(unitId)||(itemId&&!isUuid(itemId)))return respond(res,400,{error:'Invalid target'});
  const keys=[...url.searchParams.keys()];
  if((resource==='scope'||itemId)&&keys.length||resource==='scope'&&itemId||
   keys.some(k=>!['cursor','limit'].includes(k))||new Set(keys).size!==keys.length)return respond(res,400,{error:'Unexpected query'});
  const cursor=url.searchParams.get('cursor'),limit=Number(url.searchParams.get('limit')??25);
  if(cursor!==null&&!isUuid(cursor)||!Number.isInteger(limit)||limit<1||limit>100)return respond(res,400,{error:'Invalid pagination'});
  const result=await adapter.withVerifiedContext(req.headers.authorization,{tenantId,unitId},async(tx,context,auth)=>{
   if(resource==='scope')return {tenantId,unitId,owner:auth.owner,assurance:auth.assurance,synthetic:true};
   const grant=await tx.query("SELECT can_unit($1,$2,'read') AS allowed",[tenantId,unitId]);
   if(grant.rows[0]?.allowed!==true)throw new AuthBoundaryError(403);
   return itemId?get(tx,context,'students',itemId):list(tx,context,'students',cursor,limit);
  });
  return respond(res,200,result);
 }
 const server=createServer((req,res)=>handle(req,res).catch(e=>authFailure(res,e)));
 server.headersTimeout=5000;server.requestTimeout=10000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.off('error',reject);resolve();});});
 return {server,close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}
