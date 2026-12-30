import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {AuthBoundaryError} from '../auth/session.mjs';
import {HttpError,body,respond,failure} from '../api/http.ts';
import {PlatformRequestError} from './platform.mjs';

function errorResponse(res,error){
 if(error instanceof AuthBoundaryError||error instanceof PlatformRequestError){
  if(error.status===401)res.setHeader('WWW-Authenticate','Bearer');
  res.statusCode=error.status;
  res.setHeader('Content-Type','application/problem+json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  return res.end(JSON.stringify({type:'about:blank',title:error.message,status:error.status,traceId:randomUUID()}));
 }
 return failure(res,error);
}
/** Local control-plane interface. Does not start automatically or accept
 * demo headers; explicit trusted service injection required. */
export async function startPlatformLocalApi({service,port=0}={}){
 if(process.env.NODE_ENV==='production')throw new Error('Platform fixture API unavailable in production');
 if(!service?.list||!service?.update||!service?.history||!Number.isInteger(port)||port<0||port>65535)throw new Error('Configured local platform service required');
 async function handle(req,res){
  if(req.headers['x-demo-session']!==undefined)throw new AuthBoundaryError();
  const url=new URL(req.url??'/','http://127.0.0.1');
  if(url.search)throw new PlatformRequestError(400,'Unexpected query');
  if(req.method==='GET'&&url.pathname==='/platform/v1/candidates'&&service.listCandidates)return respond(res,200,await service.listCandidates(req.headers.authorization));
  if(req.method==='POST'&&url.pathname==='/platform/v1/candidates'&&service.createCandidate){
   const input=await body(req,['candidateRef','academyName','declaredUnits','declaredStudents','maxStudentsPerUnit']);
   return respond(res,201,await service.createCandidate(req.headers.authorization,input));
  }
  const candidate=url.pathname.match(/^\/platform\/v1\/candidates\/([^/]+)(?:\/(submit|decision))?$/);
  if(candidate&&req.method==='GET'&&!candidate[2]&&service.getCandidate)return respond(res,200,await service.getCandidate(req.headers.authorization,candidate[1]));
  if(candidate&&req.method==='POST'&&candidate[2]&&service.submitCandidate&&service.decideCandidate){
   const match=typeof req.headers['if-match']==='string'?/^"([1-9][0-9]*)"$/.exec(req.headers['if-match']):null;
   if(!match)throw new PlatformRequestError(428,'Expected version required');
   const input=await body(req,candidate[2]==='submit'?[]:['decision','reasonCode']);
   const result=await (candidate[2]==='submit'?service.submitCandidate:service.decideCandidate)(req.headers.authorization,candidate[1],Number(match[1]),input);
   res.setHeader('ETag','"'+result.version+'"');return respond(res,200,result);
  }
  if(req.method==='GET'&&url.pathname==='/platform/v1/organizations')return respond(res,200,await service.list(req.headers.authorization));
  const m=url.pathname.match(/^\/platform\/v1\/organizations\/([^/]+)(?:\/(audit))?$/);
  if(m&&req.method==='GET'&&m[2]==='audit')return respond(res,200,await service.history(req.headers.authorization,m[1]));
  if(m&&req.method==='PATCH'&&!m[2]){
   const match=typeof req.headers['if-match']==='string'?/^"([1-9][0-9]*)"$/.exec(req.headers['if-match']):null;
   if(!match)throw new PlatformRequestError(428,'Expected version required');
   const input=await body(req,['localStatus','modules','billingReadiness']);
   const result=await service.update(req.headers.authorization,m[1],Number(match[1]),input);
   res.setHeader('ETag','"'+result.version+'"');
   return respond(res,200,result);
  }
  return respond(res,404,{error:'Route unavailable'});
 }
 const server=createServer((req,res)=>handle(req,res).catch(error=>errorResponse(res,error)));
 server.headersTimeout=5000;server.requestTimeout=10000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.off('error',reject);resolve();});});
 return {server,close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}
