import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
class Fault extends Error{constructor(public status:number,message:string){super(message)}}
const reply=(x:unknown,status=200)=>NextResponse.json(x,{status,headers:{"Cache-Control":"no-store"}});
const failure=(e:unknown)=>reply({error:e instanceof Fault?e.message:"Backend local indisponível."},e instanceof Fault?e.status:503);
function guard(r:NextRequest){
 if(!fixtureRequestAllowed(r.headers))throw new Fault(404,"Demonstração indisponível.");
 if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new Fault(403,"Somente localhost.");
 const o=r.headers.get("origin");
 if(o&&!sameFixtureOrigin(o,r.nextUrl.origin)||r.headers.get("sec-fetch-site")==="cross-site"||r.headers.has("authorization")||r.headers.has("x-demo-session"))throw new Fault(403,"Origem inválida.");
}
async function call(path:string,opts?:{attempt:string;body:object}){
 const r=await fetch(backend+path,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000),headers:{"x-demo-session":"demo-a-owner",...(opts?{"content-type":"application/json","Idempotency-Key":opts.attempt}:{})},...(opts?{method:"POST",body:JSON.stringify(opts.body)}:{})});
 if(!r.ok)throw new Fault(r.status,r.status===409?"Estado, valor ou referência incompatível.":r.status===404?"Registro não encontrado.":r.status===400?"Dados de demonstração inválidos.":"Operação local recusada.");
 return r.json();
}
async function base(unit:unknown){const s=await call("/dev/session");const id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!uuid(id)||!uuid(s.tenantId))throw new Fault(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id+"/saaslicense-obligations";}
function checked(x:any){if(!x||x.synthetic!==true)throw new Fault(503,"Fonte de demonstração não confirmada.");return x;}
export async function GET(r:NextRequest){try{guard(r);const q=r.nextUrl.searchParams;if([...q.keys()].some(k=>k!=="unit")||q.getAll("unit").length!==1)throw new Fault(400,"Parâmetro inválido.");return reply(checked(await call(await base(q.get("unit")))));}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{
 guard(r);if(r.headers.get("content-type")?.split(";")[0].trim()!=="application/json")throw new Fault(415,"Dados inválidos.");const raw=await r.text();if(raw.length>2048)throw new Fault(413,"Dados demais.");let x;try{x=JSON.parse(raw)}catch{throw new Fault(400,"Entrada inválida.")}
 if(!x||typeof x!=="object"||Array.isArray(x)||!uuid(x.attempt)||!["obligation","payment"].includes(x.action))throw new Fault(400,"Comando inválido.");
 const keys=x.action==="obligation"?["calculationId"]:["id","eventRef","kind","amountMinor"];
 if(Object.keys(x).some(k=>!["unit","action","attempt",...keys].includes(k))||keys.some(k=>!Object.hasOwn(x,k)))throw new Fault(400,"Campos inválidos.");
 const p=await base(x.unit);
 if(x.action==="obligation"){if(!uuid(x.calculationId))throw new Fault(400,"Apuração inválida.");return reply(checked(await call(p,{attempt:x.attempt,body:{calculationId:x.calculationId}})),201);}
 if(!uuid(x.id)||typeof x.eventRef!=="string"||!/^DEMO-[A-Z0-9_-]{1,60}$/.test(x.eventRef)||!["confirmed","refunded"].includes(x.kind)||!Number.isSafeInteger(x.amountMinor)||x.amountMinor<=0)throw new Fault(400,"Evento fictício inválido.");
 return reply(checked(await call(p+"/"+x.id+"/payment",{attempt:x.attempt,body:{eventRef:x.eventRef,kind:x.kind,amountMinor:x.amountMinor}})));
}catch(e){return failure(e)}}
