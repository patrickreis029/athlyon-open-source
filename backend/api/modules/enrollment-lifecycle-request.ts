import type {Tx,Context,Row} from '../domain.ts';
import type {ModuleCommand} from '../module-router.ts';
import {fail,uuid} from '../http.ts';
import {manageEnrollment} from '../lifecycle.ts';
import {enrollmentContractTerms,previewContractCancellation} from './contract-terms.ts';
export const enrollmentLifecycleResources=new Set(['enrollmentlifecycle-requests','enrollmentlifecycle-enrollments']);
const reasons=['personal','health','relocation','financial','service','other'];
const decisionReasons=['policy_confirmed','manual_review','request_withdrawn','other'];
const scope=(c:Context)=>[c.tenantId,c.unitId];
const first=(x:Row[])=>x[0]??fail(404,'Lifecycle request not found');
const parse=(x:unknown)=>typeof x==='string'?JSON.parse(x):x;
const pick=(v:unknown,a:string[],label:string)=>typeof v==='string'&&a.includes(v)?v:fail(400,'Invalid '+label);
const iso=(x:unknown,label:string)=>{if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x)||!Number.isFinite(Date.parse(x))||new Date(x).toISOString().slice(0,10)!==x)fail(400,'Invalid '+label);return x as string;};
const days=(from:string,to:string)=>Math.round((Date.parse(to)-Date.parse(from))/86400000);
async function auth(tx:Tx,c:Context){if(process.env.NODE_ENV==='production'||!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",scope(c))).rows[0]?.allowed)fail(403,'Owner fixture only');}
async function info(tx:Tx,c:Context,enrollmentId:string){
 return first((await tx.query(`SELECT e.id,e.version,e.status,e.starts_on::text,e.ends_on::text,s.display_name,p.name AS plan_name,
 (now() AT TIME ZONE u.timezone)::date::text AS today,
 (SELECT count(*) FROM invoice i WHERE (i.tenant_id,i.unit_id,i.enrollment_id)=(e.tenant_id,e.unit_id,e.id) AND i.status='paid') AS paid_invoices,
 (SELECT count(*) FROM invoice i WHERE (i.tenant_id,i.unit_id,i.enrollment_id)=(e.tenant_id,e.unit_id,e.id) AND i.status IN('open','overdue','partial')) AS open_invoices,
 (SELECT count(*) FROM billing_schedule b WHERE (b.tenant_id,b.unit_id,b.enrollment_id)=(e.tenant_id,e.unit_id,e.id) AND b.status<>'cancelled') AS open_schedules,
 (SELECT count(*) FROM billing_cycle b JOIN finance_obligation o ON (o.tenant_id,o.unit_id,o.id)=(b.tenant_id,b.unit_id,b.obligation_id) WHERE (b.tenant_id,b.unit_id,b.enrollment_id)=(e.tenant_id,e.unit_id,e.id) AND b.cancelled_at IS NULL AND o.cancelled_at IS NULL
 AND o.amount_minor>(SELECT coalesce(sum(CASE f.kind WHEN 'obligation_settlement' THEN f.amount_minor ELSE -f.amount_minor END),0) FROM finance_posting f WHERE (f.tenant_id,f.unit_id,f.obligation_id)=(o.tenant_id,o.unit_id,o.id))) AS open_cycles,
 (SELECT min(valid_from) FROM entitlement r WHERE (r.tenant_id,r.unit_id,r.enrollment_id)=(e.tenant_id,e.unit_id,e.id)) AS valid_from,
 (SELECT max(valid_until) FROM entitlement r WHERE (r.tenant_id,r.unit_id,r.enrollment_id)=(e.tenant_id,e.unit_id,e.id)) AS valid_until,
 (SELECT count(*) FROM entitlement r WHERE (r.tenant_id,r.unit_id,r.enrollment_id)=(e.tenant_id,e.unit_id,e.id) AND r.status='active') AS active_rights
 FROM enrollment e JOIN unit u ON (e.tenant_id,e.unit_id)=(u.tenant_id,u.id) JOIN student s ON (e.tenant_id,e.student_id)=(s.tenant_id,s.id) JOIN plan p ON (e.tenant_id,e.unit_id,e.plan_id)=(p.tenant_id,p.unit_id,p.id)
 WHERE e.tenant_id=$1 AND e.unit_id=$2 AND e.id=$3`,[...scope(c),uuid(enrollmentId,'enrollmentId')])).rows);
}
export async function previewEnrollmentLifecycle(tx:Tx,c:Context,enrollmentId:string,x:Record<string,unknown>,referenceDate?:string){
 await auth(tx,c);const e=await info(tx,c,enrollmentId);
 const kind=pick(x.kind,['freeze','cancel'],'kind'),effectiveDate=iso(x.effectiveDate,'effectiveDate'),endsOn=x.endsOn===null?null:iso(x.endsOn,'endsOn');
 const reasonCode=pick(x.reasonCode,reasons,'reasonCode');
 const durationDays=endsOn?days(effectiveDate,endsOn):null;
 if(kind==='freeze'&&(durationDays===null||durationDays<1||durationDays>365)||kind==='cancel'&&endsOn!==null)fail(400,'Invalid planned review date');
 const requestDate=referenceDate??e.today;
 if(days(requestDate,effectiveDate)<0||days(requestDate,effectiveDate)>3660)fail(400,'Effective date must not precede request date');
 const contract=await enrollmentContractTerms(tx,c,enrollmentId),t=contract.term;
 const elapsedDays=Math.max(0,Math.min(3660,days(e.starts_on,effectiveDate)));
 const fee=t&&kind==='cancel'?await previewContractCancellation(tx,c,enrollmentId,{elapsedDays}):null;
 const blockers:string[]=[];
 if(!t||!contract.documentHash)blockers.push('no_snapshot_policy');
 if(kind==='freeze'&&e.status!=='active'||kind==='cancel'&&e.status!=='active'&&e.status!=='frozen')blockers.push('ineligible_enrollment_state');
 if(e.today!==effectiveDate)blockers.push('not_effective_today');
 if(kind==='freeze'&&t&&(!t.freezeAllowed||t.freezeMaxDays===null||durationDays!>t.freezeMaxDays))blockers.push('freeze_policy_not_met');
 if(kind==='cancel'&&t&&days(requestDate,effectiveDate)<t.noticeDays)blockers.push('hypothetical_notice_review');
 if(fee&&fee.hypotheticalFeeMinor>0)blockers.push('hypothetical_fee_review');
 if(Number(e.open_invoices)>0||Number(e.open_cycles)>0)blockers.push('financial_obligations_review');
 if(Number(e.open_schedules)>0)blockers.push('recurrence_review');
 return {synthetic:true,enrollmentId,studentName:e.display_name,planName:e.plan_name,kind,effectiveDate,endsOn,reasonCode,requestDate,today:e.today,enrollmentVersion:Number(e.version),currentStatus:e.status,
  policy:t?{version:t.version,documentHash:contract.documentHash,freezeAllowed:t.freezeAllowed,freezeMaxDays:t.freezeMaxDays,noticeDays:t.noticeDays,loyaltyDays:t.loyaltyDays,cancellationRule:t.cancellationRule}:null,
  access:{activeRights:Number(e.active_rights),ifExecuted:kind==='freeze'?'suspended_for_enrollment':'revoked_for_enrollment',physicalAccessChanged:false},
  validity:{startsOn:e.starts_on,endsOn:e.ends_on,coverageFrom:e.valid_from,coverageUntil:e.valid_until,extendsCoverage:false,plannedReviewDate:endsOn,automaticReactivation:false},
  finance:{paidInvoices:Number(e.paid_invoices),openInvoices:Number(e.open_invoices),openBillingCycles:Number(e.open_cycles),openBillingSchedules:Number(e.open_schedules),createsCharge:false,refunds:false,changesBilling:false,automaticRenewal:false},
  hypotheticalCancellation:fee,blockers,safeToExecute:blockers.length===0,legalReviewPending:true};
}
const dto=(r:Row)=>({synthetic:true,id:r.id,enrollmentId:r.enrollment_id,kind:r.kind,effectiveDate:r.effective_date,endsOn:r.ends_on,reasonCode:r.reason_code,enrollmentVersion:Number(r.enrollment_version),preview:parse(r.preview),status:r.status,decisionReason:r.decision_reason,decidedBy:r.decided_by,decidedAt:r.decided_at,executedBy:r.executed_by,executedAt:r.executed_at,executionPreview:r.execution_preview?parse(r.execution_preview):null,actorId:r.actor_id,createdAt:r.created_at,updatedAt:r.updated_at});
const requestSql='SELECT r.*,r.effective_date::text AS effective_date,r.ends_on::text AS ends_on FROM enrollment_lifecycle_request r WHERE tenant_id=$1 AND unit_id=$2';
async function requestDetail(tx:Tx,c:Context,id:string){const r=first((await tx.query(requestSql+' AND id=$3',[...scope(c),uuid(id,'requestId')])).rows);const history=(await tx.query('SELECT id,from_status,to_status,actor_id,reason_code,occurred_at FROM enrollment_lifecycle_history WHERE tenant_id=$1 AND unit_id=$2 AND request_id=$3 ORDER BY occurred_at,id',[...scope(c),id])).rows;return {...dto(r),history};}
export async function requestEnrollmentLifecycle(tx:Tx,c:Context,input:Record<string,unknown>){
 const enrollmentId=uuid(input.enrollmentId,'enrollmentId');const p=await previewEnrollmentLifecycle(tx,c,enrollmentId,input);
 const r=first((await tx.query('INSERT INTO enrollment_lifecycle_request(tenant_id,unit_id,enrollment_id,kind,effective_date,ends_on,reason_code,enrollment_version,preview) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) RETURNING id',[...scope(c),enrollmentId,p.kind,p.effectiveDate,p.endsOn,p.reasonCode,p.enrollmentVersion,JSON.stringify(p)])).rows);return requestDetail(tx,c,r.id);
}
export async function decideEnrollmentLifecycle(tx:Tx,c:Context,id:string,input:Record<string,unknown>){
 await auth(tx,c);const decision=pick(input.decision,['approved','declined'],'decision'),reason=pick(input.reasonCode,decisionReasons,'reasonCode');
 const old=first((await tx.query(requestSql+' AND id=$3 FOR UPDATE',[...scope(c),uuid(id,'requestId')])).rows);
 if(old.status!=='pending_review'&&!(old.status==='approved'&&decision==='declined'&&reason==='request_withdrawn'))fail(409,'Decision unavailable');
 if(decision==='approved'&&reason==='request_withdrawn')fail(400,'Invalid decision reason');
 await tx.query('UPDATE enrollment_lifecycle_request SET status=$4,decision_reason=$5 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),id,decision,reason]);return requestDetail(tx,c,id);
}
export async function executeEnrollmentLifecycle(tx:Tx,c:Context,id:string,input:Record<string,unknown>){
 await auth(tx,c);if(input.acknowledgeNoFinancialChanges!==true)fail(400,'Explicit local execution acknowledgment required');
 const r=first((await tx.query(requestSql+' AND id=$3 FOR UPDATE',[...scope(c),uuid(id,'requestId')])).rows);
 if(r.status==='executed')return requestDetail(tx,c,id);
 if(r.status!=='approved')fail(409,'Approved request required');
 const old=parse(r.preview);
 const p=await previewEnrollmentLifecycle(tx,c,r.enrollment_id,{kind:r.kind,effectiveDate:r.effective_date,endsOn:r.ends_on,reasonCode:r.reason_code},old.requestDate);
 if(p.enrollmentVersion!==Number(r.enrollment_version)||!p.safeToExecute)fail(409,'Request requires manual review: current policy, date, state or financial effects prevent safe local execution');
 await manageEnrollment(tx,c,r.enrollment_id,r.kind,{},p.enrollmentVersion);
 await tx.query("UPDATE enrollment_lifecycle_request SET status='executed',execution_preview=$4::jsonb WHERE tenant_id=$1 AND unit_id=$2 AND id=$3",[...scope(c),id,JSON.stringify(p)]);
 return requestDetail(tx,c,id);
}
async function listRequests(tx:Tx,c:Context){await auth(tx,c);const rows=(await tx.query(requestSql+' ORDER BY created_at DESC,id LIMIT 101',scope(c))).rows;if(rows.length>100)fail(409,'Local request limit exceeded');return {synthetic:true,items:rows.map(dto)}}
async function listEnrollments(tx:Tx,c:Context){await auth(tx,c);const rows=(await tx.query("SELECT e.id,e.status,e.version,s.display_name,p.name AS plan_name FROM enrollment e JOIN student s ON (e.tenant_id,e.student_id)=(s.tenant_id,s.id) JOIN plan p ON (e.tenant_id,e.unit_id,e.plan_id)=(p.tenant_id,p.unit_id,p.id) WHERE e.tenant_id=$1 AND e.unit_id=$2 AND e.status NOT IN('cancelled','expired') ORDER BY e.created_at DESC,e.id LIMIT 101",scope(c))).rows;if(rows.length>100)fail(409,'Local enrollment list limit exceeded');return {synthetic:true,items:rows.map(r=>({id:r.id,status:r.status,version:r.version,studentName:r.display_name,planName:r.plan_name}))};}
const previewFields=['kind','effectiveDate','endsOn','reasonCode'];
export function enrollmentLifecycleRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):ModuleCommand|null{
 if(query.size)fail(400,'Unexpected query');if(!enrollmentLifecycleResources.has(resource))return null;
 if(resource==='enrollmentlifecycle-enrollments'){
  if(method==='GET'&&!id&&!action)return{write:false,fields:[],status:200,run:listEnrollments};
  if(method==='POST'&&id&&action==='preview')return{write:true,fields:previewFields,status:200,run:(tx,c,x)=>previewEnrollmentLifecycle(tx,c,id,x)};
  return null;
 }
 if(method==='GET'&&!action)return{write:false,fields:[],status:200,run:async(tx,c)=>{await auth(tx,c);return id?requestDetail(tx,c,id):listRequests(tx,c)}};
 if(method==='POST'&&!id&&!action)return{write:true,fields:['enrollmentId',...previewFields],status:201,run:requestEnrollmentLifecycle};
 if(method==='POST'&&id&&action==='decide')return{write:true,fields:['decision','reasonCode'],status:200,run:(tx,c,x)=>decideEnrollmentLifecycle(tx,c,id,x)};
 if(method==='POST'&&id&&action==='execute')return{write:true,fields:['acknowledgeNoFinancialChanges'],status:200,run:(tx,c,x)=>executeEnrollmentLifecycle(tx,c,id,x)};
 return null;
}
