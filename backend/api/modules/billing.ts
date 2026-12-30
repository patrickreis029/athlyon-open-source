// Explicit local recurring-billing planning for monthly student contracts.
// Synthetic attempt evidence never changes PSP balances, payment confirmation,
// student entitlement, or existing initial invoice. Not a callback endpoint.
import {randomUUID} from 'node:crypto';
import type {Context,Tx,Row} from '../domain.ts';
import {fail,string,uuid} from '../http.ts';
import type {FinanceRoute} from './finance.ts';

export const billingResources=new Set(['billing-schedules','billing-cycles','billing-readiness']);
const scope=(c:Context)=>[c.tenantId,c.unitId];
const day=(v:unknown)=>(v instanceof Date?v.toISOString():String(v)).slice(0,10);
const stamp=(v:unknown)=>v instanceof Date?v.toISOString():String(v);
const row=(r:Row[])=>r[0]??fail(404,'Billing record not found');
const fixtureRef=(v:unknown,label:string)=>{
  const x=string(v,label,85);
  if(!/^DEMO-[A-Z0-9_-]{1,80}$/.test(x)) fail(400,'Use a synthetic DEMO- reference');
  return x;
};
const scheduleDto=(r:Row)=>({id:r.id,enrollmentId:r.enrollment_id,initialInvoiceId:r.initial_invoice_id,contractId:r.contract_id,
  amountMinor:Number(r.amount_minor),anchorDay:r.anchor_day,firstMonth:day(r.first_month).slice(0,7),
  optInRef:r.opt_in_ref,status:r.status,createdAt:stamp(r.created_at),synthetic:true});
