import {fixtureRequestAllowed} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const origin="http://127.0.0.1:8790", session="demo-a-owner";
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
class LocalError extends Error{constructor(public status:number,message:string){super(message)}}
function guard(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new LocalError(404,"Demonstração bloqueada em produção.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new LocalError(403,"Somente localhost.");const o=r.headers.get("origin");if(o&&o!==r.nextUrl.origin)throw new LocalError(403,"Origem não permitida.");}
async function http(path:string,payload?:object,key?:string){const res=await fetch(origin+path,{cache:"no-store",signal:AbortSignal.timeout(6000),headers:{"x-demo-session":session,...(payload?{"content-type":"application/json","Idempotency-Key":key!}:{})},...(payload?{method:"POST",body:JSON.stringify(payload)}:{})});const b=await res.json();if(!res.ok)throw new LocalError(res.status,typeof b.title==="string"?b.title:"Operação local indisponível.");return b;}
async function base(unit:unknown){const scope=await http("/dev/session");const u=unit==="Centro"?scope.unitIds[0]:unit==="Jardins"?scope.unitIds[1]:null;if(!u)throw new LocalError(400,"Selecione unidade individual.");return "/api/v1/tenants/"+scope.tenantId+"/units/"+u;}
const fail=(e:unknown)=>NextResponse.json({error:e instanceof LocalError?e.message:"Serviço local indisponível. Nenhum dado fictício será mostrado como resultado."},{status:e instanceof LocalError?e.status:503});
export async function GET(r:NextRequest){try{guard(r);const path=await base(r.nextUrl.searchParams.get("unit")),id=r.nextUrl.searchParams.get("batchId");if(id){if(!validId(id))throw new LocalError(400,"Importação inválida.");return NextResponse.json(await http(path+"/operations-imports/"+id))}const [overview,events,subscriptions,deliveries,imports]=await Promise.all(["overview","events","subscriptions","deliveries","imports"].map(x=>http(path+"/operations-"+x)));return NextResponse.json({overview,events:events.items,subscriptions:subscriptions.items,deliveries:deliveries.items,imports:imports.items,synthetic:true})}catch(e){return fail(e)}}
export async function POST(r:NextRequest){try{guard(r);const text=await r.text();if(new TextEncoder().encode(text).length>8192)throw new LocalError(413,"Dados demais.");const b=JSON.parse(text);if(!b||typeof b!=="object"||Array.isArray(b)||!validId(b.attempt))throw new LocalError(400,"Solicitação inválida.");const path=await base(b.unit);let url:string,data:object;
switch(b.action){
case "subscribe":if(typeof b.name!=="string"||!Array.isArray(b.eventTypes))throw new LocalError(400,"Assinatura inválida.");url="/operations-subscriptions";data={name:b.name,eventTypes:b.eventTypes};break;
case "disable":if(!validId(b.id))throw new LocalError(400,"Assinatura inválida.");url="/operations-subscriptions/"+b.id+"/disable";data={};break;
case "simulate":if(!validId(b.eventId)||!validId(b.subscriptionId))throw new LocalError(400,"Evento ou assinatura inválida.");url="/operations-deliveries";data={eventId:b.eventId,subscriptionId:b.subscriptionId};break;
case "preview":if(!Array.isArray(b.rows))throw new LocalError(400,"Linhas inválidas.");url="/operations-imports";data={rows:b.rows};break;
case "commit":case "abort":if(!validId(b.id))throw new LocalError(400,"Importação inválida.");url="/operations-imports/"+b.id+"/"+b.action;data={};break;
default:throw new LocalError(400,"Ação indisponível.");
}
return NextResponse.json(await http(path+url,data,b.attempt))}catch(e){return fail(e)}}
