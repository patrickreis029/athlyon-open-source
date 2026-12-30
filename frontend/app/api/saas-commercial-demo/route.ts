import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790";
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
class Fault extends Error{constructor(public status:number,message:string){super(message)}}
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
const failure=(e:unknown)=>reply({error:e instanceof Fault?e.message:"Backend local indisponível."},e instanceof Fault?e.status:503);
function local(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new Fault(404,"Demonstração indisponível.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new Fault(403,"Somente localhost.");const o=r.headers.get("origin");if(o&&!sameFixtureOrigin(o,r.nextUrl.origin)||r.headers.get("sec-fetch-site")==="cross-site"||r.headers.has("authorization")||r.headers.has("x-demo-session"))throw new Fault(403,"Origem inválida.");}
async function call(path:string,opts?:{attempt:string;body:object}){
 const r=await fetch(backend+path,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":"demo-a-owner",...(opts?{"content-type":"application/json","Idempotency-Key":opts.attempt}:{})},...(opts?{method:"POST",body:JSON.stringify(opts.body)}:{})});
 if(!r.ok)throw new Fault(r.status,r.status===404?"Registro não encontrado.":r.status===409?"Conflito de competência, versão ou estado comercial.":r.status===400?"Revise os campos da simulação.":"Operação local recusada ("+r.status+").");
 return r.json();
}
async function base(unit:unknown){const s=await call("/dev/session");const id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new Fault(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id;}
function checked(x:any){if(!x||x.synthetic!==true)throw new Fault(503,"Fonte sintética não confirmada.");return x}
export async function GET(r:NextRequest){try{
 local(r);const q=r.nextUrl.searchParams;if([...q.keys()].some(k=>k!=="unit")||q.getAll("unit").length!==1)throw new Fault(400,"Parâmetros inválidos.");
 const p=await base(q.get("unit"));const [context,policies,calculations]=await Promise.all(["context","policies","calculations"].map(x=>call(p+"/saascommercial-"+x).then(checked)));
 return reply({synthetic:true,context,policies:policies.items,calculations:calculations.items});
}catch(e){return failure(e)}}
const commands:Record<string,{resource:string;fields:string[];suffix?:string}>={publish:{resource:"policies",fields:["effectiveFrom","monthlyFeeMinor","activeStudentLimitPerUnit"]},accept:{resource:"policies",fields:["acceptanceRef","clauseHash"],suffix:"accept"},calculate:{resource:"calculations",fields:["policyId","competence","grossMinor","taxMinor","refundMinor","discountMinor","deductionsDisjoint","unitActiveCounts"]}};
export async function POST(r:NextRequest){try{
 local(r);if(r.headers.get("content-type")?.split(";")[0].trim()!=="application/json")throw new Fault(415,"Dados inválidos.");const raw=await r.text();if(raw.length>4096)throw new Fault(413,"Dados demais.");let i;try{i=JSON.parse(raw)}catch{throw new Fault(400,"Entrada inválida.");}
 if(!i||typeof i!=="object"||Array.isArray(i)||!uuid(i.attempt)||typeof i.action!=="string"||!Object.hasOwn(commands,i.action))throw new Fault(400,"Comando inválido.");
 const c=commands[i.action];const fields=["action","unit","attempt",...(c.suffix?["id"]:[]),...c.fields];if(Object.keys(i).some(k=>!fields.includes(k))||c.fields.some(k=>!(i.action==="publish"&&["effectiveFrom","monthlyFeeMinor","activeStudentLimitPerUnit"].includes(k))&&!Object.hasOwn(i,k))||c.suffix&&!uuid(i.id))throw new Fault(400,"Campos inválidos.");
 const p=await base(i.unit),resource=p+"/saascommercial-"+c.resource+(c.suffix?"/"+i.id+"/"+c.suffix:"");
 return reply(checked(await call(resource,{attempt:i.attempt,body:Object.fromEntries(c.fields.filter(k=>Object.hasOwn(i,k)).map(k=>[k,i[k]]))})),c.suffix?200:201);
}catch(e){return failure(e)}}
