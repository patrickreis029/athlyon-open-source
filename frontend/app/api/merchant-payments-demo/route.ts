import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
class LocalError extends Error{constructor(public status:number,message:string){super(message)}}
function local(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new LocalError(404,"Demonstração indisponível.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new LocalError(403,"Somente localhost.");const origin=r.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,r.nextUrl.origin))throw new LocalError(403,"Origem inválida.");}
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function call(path:string,opts?:{attempt:string;body:object}){
 const r=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":"demo-a-owner",...(opts?{"content-type":"application/json","Idempotency-Key":opts.attempt}:{})},...(opts?{method:"POST",body:JSON.stringify(opts.body)}:{})});
 if(!r.ok)throw new LocalError(r.status,r.status===409?"Conflito de estado, referência ou conciliação.":r.status===400?"Revise os campos da demonstração.":"Operação local recusada ("+r.status+").");return r.json();
}
async function base(unit:unknown){const s=await call("/dev/session");const id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new LocalError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id;}
const failure=(e:unknown)=>reply({error:e instanceof LocalError?e.message:"Backend local indisponível."},e instanceof LocalError?e.status:503);
const commands:Record<string,{resource:string;action?:string;fields:string[]}>={
 account:{resource:"accounts",fields:["provider","channel","accountRef"]},
 default:{resource:"accounts",action:"default",fields:[]},readiness:{resource:"accounts",action:"readiness",fields:["status"]},
 terminal:{resource:"terminals",fields:["accountId","terminalRef"]},disable:{resource:"terminals",action:"disable",fields:[]},
 order:{resource:"orders",fields:["terminalId","orderRef","amountMinor","method"]},outcome:{resource:"orders",action:"outcome",fields:["eventRef","outcome"]},
 reconcile:{resource:"orders",action:"reconcile",fields:["receiptRef","amountMinor"]},
 quote:{resource:"quotes",fields:["accountId","quoteRef","method","basisPoints","fixedMinor","payoutDays","sampleAmountMinor"]}
};
export async function GET(r:NextRequest){try{local(r);if([...r.nextUrl.searchParams.keys()].some(k=>k!=="unit"))throw new LocalError(400,"Parâmetro inválido.");const p=await base(r.nextUrl.searchParams.get("unit"));const [accounts,terminals,orders,quotes]=await Promise.all(["accounts","terminals","orders","quotes"].map(x=>call(p+"/merchantpay-"+x)));if([accounts,terminals,orders,quotes].some(x=>x.synthetic!==true))throw new LocalError(503,"Resposta não reconhecida.");return reply({accounts:accounts.items,terminals:terminals.items,orders:orders.items,quotes:quotes.items,synthetic:true})}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{
 local(r);const raw=await r.text();if(raw.length>2048)throw new LocalError(413,"Dados demais.");let i;try{i=JSON.parse(raw)}catch{throw new LocalError(400,"Entrada inválida.");}
 if(!i||typeof i!=="object"||Array.isArray(i)||!uuid(i.attempt)||typeof i.action!=="string"||!Object.hasOwn(commands,i.action))throw new LocalError(400,"Comando inválido.");
 const c=commands[i.action];const fields=["action","attempt","unit",...(c.action?["id"]:[]),...c.fields];
 if(Object.keys(i).some(k=>!fields.includes(k))||c.fields.some(k=>!Object.hasOwn(i,k))||c.action&&!uuid(i.id))throw new LocalError(400,"Campos inválidos; não informe credenciais ou dados de pagamento reais.");
 const p=await base(i.unit),path=p+"/merchantpay-"+c.resource+(c.action?"/"+i.id+"/"+c.action:"");
 const body=Object.fromEntries(c.fields.map(k=>[k,i[k]]));
 return reply(await call(path,{attempt:i.attempt,body}),c.action?200:201);
}catch(e){return failure(e)}}
