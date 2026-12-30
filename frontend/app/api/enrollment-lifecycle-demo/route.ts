import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
class LocalError extends Error{constructor(public status:number,message:string){super(message)}}
function local(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new LocalError(404,"Demonstração indisponível.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new LocalError(403,"Somente localhost.");const origin=r.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,r.nextUrl.origin))throw new LocalError(403,"Origem inválida.");}
const reply=(x:unknown,status=200)=>NextResponse.json(x,{status,headers:{"Cache-Control":"no-store"}});
const failure=(e:unknown)=>reply({error:e instanceof LocalError?e.message:"Backend local indisponível."},e instanceof LocalError?e.status:503);
async function call(path:string,opts?:{attempt:string;body:object}){const r=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(10000),headers:{"x-demo-session":"demo-a-owner",...(opts?{"content-type":"application/json","Idempotency-Key":opts.attempt}:{})},...(opts?{method:"POST",body:JSON.stringify(opts.body)}:{})});if(!r.ok)throw new LocalError(r.status,r.status===409?"A solicitação exige revisão manual, está em conflito ou não pode ser executada na situação atual.":r.status===400?"Revise os campos e datas.":"Operação local recusada ("+r.status+").");return r.json();}
async function base(unit:unknown){const s=await call("/dev/session"),id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new LocalError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id;}
export async function GET(r:NextRequest){try{local(r);if([...r.nextUrl.searchParams.keys()].some(k=>!["unit","id"].includes(k)))throw new LocalError(400,"Parâmetro inválido.");const p=await base(r.nextUrl.searchParams.get("unit")),id=r.nextUrl.searchParams.get("id");if(id){if(!uuid(id))throw new LocalError(400,"Protocolo inválido.");return reply(await call(p+"/enrollmentlifecycle-requests/"+id));}const [enrollments,requests]=await Promise.all([call(p+"/enrollmentlifecycle-enrollments"),call(p+"/enrollmentlifecycle-requests")]);return reply({synthetic:true,enrollments:enrollments.items,requests:requests.items})}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{
 local(r);const raw=await r.text();if(raw.length>2048)throw new LocalError(413,"Dados demais.");let i;try{i=JSON.parse(raw)}catch{throw new LocalError(400,"Entrada inválida.");}
 if(!i||typeof i!=="object"||Array.isArray(i)||!uuid(i.attempt)||typeof i.action!=="string"||!["preview","create","decide","execute"].includes(i.action))throw new LocalError(400,"Comando inválido.");
 const fields=i.action==="preview"||i.action==="create"?["enrollmentId","kind","effectiveDate","endsOn","reasonCode"]:i.action==="decide"?["id","decision","reasonCode"]:["id","acknowledgeNoFinancialChanges"];
 if(Object.keys(i).some(k=>!["unit","action","attempt",...fields].includes(k))||fields.some(k=>!Object.hasOwn(i,k)))throw new LocalError(400,"Campos inválidos.");
 const p=await base(i.unit);let path:string,body:object;
 if(i.action==="preview"||i.action==="create"){if(!uuid(i.enrollmentId))throw new LocalError(400,"Matrícula inválida.");const x={kind:i.kind,effectiveDate:i.effectiveDate,endsOn:i.endsOn,reasonCode:i.reasonCode};path=i.action==="preview"?"/enrollmentlifecycle-enrollments/"+i.enrollmentId+"/preview":"/enrollmentlifecycle-requests";body=i.action==="preview"?x:{...x,enrollmentId:i.enrollmentId}}
 else{if(!uuid(i.id))throw new LocalError(400,"Protocolo inválido.");path="/enrollmentlifecycle-requests/"+i.id+"/"+i.action;body=i.action==="decide"?{decision:i.decision,reasonCode:i.reasonCode}:{acknowledgeNoFinancialChanges:i.acknowledgeNoFinancialChanges};}
 return reply(await call(p+path,{attempt:i.attempt,body}),i.action==="create"?201:200);
}catch(e){return failure(e)}}
