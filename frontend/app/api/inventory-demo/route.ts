import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
class RequestError extends Error{constructor(public status:number,message:string){super(message)}}
function local(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new RequestError(404,"Demonstração indisponível em produção.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new RequestError(403,"Somente localhost.");const origin=r.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,r.nextUrl.origin))throw new RequestError(403,"Origem inválida.")}
async function call(path:string,options?:{attempt:string;body:object}){
 const r=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":"demo-a-owner",...(options?{"content-type":"application/json","Idempotency-Key":options.attempt}:{})},...(options?{method:"POST",body:JSON.stringify(options.body)}:{})});
 if(!r.ok)throw new RequestError(r.status,r.status===409?"Conflito: estoque insuficiente, registro duplicado ou venda já cancelada.":r.status===400?"Revise os dados.":"Operação local recusada ("+r.status+").");
 return r.json();
}
async function base(unit:unknown){const s=await call("/dev/session");const id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new RequestError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id;}
const failure=(e:unknown)=>NextResponse.json({error:e instanceof RequestError?e.message:"Backend local indisponível."},{status:e instanceof RequestError?e.status:503});
export async function GET(r:NextRequest){try{local(r);const p=await base(r.nextUrl.searchParams.get("unit"));const [products,movements,sales,report]=await Promise.all(["inventory-products","inventory-movements","inventory-sales","inventory-report"].map(n=>call(p+"/"+n)));return NextResponse.json({products:products.items,movements:movements.items,sales:sales.items,report,synthetic:true})}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{
 local(r);const raw=await r.text();if(raw.length>8192)throw new RequestError(413,"Dados demais.");let i;try{i=JSON.parse(raw)}catch{throw new RequestError(400,"Dados inválidos.");}
 if(!i||typeof i!=="object"||Array.isArray(i)||!uuid(i.attempt))throw new RequestError(400,"Comando inválido.");
 const p=await base(i.unit);let route:string,body:object;
 if(i.action==="product"){route="inventory-products";body={sku:i.sku,name:i.name,costMinor:i.costMinor,priceMinor:i.priceMinor};}
 else if(i.action==="movement"){route="inventory-movements";body={productId:i.productId,kind:i.kind,quantity:i.quantity,reason:i.reason};}
 else if(i.action==="sale"){route="inventory-sales";body={productId:i.productId,quantity:i.quantity,reason:i.reason};}
 else if(i.action==="cancel"&&uuid(i.id)){route="inventory-sales/"+i.id+"/cancel";body={reason:i.reason};}
 else throw new RequestError(400,"Comando inválido.");
 const data=await call(p+"/"+route,{attempt:i.attempt,body});return NextResponse.json({data,synthetic:true});
 }catch(e){return failure(e)}}
