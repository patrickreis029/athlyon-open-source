import {fixtureRequestAllowed} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790";
const isId=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
class IotError extends Error{constructor(public status:number,message:string){super(message)}}
function sameLoopbackOrigin(a:string,b:URL){try{const x=new URL(a);return x.protocol===b.protocol&&["127.0.0.1","localhost"].includes(x.hostname)&&["127.0.0.1","localhost"].includes(b.hostname)&&x.port===b.port&&x.pathname==="/"&&!x.search&&!x.hash&&!x.username&&!x.password}catch{return false}}
function guard(req:NextRequest){
 if(!fixtureRequestAllowed(req.headers))throw new IotError(404,"Demonstração indisponível fora do desenvolvimento.");
 if(!["127.0.0.1","localhost"].includes(req.nextUrl.hostname)||req.headers.get("sec-fetch-site")==="cross-site")throw new IotError(403,"Somente localhost.");
 const origin=req.headers.get("origin");if(origin&&!sameLoopbackOrigin(origin,new URL(req.url))||req.method!=="GET"&&!(origin?sameLoopbackOrigin(origin,new URL(req.url)):req.headers.get("sec-fetch-site")==="same-origin"&&req.headers.get("x-athlyon-fixture-intent")==="iot"))throw new IotError(403,"Origem inválida.");
 if(req.headers.has("authorization")||req.headers.has("x-demo-session"))throw new IotError(403,"Sessão de fixture exclusivamente no servidor.");
}
const reply=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{"Cache-Control":"no-store"}});
async function local(path:string,payload?:object,key?:string){
 let r:Response;try{r=await fetch(backend+path,{method:payload?"POST":"GET",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(6000),headers:{"x-demo-session":"demo-a-owner",...(payload?{"Content-Type":"application/json","Idempotency-Key":key!}:{})},...(payload?{body:JSON.stringify(payload)}:{})});}
 catch{throw new IotError(503,"Serviço local indisponível.");}
 if(!r.ok)throw new IotError(r.status,r.status===409?"Registro fictício duplicado ou conflitante.":r.status===403?"Permissão ou regra local não satisfeita.":"Operação de fixture não confirmada.");
 return r.json();
}
async function scope(unit:unknown){
 if(unit!=="Centro"&&unit!=="Jardins")throw new IotError(400,"Selecione uma unidade.");
 const s=await local("/dev/session");
 if(s.synthetic!==true||!isId(s.tenantId)||!Array.isArray(s.unitIds))throw new IotError(503,"Sessão local não confirmada.");
 const id=s.unitIds[unit==="Jardins"?1:0];if(!isId(id))throw new IotError(403,"Unidade não concedida.");
 return "/api/v1/tenants/"+s.tenantId+"/units/"+id;
}
function error(e:unknown){return reply({error:e instanceof IotError?e.message:"Serviço local indisponível."},e instanceof IotError?e.status:503)}
export async function GET(req:NextRequest){try{
 guard(req);const keys=[...req.nextUrl.searchParams.keys()];if(keys.length!==1||keys[0]!=="unit")throw new IotError(400,"Unidade inválida.");
 const prefix=await scope(req.nextUrl.searchParams.get("unit"));
 const [nodes,heartbeats,preferences,students]=await Promise.all(["iot-nodes","iot-heartbeats","iot-preferences","students"].map(x=>local(prefix+"/"+x)));
 if([nodes,heartbeats,preferences].some(v=>v.synthetic!==true)||[nodes,heartbeats,preferences,students].some(v=>!Array.isArray(v.items)))throw new IotError(503,"Dados de fixture não confirmados.");
 return reply({synthetic:true,nodes:nodes.items,heartbeats:heartbeats.items,preferences:preferences.items,students:students.items.map((s:{id:string;name:string})=>({id:s.id,name:s.name}))});
}catch(e){return error(e)}}
export async function POST(req:NextRequest){try{
 guard(req);if(req.nextUrl.search||req.headers.get("content-type")?.split(";")[0]!=="application/json")throw new IotError(400,"Solicitação inválida.");
 const raw=await req.text();if(raw.length>8192)throw new IotError(413,"Dados demais.");
 const b=JSON.parse(raw);
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["unit","action","id","attempt","payload"].includes(k))||!isId(b.attempt)||!b.payload||typeof b.payload!=="object"||Array.isArray(b.payload))throw new IotError(400,"Solicitação inválida.");
 const prefix=await scope(b.unit),{action,id,payload,attempt}=b;
 let path:string;
 if(action==="create"&&!id&&Object.keys(payload).every(k=>["kind","alias","modelAlias","gatewayId","modalities"].includes(k)))path="/iot-nodes";
 else if(action==="checklist"&&isId(id)&&Object.keys(payload).every(k=>["documentationReviewed","privacyReviewed","contingencyReviewed"].includes(k)))path="/iot-nodes/"+id+"/checklist";
 else if(action==="heartbeat"&&isId(id)&&!Object.keys(payload).length)path="/iot-nodes/"+id+"/heartbeat";
 else if(action==="preference"&&!id&&Object.keys(payload).every(k=>["studentId","preferredMethod"].includes(k)))path="/iot-preferences";
 else throw new IotError(400,"Ação de fixture inválida.");
 const result=await local(prefix+path,payload,attempt);
 if(result.synthetic!==true)throw new IotError(503,"Recibo de fixture não confirmado.");
 return reply(result);
}catch(e){return error(e)}}
