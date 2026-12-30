// Owner-facing fixture lifecycle. Effective authorization is a local policy
// calculation, not a physical access decision, credential or device command.
import type {Context,Tx,Row} from './domain.ts';
import {get} from './domain.ts';
import {policyOutput} from './plan-policy.ts';
import {fail,string} from './http.ts';

export const studentActions=new Set(['block','unblock','archive']);
export const enrollmentActions=new Set(['freeze','reactivate','cancel']);
export function matchVersion(value:unknown) {
  if(value===undefined) fail(428,'If-Match version required');
  if(typeof value!=='string'||!/^"[1-9][0-9]{0,9}"$/.test(value)) fail(400,'Invalid If-Match version');
  const version=Number((value as string).slice(1,-1));
  if(version>2147483647) fail(400,'Invalid If-Match version');
  return version;
}
function checkVersion(row:Row,version:number) {
  if(Number(row.version)!==version) fail(412,'Record changed; reload before retry');
}
export async function updateStudent(tx:Tx,c:Context,id:string,input:Record<string,unknown>,version:number) {
  const existing=await get(tx,c,'students',id);
  checkVersion(existing,version);
  if(existing.status==='inactive') fail(409,'Archived student cannot be edited in this fixture');
  if(Object.keys(input).length===0) fail(400,'Provide a name or memberRef');
  const name=input.name===undefined?existing.name:string(input.name,'name',200);
  const ref=input.memberRef===undefined?existing.memberRef:string(input.memberRef,'memberRef',200);
  const result=await tx.query('UPDATE student SET display_name=$4,member_ref=$5 WHERE tenant_id=$1 AND home_unit_id=$2 AND id=$3 AND version=$6 RETURNING id',
    [c.tenantId,c.unitId,id,name,ref,version]);
  if(!result.rows.length) fail(412,'Record changed; reload before retry');
  return get(tx,c,'students',id);
}
export async function manageStudent(tx:Tx,c:Context,id:string,action:string,input:Record<string,unknown>,version:number) {
  const old=await get(tx,c,'students',id);
  checkVersion(old,version);
  if(Object.keys(input).length!==0) fail(400,'Unexpected lifecycle fields');
  if(!studentActions.has(action)) fail(400,'Unknown student action');
  if(old.status==='inactive') fail(409,'Archived student cannot be changed');
    if(action==='block'&&old.accessBlocked||action==='unblock'&&!old.accessBlocked) fail(409,'Student is already in the requested state');
  const blocked=action!=='unblock';
  const status=action==='archive'?'inactive':old.status;
  const result=await tx.query('UPDATE student SET status=$4,access_blocked=$5 WHERE tenant_id=$1 AND home_unit_id=$2 AND id=$3 AND version=$6 RETURNING id',[c.tenantId,c.unitId,id,status,blocked,version]);
  if(!result.rows.length) fail(412,'Record changed; reload before retry');
  return get(tx,c,'students',id);
}
export async function manageEnrollment(tx:Tx,c:Context,id:string,action:string,input:Record<string,unknown>,version:number) {
  const old=await get(tx,c,'enrollments',id);
  checkVersion(old,version);
  if(Object.keys(input).length!==0) fail(400,'Unexpected lifecycle fields');
  if(!enrollmentActions.has(action)) fail(400,'Unknown enrollment action');
  if(old.status==='cancelled'||old.status==='expired'||action==='freeze'&&old.status!=='active'||action==='reactivate'&&old.status!=='frozen')
    fail(409,'Enrollment action not available in current state');
  if(action==='reactivate') {
    const eligible=(await tx.query("SELECT EXISTS(SELECT 1 FROM enrollment e JOIN student s ON (s.tenant_id,s.id)=(e.tenant_id,e.student_id) JOIN entitlement x ON (x.tenant_id,x.unit_id,x.enrollment_id)=(e.tenant_id,e.unit_id,e.id) JOIN invoice i ON (i.tenant_id,i.unit_id,i.id)=(x.tenant_id,x.unit_id,x.invoice_id) WHERE e.tenant_id=$1 AND e.unit_id=$2 AND e.id=$3 AND s.status='registered' AND NOT s.access_blocked AND i.status='paid' AND x.status='suspended' AND x.valid_from<=now() AND now()<x.valid_until AND EXISTS(SELECT 1 FROM contract c WHERE c.tenant_id=e.tenant_id AND c.unit_id=e.unit_id AND c.enrollment_id=e.id AND c.status='signed')) AS allowed",[c.tenantId,c.unitId,id])).rows[0]?.allowed;
    if(!eligible) fail(409,'Original paid coverage is not eligible for reactivation');
  }
  await tx.query('SELECT * FROM manage_enrollment($1,$2,$3,$4,$5)',[c.tenantId,c.unitId,id,version,action]);
  return get(tx,c,'enrollments',id);
}
const date=(v:unknown)=>v instanceof Date?v.toISOString():String(v);
export async function accessState(tx:Tx,c:Context,studentId:string) {
  const student=await get(tx,c,'students',studentId);
  const e=(await tx.query('SELECT enrollment.*,EXISTS(SELECT 1 FROM enrollment_contract_term ect WHERE (ect.tenant_id,ect.unit_id,ect.enrollment_id)=(enrollment.tenant_id,enrollment.unit_id,enrollment.id)) AS has_contract_terms,policy_schedule_allowed(tenant_id,unit_id,id,now()) AS schedule_allowed,synthetic_period_count(tenant_id,unit_id,id,now()) AS usage_count FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND student_id=$3 ORDER BY id',
    [c.tenantId,c.unitId,studentId])).rows;
  const rights=(await tx.query('SELECT r.id,r.status,r.enrollment_id,r.valid_from,r.valid_until,effective_access(r.tenant_id,r.unit_id,r.id) AS eligible FROM entitlement r JOIN enrollment e ON e.tenant_id=r.tenant_id AND e.unit_id=r.unit_id AND e.id=r.enrollment_id WHERE r.tenant_id=$1 AND r.unit_id=$2 AND e.student_id=$3 ORDER BY r.id',
    [c.tenantId,c.unitId,studentId])).rows;
  const enrollments=e.map(r=>({id:r.id,status:r.status,planId:r.plan_id,version:Number(r.version),policySnapshot:policyOutput(r,true),requiresLifecycleRequest:Boolean(r.has_contract_terms),scheduleAllowed:Boolean(r.schedule_allowed),usage:r.entry_limit_snapshot==null?null:{source:'synthetic_local',count:r.usage_count==null?null:Number(r.usage_count),limit:Number(r.entry_limit_snapshot),period:r.entry_period_snapshot,remaining:r.usage_count==null?null:Math.max(0,Number(r.entry_limit_snapshot)-Number(r.usage_count))},
    entitlements:rights.filter(q=>q.enrollment_id===r.id).map(q=>({id:q.id,status:q.status,validFrom:date(q.valid_from),validUntil:date(q.valid_until),eligible:Boolean(q.eligible)}))}));
  const allowed=rights.some(r=>Boolean(r.eligible));
  const activeCoverage=enrollments.filter(r=>r.status==='active'&&r.entitlements.some(x=>x.status==='active'&&Date.parse(x.validFrom)<=Date.now()&&Date.now()<Date.parse(x.validUntil)));
  const reason=student.status==='inactive'?'student_archived':student.accessBlocked?'student_blocked':allowed?'eligible_paid_coverage':
    activeCoverage.some(r=>r.usage&&r.usage.count===null)?'entry_counter_unavailable':
    activeCoverage.some(r=>r.usage&&r.usage.remaining===0)?'entry_limit_reached':
    activeCoverage.some(r=>!r.scheduleAllowed)?'outside_plan_schedule':'no_eligible_coverage';
  return {studentId,status:student.status,accessBlocked:student.accessBlocked,allowed,reason,synthetic:true,enrollments};
}
export function cardReadiness() {
  return {recurringCard:{status:'awaiting_official_provider',message:'Cadastro de cartão recorrente depende de provedor oficialmente homologado e tokenização hospedada; indisponível nesta demonstração.'}};
}
