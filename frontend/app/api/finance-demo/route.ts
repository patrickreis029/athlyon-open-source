import {fixtureRequestAllowed,sameFixtureOrigin} from "../../../lib/preview-gate";
import {NextRequest,NextResponse} from "next/server";
const local="http://127.0.0.1:8790";
const id=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const civil=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d\d-\d\d$/.test(v);
class ApiError extends Error {constructor(public status:number,message:string){super(message)}}
function guard(req:NextRequest) {
 if(!fixtureRequestAllowed(req.headers)) throw new ApiError(404,"Demonstração indisponível em produção.");
 if(!["localhost","127.0.0.1"].includes(req.nextUrl.hostname))throw new ApiError(403,"Somente localhost.");
 const origin=req.headers.get("origin");if(origin&&!sameFixtureOrigin(origin,req.nextUrl.origin))throw new ApiError(403,"Origem inválida.");
}
async function call(path:string, payload?:object,key?:string){
 const res=await fetch(local+path,{cache:"no-store",signal:AbortSignal.timeout(8000),headers:{"x-demo-session":"demo-a-owner",...(payload?{"Content-Type":"application/json","Idempotency-Key":key!}:{})},...(payload?{method:"POST",body:JSON.stringify(payload)}:{})});
 const result=await res.json();
 if(!res.ok)throw new ApiError(res.status,typeof result.title==="string"?result.title:"Operação local não confirmada.");
 return result;
}
async function prefix(unit:unknown){const s=await call("/dev/session");const u=unit==="Centro"?s.unitIds?.[0]:unit==="Jardins"?s.unitIds?.[1]:null;if(!id(u)||!id(s.tenantId))throw new ApiError(400,"Selecione uma unidade.");return "/api/v1/tenants/"+s.tenantId+"/units/"+u}
const failure=(e:unknown)=>NextResponse.json({error:e instanceof ApiError?e.message:"API local indisponível."},{status:e instanceof ApiError?e.status:503});
const routes={
 account:{path:"finance-accounts",fields:["name","kind"]},obligation:{path:"finance-obligations",fields:["direction","label","category","amountMinor","competenceOn","dueOn"]},
 open:{path:"finance-cash-sessions",fields:["accountId","openingCountMinor"]},
 recurrence:{path:"finance-recurrences",fields:["direction","label","category","amountMinor","monthlyDay","startsOn","endsOn"]},
 reconcile:{path:"finance-reconciliation",fields:["postingId","statementRef","amountMinor","direction","statementOn"]},
 deposit:{path:"finance-invoice-settlements",fields:["invoiceId","accountId","feeMinor"]},
 settle:{path:"finance-obligations",suffix:"settle",fields:["accountId","cashSessionId","amountMinor"]},
 cancel:{path:"finance-obligations",suffix:"cancel",fields:[]},
 reverse:{path:"finance-postings",suffix:"reverse",fields:["cashSessionId"]},
 close:{path:"finance-cash-sessions",suffix:"close",fields:["closingCountMinor"]},
 generate:{path:"finance-recurrences",suffix:"generate",fields:["month"]},
 revoke:{path:"finance-recurrences",suffix:"revoke",fields:[]},
 refund:{path:"finance-invoice-settlements",suffix:"refund",fields:[]},
 "billing-schedule":{path:"billing-schedules",fields:["enrollmentId","optInRef"]},
 "billing-pause":{path:"billing-schedules",suffix:"pause",fields:[]},
 "billing-resume":{path:"billing-schedules",suffix:"resume",fields:[]},
 "billing-cancel":{path:"billing-schedules",suffix:"cancel",fields:[]},
 "billing-generate":{path:"billing-schedules",suffix:"generate",fields:["month"]},
 "billing-cycle-cancel":{path:"billing-cycles",suffix:"cancel",fields:[]},
 "billing-event":{path:"billing-cycles",suffix:"events",fields:["eventRef","kind"]}
} as const;
export async function GET(req:NextRequest){
 try{guard(req);const unit=req.nextUrl.searchParams.get("unit"),start=req.nextUrl.searchParams.get("start"),end=req.nextUrl.searchParams.get("end");
 if(!civil(start)||!civil(end))throw new ApiError(400,"Informe datas válidas.");
 const base=await prefix(unit);
 const result=await Promise.all(["finance-accounts","finance-obligations","finance-cash-sessions","finance-postings","finance-recurrences","finance-reconciliation","invoices","billing-schedules","billing-cycles","enrollments","students","billing-readiness"].map(r=>call(base+"/"+r)));
 const report=await call(base+"/finance-reports?start="+encodeURIComponent(start!)+"&end="+encodeURIComponent(end!));
 return NextResponse.json({synthetic:true,accounts:result[0].items,obligations:result[1].items,sessions:result[2].items,postings:result[3].items,recurrences:result[4].items,reconciliations:result[5].items,invoices:result[6].items,billingSchedules:result[7].items,billingCycles:result[8].items,enrollments:result[9].items,students:result[10].items,billingReadiness:result[11],report});
 }catch(e){return failure(e)}
}
export async function POST(req:NextRequest){
 try{guard(req);const raw=await req.text();if(raw.length>8192)throw new ApiError(413,"Dados demais.");
 let b;try{b=JSON.parse(raw)}catch{throw new ApiError(400,"Dados inválidos.")}
 if(!b||typeof b!=="object"||Array.isArray(b)||typeof b.action!=="string"||!Object.hasOwn(routes,b.action)||!id(b.attempt))throw new ApiError(400,"Tentativa inválida.");
 const route=routes[b.action as keyof typeof routes];
 const keys=new Set(["action","unit","attempt",...route.fields,...("suffix" in route?["id"]:[])]);
 if(Object.keys(b).some(k=>!keys.has(k)))throw new ApiError(400,"Campo não permitido.");
 let path="/"+route.path;
 if("suffix" in route){if(!id(b.id))throw new ApiError(400,"Registro inválido.");path+="/"+b.id+"/"+route.suffix}
 const payload=Object.fromEntries(route.fields.filter(k=>Object.hasOwn(b,k)).map(k=>[k,b[k]]));
 return NextResponse.json(await call((await prefix(b.unit))+path,payload,b.attempt));
 }catch(e){return failure(e)}
}
