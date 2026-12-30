import {fail,uuid} from '../http.ts';
import type {Context,Tx} from '../domain.ts';
export const agendaCreditsResources=new Set(['agendacredits-allowances']);
async function read(tx:Tx,c:Context){
 const params=[c.tenantId,c.unitId];
 const options=(await tx.query(`SELECT e.id AS "enrollmentId",x.id AS "entitlementId",s.display_name AS "studentName",p.name AS "planName",x.valid_until AS "validUntil"
 FROM enrollment e JOIN entitlement x ON (x.tenant_id,x.unit_id,x.enrollment_id)=(e.tenant_id,e.unit_id,e.id)
 JOIN student s ON (s.tenant_id,s.id)=(e.tenant_id,e.student_id) JOIN plan p ON (p.tenant_id,p.unit_id,p.id)=(e.tenant_id,e.unit_id,e.plan_id)
 JOIN enrollment_contract_term ct ON (ct.tenant_id,ct.unit_id,ct.enrollment_id)=(e.tenant_id,e.unit_id,e.id)
 WHERE s.status='registered' AND e.tenant_id=$1 AND e.unit_id=$2 AND e.status='active' AND e.contract_type_snapshot='package' AND x.status='active' AND x.valid_from<=now() AND x.valid_until>now()
 AND EXISTS(SELECT 1 FROM contract c JOIN contract_term_acceptance r ON (r.tenant_id,r.unit_id,r.enrollment_id)=(c.tenant_id,c.unit_id,c.enrollment_id)
 WHERE c.tenant_id=e.tenant_id AND c.unit_id=e.unit_id AND c.enrollment_id=e.id AND c.status='signed' AND r.document_hash=ct.document_hash)
 AND NOT EXISTS(SELECT 1 FROM agenda_credit_allowance a WHERE a.tenant_id=e.tenant_id AND a.unit_id=e.unit_id AND a.enrollment_id=e.id)
 ORDER BY s.display_name,e.id,x.id LIMIT 101`,params)).rows;
 const allowances=(await tx.query(`SELECT a.id,a.enrollment_id AS "enrollmentId",a.entitlement_id AS "entitlementId",a.units,a.valid_until AS "validUntil",
 s.display_name AS "studentName",p.name AS "planName",a.units-coalesce(sum(CASE WHEN l.kind='debit' THEN 1 WHEN l.kind='return' THEN -1 ELSE 0 END)::int,0) AS remaining,
 (s.status='registered' AND x.status='active' AND e.status='active' AND a.valid_from<=now() AND a.valid_until>now()) AS active
 FROM agenda_credit_allowance a JOIN enrollment e ON (e.tenant_id,e.unit_id,e.id)=(a.tenant_id,a.unit_id,a.enrollment_id)
 JOIN entitlement x ON (x.tenant_id,x.unit_id,x.enrollment_id,x.id)=(a.tenant_id,a.unit_id,a.enrollment_id,a.entitlement_id)
 JOIN student s ON (s.tenant_id,s.id)=(e.tenant_id,e.student_id) JOIN plan p ON (p.tenant_id,p.unit_id,p.id)=(e.tenant_id,e.unit_id,e.plan_id)
 LEFT JOIN agenda_credit_movement l ON (l.tenant_id,l.unit_id,l.allowance_id)=(a.tenant_id,a.unit_id,a.id)
 WHERE a.tenant_id=$1 AND a.unit_id=$2 GROUP BY a.tenant_id,a.id,s.display_name,p.name,s.status,x.status,e.status ORDER BY a.created_at DESC LIMIT 101`,params)).rows;
 if(options.length>100||allowances.length>100)fail(409,'Fixture allowance list exceeds local limit');
 return {synthetic:true,options,allowances,physicalAccess:false};
}
async function grant(tx:Tx,c:Context,i:Record<string,unknown>){
 const e=uuid(i.enrollmentId,'enrollmentId'),x=uuid(i.entitlementId,'entitlementId');if(!Number.isInteger(i.units)||Number(i.units)<1||Number(i.units)>1000)fail(400,'Invalid class credits');
 await tx.query('SELECT agenda_lock($1,$2)',[c.tenantId,c.unitId]);
 const r=(await tx.query('INSERT INTO agenda_credit_allowance(tenant_id,unit_id,enrollment_id,entitlement_id,units) VALUES($1,$2,$3,$4,$5) RETURNING id,units,valid_until AS "validUntil"',[c.tenantId,c.unitId,e,x,i.units])).rows[0];
 return {...r,synthetic:true};
}
export function agendaCreditsRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams){if(resource!=='agendacredits-allowances'||id||action||query.size)return null;if(method==='GET')return{write:false,fields:[],status:200,run:read};if(method==='POST')return{write:true,fields:['enrollmentId','entitlementId','units'],status:201,run:grant};return null;}
