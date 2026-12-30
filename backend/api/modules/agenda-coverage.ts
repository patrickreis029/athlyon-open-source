// Advisory contractual coverage only. Never reserves a seat, consumes credits,
// confirms presence, or represents a physical-access decision.
import {fail,uuid} from '../http.ts';
import type {Context,Tx} from '../domain.ts';
export const agendaCoverageResources=new Set(['agendacoverage-check']);
const noMutation={synthetic:true,advisory:true,reservationAuthorized:false,creditsEvaluated:false,physicalAccessConfirmed:false} as const;
async function coverage(tx:Tx,c:Context,sessionId:string,studentId:string){
 const args=[c.tenantId,c.unitId,sessionId,studentId];
 if(!(await tx.query("SELECT can_unit($1,$2,'identity.link') AND can_unit($1,$2,'invoice.read') AS allowed",args.slice(0,2))).rows[0]?.allowed)fail(403,'Coverage review unavailable for role');
 const session=(await tx.query(`SELECT s.id,s.status,s.starts_at,s.ends_at,m.name AS modality,
 ((s.starts_at AT TIME ZONE u.timezone)::date=((s.ends_at-interval '1 millisecond') AT TIME ZONE u.timezone)::date) AS same_day
 FROM agenda_session s JOIN agenda_class a ON (a.tenant_id,a.unit_id,a.id)=(s.tenant_id,s.unit_id,s.class_id)
 JOIN agenda_modality m ON (m.tenant_id,m.unit_id,m.id)=(a.tenant_id,a.unit_id,a.modality_id)
 JOIN unit u ON (u.tenant_id,u.id)=(s.tenant_id,s.unit_id)
 WHERE s.tenant_id=$1 AND s.unit_id=$2 AND s.id=$3`,args.slice(0,3))).rows[0];
 if(!session)fail(404,'Session not found');
 const student=(await tx.query('SELECT s.id,s.status FROM student s JOIN student_unit su ON (su.tenant_id,su.student_id)=(s.tenant_id,s.id) WHERE s.tenant_id=$1 AND su.unit_id=$2 AND s.id=$3',[c.tenantId,c.unitId,studentId])).rows[0];
 if(!student)fail(404,'Student not found');
 const result=(coverageConfirmed:boolean,reason:string)=>({...noMutation,sessionId,studentId,modality:session.modality,coverageConfirmed,reason});
 if(session.status!=='scheduled'||Date.parse(String(session.starts_at))<=Date.now())return result(false,'session_unavailable');
 if(student.status!=='registered')return result(false,'student_not_registered');
 if(!session.same_day)return result(false,'cross_day_not_evaluated');
 // All conditions must match ONE enrollment; never combine payment from one
 // plan with a different plan's modality/schedule. Exact text match against
 // immutable accepted snapshot, not the current catalog or guessed synonyms.
 const found=(await tx.query(`SELECT
 EXISTS(SELECT 1 FROM enrollment e JOIN enrollment_contract_term t ON (t.tenant_id,t.unit_id,t.enrollment_id)=(e.tenant_id,e.unit_id,e.id)
 WHERE e.tenant_id=$1 AND e.unit_id=$2 AND e.student_id=$4 AND e.status='active') AS active_snapshot,
 count(*)::int AS modality_count,
 count(*) FILTER (WHERE a.paid_coverage)::int AS covered_count,
 count(*) FILTER (WHERE a.paid_coverage AND a.schedule_ok)::int AS confirmed_count
 FROM (
 SELECT e.id,
 EXISTS(SELECT 1 FROM entitlement x JOIN invoice i ON (i.tenant_id,i.unit_id,i.id)=(x.tenant_id,x.unit_id,x.invoice_id)
 WHERE x.tenant_id=e.tenant_id AND x.unit_id=e.unit_id AND x.enrollment_id=e.id AND i.enrollment_id=e.id
 AND x.status='active' AND i.status='paid' AND x.valid_from<=s.starts_at AND x.valid_until>=s.ends_at) AS paid_coverage,
 (e.starts_on<=(s.starts_at AT TIME ZONE u.timezone)::date AND (e.ends_on IS NULL OR e.ends_on>=((s.ends_at-interval '1 millisecond') AT TIME ZONE u.timezone)::date)
 AND policy_schedule_allowed(e.tenant_id,e.unit_id,e.id,s.starts_at)
 AND policy_schedule_allowed(e.tenant_id,e.unit_id,e.id,s.ends_at-interval '1 millisecond')) AS schedule_ok
 FROM enrollment e JOIN enrollment_contract_term t ON (t.tenant_id,t.unit_id,t.enrollment_id)=(e.tenant_id,e.unit_id,e.id)
 JOIN agenda_session s ON (s.tenant_id,s.unit_id,s.id)=(e.tenant_id,e.unit_id,$3)
 JOIN unit u ON (u.tenant_id,u.id)=(e.tenant_id,e.unit_id)
 WHERE e.tenant_id=$1 AND e.unit_id=$2 AND e.student_id=$4 AND e.status='active'
 AND (t.document#>'{policy,modalities}') ? ($5::text)
 AND EXISTS(SELECT 1 FROM contract c JOIN contract_term_acceptance r ON (r.tenant_id,r.unit_id,r.enrollment_id)=(c.tenant_id,c.unit_id,c.enrollment_id)
 WHERE c.tenant_id=e.tenant_id AND c.unit_id=e.unit_id AND c.enrollment_id=e.id AND c.status='signed' AND r.document_hash=t.document_hash)
 ) a`,[...args,session.modality])).rows[0];
 if(Number(found.confirmed_count)>0)return result(true,'contract_covers_session');
 if(!found.active_snapshot)return result(false,'no_active_contract_snapshot');
 if(!Number(found.modality_count))return result(false,'no_signed_matching_modality');
 if(!Number(found.covered_count))return result(false,'no_paid_coverage_for_interval');
 return result(false,'outside_contract_schedule');
}
export function agendaCoverageRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams){
 if(method!=='GET'||resource!=='agendacoverage-check'||id||action)return null;
 if(query.size!==2||!query.has('sessionId')||!query.has('studentId'))fail(400,'Expected sessionId and studentId');
 const sessionId=uuid(query.get('sessionId'),'sessionId'),studentId=uuid(query.get('studentId'),'studentId');
 return {write:false,fields:[],status:200,run:(tx:Tx,c:Context)=>coverage(tx,c,sessionId,studentId)};
}
