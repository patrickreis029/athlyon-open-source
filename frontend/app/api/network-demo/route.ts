import {NextRequest,NextResponse} from "next/server";
import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
const origin="http://127.0.0.1:8790";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const civil=(v:string|null):v is string=>!!v&&/^\d{4}-\d{2}-\d{2}$/.test(v);
class LocalError extends Error{constructor(public status:number,message:string){super(message)}}
async function request(path:string){
 const r=await fetch(origin+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":"demo-a-owner"}});
 const body=await r.json();
 if(!r.ok)throw new LocalError(r.status,typeof body.title==="string"?body.title:"Consulta local indisponível.");
 return body;
}
const headers={"Cache-Control":"private, no-store"};
export async function GET(req:NextRequest){
 try{
  if(!fixtureRequestAllowed(req.headers))throw new LocalError(404,"Demonstração indisponível em produção.");
  if(!["localhost","127.0.0.1"].includes(req.nextUrl.hostname))throw new LocalError(403,"Somente localhost.");
  const requestOrigin=req.headers.get("origin");
  if(requestOrigin&&!sameFixtureOrigin(requestOrigin,req.nextUrl.origin))throw new LocalError(403,"Origem inválida.");
  const q=req.nextUrl.searchParams,start=q.get("start"),end=q.get("end");
  if(q.size!==2||!civil(start)||!civil(end))throw new LocalError(400,"Informe o período.");
  const scope=await request("/dev/session");
  if(!uuid(scope.tenantId)||!Array.isArray(scope.unitIds)||!uuid(scope.unitIds[0]))throw new LocalError(403,"Escopo demonstrativo indisponível.");
  const path="/api/v1/tenants/"+scope.tenantId+"/units/"+scope.unitIds[0]+"/network-summary?"+new URLSearchParams({start,end});
  const result=await request(path);
  if(result.synthetic!==true||result.scope!=="tenant_network"||!Array.isArray(result.units)||!result.totals)throw new LocalError(503,"Indicadores da rede indisponíveis.");
  // Same fixture aliases as the existing unit picker; IDs and metrics remain DB results.
  const units=result.units.map((unit:{unitId:string})=>({...unit,previewUnit:unit.unitId===scope.unitIds[0]?"Centro":unit.unitId===scope.unitIds[1]?"Jardins":null}));
  return NextResponse.json({...result,units},{headers});
 }catch(e){return NextResponse.json({error:e instanceof LocalError?e.message:"Indicadores indisponíveis. Nenhum total foi estimado."},{headers,status:e instanceof LocalError?e.status:503});}
}
