import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";

const backend="http://127.0.0.1:8790";
const session="demo-a-owner";
const noStore={"cache-control":"private, no-store"};
const validId=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
class ApiError extends Error {constructor(public status:number,message:string){super(message)}}
async function call(path:string,body?:object,key?:string){
 const response=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(6000),headers:{"x-demo-session":session,...(body?{"content-type":"application/json","Idempotency-Key":key!}:{})},...(body?{method:"POST",body:JSON.stringify(body)}:{})});
 if(!response.ok)throw new ApiError(response.status,"Operação local indisponível ("+response.status+").");
 return response.json();
}
function assertLocal(request:NextRequest){
 if(!fixtureRequestAllowed(request.headers))throw new ApiError(404,"Demonstração indisponível em produção.");
 if(!["localhost","127.0.0.1"].includes(request.nextUrl.hostname))throw new ApiError(403,"Somente localhost.");
 const origin=request.headers.get("origin");
 if(origin&&!sameFixtureOrigin(origin,request.nextUrl.origin))throw new ApiError(403,"Origem inválida.");
}
async function baseFor(unit:unknown){
 const scope=await call("/dev/session");
 const unitId=unit==="Centro"?scope.unitIds[0]:unit==="Jardins"?scope.unitIds[1]:null;
 if(!unitId)throw new ApiError(400,"Selecione uma unidade.");
 return "/api/v1/tenants/"+scope.tenantId+"/units/"+unitId;
}
const failure=(error:unknown)=>NextResponse.json({error:error instanceof ApiError?error.message:"Backend local indisponível. Inicie o servidor de demonstração."},{status:error instanceof ApiError?error.status:503,headers:noStore});
export async function GET(request:NextRequest){
 try{
  assertLocal(request);
  const base=await baseFor(request.nextUrl.searchParams.get("unit"));
  const [profiles,members,invites,permissions,candidates,audit]=await Promise.all(["team-profiles","team-members","team-invites","team-permissions","team-candidates","team-audit"].map(part=>call(base+"/"+part)));
  return NextResponse.json({profiles:profiles.items,members:members.items,invites:invites.items,permissions:permissions.items,candidates:candidates.items,audit:audit.items,synthetic:true},{headers:noStore});
 }catch(e){return failure(e)}
}
export async function POST(request:NextRequest){
 try{
  assertLocal(request);
  const raw=await request.text();if(raw.length>8192)throw new ApiError(413,"Dados demais.");
  let input;try{input=JSON.parse(raw)}catch{throw new ApiError(400,"Dados inválidos.")}
  if(!input||typeof input!=="object"||Array.isArray(input)||!validId(input.attempt))throw new ApiError(400,"Tentativa inválida.");
  const base=await baseFor(input.unit);
  let path:string, payload:object;
  switch(input.action){
   case "profile":
    if(typeof input.name!=="string"||input.name.trim().length<2||input.name.length>80||!Array.isArray(input.permissions)||input.permissions.length===0||input.permissions.length>100||input.permissions.some((k:unknown)=>typeof k!=="string"||k.length>80))throw new ApiError(400,"Perfil ou permissões inválidos.");
    path="/team-profiles";payload={name:input.name.trim(),permissions:input.permissions};break;
   case "member":
    if(!validId(input.principalId)||!validId(input.profileId))throw new ApiError(400,"Pessoa ou perfil inválido.");
    path="/team-members";payload={principalId:input.principalId,profileId:input.profileId};break;
   case "invite":
    if(typeof input.recipientRef!=="string"||!/^DEMO-[A-Z0-9_-]{1,48}$/.test(input.recipientRef)||!validId(input.profileId))throw new ApiError(400,"Use referência fictícia DEMO-..., sem e-mail.");
    path="/team-invites";payload={recipientRef:input.recipientRef,profileId:input.profileId};break;
   case "revoke-member":case "revoke-invite":case "revoke-profile":
    if(!validId(input.id))throw new ApiError(400,"Registro inválido.");
    path=(input.action==="revoke-member"?"/team-members/":input.action==="revoke-profile"?"/team-profiles/":"/team-invites/")+input.id+"/revoke";payload={};break;
   default:throw new ApiError(400,"Ação inválida.");
  }
  return NextResponse.json(await call(base+path,payload,input.attempt),{headers:noStore});
 }catch(e){return failure(e)}
}
