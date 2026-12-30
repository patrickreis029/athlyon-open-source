import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790",session="demo-a-owner";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
function guard(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new ApiError(404,"Demonstração indisponível em produção.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new ApiError(403,"Somente localhost.");const origin=r.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,r.nextUrl.origin))throw new ApiError(403,"Origem inválida.")}
async function call(path:string,body?:object,key?:string){const r=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":session,...(body?{"content-type":"application/json","Idempotency-Key":key!}:{})},...(body?{method:"POST",body:JSON.stringify(body)}:{})});if(!r.ok)throw new ApiError(r.status,r.status===409?"Ação incompatível com o estado atual.":r.status===404?"Registro não localizado na unidade.":"Operação local indisponível ("+r.status+").");return r.json()}
async function scope(unit:unknown){const s=await call("/dev/session");const id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new ApiError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id}
const failure=(e:unknown)=>NextResponse.json({error:e instanceof ApiError?e.message:"Backend local indisponível. Inicie a demonstração."},{status:e instanceof ApiError?e.status:503});
export async function GET(r:NextRequest){try{guard(r);const base=await scope(r.nextUrl.searchParams.get("unit"));return NextResponse.json(await call(base+"/benefits-checkins"));}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{guard(r);const raw=await r.text();if(raw.length>4096)throw new ApiError(413,"Dados demais.");let i;try{i=JSON.parse(raw)}catch{throw new ApiError(400,"Dados inválidos.")}if(!i||typeof i!=="object"||Array.isArray(i)||!uuid(i.attempt))throw new ApiError(400,"Comando inválido.");const base=await scope(i.unit);let path="/benefits-checkins",payload:object={};
if(i.action==="create"){if(!["wellhub","totalpass"].includes(i.source)||typeof i.reference!=="string"||!/^DEMO-[A-Z0-9_-]{1,60}$/.test(i.reference))throw new ApiError(400,"Use referência fictícia DEMO-.");payload={source:i.source,reference:i.reference};}
else if(["validate","deny","cancel"].includes(i.action)&&uuid(i.id)){path+="/"+i.id+"/"+i.action;}else throw new ApiError(400,"Ação inválida.");
return NextResponse.json({record:await call(base+path,payload,i.attempt),synthetic:true});
}catch(e){return failure(e)}}
