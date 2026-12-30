// Local owner operational metrics, event outbox inspection and import staging.
// No network requests, callback URLs, secrets, third-party messages, or real PII.
import { randomUUID } from 'node:crypto';
import type { Tx, Context, Row } from '../domain.ts';
import { create } from '../domain.ts';
import type { ModuleCommand } from '../module-router.ts';
import { fail,string,uuid } from '../http.ts';

export const operationsResources = new Set(['operations-overview','operations-events','operations-subscriptions','operations-deliveries','operations-imports']);
const topics=new Set(['student.created','student.updated','enrollment.created','enrollment.updated','contract.signed','invoice.created','invoice.updated','payment.confirmed','payment.refunded','plan.created','plan.updated']);
const listResult=(items:Row[])=>({items,synthetic:true,page:{nextCursor:null}});
const params=(c:Context)=>[c.tenantId,c.unitId];
async function rows(tx:Tx,q:string,p:unknown[]){return (await tx.query(q,p)).rows}
function found(x:Row[]){if(x.length!==1)fail(404,'Registro local não encontrado');return x[0]}
function total(n:unknown){const x=Number(n??0); if(!Number.isSafeInteger(x))fail(409,'Total fora do intervalo seguro');return x}
async function overview(tx:Tx,c:Context){
 const r=found(await rows(tx,`SELECT
 (SELECT count(*) FROM student WHERE tenant_id=$1 AND home_unit_id=$2 AND status='registered') AS students_registered,
 (SELECT count(*) FROM student WHERE tenant_id=$1 AND home_unit_id=$2 AND status='registered' AND access_blocked) AS students_blocked,
 (SELECT count(*) FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND status='active') AS enrollments_active,
 (SELECT count(*) FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND status IN ('pending_contract','pending_payment')) AS enrollments_pending,
 (SELECT count(*) FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND status='frozen') AS enrollments_frozen,
 (SELECT COALESCE(sum(amount_minor),0) FROM invoice WHERE tenant_id=$1 AND unit_id=$2 AND status='paid') AS invoice_paid_minor,
 (SELECT COALESCE(sum(amount_minor),0) FROM invoice WHERE tenant_id=$1 AND unit_id=$2 AND status IN ('open','overdue')) AS invoice_open_minor,
 (SELECT count(*) FROM invoice WHERE tenant_id=$1 AND unit_id=$2 AND status IN ('open','overdue') AND due_on<current_date) AS past_due_invoice_count,
 (SELECT count(*) FROM plan WHERE tenant_id=$1 AND unit_id=$2 AND status='active') AS plans_active,
 (SELECT count(*) FROM operational_event WHERE tenant_id=$1 AND unit_id=$2) AS events,
 (SELECT count(*) FROM event_delivery_local WHERE tenant_id=$1 AND unit_id=$2) AS delivery_simulations,
 (SELECT count(*) FROM crm_lead WHERE tenant_id=$1 AND unit_id=$2) AS crm_leads,
 (SELECT count(*) FROM crm_opportunity WHERE tenant_id=$1 AND unit_id=$2 AND stage NOT IN ('won','lost')) AS crm_open,
 (SELECT count(*) FROM crm_opportunity WHERE tenant_id=$1 AND unit_id=$2 AND stage='won') AS crm_won,
 (SELECT count(*) FROM agenda_session WHERE tenant_id=$1 AND unit_id=$2 AND status='scheduled' AND starts_at>=now()) AS scheduled_sessions,
 (SELECT count(*) FROM agenda_reservation WHERE tenant_id=$1 AND unit_id=$2 AND state='booked') AS reservations_booked,
 (SELECT count(*) FROM agenda_reservation WHERE tenant_id=$1 AND unit_id=$2 AND state='waiting') AS reservations_waiting,
 (SELECT count(*) FROM inventory_product WHERE tenant_id=$1 AND unit_id=$2) AS inventory_products,
 (SELECT count(*) FROM training_workout WHERE tenant_id=$1 AND unit_id=$2) AS training_workouts,
 (SELECT count(*) FROM training_session WHERE tenant_id=$1 AND unit_id=$2 AND status='finished') AS training_sessions_finished`,params(c)))
 return {synthetic:true,scope:'unit',checkedAt:new Date().toISOString(),studentsRegistered:total(r.students_registered),studentsBlocked:total(r.students_blocked),enrollmentsActive:total(r.enrollments_active),enrollmentsPending:total(r.enrollments_pending),enrollmentsFrozen:total(r.enrollments_frozen),paidInvoiceMinor:total(r.invoice_paid_minor),openInvoiceMinor:total(r.invoice_open_minor),pastDueInvoiceCount:total(r.past_due_invoice_count),activePlans:total(r.plans_active),eventCount:total(r.events),deliverySimulationCount:total(r.delivery_simulations),crmLeads:total(r.crm_leads),crmOpen:total(r.crm_open),crmWon:total(r.crm_won),scheduledSessions:total(r.scheduled_sessions),reservationsBooked:total(r.reservations_booked),reservationsWaiting:total(r.reservations_waiting),inventoryProducts:total(r.inventory_products),trainingWorkouts:total(r.training_workouts),trainingSessionsFinished:total(r.training_sessions_finished),definitions:{studentsRegistered:'cadastros registrados da unidade, não total de alunos pagantes',enrollmentsActive:'matrículas com estado active, não autorizações de acesso',paidInvoiceMinor:'soma de faturas marcadas paid na base sintética, não dinheiro liquidado, receita ou DRE',openInvoiceMinor:'soma de faturas open/overdue, não saldo bancário',pastDueInvoiceCount:'faturas open/overdue com vencimento antes da data civil do banco local'}}
}
function importRow(value:unknown):{name:string;memberRef:string}{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['name','memberRef'].includes(k)))fail(400,'Linha inválida');
 const row=value as Input;
 const name=string(row.name,'Nome fictício',100);const memberRef=string(row.memberRef,'Referência fictícia',100);
 if(!/^Aluno (?:Exemplo|Demonstração|Demo)\b/i.test(name)||!/^DEMO-[A-Z0-9_-]{1,90}$/i.test(memberRef))fail(400,'Use exclusivamente registro fictício: Aluno Exemplo e referência DEMO-');
 return {name,memberRef};
}
type Input=Record<string,unknown>;
async function preview(tx:Tx,c:Context,input:Input){
 const raw=input.rows;
 if(!Array.isArray(raw)||raw.length<1||raw.length>30)return fail(400,'Entre uma e 30 linhas fictícias');
 const records=raw.map(importRow);
 const id=randomUUID();await tx.query("INSERT INTO import_batch_local(tenant_id,unit_id,id,rows_data) VALUES($1,$2,$3,$4::jsonb)",[...params(c),id,JSON.stringify(records)]);
 return importDetail(tx,c,id);
}
async function importDetail(tx:Tx,c:Context,id:string){
 const batch=found(await rows(tx,'SELECT id,status,created_at,committed_at,rows_data FROM import_batch_local WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...params(c),id]));
 const data=typeof batch.rows_data==='string'?JSON.parse(batch.rows_data):batch.rows_data;
 const seen=new Set<string>();const checks:Row[]=[];
 for(const [index,raw] of data.entries()){
   const r=importRow(raw);const duplicate=seen.has(r.memberRef);seen.add(r.memberRef);
   const exists=(await rows(tx,'SELECT 1 FROM student WHERE tenant_id=$1 AND member_ref=$2 LIMIT 1',[c.tenantId,r.memberRef])).length>0;
   checks.push({line:index+1,name:r.name,memberRef:r.memberRef,valid:!duplicate&&!exists,reason:duplicate?'duplicado no arquivo':exists?'referência já cadastrada':'válido no escopo consultado'});
 }
 const committedItems=await rows(tx,'SELECT line_index,student_id FROM import_item_local WHERE tenant_id=$1 AND unit_id=$2 AND batch_id=$3 ORDER BY line_index',[...params(c),id]);
 return {id:batch.id,status:batch.status,createdAt:batch.created_at,committedAt:batch.committed_at,rows:checks,committedItems,synthetic:true};
}
async function importCommit(tx:Tx,c:Context,id:string){
 const batch=found(await rows(tx,'SELECT id,status,rows_data FROM import_batch_local WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 FOR UPDATE',[...params(c),id]));
 if(batch.status!=='previewed')fail(409,'Importação não está em revisão');
 const detail=await importDetail(tx,c,id);if(detail.rows.some((r:Row)=>!r.valid))fail(409,'Prévia tem inconsistências; não importado');
 const data=typeof batch.rows_data==='string'?JSON.parse(batch.rows_data):batch.rows_data;
 const imported=[];
 for(const [i,raw] of data.entries()){
   const r=importRow(raw);const created=await create(tx,c,'students',r);
   await tx.query('INSERT INTO import_item_local(tenant_id,unit_id,batch_id,student_id,line_index) VALUES($1,$2,$3,$4,$5)',[...params(c),id,created.id,i+1]);imported.push(created.id);
 }
 await tx.query("UPDATE import_batch_local SET status='committed',committed_at=now() WHERE tenant_id=$1 AND unit_id=$2 AND id=$3",[...params(c),id]);
 return {id,status:'committed',imported,synthetic:true};
}
const options=(topicsInput:unknown)=>{
 if(!Array.isArray(topicsInput)||topicsInput.length<1||topicsInput.length>topics.size||topicsInput.some(x=>typeof x!=='string'||!topics.has(x)))fail(400,'Evento não disponível');
 return [...new Set(topicsInput as string[])];
};
export function operationsRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):ModuleCommand|null{
 if(query.size)fail(400,'Unexpected query');if(!operationsResources.has(resource))return null;
 if(method==='GET'&&!action){
  if(resource==='operations-overview'&&!id)return{write:false,fields:[],status:200,run:overview}
  if(resource==='operations-imports'&&id)return{write:false,fields:[],status:200,run:(tx,c)=>importDetail(tx,c,id)}
  if(id)return null;
  const sql:Record<string,string>={
   'operations-events':'SELECT id,event_type,entity_id,entity_state,occurred_at,schema_version FROM operational_event',
   'operations-subscriptions':'SELECT id,name,event_types,enabled,created_at FROM event_subscription_local',
   'operations-deliveries':'SELECT id,subscription_id,event_id,status,created_at FROM event_delivery_local',
   'operations-imports':'SELECT id,status,created_at,committed_at,jsonb_array_length(rows_data) AS row_count FROM import_batch_local'
  };
  const q=sql[resource];if(!q)return null;
  return{write:false,fields:[],status:200,run:async(tx,c)=>listResult(await rows(tx,q+' WHERE tenant_id=$1 AND unit_id=$2 ORDER BY '+(resource==='operations-events'?'occurred_at':'created_at')+' DESC,id LIMIT 100',params(c)))}
 }
 if(method==='POST'&&resource==='operations-subscriptions'&&!id&&!action)return{write:true,fields:['name','eventTypes'],status:201,run:async(tx,c,input)=>{
  const name=string(input.name,'Nome local',100);return found(await rows(tx,'INSERT INTO event_subscription_local(tenant_id,unit_id,name,event_types) VALUES($1,$2,$3,$4::text[]) RETURNING id,name,event_types,enabled,created_at',[...params(c),name,options(input.eventTypes)]))
 }};
 if(method==='POST'&&resource==='operations-subscriptions'&&id&&action==='disable')return{write:true,fields:[],status:200,run:async(tx,c)=>found(await rows(tx,'UPDATE event_subscription_local SET enabled=false WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 RETURNING id,name,event_types,enabled',[...params(c),id]))};
 if(method==='POST'&&resource==='operations-deliveries'&&!id&&!action)return{write:true,fields:['subscriptionId','eventId'],status:201,run:async(tx,c,input)=>{
  const subscription=uuid(input.subscriptionId,'Assinatura');const event=uuid(input.eventId,'Evento');
  // Only a local diagnostic receipt. Never send a callback or contact any endpoint.
  const match=await rows(tx,`SELECT s.id FROM event_subscription_local s JOIN operational_event e ON e.tenant_id=s.tenant_id AND e.unit_id=s.unit_id
 WHERE s.tenant_id=$1 AND s.unit_id=$2 AND s.id=$3 AND e.id=$4 AND s.enabled AND e.event_type=ANY(s.event_types)`,[...params(c),subscription,event]);
  if(match.length!==1)fail(409,'Assinatura local não corresponde ao evento');
  const previous=await rows(tx,'SELECT id,subscription_id,event_id,status,created_at FROM event_delivery_local WHERE tenant_id=$1 AND unit_id=$2 AND subscription_id=$3 AND event_id=$4',[...params(c),subscription,event]);
  if(previous.length)return {...previous[0],synthetic:true};
  return {...found(await rows(tx,'INSERT INTO event_delivery_local(tenant_id,unit_id,subscription_id,event_id) VALUES($1,$2,$3,$4) RETURNING id,subscription_id,event_id,status,created_at',[...params(c),subscription,event])),synthetic:true}
 }};
 if(method==='POST'&&resource==='operations-imports'&&!id&&!action)return{write:true,fields:['rows'],status:201,run:preview};
 if(method==='POST'&&resource==='operations-imports'&&id&&action==='commit')return{write:true,fields:[],status:200,run:(tx,c)=>importCommit(tx,c,id)};
 if(method==='POST'&&resource==='operations-imports'&&id&&action==='abort')return{write:true,fields:[],status:200,run:async(tx,c)=>{
  const r=await rows(tx,"UPDATE import_batch_local SET status='aborted' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND status='previewed' RETURNING id,status",[...params(c),id]);if(!r.length)fail(409,'Importação não pode ser abortada');return r[0]
 }};
 return null;
}
