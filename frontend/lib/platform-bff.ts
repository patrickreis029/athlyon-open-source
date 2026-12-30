// Local-only control plane BFF. This module is imported only by a server route.
// Env values are never returned to client; no credential input or fallback.
class PlatformBffError extends Error {
 status:number;
 constructor(status:number,message:string){super(message);this.status=status}
}
const statuses=new Set(["draft","ready_for_review","paused","archived"]);
const readiness=new Set(["not_configured","requirements_reviewed","awaiting_homologation"]);
const moduleNames=new Set(["students","plans","finance","crm","agenda","inventory","training","operations","team","integrations","api","webhooks"]);
const isId=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const whole=(v:unknown,min:number)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min;
const validModules=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=12&&v.every(x=>typeof x==="string"&&moduleNames.has(x))&&new Set(v).size===v.length;
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
function sameLoopbackOrigin(a:string,b:URL){
 try{const x=new URL(a);return x.protocol===b.protocol&&["127.0.0.1","localhost"].includes(x.hostname)&&["127.0.0.1","localhost"].includes(b.hostname)&&x.port===b.port&&x.pathname==="/"&&!x.search&&!x.hash&&!x.username&&!x.password;}catch{return false;}
}
function guard(req:Request){
 if(process.env.NODE_ENV!=="development")throw new PlatformBffError(404,"Admin local indisponível fora do desenvolvimento.");
 const url=new URL(req.url),origin=req.headers.get("origin");
 if(!["127.0.0.1","localhost"].includes(url.hostname)||url.protocol!=="http:"||
   origin&&!sameLoopbackOrigin(origin,url)||req.headers.get("sec-fetch-site")==="cross-site"
   ||req.headers.has("authorization")||req.headers.has("x-demo-session"))throw new PlatformBffError(403,"Acesso local separado obrigatório.");
 if(req.method!=="GET"&&!(origin?sameLoopbackOrigin(origin,url):req.headers.get("sec-fetch-site")==="same-origin"&&req.headers.get("x-athlyon-fixture-intent")==="platform"))throw new PlatformBffError(403,"Origem local obrigatória.");
 const token=process.env.ATHLYON_PLATFORM_DEMO_AUTHORIZATION,portRaw=process.env.ATHLYON_PLATFORM_DEMO_PORT;
 const port=Number(portRaw);
 if(!token||token.length>8192||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)||
  !portRaw||!/^\d{1,5}$/.test(portRaw)||!Number.isInteger(port)||port<1||port>65535)
   throw new PlatformBffError(503,"Admin SaaS local indisponível: sessão e serviço de fixture não provisionados.");
 return {url,token,base:"http://127.0.0.1:"+port+"/platform/v1/organizations"};
}
function row(v:unknown){
 if(!object(v)||!isId(v.tenantId)||typeof v.name!=="string"||v.name.length>200||!whole(v.unitCount,0)||!whole(v.version,1)
 ||typeof v.localStatus!=="string"||!statuses.has(v.localStatus)||typeof v.billingReadiness!=="string"||!readiness.has(v.billingReadiness)
 ||!validModules(v.modules)||typeof v.updatedAt!=="string"||Number.isNaN(Date.parse(v.updatedAt)))throw new PlatformBffError(503,"Resposta local inválida.");
 return {tenantId:v.tenantId,name:v.name,unitCount:v.unitCount,localStatus:v.localStatus,modules:v.modules,billingReadiness:v.billingReadiness,version:v.version,updatedAt:v.updatedAt};
}
function auditRow(v:unknown){
 if(!object(v)||typeof v.id!=="string"||!/^\d+$/.test(v.id)||!isId(v.tenantId)||!isId(v.adminId)||!["INSERT","UPDATE"].includes(String(v.action))||!whole(v.version,1)
 ||typeof v.localStatus!=="string"||!statuses.has(v.localStatus)||typeof v.billingReadiness!=="string"||!readiness.has(v.billingReadiness)||!validModules(v.modules)
 ||typeof v.occurredAt!=="string"||Number.isNaN(Date.parse(v.occurredAt)))throw new PlatformBffError(503,"Histórico local inválido.");
 return {id:v.id,tenantId:v.tenantId,adminId:v.adminId,action:v.action,localStatus:v.localStatus,billingReadiness:v.billingReadiness,modules:v.modules,version:v.version,occurredAt:v.occurredAt};
}
async function backendCall(base:string,token:string,path="",init?:{method:"PATCH";version:number;payload:object}){
 let r:Response;
 try{
  r=await fetch(base+path,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(6000),method:init?.method??"GET",
    headers:{authorization:token,...(init?{"Content-Type":"application/json","If-Match":"\""+init.version+"\""}:{})},...(init?{body:JSON.stringify(init.payload)}:{})});
 }catch{throw new PlatformBffError(503,"Serviço local indisponível.");}
 if(!r.ok){
  if(r.status===401||r.status===403)throw new PlatformBffError(503,"Sessão de administrador de fixture indisponível ou revogada.");
  throw new PlatformBffError(r.status===412?412:r.status===400?400:r.status===404?404:503,r.status===412?"A organização foi alterada. Atualize antes de salvar.":r.status===400?"Configuração local inválida.":"Operação local não confirmada.");
 }
 let v:unknown;
 try{v=await r.json();}catch{throw new PlatformBffError(503,"Resposta local inválida.");}
 if(!object(v)||v.synthetic!==true)throw new PlatformBffError(503,"Fonte de fixture não confirmada.");
 return v;
}
export async function handlePlatformBff(req:Request):Promise<Response>{
 try{
  const {url,token,base}=guard(req);
  if(req.method==="GET"){
   const keys=[...url.searchParams.keys()];
   if(!keys.length){const v=await backendCall(base,token);if(!Array.isArray(v.items)||v.items.length>100)throw new PlatformBffError(503,"Resposta local inválida.");return json({synthetic:true,items:v.items.map(row)});}
   const tenantId=url.searchParams.get("tenantId");
   if(keys.length!==1||keys[0]!=="tenantId"||!isId(tenantId))throw new PlatformBffError(400,"Selecione uma organização.");
   const v=await backendCall(base,token,"/"+tenantId+"/audit");
   if(!Array.isArray(v.items)||v.items.length>100)throw new PlatformBffError(503,"Histórico local inválido.");
   const items=v.items.map(auditRow);
   if(items.some(v=>v.tenantId!==tenantId))throw new PlatformBffError(503,"Escopo do histórico inválido.");
   return json({synthetic:true,items});
  }
  if(req.method!=="PATCH"||url.search)throw new PlatformBffError(405,"Operação indisponível.");
  if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")throw new PlatformBffError(415,"Dados inválidos.");
  const raw=await req.text();if(raw.length>8192)throw new PlatformBffError(413,"Dados demais.");
  let v:unknown;try{v=JSON.parse(raw);}catch{throw new PlatformBffError(400,"Dados inválidos.");}
  if(!object(v)||Object.keys(v).length!==5||Object.keys(v).some(k=>!["tenantId","version","localStatus","modules","billingReadiness"].includes(k))||!isId(v.tenantId)||!whole(v.version,1)||typeof v.localStatus!=="string"||!statuses.has(v.localStatus)||typeof v.billingReadiness!=="string"||!readiness.has(v.billingReadiness)||!validModules(v.modules))throw new PlatformBffError(400,"Configuração local inválida.");
  const updated=await backendCall(base,token,"/"+v.tenantId,{method:"PATCH",version:Number(v.version),payload:{localStatus:v.localStatus,modules:v.modules,billingReadiness:v.billingReadiness}});
  const organization=row(updated);if(organization.tenantId!==v.tenantId)throw new PlatformBffError(503,"Escopo da resposta inválido.");
  return json({synthetic:true,...organization});
 }catch(e){return json({error:e instanceof PlatformBffError?e.message:"Serviço local indisponível."},e instanceof PlatformBffError?e.status:503);}
}
