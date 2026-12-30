import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790",session="demo-a-owner";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
async function call(path:string,options?:{method:"POST"|"PATCH";body:object;key:string;version:number}){
 const r=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":session,...(options?{"content-type":"application/json","Idempotency-Key":options.key,"If-Match":'"'+options.version+'"'}:{})},...(options?{method:options.method,body:JSON.stringify(options.body)}:{})});
 if(!r.ok){const problem=await r.json().catch(()=>null);const msg=r.status===409&&problem?.title==="Modeled contract requires lifecycle request"?"Use Solicitações de matrícula para avaliar o contrato e registrar a solicitação.":r.status===412?"O registro foi alterado. Atualize a ficha antes de tentar novamente.":r.status===409?"A mudança não é permitida no estado atual.":r.status===404?"Registro não localizado na unidade.":"Operação local indisponível ("+r.status+").";throw new ApiError(r.status,msg)}
 return r.json();
}
function assertLocal(request:NextRequest){if(!fixtureRequestAllowed(request.headers))throw new ApiError(404,"Demonstração indisponível em produção.");if(!["localhost","127.0.0.1"].includes(request.nextUrl.hostname))throw new ApiError(403,"Somente localhost.");const origin=request.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,request.nextUrl.origin))throw new ApiError(403,"Origem inválida.")}
async function baseFor(unit:unknown){const s=await call("/dev/session");const id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new ApiError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id}
const failure=(e:unknown)=>NextResponse.json({error:e instanceof ApiError?e.message:"Backend local indisponível. Inicie o servidor de demonstração."},{status:e instanceof ApiError?e.status:503});
async function detail(base:string,id:string){
 const [student,access,plans,readiness]=await Promise.all([call(base+"/students/"+id),call(base+"/students/"+id+"/access-state"),call(base+"/plans?limit=100"),call(base+"/payment-method-readiness")]);
 return {student,access,plans:plans.items,readiness,synthetic:true};
}
export async function GET(r:NextRequest){try{
 assertLocal(r);const base=await baseFor(r.nextUrl.searchParams.get("unit")),id=r.nextUrl.searchParams.get("id"),cursor=r.nextUrl.searchParams.get("cursor");
 if(id){if(!uuid(id))throw new ApiError(400,"Aluno inválido.");return NextResponse.json(await detail(base,id))}
 if(cursor&&!uuid(cursor))throw new ApiError(400,"Cursor inválido.");
 const records=await call(base+"/students?limit=100"+(cursor?"&cursor="+encodeURIComponent(cursor):""));
 return NextResponse.json({items:records.items,nextCursor:records.page.nextCursor,synthetic:true});
}catch(e){return failure(e)}}

export async function POST(r:NextRequest){try{
 assertLocal(r);const raw=await r.text();if(raw.length>8192)throw new ApiError(413,"Dados demais.");let input;try{input=JSON.parse(raw)}catch{throw new ApiError(400,"Dados inválidos.")}
 if(!input||typeof input!=="object"||Array.isArray(input)||!uuid(input.id)||!uuid(input.studentId)||!uuid(input.attempt)||!Number.isInteger(input.version)||input.version<1)throw new ApiError(400,"Registro ou versão inválidos.");
 const base=await baseFor(input.unit);let path:string,method:"POST"|"PATCH"="POST",body:object;
 if(input.action==="edit"){
  if(input.id!==input.studentId||typeof input.name!=="string"||!/^Aluno (Exemplo|Demonstração)( [\p{L}\p{N} .-]{1,70})?$/u.test(input.name)||typeof input.memberRef!=="string"||!/^(DEMO-|SYNTH-)[A-Z0-9a-z_-]{1,80}$/.test(input.memberRef))throw new ApiError(400,"Use nome e referência fictícios (Aluno Exemplo..., DEMO- ou SYNTH-).");
  path="/students/"+input.id;method="PATCH";body={name:input.name,memberRef:input.memberRef};
 }else{
  if(["block","unblock","archive"].includes(input.action)){if(input.id!==input.studentId)throw new ApiError(400,"Aluno divergente.");path="/students/"+input.id+"/"+input.action}
  else if(["freeze","reactivate","cancel"].includes(input.action)){const enrollment=await call(base+"/enrollments/"+input.id);if(enrollment.studentId!==input.studentId)throw new ApiError(404,"Matrícula não vinculada ao aluno.");path="/enrollments/"+input.id+"/"+input.action}
  else throw new ApiError(400,"Ação inválida.");
  body={};
 }
 await call(base+path,{method,body,key:input.attempt,version:input.version});
 return NextResponse.json(await detail(base,input.studentId));
}catch(e){return failure(e)}}
