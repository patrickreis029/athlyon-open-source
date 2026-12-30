import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790",session="demo-a-owner";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
function guard(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new ApiError(404,"Demonstração indisponível em produção.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new ApiError(403,"Somente localhost.");const origin=r.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,r.nextUrl.origin))throw new ApiError(403,"Origem inválida.")}
async function call(path:string,body?:object,key?:string){const r=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":session,...(body?{"content-type":"application/json","Idempotency-Key":key!}:{})},...(body?{method:"POST",body:JSON.stringify(body)}:{})});if(!r.ok)throw new ApiError(r.status,r.status===409?"Ação incompatível com o estado atual.":r.status===404?"Registro não localizado na unidade.":"Operação local indisponível ("+r.status+").");return r.json()}
async function scope(unit:unknown){const s=await call("/dev/session");const id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new ApiError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id}
const response=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"no-store"}});
const failure=(e:unknown)=>NextResponse.json({error:e instanceof ApiError?e.message:"Backend local indisponível. Inicie a demonstração."},{status:e instanceof ApiError?e.status:503,headers:{"Cache-Control":"no-store"}});

const proposal=["purpose","category","subjectKind","agentRole","sourceKind","sharing","transfer","safeguard","basis","retentionStart","intendedDisposition","retentionDays","hold"];
export async function GET(r:NextRequest){try{guard(r);const p=r.nextUrl.searchParams,base=await scope(p.get("unit")),id=p.get("id");if(id&&!uuid(id))throw new ApiError(400,"Registro inválido.");return response(await call(base+(p.get("catalog")==="1"?"/governance-catalog":"/governance-operations"+(id?"/"+id:""))));}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{guard(r);const raw=await r.text();if(raw.length>4096)throw new ApiError(413,"Dados demais.");let i;try{i=JSON.parse(raw)}catch{throw new ApiError(400,"Dados inválidos.")}if(!i||typeof i!=="object"||Array.isArray(i)||!uuid(i.attempt))throw new ApiError(400,"Comando inválido.");const base=await scope(i.unit);let path="/governance-operations",keys:string[];
 if(i.action==="create"){keys=["reference",...proposal]}
 else if(i.action==="revise"&&uuid(i.id)){path+="/"+i.id+"/revise";keys=["expectedRevision",...proposal]}
 else if(i.action==="review"&&uuid(i.id)){path+="/"+i.id+"/review";keys=["revisionId","decision","reason","evidenceRef"]}
 else throw new ApiError(400,"Ação inválida.");
 if(Object.keys(i).some(k=>!["unit","action","attempt","id",...keys].includes(k)))throw new ApiError(400,"Campo inválido.");
 return response(await call(base+path,Object.fromEntries(keys.map(k=>[k,i[k]])),i.attempt));
}catch(e){return failure(e)}}
