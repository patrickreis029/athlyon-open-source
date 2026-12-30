// Local governance fixture. No external transmission, notification service,
// personal data, attachments, secrets, legal determinations or compliance claim.
import {randomUUID} from 'node:crypto';
import type {Context,Tx,Row} from '../domain.ts';
import {fail,string,uuid} from '../http.ts';
import type {FinanceRoute} from './finance.ts';
export const incidentResources=new Set(['incidents-cases']);
const scope=(c:Context)=>[c.tenantId,c.unitId];
const one=(r:Row[])=>r[0]??fail(404,'Incident fixture not found');
const stamp=(v:unknown)=>v instanceof Date?v.toISOString():String(v);
const optStamp=(v:unknown)=>v==null?null:stamp(v);
const choose=(v:unknown,label:string,options:string[])=>{const x=string(v,label,50);if(!options.includes(x))fail(400,'Invalid '+label);return x;};
const demoRef=(v:unknown,label:string)=>{const x=string(v,label,85);if(!/^DEMO-[A-Z0-9_-]{1,80}$/.test(x))fail(400,'Use a synthetic DEMO- reference');return x;};
const instant=(v:unknown,label:string)=>{const x=string(v,label,24);if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)||!Number.isFinite(Date.parse(x))||new Date(x).toISOString()!==x)fail(400,'Expected UTC ISO timestamp');return x;};
const nullableInstant=(v:unknown,label:string)=>v===null?null:instant(v,label);
const catalog=['sensitive','children_adolescents_elderly','financial','authentication','legal_secrecy','large_scale','other'];
const awareness=['unknown','yes','no'];
const destinations=['anpd','subjects','controller','totalpass'];
const types=['risk',...destinations];
const reasons=['criteria_met','risk_not_relevant','no_personal_data','operator_role','controller_role','contract_applies','contract_not_applicable','human_review'];
const triageFields=['affectedData','severity','significantImpact','categories','affectedCount','controllerAwareAt','smallAgentStatus','totalpassStatus','totalpassAwareAt'];
const caseDto=(r:Row)=>({id:r.id,caseRef:r.case_ref,agentRole:r.agent_role,incidentKind:r.incident_kind,detectedAt:stamp(r.detected_at),
  controllerAwareAt:optStamp(r.controller_aware_at),affectedData:r.affected_data,severity:r.severity,significantImpact:r.significant_impact,
  categories:r.categories as string[],affectedCount:r.affected_count,smallAgentStatus:r.small_agent_status,totalpassStatus:r.totalpass_status,totalpassAwareAt:optStamp(r.totalpass_aware_at),
  state:r.state,triagedAt:optStamp(r.triaged_at),createdAt:stamp(r.created_at),synthetic:true});
const evidenceDto=(r:Row)=>({id:r.id,evidenceRef:r.evidence_ref,evidenceKind:r.evidence_kind,createdAt:stamp(r.created_at),synthetic:true});
const reviewDto=(r:Row)=>({id:r.id,evidenceId:r.evidence_id,reviewType:r.review_type,decision:r.decision,reasonCode:r.reason_code,createdAt:stamp(r.created_at),synthetic:true});
const noticeDto=(r:Row)=>({id:r.id,evidenceId:r.evidence_id,reviewId:r.review_id,destination:r.destination,simulatedAt:stamp(r.simulated_at),createdAt:stamp(r.created_at),synthetic:true});
type Incident=ReturnType<typeof caseDto>;
type Review=ReturnType<typeof reviewDto>;type Notice=ReturnType<typeof noticeDto>;
export function civilInZone(value:string,timezone:string) {
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value));
 const p=(name:string)=>parts.find(x=>x.type===name)?.value??'';
 return p('year')+'-'+p('month')+'-'+p('day');
}
/** Weekdays only, deliberately conservative earlier estimate without holidays.
 * Exclude triggering civil day. Does not establish a legal deadline. */
