// Server-only BFF candidate for the signed local API. No route, public UI,
// login/cookie issuer or production connection. A trusted server is the
// only caller of this factory (no environment/demo fallback).
import {createHash,timingSafeEqual} from 'node:crypto';
type VerifiedIdentity={subject:string;sessionId:string;assurance:'aal1'|'aal2';expiresAt:number};
type StoredSession={authorization:string;csrfHash:string;subject:string;sessionId:string;expiresAt:number};
type AuthorizedSelection={tenantId:string;unitId:string;subject:string;sessionId:string};
type Options={
 enabled:boolean;mode:'verified-local';appOrigin:string;backendOrigin:string;
 loadSession:(opaqueHandle:string)=>Promise<StoredSession|null>;
 verifySession:(authorization:string)=>Promise<VerifiedIdentity>;
 // Trusted server preference + live DB authorization. No client request,
 // tenant/unit selector, role or actor is passed to this hook.
 resolveAuthorizedScope:(identity:Readonly<VerifiedIdentity>,authorization:string)=>Promise<AuthorizedSelection|null>;
 fetchImpl?:typeof fetch;
};
type Obj=Record<string,unknown>;
const OK_TOKEN=/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const OPAQUE=/^[A-Za-z0-9_-]{43}$/;
const SHA=/^[a-f0-9]{64}$/;
const COOKIE='__Host-athlyon-session';
const PREFIX='/api/verified-bff/';
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const obj=(v:unknown):v is Obj=>!!v&&typeof v==='object'&&!Array.isArray(v);
const whole=(v:unknown,min:number,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\p{Cc}\p{Cf}]/u.test(v);
const stamp=(v:unknown):v is string=>typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v));
const equalId=(a:unknown,b:unknown)=>id(a)&&id(b)&&a.toLowerCase()===b.toLowerCase();
const serverOnly=()=>{if(typeof window!=='undefined')throw new Error('Verified BFF is server-only')};
class BoundaryError extends Error{status:number;constructor(status:number){super('Verified BFF request unavailable');this.status=status;}}
const fail=(status:number):never=>{throw new BoundaryError(status)};
const response=(value:unknown,status:number,etag?:string)=>Response.json(value,{status,headers:{
 'Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','Vary':'Cookie',
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...(etag?{'ETag':etag}:{})
}});
const message:Record<number,string>={400:'Dados inválidos.',401:'Sessão necessária.',403:'Acesso não autorizado.',404:'Operação indisponível.',405:'Método indisponível.',409:'Conflito. Atualize antes de repetir.',412:'Registro alterado. Atualize antes de salvar.',413:'Dados demais.',415:'Formato inválido.',428:'Versão obrigatória.',503:'Serviço indisponível.'};
function origin(value:string){
 let v:URL;try{v=new URL(value)}catch{throw Error('Explicit loopback origin required')}
 if(v.origin!==value||v.protocol!=='http:'||v.hostname!=='127.0.0.1'||!v.port||Number(v.port)<1024||Number(v.port)>65535||v.username||v.password||v.pathname!=='/'||v.search||v.hash)throw Error('Explicit loopback origin required');
 return v.origin;
}
function opaqueHandle(req:Request){
 const raw=req.headers.get('cookie');
 if(!raw||raw.length>4096)fail(401);
 const cookies=raw!.split(';').map(v=>v.trim()).filter(v=>v.startsWith(COOKIE+'='));
 if(cookies.length!==1)fail(401);
 const handle=cookies[0].slice(COOKIE.length+1);
 if(!OPAQUE.test(handle))fail(401);
 return handle;
}
function csrf(req:Request,session:StoredSession,appOrigin:string){
 const token=req.headers.get('x-athlyon-csrf');
 if(req.headers.get('origin')!==appOrigin||!token||!OPAQUE.test(token)||!SHA.test(session.csrfHash))fail(403);
 const actual=createHash('sha256').update(token as string).digest(),expected=Buffer.from(session.csrfHash,'hex');
 if(expected.length!==actual.length||!timingSafeEqual(actual,expected))fail(403);
}
async function bounded<T>(pending:Promise<T>,timeoutMs:number,status=503){
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([pending,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new BoundaryError(status)),timeoutMs);})]);}
 finally{if(timer!==undefined)clearTimeout(timer);}
}
function authError(e:unknown):never{
 if(obj(e)&&[401,403,503].includes(Number(e.status)))fail(Number(e.status));
 return fail(503);
}
async function boundedJson(body:ReadableStream<Uint8Array>|null,cap:number,overflowStatus:number,invalidStatus:number){
 if(!body)fail(invalidStatus);
 const r=body!.getReader();const chunks:Uint8Array[]=[];let size=0;const deadline=Date.now()+4000;
 try{
  for(;;){const remaining=deadline-Date.now();if(remaining<=0)fail(invalidStatus);const item=await bounded(r.read(),remaining,invalidStatus);if(item.done)break;size+=item.value.length;if(size>cap){void r.cancel().catch(()=>{});fail(overflowStatus)}chunks.push(item.value);}
  const all=Buffer.concat(chunks.map(c=>Buffer.from(c)));return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all)) as unknown;
 }catch(e){if(e instanceof BoundaryError)throw e;return fail(invalidStatus)}
 finally{void r.cancel().catch(()=>{});try{r.releaseLock();}catch{}}
}
function validateScope(scope:AuthorizedSelection|null,identity:VerifiedIdentity){
 if(!scope||!id(scope.tenantId)||!id(scope.unitId)||!equalId(scope.subject,identity.subject)||!equalId(scope.sessionId,identity.sessionId))fail(403);
 return {tenantId:scope!.tenantId.toLowerCase(),unitId:scope!.unitId.toLowerCase()};
}
type Target={resource:'students'|'plans';item?:string;query:string;write:boolean;method:'GET'|'POST'|'PATCH';key?:string;etag?:string;payload?:Obj};
async function target(req:Request,url:URL):Promise<Target>{
 // Exact paths; never forward user-controlled resource strings or actions.
 const match=url.pathname.match(/^\/api\/verified-bff\/(students|plans)(?:\/([a-f0-9-]{36}))?$/i);
 if(!match||!['students','plans'].includes(match[1])||match[2]&&!id(match[2]))fail(404);
 const resource=match![1] as Target['resource'],item=match![2]?.toLowerCase();
 if(req.method==='GET'){
  const keys=[...url.searchParams.keys()];
  if((item&&keys.length)||keys.some(k=>!['cursor','limit'].includes(k))||keys.length!==new Set(keys).size)fail(400);
  const cursor=url.searchParams.get('cursor'),limit=url.searchParams.get('limit');
  if(cursor!==null&&!id(cursor)||limit!==null&&(!/^\d{1,3}$/.test(limit)||!whole(Number(limit),1,100)))fail(400);
  const query=new URLSearchParams();if(cursor)query.set('cursor',cursor.toLowerCase());if(limit)query.set('limit',String(Number(limit)));
  return {resource,item,query:query.size?'?'+query.toString():'',method:'GET',write:false};
 }
 if(resource!=='students'||!(req.method==='POST'&&!item||req.method==='PATCH'&&item))fail(405);
 if(url.search)fail(400);
 const type=req.headers.get('content-type');
 if(type?.split(';')[0].trim().toLowerCase()!=='application/json')fail(415);
 const declaredLength=req.headers.get('content-length');
 if(declaredLength!==null&&(!/^\d+$/.test(declaredLength)||Number(declaredLength)>8192))fail(413);
 const key=req.headers.get('idempotency-key');
 if(!id(key))fail(400);
 const etag=req.headers.get('if-match');
 if(req.method==='PATCH'&&(!etag||!/^"[1-9]\d{0,14}"$/.test(etag)))fail(428);
 if(req.method==='POST'&&etag!==null)fail(400);
 const payload=await boundedJson(req.body,8192,413,400);
 if(!obj(payload)||!Object.keys(payload).length||Object.keys(payload).some(k=>!['name','memberRef'].includes(k)))fail(400);
 const body=payload as Obj;
 if(req.method==='POST'&&(!Object.hasOwn(body,'name')||!Object.hasOwn(body,'memberRef')))fail(400);
 // Keep this local verified path synthetic, as backend currently requires.
 if(Object.hasOwn(body,'name')&&(!text(body.name,140)||!/^Aluno Exemplo [\p{L}\p{N} ._-]{1,120}$/u.test(body.name as string))||Object.hasOwn(body,'memberRef')&&(!text(body.memberRef,105)||!/^DEMO-[A-Z0-9_-]{1,100}$/.test(body.memberRef as string)))fail(400);
 return {resource,item,query:'',method:req.method as 'POST'|'PATCH',write:true,key:(key as string).toLowerCase(),...(etag?{etag}:{}),payload:body};
}
function scopedRow(v:unknown,scope:{tenantId:string;unitId:string},resource:Target['resource']){
 if(!obj(v)||!id(v.id)||!equalId(v.tenantId,scope.tenantId)||!equalId(v.unitId,scope.unitId)||!whole(v.version,1)||!stamp(v.createdAt))fail(503);
 const r=v as Obj;
 const fields={id:r.id,tenantId:r.tenantId,unitId:r.unitId,version:r.version,createdAt:r.createdAt};
 if(resource==='students'){
  if(!text(r.name,200)||!text(r.memberRef,200)||!['registered','inactive'].includes(String(r.status))||typeof r.accessBlocked!=='boolean')fail(503);
  return {...fields,name:r.name,memberRef:r.memberRef,status:r.status,accessBlocked:r.accessBlocked};
 }
 if(!text(r.name,200)||!['active','retired'].includes(String(r.status))||!whole(r.priceMinor,0)||r.currency!=='BRL'||!['monthly','quarterly','semiannual','annual','daily','pack','custom'].includes(String(r.period)))fail(503);
 return {...fields,name:r.name,status:r.status,priceMinor:r.priceMinor,currency:r.currency,period:r.period};
}
async function sanitizedBackendResult(r:Response,t:Target,scope:{tenantId:string;unitId:string}){
 if(!r.ok){if(r.body)void r.body.cancel().catch(()=>{});fail([400,401,403,404,409,412,413,415,428].includes(r.status)?r.status:503);}
 if(r.status!==(t.method==='POST'?201:200)||r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')fail(503);
 const v=await boundedJson(r.body,1024*1024,503,503);
 if(t.method==='GET'&&!t.item){
  if(!obj(v)||!Array.isArray(v.items)||v.items.length>100||!obj(v.page)||!(v.page.nextCursor===null||id(v.page.nextCursor)))fail(503);
  const list=v as {items:unknown[];page:{nextCursor:string|null}};
  const items=list.items.map(row=>scopedRow(row,scope,t.resource));
  if(new Set(items.map(row=>row.id)).size!==items.length||list.page.nextCursor!==null&&!items.some(row=>equalId(row.id,list.page.nextCursor)))fail(503);
  return response({items,page:{nextCursor:list.page.nextCursor},synthetic:true},200);
 }
 const item=scopedRow(v,scope,t.resource);
 if(t.item&&!equalId(item.id,t.item))fail(503);
 let etag:string|undefined;
 if(t.resource==='students'&&(t.item||t.write)){
  etag='"'+item.version+'"';if(r.headers.get('etag')!==etag)fail(503);
 }
 return response({...item,synthetic:true},r.status,etag);
}
/** New verified slice only; configuration is explicit and local. No
 * public route imports this module. Never set fallback session/tenant/unit. */
export function createVerifiedBff(options:Options){
 serverOnly();
 if(options?.enabled!==true||options.mode!=='verified-local'||process.env.NODE_ENV==='production')return async()=>response({error:message[404]},404);
 const appOrigin=origin(options.appOrigin),backendOrigin=origin(options.backendOrigin);
 if(appOrigin===backendOrigin||typeof options.loadSession!=='function'||typeof options.verifySession!=='function'||typeof options.resolveAuthorizedScope!=='function')throw Error('Separate trusted local server configuration required');
 const request=options.fetchImpl??fetch;
 return async function handleVerifiedBff(req:Request):Promise<Response>{
  serverOnly();
  try{
   if(process.env.NODE_ENV==='production')fail(404);
   const url=new URL(req.url);
   if(url.origin!==appOrigin||url.username||url.password||url.hash||!url.pathname.startsWith(PREFIX))fail(403);
   // Browser cannot supply upstream credentials or scope authority.
   if(['authorization','x-demo-session','x-tenant-id','x-unit-id','x-actor-id','x-role','x-user-id','x-session-id'].some(h=>req.headers.has(h)))fail(403);
   const browserOrigin=req.headers.get('origin'),fetchSite=req.headers.get('sec-fetch-site');
   if(browserOrigin!==null&&browserOrigin!==appOrigin||fetchSite!==null&&fetchSite!=='same-origin')fail(403);
   const handle=opaqueHandle(req);
   let stored:StoredSession|null;try{stored=await bounded(options.loadSession(handle),4000)}catch(e){return authError(e)}
   if(!stored||!id(stored.subject)||!id(stored.sessionId)||!whole(stored.expiresAt,1)||stored.expiresAt<=Math.floor(Date.now()/1000)||typeof stored.authorization!=='string'||stored.authorization.length>8192||!OK_TOKEN.test(stored.authorization))fail(401);
   let identity:VerifiedIdentity;try{identity=await bounded(options.verifySession(stored!.authorization),4000)}catch(e){return authError(e)}
   if(!identity||!equalId(identity.subject,stored!.subject)||!equalId(identity.sessionId,stored!.sessionId)||!['aal1','aal2'].includes(identity.assurance)||!whole(identity.expiresAt,1)||identity.expiresAt<=Math.floor(Date.now()/1000))fail(401);
   if(req.method!=='GET'){
    if(identity.assurance!=='aal2')fail(403);
    csrf(req,stored!,appOrigin);
   }
   const t=await target(req,url);
   // A resolver authenticates the user's *stored* selection against current
   // membership. It receives only verified identity and signed server token.
   let selected:AuthorizedSelection|null;
   try{selected=await bounded(options.resolveAuthorizedScope(Object.freeze({subject:identity.subject,sessionId:identity.sessionId,assurance:identity.assurance,expiresAt:identity.expiresAt}),stored!.authorization),4000)}catch(e){return authError(e)}
   const scope=validateScope(selected,identity);
   if(Math.min(identity.expiresAt,stored!.expiresAt)<=Math.floor(Date.now()/1000))fail(401);
   const upstream=backendOrigin+'/api/v1/tenants/'+scope.tenantId+'/units/'+scope.unitId+'/'+t.resource+(t.item?'/'+t.item:'')+t.query;
   const headers:Record<string,string>={authorization:stored!.authorization,'accept':'application/json'};
   if(t.write){headers['content-type']='application/json';headers['idempotency-key']=t.key!;if(t.etag)headers['if-match']=t.etag;}
   let r:Response;try{r=await bounded(request(upstream,{method:t.method,headers,cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(6000),...(t.write?{body:JSON.stringify(t.payload)}:{})}),6500)}catch{fail(503)}
   // Explicitly project only current narrow DTO fields; never reflect raw
   // upstream headers, cookies, error details or arbitrary body keys.
   return await sanitizedBackendResult(r!,t,scope);
  }catch(e){const s=e instanceof BoundaryError?e.status:503;return response({error:message[s]??message[503]},s);}
 };
}
