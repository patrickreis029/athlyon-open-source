import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790";
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
class Fault extends Error{constructor(public status:number,message:string){super(message)}}
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
const failure=(e:unknown)=>reply({error:e instanceof Fault?e.message:"Backend local indisponível."},e instanceof Fault?e.status:503);
function local(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new Fault(404,"Demonstração indisponível.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new Fault(403,"Somente localhost.");const o=r.headers.get("origin");if(o&&!sameFixtureOrigin(o,r.nextUrl.origin))throw new Fault(403,"Origem inválida.")}
async function call(path:string,opts?:{attempt:string;body:object}){
 const r=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":"demo-a-owner",...(opts?{"content-type":"application/json","Idempotency-Key":opts.attempt}:{})},...(opts?{method:"POST",body:JSON.stringify(opts.body)}:{})});
 if(!r.ok)throw new Fault(r.status,r.status===404?"Registro não encontrado.":r.status===409?"Conflito de versão ou estado contratual.":r.status===400?"Revise os campos do modelo.":"Operação local recusada ("+r.status+").");
 return r.json();
}
async function base(unit:unknown){const s=await call("/dev/session");const id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new Fault(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id;}
const fields=["title","rights","duties","conduct","durationDays","modalities","unitScope","renewal","initialFeeMinor","discountMinor","loyaltyDays","noticeDays","freezeAllowed","freezeMaxDays","cancellationRule","cancellationFixedMinor","cancellationBasisPoints"];
export async function GET(r:NextRequest){try{
 local(r);const q=r.nextUrl.searchParams;if([...q.keys()].some(k=>!["unit","planId","history"].includes(k))||!uuid(q.get("planId"))||q.has("history")&&q.get("history")!=="1")throw new Fault(400,"Parâmetros inválidos.");
 const p=await base(q.get("unit"));return reply(await call(p+"/contractterms-plans/"+q.get("planId")+(q.has("history")?"/versions":"")));
}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{
 local(r);const raw=await r.text();if(raw.length>8192)throw new Fault(413,"Dados demais.");let i;try{i=JSON.parse(raw)}catch{throw new Fault(400,"Entrada inválida.");}
 if(!i||typeof i!=="object"||Array.isArray(i)||!uuid(i.attempt)||!uuid(i.planId)||Object.keys(i).some(k=>!["unit","planId","attempt",...fields].includes(k))||fields.some(k=>!Object.hasOwn(i,k)))throw new Fault(400,"Campos inválidos.");
 const p=await base(i.unit);return reply(await call(p+"/contractterms-plans/"+i.planId+"/publish",{attempt:i.attempt,body:Object.fromEntries(fields.map(k=>[k,i[k]]))}),201);
}catch(e){return failure(e)}}
