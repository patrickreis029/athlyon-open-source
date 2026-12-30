import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790",session="demo-a-owner";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
function guard(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new ApiError(404,"Demonstração indisponível em produção.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new ApiError(403,"Somente localhost.");const origin=r.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,r.nextUrl.origin))throw new ApiError(403,"Origem inválida.")}
async function call(path:string,body?:object,key?:string){const r=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":session,...(body?{"content-type":"application/json","Idempotency-Key":key!}:{})},...(body?{method:"POST",body:JSON.stringify(body)}:{})});if(!r.ok)throw new ApiError(r.status,r.status===409?"Ação incompatível com o estado atual.":r.status===404?"Registro não localizado na unidade.":"Operação local indisponível ("+r.status+").");return r.json()}
async function scope(unit:unknown){const s=await call("/dev/session");const id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new ApiError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id}
const failure=(e:unknown)=>NextResponse.json({error:e instanceof ApiError?e.message:"Backend local indisponível. Inicie a demonstração."},{status:e instanceof ApiError?e.status:503});
export async function GET(r:NextRequest){try{guard(r);const base=await scope(r.nextUrl.searchParams.get("unit"));const [leads,opportunities,tasks,activities,metrics,students]=await Promise.all(["crm-leads","crm-opportunities","crm-tasks","crm-activities","crm-metrics","students?limit=100"].map(x=>call(base+"/"+x)));
 if(r.nextUrl.searchParams.get("export")==="opportunities"){
  // Explicitly scoped synthetic, recent list only; omit actor and student IDs.
  const field=(v:unknown)=>{let text=String(v??"");if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"'};
  const rows=[["Unidade","Lead fictício","Origem","Oportunidade fictícia","Etapa","Cadastro vinculado"],...opportunities.items.map((o:{leadId:string;title:string;stage:string;studentId?:string})=>{const l=leads.items.find((x:{id:string})=>x.id===o.leadId);return [r.nextUrl.searchParams.get("unit"),l?.name??"Referência não carregada",l?.origin??"",o.title,o.stage,o.studentId?"sim":"não"]})];
  return new Response("\uFEFF"+rows.map(row=>row.map(field).join(";")).join("\r\n")+"\r\n",{headers:{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="athlyon-crm-demo-recentes.csv"',"Cache-Control":"no-store"}});
 }
 return NextResponse.json({leads:leads.items,opportunities:opportunities.items,tasks:tasks.items,activities:activities.items,metrics,students:students.items.filter((s:{status:string})=>s.status==="registered"),moreStudents:!!students.page?.nextCursor,truncated:[leads,opportunities,tasks,activities].some(x=>x.page?.truncated===true),synthetic:true})}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{guard(r);const raw=await r.text();if(raw.length>8192)throw new ApiError(413,"Dados demais.");let i;try{i=JSON.parse(raw)}catch{throw new ApiError(400,"Dados inválidos.")}if(!i||typeof i!=="object"||Array.isArray(i)||!uuid(i.attempt))throw new ApiError(400,"Comando inválido.");const base=await scope(i.unit);let path:string,payload:object;
switch(i.action){
 case "lead": if(typeof i.name!=="string"||!/^Lead (Exemplo|Demo|Demonstração)( [\p{L}\p{N} .-]{1,90})?$/u.test(i.name)||!["walk_in","referral","website","social","other"].includes(i.origin))throw new ApiError(400,"Use lead fictício e origem válida.");path="/crm-leads";payload={name:i.name,origin:i.origin};break;
 case "opportunity":if(typeof i.title!=="string"||!/^Oportunidade (Exemplo|Demo|Demonstração)( [\p{L}\p{N} .-]{1,70})?$/u.test(i.title)||!uuid(i.leadId))throw new ApiError(400,"Use oportunidade fictícia e lead válido.");path="/crm-opportunities";payload={leadId:i.leadId,title:i.title};break;
 case "task":if(!uuid(i.opportunityId)||!["initial_contact","follow_up","visit","negotiation","retention"].includes(i.title)||typeof i.dueAt!=="string"||!Number.isFinite(Date.parse(i.dueAt)))throw new ApiError(400,"Tarefa inválida.");path="/crm-tasks";payload={opportunityId:i.opportunityId,title:i.title,dueAt:i.dueAt};break;
 case "stage":if(!uuid(i.id)||!["contacted","qualified","proposal","lost"].includes(i.stage))throw new ApiError(400,"Etapa inválida.");path="/crm-opportunities/"+i.id+"/stage";payload={stage:i.stage};break;
 case "convert":if(!uuid(i.id)||!uuid(i.studentId))throw new ApiError(400,"Cadastro ou oportunidade inválidos.");path="/crm-opportunities/"+i.id+"/convert";payload={studentId:i.studentId};break;
 case "complete":if(!uuid(i.id))throw new ApiError(400,"Tarefa inválida.");path="/crm-tasks/"+i.id+"/complete";payload={};break;
 default:throw new ApiError(400,"Ação inválida.");
}
return NextResponse.json({record:await call(base+path,payload,i.attempt),synthetic:true});
}catch(e){return failure(e)}}
