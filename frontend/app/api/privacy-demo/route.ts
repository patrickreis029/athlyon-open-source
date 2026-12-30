import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
class LocalError extends Error{constructor(public status:number,message:string){super(message)}}
function local(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new LocalError(404,"Demonstração indisponível.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new LocalError(403,"Somente localhost.");const origin=r.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,r.nextUrl.origin))throw new LocalError(403,"Origem inválida.");}
const response=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function call(path:string,opts?:{attempt:string;body:object}){
 const r=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":"demo-a-owner",...(opts?{"content-type":"application/json","Idempotency-Key":opts.attempt}:{})},...(opts?{method:"POST",body:JSON.stringify(opts.body)}:{})});
 if(!r.ok)throw new LocalError(r.status,r.status===409?"Operação incompatível com a etapa, decisão ou retenção.":r.status===400?"Revise os campos fictícios.":"Operação local recusada ("+r.status+").");
 return r.json();
}
const error=(e:unknown)=>response({error:e instanceof LocalError?e.message:"Backend local indisponível."},e instanceof LocalError?e.status:503);
async function base(unit:unknown){const session=await call("/dev/session");const id=unit==="Centro"?session.unitIds[0]:unit==="Jardins"?session.unitIds[1]:null;if(!id)throw new LocalError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+session.tenantId+"/units/"+id;}
export async function GET(r:NextRequest){try{local(r);const p=await base(r.nextUrl.searchParams.get("unit")),id=r.nextUrl.searchParams.get("id");if(id){if(!uuid(id))throw new LocalError(400,"Protocolo inválido.");return response(await call(p+"/privacy-requests/"+id));}
 const [requests,policy]=await Promise.all([call(p+"/privacy-requests"),call(p+"/privacy-policy")]);return response({requests:requests.items,policy,synthetic:true});
}catch(e){return error(e)}}
export async function POST(r:NextRequest){try{
 local(r);const raw=await r.text();if(raw.length>2048)throw new LocalError(413,"Entrada muito longa.");let i;try{i=JSON.parse(raw)}catch{throw new LocalError(400,"Entrada inválida.");}
 if(!i||typeof i!=="object"||Array.isArray(i)||!uuid(i.attempt))throw new LocalError(400,"Comando inválido.");
 const baseKeys=["unit","attempt","action"];
 const actionKeys:Record<string,string[]>={create:["subjectRef","right","representation","targetDays"],verify:["id","identityVerified","representativeVerified"],review:["id","decision","retention","reasonCode"],execute:["id"],close:["id"]};
 if(typeof i.action!=="string"||!Object.hasOwn(actionKeys,i.action)||Object.keys(i).some(k=>![...baseKeys,...actionKeys[i.action]].includes(k)))throw new LocalError(400,"Campo não permitido. Nenhum dado pessoal deve ser enviado.");
 const p=await base(i.unit);let path="/privacy-requests",body:object;
 if(i.action==="create")body={subjectRef:i.subjectRef,right:i.right,representation:i.representation,targetDays:i.targetDays};
 else{
  if(!uuid(i.id)||!["verify","review","execute","close"].includes(i.action))throw new LocalError(400,"Comando inválido.");
  path+="/"+i.id+"/"+i.action;
  body=i.action==="verify"?{identityVerified:i.identityVerified,representativeVerified:i.representativeVerified}:i.action==="review"?{decision:i.decision,retention:i.retention,reasonCode:i.reasonCode}:{};
 }
 const result=await call(p+path,{attempt:i.attempt,body});return response(result,i.action==="create"?201:200);
}catch(e){return error(e)}}
