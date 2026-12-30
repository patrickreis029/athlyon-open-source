import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790",session="demo-a-owner";
class ApiError extends Error {constructor(public status:number,message:string){super(message)}}
const response=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"no-store"}});
async function call(path:string,body?:object,key?:string):Promise<any>{
 const res=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":session,...(body?{"content-type":"application/json","Idempotency-Key":key??"local-demo"}:{})},...(body?{method:"POST",body:JSON.stringify(body)}:{})});
 if(!res.ok)throw new ApiError(res.status,res.status===409?"O aluno, plano, termo ou estado mudou; confira antes de continuar.":res.status===404?"Registro não localizado nesta unidade.":"Falha na API local ("+res.status+").");return res.json()
}
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const positive=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>0;
function guard(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new ApiError(404,"API demonstrativa indisponível em produção.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new ApiError(403,"Somente localhost.");const origin=r.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,r.nextUrl.origin))throw new ApiError(403,"Origem inválida.")}
async function scope(unit:unknown){const s=await call("/dev/session"),id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new ApiError(400,"Unidade inválida.");return {base:"/api/v1/tenants/"+s.tenantId+"/units/"+id,tenantId:s.tenantId,id}}
const failure=(e:unknown)=>response({error:e instanceof ApiError?e.message:"API local indisponível."},e instanceof ApiError?e.status:503);
export async function GET(r:NextRequest){try{guard(r);const p=r.nextUrl.searchParams,b=await scope(p.get("unit")),id=p.get("planId");if(p.get("journeys")==="1"){if([...p.keys()].some(k=>!["unit","journeys","cursor"].includes(k))||(p.has("cursor")&&!validId(p.get("cursor"))))throw new ApiError(400,"Consulta inválida.");return response(await call(b.base+"/enrollmentflow-journey"+(p.has("cursor")?"?cursor="+p.get("cursor"):"")));}if([...p.keys()].some(k=>!["unit","planId"].includes(k))||!validId(id))throw new ApiError(400,"Plano inválido.");const [plan,term,systemTerm]=await Promise.all([call(b.base+"/plans/"+id),call(b.base+"/contractterms-plans/"+id),call(b.base+"/systemterms-current")]);return response({synthetic:true,plan,term,systemTerm});}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{
 guard(r);const raw=await r.text();if(raw.length>8192)throw new ApiError(413,"Dados demais.");let input;try{input=JSON.parse(raw)}catch{throw new ApiError(400,"Solicitação inválida.")}if(!input||typeof input!=="object"||Array.isArray(input))throw new ApiError(400,"Solicitação inválida.");const {base,tenantId,id}=await scope(input.unit);
 if(input.action==="create"){
 if(Object.keys(input).some(k=>!["action","unit","studentId","planId","planVersion","termsVersion","terms","systemTermsVersion","systemTerms","academyRubric","systemRubric","finalSignature","attempt"].includes(k))||input.terms!==true||input.systemTerms!==true||input.academyRubric!=="DEMO-RUBRICA-ACADEMIA"||input.systemRubric!=="DEMO-RUBRICA-ATHLYON"||input.finalSignature!=="DEMO-ASSINATURA"||!positive(input.systemTermsVersion)||!validId(input.studentId)||!validId(input.planId)||!positive(input.planVersion)||!positive(input.termsVersion)||!validId(input.attempt))throw new ApiError(400,"Selecione aluno existente, plano vigente e aceite o termo publicado.");
 return response(await call(base+"/enrollmentflow-journey",{studentId:input.studentId,planId:input.planId,planVersion:input.planVersion,termsVersion:input.termsVersion,terms:true,acceptanceRef:"DEMO-ACADEMY-"+input.attempt.toUpperCase(),systemTerms:true,systemTermsVersion:input.systemTermsVersion,systemAcceptanceRef:"DEMO-SYSTEM-"+input.attempt.toUpperCase(),academyRubricRef:"DEMO-RUBRICA-ACADEMIA-"+input.attempt.toUpperCase(),systemRubricRef:"DEMO-RUBRICA-SISTEMA-"+input.attempt.toUpperCase(),signatureRef:"DEMO-ASSINATURA-"+input.attempt.toUpperCase()},input.attempt+"-journey"));
 }
 if(input.action==="payment"||input.action==="refresh"){
 if(Object.keys(input).some(k=>!(input.action==="payment"?["action","unit","enrollmentId","invoiceId","type"]:["action","unit","enrollmentId","invoiceId"]).includes(k))||!validId(input.enrollmentId)||!validId(input.invoiceId))throw new ApiError(400,"Matrícula inválida.");
 const path=base+"/enrollmentflow-journey/"+input.enrollmentId+"?invoiceId="+input.invoiceId;
 // Verify exact invoice/enrollment scope before recording any synthetic event.
 await call(path);
 if(input.action==="payment"){
 if(!["pending","confirmed"].includes(input.type))throw new ApiError(400,"Evento inválido.");
 await call("/dev/tenants/"+tenantId+"/units/"+id+"/payment-events",{invoiceId:input.invoiceId,eventId:"fixture-"+input.invoiceId+"-"+input.type,type:input.type});
 }
 return response(await call(path));
 }
 throw new ApiError(400,"Ação não disponível.");
}catch(e){return failure(e)}}
