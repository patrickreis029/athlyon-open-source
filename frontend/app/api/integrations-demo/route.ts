import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790";
const providers=new Set(["pagarme","stone","athlyon_api","athlyon_webhooks","wellhub","totalpass","access_iot","controlid","topdata","henry","digicon"]);
const uuid=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
function guard(request:NextRequest){if(!fixtureRequestAllowed(request.headers))return NextResponse.json({error:"Diagnóstico local indisponível em produção."},{status:404});if(!["localhost","127.0.0.1"].includes(request.nextUrl.hostname))return NextResponse.json({error:"Somente localhost."},{status:403});const origin=request.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,request.nextUrl.origin))return NextResponse.json({error:"Origem inválida."},{status:403})}
async function api(path:string,method="GET",body?:object,key?:string){const r=await fetch(backend+path,{method,cache:"no-store",signal:AbortSignal.timeout(5000),headers:{"x-demo-session":"demo-a-owner",...(body?{"content-type":"application/json","idempotency-key":key??""}:{})},...(body?{body:JSON.stringify(body)}:{})});const b=await r.json();if(!r.ok)throw new Error(b.title??b.error??("API local retornou "+r.status));return b}
async function prefix(unit:string){const s=await api("/dev/session");return "/api/v1/tenants/"+s.tenantId+"/units/"+s.unitIds[unit==="Jardins"?1:0]+"/integrations"}
function validUnit(unit:unknown):unit is "Centro"|"Jardins"{return unit==="Centro"||unit==="Jardins"}
export async function GET(request:NextRequest){
 const denied=guard(request);if(denied)return denied;
 const unit=request.nextUrl.searchParams.get("unit"),mode=request.nextUrl.searchParams.get("mode");
 if(!validUnit(unit))return NextResponse.json({error:"Selecione uma unidade."},{status:400});
 if(mode==="registry"){try{const base=await prefix(unit);return NextResponse.json({...await api(base),synthetic:true})}catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Registro local indisponível."},{status:503})}}
 if(mode==="history"){const id=request.nextUrl.searchParams.get("registryId");if(!uuid(id))return NextResponse.json({error:"Registro inválido."},{status:400});try{const base=await prefix(unit);return NextResponse.json({...await api(base+"/"+id+"/diagnostics"),synthetic:true})}catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Histórico local indisponível."},{status:503})}}
 const t=performance.now(),checkedAt=new Date().toISOString();
 try{const response=await fetch(backend+"/api/v1/health",{cache:"no-store",signal:AbortSignal.timeout(3000)});const data=await response.json();const ok=response.ok&&(data.status==="available"||data.status==="ok");return NextResponse.json({synthetic:true,scope:"local-service",unit,checkedAt,available:ok,statusCode:response.status,durationMs:Math.round(performance.now()-t),message:ok?"Serviço HTTP local respondeu. Não confirma integrações, homologação ou isolamento por unidade.":"Serviço HTTP local não confirmou disponibilidade."})}
 catch{return NextResponse.json({synthetic:true,scope:"local-service",unit,checkedAt,available:false,statusCode:null,durationMs:Math.round(performance.now()-t),message:"Serviço HTTP local indisponível. Nenhum provedor externo consultado."})}
}
export async function POST(request:NextRequest){
 const denied=guard(request);if(denied)return denied;
 try{const raw=await request.text();if(raw.length>8192)return NextResponse.json({error:"Dados demais."},{status:413});let b;try{b=JSON.parse(raw)}catch{return NextResponse.json({error:"Dados inválidos."},{status:400})}if(!b||typeof b!=="object"||Array.isArray(b)||!validUnit(b.unit)||!uuid(b.attempt))return NextResponse.json({error:"Unidade/solicitação inválida."},{status:400});const base=await prefix(b.unit);if(b.action==="register"&&providers.has(b.provider))return NextResponse.json(await api(base,"POST",{provider:b.provider},b.attempt));
 if(!uuid(b.registryId))return NextResponse.json({error:"Registro inválido."},{status:400});
 if(b.action==="checklist"&&[b.requirementsReviewed,b.sandboxPlanReviewed,b.dataScopeReviewed].every(x=>typeof x==="boolean"))return NextResponse.json(await api(base+"/"+b.registryId,"PATCH",{requirementsReviewed:b.requirementsReviewed,sandboxPlanReviewed:b.sandboxPlanReviewed,dataScopeReviewed:b.dataScopeReviewed},b.attempt));
 if(b.action==="diagnostics")return NextResponse.json(await api(base+"/"+b.registryId+"/diagnostics","POST",{},b.attempt));
 return NextResponse.json({error:"Ação não disponível."},{status:400});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Operação local não confirmada."},{status:503})}
}