export function addWeekdays(startDate:string,days:number) {
 const d=new Date(startDate+'T00:00:00.000Z');
 if(!Number.isInteger(days)||days<0||days>366||!Number.isFinite(+d)||d.toISOString().slice(0,10)!==startDate)throw new RangeError('Invalid calendar input');
 let left=days;
 while(left>0){d.setUTCDate(d.getUTCDate()+1);if(d.getUTCDay()!==0&&d.getUTCDay()!==6)left--;}
 return d.toISOString().slice(0,10);
}
function addYears(date:string,years:number) {
 const d=new Date(date+'T00:00:00.000Z'),month=d.getUTCMonth(),day=d.getUTCDate();
 d.setUTCDate(1);d.setUTCFullYear(d.getUTCFullYear()+years);d.setUTCMonth(month+1,0);d.setUTCDate(Math.min(day,d.getUTCDate()));
 return d.toISOString().slice(0,10);
}
export function riskIndicator(c:Pick<Incident,'affectedData'|'significantImpact'|'categories'>) {
 if(c.affectedData==='no')return 'not_indicated';
 if(c.affectedData==='unknown'||c.significantImpact==='unknown')return 'unknown';
 return c.affectedData==='yes'&&c.significantImpact==='yes'&&c.categories.some(x=>x!=='other')?'potential_relevant':'not_indicated';
}
type Deadline={status:string;dueDate:string|null;dueAt:string|null;basis:string;lateEstimate:boolean|null};
const blank=(status:string,basis:string):Deadline=>({status,dueDate:null,dueAt:null,basis,lateEstimate:null});
export function calculateIncidentDeadlines(c:Incident,reviews:Review[],notices:Notice[],now:Date,timezone:string){
 const today=civilInZone(now.toISOString(),timezone);
 const latest=(dest:string)=>reviews.find(x=>x.reviewType===dest&&(!c.triagedAt||Date.parse(x.createdAt)>=Date.parse(c.triagedAt)));
 const recorded=(dest:string,reviewType=dest)=>notices.find(n=>n.destination===dest&&n.reviewId===latest(reviewType)?.id);
 const decision=(dest:string)=>latest(dest)?.decision;
 const risk=latest('risk')?.decision;
 const doubled=c.smallAgentStatus==='confirmed_fixture';
 const days=doubled?6:3,complementDays=doubled?40:20;
 const due=c.controllerAwareAt?addWeekdays(civilInZone(c.controllerAwareAt,timezone),days):null;
 const dateDeadline=(destination:string,dueDate:string|null,basis:string,reviewType=destination):Deadline=>{
  const n=recorded(destination,reviewType);
  const late=n&&dueDate?civilInZone(n.simulatedAt,timezone)>dueDate:null;
  if(n)return {status:'recorded_fixture',dueDate,dueAt:null,basis,lateEstimate:late};
  if(decision(reviewType)==='not_required')return {status:'inactive',dueDate,dueAt:null,basis,lateEstimate:null};
  if(!dueDate)return blank('pending_review',basis);
  return {status:today>dueDate?'past_estimate':decision(reviewType)==='required'||risk==='relevant'?'running':'pending_review',dueDate,dueAt:null,basis,lateEstimate:null};
 };
 const legalBasis='RCIS arts. 6 e 9: '+days+' dias úteis estimados (seg-sex, feriados não calculados; revisão humana).';
 const legal=(dest:string)=>{
  if(c.agentRole!=='controller')return blank('not_applicable','Operador informa controlador; decisão/obrigação legal do controlador.');
  if(c.affectedData==='no')return blank('inactive','Dados pessoais não afetados na classificação informada; decisão humana continua necessária.');
  return dateDeadline(dest,due,legalBasis);
 };
 const anpd=legal('anpd'),subjects=legal('subjects');
 const controller:Deadline=c.agentRole!=='operator'?blank('not_applicable','Caso classificado como controlador.'):
  recorded('controller')?blank('recorded_fixture','Registro fictício de comunicação ao controlador; não comprova envio.'):
  decision('controller')==='not_required'?blank('inactive','Decisão humana registrada; não representa parecer jurídico.'):
  blank('inform_immediately','Operador deve informar controlador sem demora injustificada; sem prazo numérico geral.');
 let totalpass:Deadline;
 if(c.totalpassStatus==='applicable_fixture'&&c.totalpassAwareAt){
  const dueAt=new Date(Date.parse(c.totalpassAwareAt)+48*60*60*1000).toISOString(),n=recorded('totalpass');
  totalpass={status:n?'recorded_fixture':decision('totalpass')==='not_required'?'inactive':+now>Date.parse(dueAt)?'past_estimate':'running',
   dueDate:null,dueAt,basis:'Cláusula contratual TotalPass 9.8: 48h corridas, ou prazo menor quando requerido; aplicabilidade fixture.',lateEstimate:n?Date.parse(n.simulatedAt)>Date.parse(dueAt):null};
 }else totalpass=blank(c.totalpassStatus==='not_applicable'?'not_applicable':'pending_review','Cláusula TotalPass depende do contrato e aplicabilidade registrados.');
 const anpdNotice=recorded('anpd');
 const complementDue=anpdNotice?addWeekdays(civilInZone(anpdNotice.simulatedAt,timezone),complementDays):null;
 const anpdComplement=c.agentRole==='controller'&&anpdNotice?dateDeadline('anpd_complement',complementDue,'Complementação informativa RCIS art. 6 §3; somente se cabível, '+complementDays+' dias úteis estimados.','anpd'):blank('inactive','Só após comunicação inicial fictícia e se complementação aplicável.');
 if(anpdComplement.status==='running')anpdComplement.status='pending_review';
 const subjectsDeclaration=c.agentRole==='controller'&&due&&decision('subjects')==='required'?dateDeadline('subjects_declaration',addWeekdays(due,3),'Declaração ao processo RCIS art. 9 §4: 3 dias úteis após prazo do caput; estimativa.','subjects'):blank('inactive','Depende de comunicação aos titulares e decisão do controlador.');
 return {anpd,subjects,controller,totalpass,anpdComplement,subjectsDeclaration,retentionUntil:addYears(civilInZone(c.createdAt,timezone),5),asOf:now.toISOString(),timezone,calendar:'weekdays_only_no_holidays'};
}
async function getCase(tx:Tx,c:Context,id:string){return caseDto(one((await tx.query('SELECT * FROM incident_case WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),id])).rows));}
async function detail(tx:Tx,c:Context,id:string){
 const incident=await getCase(tx,c,id);
 const args=[...scope(c),id];
 const evidence=(await tx.query('SELECT * FROM incident_evidence WHERE tenant_id=$1 AND unit_id=$2 AND case_id=$3 ORDER BY created_at DESC,id DESC LIMIT 501',args)).rows.map(evidenceDto);
 const reviews=(await tx.query('SELECT * FROM incident_review WHERE tenant_id=$1 AND unit_id=$2 AND case_id=$3 ORDER BY created_at DESC,id DESC LIMIT 501',args)).rows.map(reviewDto);
 const notices=(await tx.query('SELECT * FROM incident_notice_fixture WHERE tenant_id=$1 AND unit_id=$2 AND case_id=$3 ORDER BY created_at DESC,id DESC LIMIT 501',args)).rows.map(noticeDto);
 if([evidence,reviews,notices].some(a=>a.length>500))fail(409,'Local incident history limit reached');
 const timezone=one((await tx.query('SELECT timezone FROM unit WHERE tenant_id=$1 AND id=$2',scope(c))).rows).timezone;
 return {...incident,evidence,reviews,notices,riskIndicator:riskIndicator(incident),deadlines:calculateIncidentDeadlines(incident,reviews,notices,new Date(),timezone)};
}
async function list(tx:Tx,c:Context){
 const rows=(await tx.query('SELECT * FROM incident_case WHERE tenant_id=$1 AND unit_id=$2 ORDER BY created_at DESC,id DESC LIMIT 101',scope(c))).rows;
 if(rows.length>100)fail(409,'Local incident list exceeds limit');
 return {synthetic:true,items:rows.map(caseDto),page:{nextCursor:null}};
}
async function create(tx:Tx,c:Context,x:Record<string,unknown>){
 const id=randomUUID();
 await tx.query('INSERT INTO incident_case(tenant_id,unit_id,id,case_ref,agent_role,incident_kind,detected_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[...scope(c),id,demoRef(x.caseRef,'caseRef'),choose(x.agentRole,'agentRole',['controller','operator']),choose(x.incidentKind,'incidentKind',['confidentiality','integrity','availability','other']),instant(x.detectedAt,'detectedAt')]);
 return detail(tx,c,id);
}
async function command(tx:Tx,c:Context,id:string,a:string,x:Record<string,unknown>){
 const old=await getCase(tx,c,id);
 if(old.state==='closed')fail(409,'Incident fixture closed');
 if(a==='triage'){
  if(!['reported','triage','contained'].includes(old.state))fail(409,'Triage fields locked');
  const affected=choose(x.affectedData,'affectedData',awareness),severity=choose(x.severity,'severity',['low','medium','high','critical']),impact=choose(x.significantImpact,'significantImpact',awareness);
  if(!Array.isArray(x.categories)||x.categories.length>catalog.length||x.categories.some(k=>typeof k!=='string'||!catalog.includes(k))||new Set(x.categories).size!==x.categories.length)fail(400,'Invalid categories');
  if(x.affectedCount!==null&&(!Number.isSafeInteger(x.affectedCount)||Number(x.affectedCount)<0||Number(x.affectedCount)>100000000))fail(400,'Invalid affected count');
  const aware=nullableInstant(x.controllerAwareAt,'controllerAwareAt'),tpAware=nullableInstant(x.totalpassAwareAt,'totalpassAwareAt');
  const small=choose(x.smallAgentStatus,'smallAgentStatus',['unverified','confirmed_fixture','not_applicable']),tp=choose(x.totalpassStatus,'totalpassStatus',['unverified','applicable_fixture','not_applicable']);
  if((old.controllerAwareAt&&aware!==old.controllerAwareAt)||(old.totalpassAwareAt&&tpAware!==old.totalpassAwareAt))fail(409,'Awareness timestamps are immutable');
  if(affected==='yes'&&old.agentRole==='controller'&&!aware||tp==='applicable_fixture'&&!tpAware)fail(400,'Required awareness timestamp missing');
  if(affected==='no'&&((x.categories as string[]).length||x.affectedCount!==null&&x.affectedCount!==0||impact==='yes'))fail(400,'Inconsistent no-personal-data assessment');
  await tx.query("UPDATE incident_case SET affected_data=$4,severity=$5,significant_impact=$6,categories=$7::text[],affected_count=$8,controller_aware_at=$9,small_agent_status=$10,totalpass_status=$11,totalpass_aware_at=$12,state=CASE WHEN state='contained' THEN 'contained' ELSE 'triage' END WHERE tenant_id=$1 AND unit_id=$2 AND id=$3",
   [...scope(c),id,affected,severity,impact,x.categories,x.affectedCount,aware,small,tp,tpAware]);
  return detail(tx,c,id);
 }
 if(a==='contain'||a==='close'){
  if(a==='contain'&&old.state!=='triage'||a==='close'&&old.state!=='contained')fail(409,'Invalid incident transition');
  await tx.query('UPDATE incident_case SET state=$4 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),id,a==='contain'?'contained':'closed']);
  return detail(tx,c,id);
 }
 const itemId=randomUUID();
 if(a==='evidence'){
  const e=one((await tx.query('INSERT INTO incident_evidence(tenant_id,unit_id,id,case_id,evidence_ref,evidence_kind) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
   [...scope(c),itemId,id,demoRef(x.evidenceRef,'evidenceRef'),choose(x.evidenceKind,'evidenceKind',['assessment','mitigation','decision','notification_record','closure_review'])])).rows);
  return evidenceDto(e);
 }
 if(a==='review'){
  const type=choose(x.reviewType,'reviewType',types),decision=choose(x.decision,'decision',type==='risk'?['relevant','not_relevant']:['required','not_required']);
  const e=one((await tx.query('INSERT INTO incident_review(tenant_id,unit_id,id,case_id,evidence_id,review_type,decision,reason_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
   [...scope(c),itemId,id,uuid(x.evidenceId,'evidenceId'),type,decision,choose(x.reasonCode,'reasonCode',reasons)])).rows);
  return reviewDto(e);
 }
 if(a==='notice'){
  const destination=choose(x.destination,'destination',[...destinations,'anpd_complement','subjects_declaration']);
  const type=destination==='anpd_complement'?'anpd':destination==='subjects_declaration'?'subjects':destination;
  const review=(await tx.query('SELECT id,decision FROM incident_review WHERE tenant_id=$1 AND unit_id=$2 AND case_id=$3 AND review_type=$4 AND created_at >= (SELECT triaged_at FROM incident_case WHERE tenant_id=$1 AND unit_id=$2 AND id=$3) ORDER BY created_at DESC,id DESC LIMIT 1',[...scope(c),id,type])).rows[0];
  if(!review||review.decision!=='required')fail(409,'Current human notification decision required');
  const n=one((await tx.query('INSERT INTO incident_notice_fixture(tenant_id,unit_id,id,case_id,evidence_id,review_id,destination,simulated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
   [...scope(c),itemId,id,uuid(x.evidenceId,'evidenceId'),review.id,destination,instant(x.simulatedAt,'simulatedAt')])).rows);
  return noticeDto(n);
 }
 fail(404,'Incident command unavailable');
}
const fields:Record<string,string[]>={triage:triageFields,contain:[],close:[],evidence:['evidenceRef','evidenceKind'],review:['reviewType','decision','reasonCode','evidenceId'],notice:['destination','evidenceId','simulatedAt']};
export function incidentRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):FinanceRoute|null{
 if(!incidentResources.has(resource))return null;
 if([...query.keys()].length)fail(400,'Unexpected incident query');
 if(id)uuid(id,'id');
 if(method==='GET'&&!action)return {write:false,fields:[],status:200,run:(tx,c)=>id?detail(tx,c,id):list(tx,c)};
 if(method==='POST'&&!id&&!action)return {write:true,fields:['caseRef','agentRole','incidentKind','detectedAt'],status:201,run:create};
 if(method==='POST'&&id&&action&&Object.hasOwn(fields,action))return {write:true,fields:fields[action],status:['evidence','review','notice'].includes(action)?201:200,run:(tx,c,x)=>command(tx,c,id,action,x)};
 return null;
}
