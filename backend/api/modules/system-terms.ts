// Separate, immutable system document and explicit fixture acceptance/rubrics.
// No actual signature, identity proof, contract legal validity or LGPD consent.
import type {Context,Tx,Row} from '../domain.ts';
import type {ModuleCommand} from '../module-router.ts';
import {fail,string,uuid} from '../http.ts';
export const systemTermsResources=new Set(['systemterms-current','systemterms-enrollments']);
const scope=(c:Context)=>[c.tenantId,c.unitId];
const first=(r:Row[])=>r[0]??fail(404,'System terms fixture not found');
async function owner(tx:Tx,c:Context){
 if(process.env.NODE_ENV==='production')fail(403,'Local fixture only');
 if(!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",scope(c))).rows[0]?.allowed)fail(403,'Owner fixture authorization required');
}
const parse=(x:unknown)=>typeof x==='string'?JSON.parse(x):x;
const term=(r:Row)=>({id:r.id,version:Number(r.version),title:r.title,text:r.terms_text,documentHash:r.document_hash,createdAt:r.created_at,legalReviewPending:true,synthetic:true});
const ref=(x:unknown,name:string)=>{const s=string(x,name,85);if(!/^DEMO-[A-Z0-9_-]{1,80}$/.test(s))fail(400,'Synthetic DEMO- reference required for '+name);return s;};
export async function currentSystemTerms(tx:Tx,c:Context){
 await owner(tx,c);return term(first((await tx.query('SELECT * FROM athlyon_system_term_version ORDER BY version DESC LIMIT 1')).rows));
}
export async function enrollmentSystemTerms(tx:Tx,c:Context,enrollmentId:string){
 await owner(tx,c);uuid(enrollmentId,'enrollmentId');
 first((await tx.query('SELECT id FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),enrollmentId])).rows);
 const row=(await tx.query('SELECT d.document,d.document_hash AS snapshot_hash,t.* FROM enrollment_system_term d JOIN athlyon_system_term_version t ON t.id=d.system_term_id WHERE d.tenant_id=$1 AND d.unit_id=$2 AND d.enrollment_id=$3',[...scope(c),enrollmentId])).rows[0];
 const a=(await tx.query('SELECT id,student_id,system_term_version,acceptance_ref,academy_rubric_ref,system_rubric_ref,signature_ref,academy_document_hash,document_hash,actor_id,created_at FROM system_term_acceptance WHERE tenant_id=$1 AND unit_id=$2 AND enrollment_id=$3',[...scope(c),enrollmentId])).rows[0];
 const acceptance=a?{id:a.id,studentId:a.student_id,systemTermsVersion:Number(a.system_term_version),acceptanceRef:a.acceptance_ref,documentHash:a.document_hash,academyDocumentHash:a.academy_document_hash,academyRubricRef:a.academy_rubric_ref,systemRubricRef:a.system_rubric_ref,signatureRef:a.signature_ref,actorId:a.actor_id,createdAt:a.created_at,synthetic:true,legalSignature:false,logicalPages:2,rubrics:[{document:'academy',pageIndex:1,pageCount:1,ref:a.academy_rubric_ref,documentHash:a.academy_document_hash},{document:'system',pageIndex:1,pageCount:1,ref:a.system_rubric_ref,documentHash:a.document_hash}]}:null;
 return {synthetic:true,enrollmentId,term:row?term(row):null,documentHash:row?.snapshot_hash??null,document:row?parse(row.document):null,acceptance};
}
export async function acceptSystemTerms(tx:Tx,c:Context,enrollmentId:string,x:Record<string,unknown>){
 await owner(tx,c);uuid(enrollmentId,'enrollmentId');
 const acceptanceRef=ref(x.acceptanceRef,'acceptanceRef'),academyRubricRef=ref(x.academyRubricRef,'academyRubricRef'),systemRubricRef=ref(x.systemRubricRef,'systemRubricRef'),signatureRef=ref(x.signatureRef,'signatureRef');
 if(new Set([acceptanceRef,academyRubricRef,systemRubricRef,signatureRef]).size!==4)fail(400,'Distinct synthetic acceptance, rubrics and signature references required');
 if(!Number.isSafeInteger(x.systemTermsVersion)||Number(x.systemTermsVersion)<1)fail(400,'System terms version required');
 const e=first((await tx.query('SELECT student_id,status FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 FOR UPDATE',[...scope(c),enrollmentId])).rows);
 const detail=await enrollmentSystemTerms(tx,c,enrollmentId);
 if(!detail.term||!detail.documentHash||!detail.document||detail.term.version!==x.systemTermsVersion)fail(409,'System terms snapshot or version mismatch');
 if(detail.acceptance){
  if(detail.acceptance.acceptanceRef!==acceptanceRef||detail.acceptance.academyRubricRef!==academyRubricRef||detail.acceptance.systemRubricRef!==systemRubricRef||detail.acceptance.signatureRef!==signatureRef)fail(409,'Conflicting system acceptance receipt');
  return detail;
 }
 if(e.status!=='pending_contract')fail(409,'System terms only accepted while pending contract');
 const academy=(await tx.query('SELECT acceptance_ref,document_hash,actor_id FROM contract_term_acceptance WHERE tenant_id=$1 AND unit_id=$2 AND enrollment_id=$3',[...scope(c),enrollmentId])).rows[0];
 if(!academy||academy.actor_id!==c.actorId||academy.document_hash!==detail.document.academyDocumentHash)fail(409,'Matching academy receipt must be recorded first');
 if([acceptanceRef,academyRubricRef,systemRubricRef,signatureRef].includes(academy.acceptance_ref))fail(400,'Distinct academy and system references required');
 await tx.query('INSERT INTO system_term_acceptance(tenant_id,unit_id,enrollment_id,student_id,system_term_version,acceptance_ref,academy_rubric_ref,system_rubric_ref,signature_ref,academy_document_hash,document_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[...scope(c),enrollmentId,e.student_id,detail.term.version,acceptanceRef,academyRubricRef,systemRubricRef,signatureRef,academy.document_hash,detail.documentHash]);
 return enrollmentSystemTerms(tx,c,enrollmentId);
}
export function systemTermsRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):ModuleCommand|null{
 if(query.size)fail(400,'Unexpected query');if(!systemTermsResources.has(resource))return null;
 if(method==='GET'&&resource==='systemterms-current'&&!id&&!action)return {write:false,fields:[],status:200,run:async(tx,c)=>({synthetic:true,term:await currentSystemTerms(tx,c)})};
 if(resource==='systemterms-enrollments'&&id){
  if(method==='GET'&&!action)return {write:false,fields:[],status:200,run:(tx,c)=>enrollmentSystemTerms(tx,c,id)};
  if(method==='POST'&&action==='accept')return {write:true,fields:['acceptanceRef','systemTermsVersion','academyRubricRef','systemRubricRef','signatureRef'],status:200,run:(tx,c,x)=>acceptSystemTerms(tx,c,id,x)};
 }
 return null;
}
