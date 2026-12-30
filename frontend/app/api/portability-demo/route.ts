import {fixtureRequestAllowed} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const backend="http://127.0.0.1:8790";
type Format="json"|"csv";
class LocalError extends Error{constructor(public status:number,message:string){super(message)}}
function assertLocal(r:NextRequest){if(!fixtureRequestAllowed(r.headers))throw new LocalError(404,"Demonstração indisponível em produção.");if(!["localhost","127.0.0.1"].includes(r.nextUrl.hostname))throw new LocalError(403,"Somente localhost.");if(r.headers.get("origin")&&r.headers.get("origin")!==r.nextUrl.origin)throw new LocalError(403,"Origem inválida.");}
function output(body:unknown,status=200){return NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}})}
async function call(path:string,post?:{format:Format;attempt:string}){
 const response=await fetch(backend+path,{cache:"no-store",signal:AbortSignal.timeout(15000),headers:{"x-demo-session":"demo-a-owner",...(post?{"content-type":"application/json","Idempotency-Key":post.attempt}:{})},...(post?{method:"POST",body:JSON.stringify({format:post.format})}:{})});
 if(!response.ok)throw new LocalError(response.status,response.status===409?"Limite local atingido ou operação em conflito. Nenhum pacote parcial foi gerado.":"Operação indisponível ("+response.status+").");
 return response.json();
}
async function unitBase(unit:unknown){const s=await call("/dev/session"),id=unit==="Centro"?s.unitIds[0]:unit==="Jardins"?s.unitIds[1]:null;if(!id)throw new LocalError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+id;}
const error=(e:unknown)=>output({error:e instanceof LocalError?e.message:"Backend local indisponível."},e instanceof LocalError?e.status:503);
export async function GET(r:NextRequest){try{assertLocal(r);const p=await unitBase(r.nextUrl.searchParams.get("unit"));const [exports,imports]=await Promise.all([call(p+"/portability-exports"),call(p+"/portability-import-report")]);return output({exports:exports.items,imports:imports.items,synthetic:true})}catch(e){return error(e)}}
export async function POST(r:NextRequest){try{
 assertLocal(r);const raw=await r.text();if(raw.length>1024)throw new LocalError(413,"Entrada muito longa.");let input;try{input=JSON.parse(raw)}catch{throw new LocalError(400,"Entrada inválida.")}
 if(!input||typeof input!=="object"||Array.isArray(input)||!["json","csv"].includes(input.format)||typeof input.attempt!=="string"||!/^[-a-f0-9]{36}$/i.test(input.attempt)||Object.keys(input).some(k=>!["format","unit","attempt"].includes(k)))throw new LocalError(400,"Entrada inválida.");
 const p=await unitBase(input.unit);return output(await call(p+"/portability-exports",{format:input.format,attempt:input.attempt}),201);
 }catch(e){return error(e)}}
