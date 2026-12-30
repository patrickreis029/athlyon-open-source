import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
function guard(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new ApiError(404,"Demonstração indisponível.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new ApiError(403,"Somente localhost.");const origin=r.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,r.nextUrl.origin))throw new ApiError(403,"Origem inválida.")}
const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"no-store"}});
const failure=(e:unknown)=>json({error:e instanceof ApiError?e.message:"Backend local indisponível."},e instanceof ApiError?e.status:503);
async function call(path:string,body?:object,key?:string){
 const r=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":"demo-a-owner",...(body?{"content-type":"application/json","Idempotency-Key":key??""}:{})},...(body?{method:"POST",body:JSON.stringify(body)}:{})});
 if(!r.ok)throw new ApiError(r.status,r.status===409?"Conflito de estoque ou devolução já registrada. Atualize os dados.":r.status===400?"Revise o carrinho e os campos fictícios.":"Operação local recusada ("+r.status+").");
 return r.json();
}
async function scope(unit:unknown){const s=await call("/dev/session"),id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new ApiError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id;}
export async function GET(r:NextRequest){try{guard(r);const q=r.nextUrl.searchParams;if([...q.keys()].some(k=>!["unit","cursor"].includes(k))||q.has("cursor")&&!uuid(q.get("cursor")))throw new ApiError(400,"Consulta inválida.");const base=await scope(q.get("unit"));const [products,carts]=await Promise.all([call(base+"/inventory-products"),call(base+"/inventorycart-carts"+(q.has("cursor")?"?cursor="+q.get("cursor"):""))]);return json({synthetic:true,products:products.items,carts:carts.items,nextCursor:carts.page.nextCursor});}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{guard(r);const raw=await r.text();if(raw.length>8192)throw new ApiError(413,"Dados demais.");let x;try{x=JSON.parse(raw)}catch{throw new ApiError(400,"Dados inválidos.");}if(!x||typeof x!=="object"||Array.isArray(x)||!uuid(x.attempt))throw new ApiError(400,"Comando inválido.");
 const base=await scope(x.unit),common=["unit","action","attempt","reason"];if(x.action==="create"&&Object.keys(x).every(k=>[...common,"items"].includes(k))&&Array.isArray(x.items)){
 const data=await call(base+"/inventorycart-carts",{cartRef:"DEMO-CART-"+x.attempt.toUpperCase(),reason:x.reason,items:x.items},x.attempt);return json(data,201);
 }
 if(x.action==="return"&&uuid(x.id)&&Object.keys(x).every(k=>[...common,"id","movementIds"].includes(k))&&Array.isArray(x.movementIds)){
 return json(await call(base+"/inventorycart-carts/"+x.id+"/return",{movementIds:x.movementIds,reason:x.reason},x.attempt));
 }
 throw new ApiError(400,"Comando inválido.");
 }catch(e){return failure(e)}}
