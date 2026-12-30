import {fixtureRequestAllowed,sameFixtureOrigin} from '../../../lib/preview-gate';
import {NextRequest,NextResponse} from 'next/server';
const backend='http://127.0.0.1:8790',session='demo-a-owner';
const error=(status:number,message:string)=>NextResponse.json({error:message},{status});
export async function POST(req:NextRequest){try{
 if(!fixtureRequestAllowed(req.headers))return error(404,'Demonstração indisponível.');
 if(!['127.0.0.1','localhost'].includes(req.nextUrl.hostname)||req.headers.get('origin')&&!sameFixtureOrigin(req.headers.get('origin')!,req.nextUrl.origin))return error(403,'Origem inválida.');
 const raw=await req.text();if(raw.length>8192)return error(413,'Dados demais.');const b=JSON.parse(raw);
 if(!b||b.role!=='gestor'||!['Centro','Jardins'].includes(b.unit)||!['preview','generate'].includes(b.action)||typeof b.attempt!=='string'||!/^[-a-f0-9]{36}$/i.test(b.attempt)||!b.payload||typeof b.payload!=='object'||Array.isArray(b.payload))return error(400,'Solicitação inválida.');
 const scope=await fetch(backend+'/dev/session',{headers:{'x-demo-session':session},cache:'no-store',signal:AbortSignal.timeout(8000)});if(!scope.ok)return error(503,'Agenda indisponível.');const s=await scope.json(),unit=s.unitIds[b.unit==='Jardins'?1:0];if(!unit)return error(403,'Unidade não concedida.');
 const r=await fetch(`${backend}/api/v1/tenants/${s.tenantId}/units/${unit}/agendarecurrence-${b.action}`,{method:'POST',headers:{'content-type':'application/json','x-demo-session':session,'idempotency-key':b.attempt},body:JSON.stringify(b.payload),cache:'no-store',signal:AbortSignal.timeout(10000)});const body=await r.json();return r.ok?NextResponse.json(body):error(r.status,r.status===409?'Conflito ou prévia desatualizada. Gere nova prévia.':'Solicitação não confirmada. Verifique datas e permissão.');
 }catch{return error(503,'Agenda local indisponível.');}}
