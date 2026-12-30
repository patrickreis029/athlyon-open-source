import {randomUUID,createHash} from 'node:crypto';
import {fail,string,uuid,money} from './http.ts';
import {planFields,policyInput,policyOutput} from './plan-policy.ts';

export type Row = Record<string,any>;
export type Tx={query:(sql:string,params?:unknown[])=>Promise<{rows:Row[];affectedRows?:number}>};
export type Context={tenantId:string;actorId:string;unitId:string};
const period=new Set(['monthly','quarterly','semiannual','annual','daily','pack','custom']);
const asDate=(value: unknown)=>value instanceof Date?value.toISOString():String(value);
const asDay=(value:unknown)=>asDate(value).slice(0,10);
const base=(r:Row)=>({id:r.id,tenantId:r.tenant_id,unitId:r.unit_id??r.home_unit_id,version:Number(r.version),createdAt:asDate(r.created_at)});
const serializers:Record<string,(r:Row)=>Row>={
  students:r=>({...base(r),name:r.display_name,status:r.status,memberRef:r.member_ref,accessBlocked:Boolean(r.access_blocked)}),
  plans:r=>({...base(r),name:r.name,status:r.status,priceMinor:Number(r.amount_minor),currency:r.currency,period:r.period,...policyOutput(r),seatsOccupied:Number(r.occupied??0),seatsAvailable:r.max_enrollments==null?null:Math.max(0,Number(r.max_enrollments)-Number(r.occupied??0))}),
  enrollments:r=>({...base(r),studentId:r.student_id,planId:r.plan_id,planVersion:Number(r.plan_version),status:r.status,policySnapshot:{...policyOutput(r,true),priceMinor:Number(r.amount_minor_snapshot),period:r.period_snapshot}}),
  contracts:r=>({...base(r),enrollmentId:r.enrollment_id,templateVersion:Number(r.template_version),status:r.status}),
  invoices:r=>({...base(r),enrollmentId:r.enrollment_id,amountMinor:Number(r.amount_minor),currency:r.currency,dueDate:asDay(r.due_on),status:r.status}),
  entitlements:r=>({...base(r),enrollmentId:r.enrollment_id,invoiceId:r.invoice_id,status:r.status,validFrom:asDate(r.valid_from),validUntil:asDate(r.valid_until)}),
};
const tables:Record<string,string>={students:'student',plans:'plan',enrollments:'enrollment',contracts:'contract',invoices:'invoice',entitlements:'entitlement'};
const scopeColumn=(resource:string)=>resource==='students'?'home_unit_id':'unit_id';
const selection=(resource:string,table:string)=>resource==='plans'?"p.*, (SELECT count(*) FROM enrollment e WHERE e.tenant_id=p.tenant_id AND e.unit_id=p.unit_id AND e.plan_id=p.id AND e.status NOT IN ('cancelled','expired')) AS occupied FROM plan p":"* FROM "+table;
const required=(rows:Row[])=>rows[0]??fail(404,'Record not found');
export const fields:Record<string,string[]>={
  students:['name','memberRef'],plans:planFields,
  enrollments:['studentId','planId','planVersion'],contracts:['acceptanceRef'],
  invoices:['enrollmentId','dueDate'],payment:['invoiceId','eventId','type']
};
export const hasResource=(resource:string)=>Object.hasOwn(tables,resource);
export async function list(tx:Tx,context:Context,resource:string,cursor:string|null,limit:number) {
  const table=tables[resource];
  if(!table) fail(404,'Unknown resource');
  const result = await tx.query(`SELECT ${selection(resource,table)} WHERE tenant_id=$1 AND ${scopeColumn(resource)}=$2 AND ($3::uuid IS NULL OR id>$3) ORDER BY id LIMIT $4`,[context.tenantId,context.unitId,cursor,limit+1]);
  const more=result.rows.length>limit;
  const rows=result.rows.slice(0,limit);
  return {items:rows.map(serializers[resource]),page:{nextCursor:more?rows.at(-1)?.id:null}};
}
export async function get(tx:Tx,context:Context,resource:string,id:string) {
  const table=tables[resource];
  if(!table) fail(404,'Unknown resource');
  const row=required((await tx.query(`SELECT ${selection(resource,table)} WHERE tenant_id=$1 AND ${scopeColumn(resource)}=$2 AND id=$3`,[context.tenantId,context.unitId,id])).rows);
  return serializers[resource](row);
}
export async function create(tx:Tx,c:Context,resource:string,input:Record<string,unknown>) {
  const id=randomUUID();
  if(resource==='students') {
    const name=string(input.name,'name',200);
    const memberRef=input.memberRef===undefined?'SYNTH-'+id:string(input.memberRef,'memberRef',200);
    const r=await tx.query('INSERT INTO student (id,tenant_id,home_unit_id,display_name,member_ref) VALUES ($1,$2,$3,$4,$5) RETURNING *',[id,c.tenantId,c.unitId,name,memberRef]);
    return serializers.students(required(r.rows));
  }
  if(resource==='plans') {
    const name=string(input.name,'name',200);
    const price=money(input.priceMinor), p=string(input.period,'period');
    if(input.currency!=='BRL'||!period.has(p)) fail(400,'Invalid currency or period');
    const policy=policyInput(input);
    const r=await tx.query('INSERT INTO plan (id,tenant_id,unit_id,name,amount_minor,currency,period,contract_type,max_enrollments,entry_limit,entry_period,schedule_days,schedule_start,schedule_end) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::smallint[],$13::time,$14::time) RETURNING *',[id,c.tenantId,c.unitId,name,price,'BRL',p,...Object.values(policy)]);
    required(r.rows);
    return get(tx,c,'plans',id);
  }
  if(resource==='enrollments') {
    const studentId=uuid(input.studentId,'studentId'), planId=uuid(input.planId,'planId');
    const version=Number(input.planVersion);
    if(!Number.isSafeInteger(input.planVersion)||version<1) fail(400,'Invalid planVersion');
    const s=await get(tx,c,'students',studentId),p=await get(tx,c,'plans',planId);
    if(s.status!=='registered'||p.status!=='active'||p.version!==version) fail(409,'Student or plan unavailable');
    if(p.maxEnrollments!==null&&p.maxEnrollments!==undefined) {
      const occupied=Number((await tx.query("SELECT count(*) AS occupied FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND plan_id=$3 AND status NOT IN ('cancelled','expired')",[c.tenantId,c.unitId,planId])).rows[0].occupied);
      if(occupied>=p.maxEnrollments) fail(409,'Plan capacity exhausted');
    }
    const r=await tx.query('INSERT INTO enrollment (id,tenant_id,unit_id,student_id,plan_id,plan_version) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',[id,c.tenantId,c.unitId,studentId,planId,version]);
    await tx.query('INSERT INTO contract (id,tenant_id,unit_id,enrollment_id,template_version) VALUES ($1,$2,$3,$4,1)',[randomUUID(),c.tenantId,c.unitId,id]);
    return serializers.enrollments(required(r.rows));
  }
  if(resource==='invoices') {
    const enrollmentId=uuid(input.enrollmentId,'enrollmentId'),due=string(input.dueDate,'dueDate',10);
    if(!/^\d{4}-\d\d-\d\d$/.test(due)||!Number.isFinite(Date.parse(due))||new Date(due).toISOString().slice(0,10)!==due) fail(400,'Invalid dueDate');
    const enrollment=required((await tx.query('SELECT * FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[c.tenantId,c.unitId,enrollmentId])).rows);
    if(enrollment.status!=='pending_payment') fail(409,'Contract must be accepted before invoice generation');
    const r=await tx.query('INSERT INTO invoice (id,tenant_id,unit_id,enrollment_id,amount_minor,currency,due_on,cycle_key) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[id,c.tenantId,c.unitId,enrollmentId,enrollment.amount_minor_snapshot,'BRL',due,'initial']);
    const term: Record<string,string> = {monthly:'1 month',quarterly:'3 months',semiannual:'6 months',annual:'1 year',daily:'1 day'};
    if(!term[enrollment.period_snapshot]) fail(409,'This initial invoice flow supports dated plans only');
    await tx.query("INSERT INTO entitlement (id,tenant_id,unit_id,enrollment_id,invoice_id,valid_from,valid_until) VALUES ($1,$2,$3,$4,$5,CURRENT_DATE,CURRENT_DATE+$6::interval)",[randomUUID(),c.tenantId,c.unitId,enrollmentId,id,term[enrollment.period_snapshot]]);
    return serializers.invoices(required(r.rows));
  }
  fail(404,'Create command unavailable');
}
export async function updatePlan(tx:Tx,c:Context,id:string,input:Record<string,unknown>,version:number) {
  const old=await get(tx,c,'plans',id);
  if(old.version!==version) fail(412,'Record changed; reload before retry');
  if(old.status!=='active') fail(409,'Inactive plan cannot be changed');
  if(!Object.keys(input).length) fail(400,'No plan changes supplied');
  const full={...old,...input};
  const name=string(full.name,'name',200),price=money(full.priceMinor),p=string(full.period,'period');
  if(full.currency!=='BRL'||!period.has(p)) fail(400,'Invalid currency or period');
  const policy=policyInput(full);
  if(policy.maxEnrollments!==null) {
    const occupied=Number((await tx.query("SELECT count(*) AS occupied FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND plan_id=$3 AND status NOT IN ('cancelled','expired')",[c.tenantId,c.unitId,id])).rows[0].occupied);
    if(occupied>policy.maxEnrollments) fail(409,'Capacity below existing reservations');
  }
  const rows=(await tx.query('UPDATE plan SET name=$4,amount_minor=$5,period=$6,contract_type=$7,max_enrollments=$8,entry_limit=$9,entry_period=$10,schedule_days=$11::smallint[],schedule_start=$12::time,schedule_end=$13::time WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND version=$14 RETURNING *',[c.tenantId,c.unitId,id,name,price,p,...Object.values(policy),version])).rows;
  if(!rows.length) fail(412,'Record changed; reload before retry');
  return get(tx,c,'plans',id);
}
export async function signed(tx:Tx,c:Context,id:string,input:Record<string,unknown>) {
  const acceptance=string(input.acceptanceRef,'acceptanceRef',200);
  const old=await get(tx,c,'contracts',id);
  if(old.status!=='pending') fail(409,'Contract is not pending');
  const r=await tx.query("UPDATE contract SET status='signed', acceptance_ref=$4, signed_at=now() WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 RETURNING *",[c.tenantId,c.unitId,id,acceptance]);
  await tx.query("UPDATE enrollment SET status='pending_payment' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3",[c.tenantId,c.unitId,old.enrollmentId]);
  return serializers.contracts(required(r.rows));
}
export const hashInput=(input:Record<string,unknown>)=>createHash('sha256').update(JSON.stringify(Object.entries(input).sort(([a],[b])=>a.localeCompare(b)))).digest('hex');