const cycleDto=(r:Row)=>{
  const settled=Number(r.settled??0);
  return {id:r.id,enrollmentId:r.enrollment_id,scheduleId:r.schedule_id,month:day(r.cycle_month).slice(0,7),dueOn:day(r.due_on),
    amountMinor:Number(r.amount_minor),obligationId:r.obligation_id,attemptState:r.attempt_state??'not_started',
    status:r.cancelled_at||r.obligation_cancelled?'cancelled':'generated',
    obligationStatus:r.obligation_cancelled?'cancelled':settled===Number(r.amount_minor)?'settled':settled>0?'partial':'open',
    settledMinor:settled,createdAt:stamp(r.created_at),synthetic:true};
};
const eventDto=(r:Row)=>({id:r.id,cycleId:r.cycle_id,eventRef:r.event_ref,kind:r.kind,recordedAt:stamp(r.recorded_at),synthetic:true});
const cycleSelect="SELECT c.*,o.cancelled_at AS obligation_cancelled,(SELECT coalesce(sum(CASE kind WHEN 'obligation_settlement' THEN amount_minor ELSE -amount_minor END),0) FROM finance_posting p WHERE p.tenant_id=c.tenant_id AND p.unit_id=c.unit_id AND p.obligation_id=c.obligation_id) AS settled,CASE WHEN EXISTS(SELECT 1 FROM billing_fixture_event f WHERE f.tenant_id=c.tenant_id AND f.unit_id=c.unit_id AND f.cycle_id=c.id AND f.kind='confirmed') THEN 'confirmed_fixture' WHEN EXISTS(SELECT 1 FROM billing_fixture_event f WHERE f.tenant_id=c.tenant_id AND f.unit_id=c.unit_id AND f.cycle_id=c.id AND f.kind='failed') THEN 'failed_fixture' WHEN EXISTS(SELECT 1 FROM billing_fixture_event f WHERE f.tenant_id=c.tenant_id AND f.unit_id=c.unit_id AND f.cycle_id=c.id AND f.kind='pending') THEN 'pending_fixture' ELSE 'not_started' END AS attempt_state FROM billing_cycle c JOIN finance_obligation o ON (o.tenant_id,o.unit_id,o.id)=(c.tenant_id,c.unit_id,c.obligation_id)";
async function schedules(tx:Tx,c:Context,id?:string) {
  if(id)return scheduleDto(row((await tx.query('SELECT * FROM billing_schedule WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),id])).rows));
  const rows=(await tx.query('SELECT * FROM billing_schedule WHERE tenant_id=$1 AND unit_id=$2 ORDER BY id LIMIT 101',scope(c))).rows;
  if(rows.length>100)fail(409,'Local billing list exceeds limit');
  return {items:rows.map(scheduleDto),page:{nextCursor:null}};
}
async function cycles(tx:Tx,c:Context,id?:string) {
  if(id)return cycleDto(row((await tx.query(cycleSelect+' WHERE c.tenant_id=$1 AND c.unit_id=$2 AND c.id=$3',[...scope(c),id])).rows));
  const rows=(await tx.query(cycleSelect+' WHERE c.tenant_id=$1 AND c.unit_id=$2 ORDER BY c.cycle_month,c.id LIMIT 101',scope(c))).rows;
  if(rows.length>100) fail(409,'Local billing list exceeds limit');
  return {items:rows.map(cycleDto),page:{nextCursor:null}};
}
async function createSchedule(tx:Tx,c:Context,x:Record<string,unknown>){
  const enrollmentId=uuid(x.enrollmentId,'enrollmentId'),ref=fixtureRef(x.optInRef,'optInRef');
  const e=row((await tx.query('SELECT status,contract_type_snapshot,period_snapshot,amount_minor_snapshot FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),enrollmentId])).rows);
  if(e.status!=='active'||e.contract_type_snapshot!=='recurring'||e.period_snapshot!=='monthly'||Number(e.amount_minor_snapshot)<=0) fail(409,'Paid active recurring monthly enrollment required');
  const id=randomUUID();
  // Database derives immutable contract, initial invoice, anchor and price.
  await tx.query('INSERT INTO billing_schedule(tenant_id,unit_id,id,enrollment_id,opt_in_ref) VALUES($1,$2,$3,$4,$5)',[...scope(c),id,enrollmentId,ref]);
  return schedules(tx,c,id);
}
async function transition(tx:Tx,c:Context,id:string,action:string){
  const old=await schedules(tx,c,id) as ReturnType<typeof scheduleDto>;
  const next=action==='pause'?'paused':action==='resume'?'active':'cancelled';
  if(old.status==='cancelled'||old.status===next)fail(409,'Billing schedule state conflict');
  await tx.query('UPDATE billing_schedule SET status=$4 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),id,next]);
  return schedules(tx,c,id);
}
async function generate(tx:Tx,c:Context,id:string,x:Record<string,unknown>){
  const month=string(x.month,'month',7);
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail(400,'Expected cycle month YYYY-MM');
  const s=await schedules(tx,c,id) as ReturnType<typeof scheduleDto>;
  const existing=(await tx.query('SELECT id FROM billing_cycle WHERE tenant_id=$1 AND unit_id=$2 AND schedule_id=$3 AND cycle_month=$4',[...scope(c),id,month+'-01'])).rows[0];
  if(existing)return cycles(tx,c,existing.id);
  if(s.status!=='active') fail(409,'Billing schedule not active');
  const last=(await tx.query("SELECT to_char(max(cycle_month)+interval '1 month','YYYY-MM') AS next FROM billing_cycle WHERE tenant_id=$1 AND unit_id=$2 AND schedule_id=$3",[...scope(c),id])).rows[0];
  if(month!==(last.next??s.firstMonth))fail(409,'Generate next contiguous billing month');
  const e=row((await tx.query('SELECT status FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),s.enrollmentId])).rows);
  if(e.status!=='active') fail(409,'Enrollment not active');
  const r=row((await tx.query('SELECT * FROM billing_generate_cycle($1,$2,$3,$4)',[...scope(c),id,month+'-01'])).rows);
  return cycles(tx,c,r.id);
}
async function cancelCycle(tx:Tx,c:Context,id:string){
  await cycles(tx,c,id);
  const result=row((await tx.query('SELECT * FROM billing_cancel_cycle($1,$2,$3)',[...scope(c),id])).rows);
  return cycles(tx,c,result.id);
}
async function events(tx:Tx,c:Context,id:string){
  await cycles(tx,c,id);
  const rows=(await tx.query('SELECT * FROM billing_fixture_event WHERE tenant_id=$1 AND unit_id=$2 AND cycle_id=$3 ORDER BY recorded_at,id LIMIT 101',[...scope(c),id])).rows;
  if(rows.length>100)fail(409,'Local event history exceeds limit');
  return {items:rows.map(eventDto),page:{nextCursor:null}};
}
async function recordEvent(tx:Tx,c:Context,id:string,x:Record<string,unknown>){
  await cycles(tx,c,id);
  const ref=fixtureRef(x.eventRef,'eventRef'),kind=string(x.kind,'kind');
  if(!['pending','failed','confirmed'].includes(kind))fail(400,'Invalid synthetic event kind');
  const prior=(await tx.query('SELECT * FROM billing_fixture_event WHERE tenant_id=$1 AND event_ref=$2',[c.tenantId,ref])).rows[0];
  if(prior){
    if(prior.cycle_id!==id||prior.kind!==kind)fail(409,'Synthetic event reference conflict');
    return {duplicate:true,event:eventDto(prior),cycle:await cycles(tx,c,id)};
  }
  const event=row((await tx.query('INSERT INTO billing_fixture_event(tenant_id,unit_id,cycle_id,event_ref,kind) VALUES($1,$2,$3,$4,$5) RETURNING *',[...scope(c),id,ref,kind])).rows);
  return {duplicate:false,event:eventDto(event),cycle:await cycles(tx,c,id)};
}
export function billingRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):FinanceRoute|null {
  if(!billingResources.has(resource))return null;
  if([...query.keys()].length)fail(400,'Unexpected billing query');
  if(id)uuid(id,'id');
  if(resource==='billing-readiness'&&method==='GET'&&!id&&!action) return {write:false,fields:[],status:200,run:async()=>({
    synthetic:true,status:'awaiting_official_provider',externalCallbackVerification:'not_implemented',cardTokenization:'not_implemented',
    requirements:['Provedor/contrato e sandbox oficial autorizados','Consentimento e mandato verificáveis','Autenticidade de callback conforme provedor e consulta de referência','Reconciliação de liquidação e estorno','Política de renovação e acesso aprovada'],
    message:'Somente agenda, obrigações e eventos locais. Nenhuma cobrança, webhook externo ou renovação de acesso.'})};
  if(resource==='billing-schedules'){
    if(method==='GET'&&!action)return {write:false,fields:[],status:200,run:(tx,c)=>schedules(tx,c,id)};
    if(method==='POST'&&!id&&!action)return {write:true,fields:['enrollmentId','optInRef'],status:201,run:createSchedule};
    if(method==='POST'&&id&&action&&['pause','resume','cancel'].includes(action))return {write:true,fields:[],status:200,run:(tx,c)=>transition(tx,c,id,action)};
    if(method==='POST'&&id&&action==='generate')return {write:true,fields:['month'],status:201,run:(tx,c,x)=>generate(tx,c,id,x)};
  }
  if(resource==='billing-cycles'){
    if(method==='GET'&&!action)return {write:false,fields:[],status:200,run:(tx,c)=>cycles(tx,c,id)};
    if(method==='POST'&&id&&action==='cancel')return {write:true,fields:[],status:200,run:(tx,c)=>cancelCycle(tx,c,id)};
    if(method==='GET'&&id&&action==='events')return {write:false,fields:[],status:200,run:(tx,c)=>events(tx,c,id)};
    if(method==='POST'&&id&&action==='events')return {write:true,fields:['eventRef','kind'],status:201,run:(tx,c,x)=>recordEvent(tx,c,id,x)};
  }
  return null;
}
