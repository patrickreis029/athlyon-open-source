import {create,get} from '../domain.ts';
import type {Context,Tx} from '../domain.ts';
import {fail,uuid,string} from '../http.ts';
import {accessState} from '../lifecycle.ts';
import type {FinanceRoute} from './finance.ts';
import {currentContractTerms,lockContractTerms,acceptContractTerms,enrollmentContractTerms} from './contract-terms.ts';
import {currentSystemTerms,acceptSystemTerms,enrollmentSystemTerms} from './system-terms.ts';
export const enrollmentFlowResources=new Set(['enrollmentflow-journey']);
const scope=(c:Context)=>[c.tenantId,c.unitId];
const validPeriod=['monthly','quarterly','semiannual','annual','daily'];
async function matched(tx:Tx,c:Context,studentId:string,planId:string){
 const [student,plan]=await Promise.all([get(tx,c,'students',studentId),get(tx,c,'plans',planId)]);
 if(student.status!=='registered'||plan.status!=='active'||!validPeriod.includes(plan.period)||plan.seatsAvailable===0)fail(409,'Student or plan unavailable');
 return {student,plan};
}
async function state(tx:Tx,c:Context,enrollmentId:string,invoiceId:string){
 const enrollment=await get(tx,c,'enrollments',enrollmentId),invoice=await get(tx,c,'invoices',invoiceId);
 if(invoice.enrollmentId!==enrollment.id)fail(400,'Invoice enrollment mismatch');
 const rows=(await tx.query('SELECT id FROM entitlement WHERE tenant_id=$1 AND unit_id=$2 AND enrollment_id=$3 AND invoice_id=$4',[...scope(c),enrollmentId,invoiceId])).rows;
 if(rows.length!==1)fail(409,'Coverage not found');
 const entitlement=await get(tx,c,'entitlements',rows[0].id),student=await get(tx,c,'students',enrollment.studentId),access=await accessState(tx,c,student.id);
 // Eligibility of this exact right, not the student's unrelated paid enrollment.
 const effectiveAllowed=access.enrollments.some(e=>e.id===enrollmentId&&e.entitlements.some(x=>x.id===entitlement.id&&x.eligible));
 const academy=await enrollmentContractTerms(tx,c,enrollmentId),system=await enrollmentSystemTerms(tx,c,enrollmentId);
 return {academyAcceptance:academy.acceptance?{version:academy.term?.version,documentHash:academy.documentHash,acceptanceRef:academy.acceptance.acceptanceRef,createdAt:academy.acceptance.createdAt}:null,systemAcceptance:system.acceptance?{version:system.term?.version,documentHash:system.documentHash,acceptanceRef:system.acceptance.acceptanceRef,createdAt:system.acceptance.createdAt,academyRubricRef:system.acceptance.academyRubricRef,systemRubricRef:system.acceptance.systemRubricRef,signatureRef:system.acceptance.signatureRef}:null,synthetic:true,unitId:c.unitId,enrollmentId,invoiceId,studentId:student.id,studentName:student.name,invoice,entitlement,effectiveAllowed,accessReason:effectiveAllowed?access.reason:'no_eligible_coverage_for_enrollment',enrollmentStatus:enrollment.status};
}
async function journey(tx:Tx,c:Context,x:Record<string,unknown>){
 const studentId=uuid(x.studentId,'studentId'),planId=uuid(x.planId,'planId');
 if(x.terms!==true||x.systemTerms!==true)fail(400,'Separate academy and system acceptance required');
 if(!Number.isSafeInteger(x.systemTermsVersion)||Number(x.systemTermsVersion)<1)fail(400,'Invalid system terms version');
 if(!Number.isSafeInteger(x.planVersion)||!Number.isSafeInteger(x.termsVersion)||Number(x.planVersion)<1||Number(x.termsVersion)<1)fail(400,'Invalid version');
 const acceptanceRef=string(x.acceptanceRef,'acceptanceRef',80),systemAcceptanceRef=string(x.systemAcceptanceRef,'systemAcceptanceRef',80);
 const academyRubricRef=string(x.academyRubricRef,'academyRubricRef',80),systemRubricRef=string(x.systemRubricRef,'systemRubricRef',80),signatureRef=string(x.signatureRef,'signatureRef',80);
 const refs=[acceptanceRef,systemAcceptanceRef,academyRubricRef,systemRubricRef,signatureRef];
 if(refs.some(ref=>!/^DEMO-[A-Z0-9_-]{1,75}$/.test(ref))||new Set(refs).size!==refs.length)fail(400,'Synthetic receipt required');
 await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[c.tenantId+":"+planId]);
 await lockContractTerms(tx,c,planId);
 await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[c.tenantId+':'+studentId+':'+planId]);
 const {plan}=await matched(tx,c,studentId,planId);
 const term=await currentContractTerms(tx,c,planId),systemTerm=await currentSystemTerms(tx,c);
 if(plan.version!==x.planVersion||!term||term.version!==x.termsVersion||!systemTerm||systemTerm.version!==x.systemTermsVersion)fail(409,'Plan or contract terms changed');
 if(term.initialFeeMinor!==0||term.discountMinor!==0||term.durationDays!==null||(term.renewal==='recurring_fixture'&&plan.contractType!=='recurring'))fail(409,'Term pricing or duration not supported for enrollment');
 const existing=(await tx.query("SELECT id FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND student_id=$3 AND plan_id=$4 AND status NOT IN ('cancelled','expired') LIMIT 1",[...scope(c),studentId,planId])).rows;
 if(existing.length)fail(409,'Student already has a current enrollment on this plan');
 const e=await create(tx,c,'enrollments',{studentId,planId,planVersion:plan.version});
 const contractRows=(await tx.query('SELECT id FROM contract WHERE tenant_id=$1 AND unit_id=$2 AND enrollment_id=$3',[...scope(c),e.id])).rows;
 if(contractRows.length!==1)fail(409,'Contract not found');
 const accepted=await acceptContractTerms(tx,c,e.id,{acceptanceRef});
 if(accepted.term?.version!==term.version||accepted.document?.priceMinor!==plan.priceMinor||!accepted.acceptance)fail(409,"Captured terms or price changed");
 const systemAccepted=await acceptSystemTerms(tx,c,e.id,{acceptanceRef:systemAcceptanceRef,systemTermsVersion:x.systemTermsVersion,academyRubricRef,systemRubricRef,signatureRef});
 if(systemAccepted.term?.version!==systemTerm.version||!systemAccepted.acceptance)fail(409,'Captured system terms changed');
 await tx.query('SELECT enrollmentflow_sign_accepted($1,$2,$3,$4,$5)',[...scope(c),e.id,contractRows[0].id,acceptanceRef]);
 const today=(await tx.query("SELECT (now() AT TIME ZONE timezone)::date::text AS today FROM unit WHERE tenant_id=$1 AND id=$2",scope(c))).rows[0].today;
 const i=await create(tx,c,'invoices',{enrollmentId:e.id,dueDate:today});
 return state(tx,c,e.id,i.id);
}
async function pendingJourneys(tx:Tx,c:Context,cursor:string|null){
 const rows=(await tx.query("SELECT e.id,e.plan_id,s.display_name,i.id AS invoice_id,i.amount_minor FROM enrollment e JOIN invoice i ON (i.tenant_id,i.unit_id,i.enrollment_id)=(e.tenant_id,e.unit_id,e.id) JOIN student s ON (s.tenant_id,s.id)=(e.tenant_id,e.student_id) JOIN contract_term_acceptance a ON (a.tenant_id,a.unit_id,a.enrollment_id)=(e.tenant_id,e.unit_id,e.id) WHERE e.tenant_id=$1 AND e.unit_id=$2 AND e.status='pending_payment' AND i.cycle_key='initial' AND i.status IN ('open','overdue','partial') AND ($3::uuid IS NULL OR e.id>$3) ORDER BY e.id LIMIT 101",[...scope(c),cursor])).rows;
 const batch=rows.slice(0,100);
 return {synthetic:true,items:batch.map(r=>({id:r.id,planId:r.plan_id,studentName:r.display_name,invoiceId:r.invoice_id,amountMinor:Number(r.amount_minor)})),nextCursor:rows.length>100?batch.at(-1)?.id:null};
}
export function enrollmentFlowRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):FinanceRoute|null{
 if(!enrollmentFlowResources.has(resource))return null;if(id)uuid(id,'id');
 if(method==='POST'&&!id&&!action&&!query.size)return {write:true,fields:['studentId','planId','planVersion','termsVersion','acceptanceRef','terms','systemTermsVersion','systemAcceptanceRef','systemTerms','academyRubricRef','systemRubricRef','signatureRef'],status:201,run:journey};
 if(method==='GET'&&!id&&!action&&(query.size===0||query.size===1&&query.has('cursor')))return {write:false,fields:[],status:200,run:(tx,c)=>pendingJourneys(tx,c,query.has('cursor')?uuid(query.get('cursor'),'cursor'):null)};
 if(method==='GET'&&id&&!action&&query.size===1&&query.has('invoiceId'))return {write:false,fields:[],status:200,run:(tx,c)=>state(tx,c,id,uuid(query.get('invoiceId'),'invoiceId'))};
 return null;
}
