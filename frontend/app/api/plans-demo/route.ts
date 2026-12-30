import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790",session="demo-a-owner";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
const failure=(e:unknown)=>NextResponse.json({error:e instanceof ApiError?e.message:"Backend local indisponível. Inicie o servidor de demonstração."},{status:e instanceof ApiError?e.status:503});
async function call(path:string,options?:{method:"POST"|"PATCH";body:object;attempt:string;version?:number}){
 const r=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":session,...(options?{"content-type":"application/json","Idempotency-Key":options.attempt,...(options.version?{"If-Match":'"'+options.version+'"'}:{})}:{})},...(options?{method:options.method,body:JSON.stringify(options.body)}:{})});
 if(!r.ok)throw new ApiError(r.status,r.status===412?"O plano mudou. Atualize antes de editar.":r.status===409?"Conflito de capacidade, versão ou estado do plano.":r.status===400?"Revise os campos de política.":"Operação local indisponível ("+r.status+").");
 return r.json();
}
function assertLocal(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new ApiError(404,"Demonstração indisponível em produção.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new ApiError(403,"Somente localhost.");const origin=r.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,r.nextUrl.origin))throw new ApiError(403,"Origem inválida.")}
async function baseFor(unit:unknown){const s=await call("/dev/session");const id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new ApiError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id}
export async function GET(r:NextRequest){try{
 assertLocal(r);const base=await baseFor(r.nextUrl.searchParams.get("unit")),cursor=r.nextUrl.searchParams.get("cursor");if(cursor&&!uuid(cursor))throw new ApiError(400,"Cursor inválido.");
 const data=await call(base+"/plans?limit=100"+(cursor?"&cursor="+encodeURIComponent(cursor):""));
 return NextResponse.json({items:data.items,nextCursor:data.page.nextCursor??null,synthetic:true});
}catch(e){return failure(e)}}
const isBound=(v:unknown)=>typeof v==="number"&&Number.isInteger(v)&&v>=1&&v<=100000;
const time=(v:unknown)=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export async function POST(r:NextRequest){try{
 assertLocal(r);const raw=await r.text();if(raw.length>8192)throw new ApiError(413,"Dados demais.");let i;try{i=JSON.parse(raw)}catch{throw new ApiError(400,"Dados inválidos.")}
 if(!i||typeof i!=="object"||Array.isArray(i)||!uuid(i.attempt)||!["create","update"].includes(i.action))throw new ApiError(400,"Comando inválido.");
 if(i.action==="update"&&(!uuid(i.id)||!Number.isInteger(i.version)||i.version<1))throw new ApiError(400,"Versão inválida.");
 if(typeof i.name!=="string"||i.name.trim().length<2||i.name.length>100||!Number.isSafeInteger(i.priceMinor)||i.priceMinor<1||i.priceMinor>100000000||!["monthly","quarterly","semiannual","annual","daily","pack","custom"].includes(i.period)||!["fixed_term","recurring","package","day_pass"].includes(i.contractType))throw new ApiError(400,"Nome, valor ou modalidade inválidos.");
 if(!(i.maxEnrollments===null||isBound(i.maxEnrollments))||!(i.entryLimit===null&&i.entryPeriod===null||isBound(i.entryLimit)&&["day","week","month"].includes(i.entryPeriod)))throw new ApiError(400,"Capacidade ou limite inválido.");
 if(!Array.isArray(i.scheduleDays)||i.scheduleDays.length<1||i.scheduleDays.length>7||new Set(i.scheduleDays).size!==i.scheduleDays.length||i.scheduleDays.some((v:unknown)=>typeof v!=="number"||!Number.isInteger(v)||v<1||v>7))throw new ApiError(400,"Escolha dias válidos.");
 if(!(i.scheduleStart===null&&i.scheduleEnd===null||time(i.scheduleStart)&&time(i.scheduleEnd)&&i.scheduleStart<i.scheduleEnd))throw new ApiError(400,"Horário inválido. A janela deve começar e terminar no mesmo dia.");
 const body={name:i.name.trim(),priceMinor:i.priceMinor,currency:"BRL",period:i.period,contractType:i.contractType,maxEnrollments:i.maxEnrollments,entryLimit:i.entryLimit,entryPeriod:i.entryPeriod,scheduleDays:[...i.scheduleDays].sort((a:number,b:number)=>a-b),scheduleStart:i.scheduleStart,scheduleEnd:i.scheduleEnd};
 const base=await baseFor(i.unit);
 const plan=await call(base+"/plans"+(i.action==="update"?"/"+i.id:""),{method:i.action==="update"?"PATCH":"POST",body,attempt:i.attempt,version:i.action==="update"?i.version:undefined});
 return NextResponse.json({plan,synthetic:true});
}catch(e){return failure(e)}}
