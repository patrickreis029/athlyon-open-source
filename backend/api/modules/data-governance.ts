import {randomUUID} from 'node:crypto';
import type {Context,Tx,Row} from '../domain.ts';
import type {FinanceRoute} from './finance.ts';
import {fail,string,uuid} from '../http.ts';
export const governanceResources=new Set(['governance-operations','governance-catalog']);
export const governanceCatalog={
 purpose:['registration','billing','access','training','marketing','employment','support','security','partner_checkin','analytics'],
 category:['identity','contact','financial','access_history','health','biometric','minor','employment','technical','behavioral'],
 subjectKind:['student','lead','employee','guardian','minor','visitor'],
 agentRole:['controller','operator','unresolved'],
 sourceKind:['subject','controller','partner','internal','unresolved'],
 sharing:['none_declared','processor','partner','authority','unresolved'],
 transfer:['domestic','international_proposed','unresolved'],
 safeguard:['access_restricted','encrypted_and_restricted_proposed','unresolved'],
 basis:['unresolved','consent','contract','legal_obligation','regular_rights','legitimate_interest','credit_protection','life_protection','sensitive_consent','sensitive_legal_obligation','sensitive_regular_rights','sensitive_life_protection','sensitive_fraud_prevention'],
 retentionStart:['unresolved','collection','contract_end','purpose_end','last_activity','incident_close'],
 intendedDisposition:['unresolved','manual_delete_review','manual_anonymize_review','manual_preserve_review'],
 decision:['recorded_fixture','changes_requested'],
 reason:['proposal_reviewed','insufficient_information','risk_requires_assessment','retention_requires_review','basis_requires_review']
};
const scope=(c:Context)=>[c.tenantId,c.unitId],one=(r:Row[])=>r[0]??fail(404,'Governance record not found');
const choose=(x:unknown,k:keyof typeof governanceCatalog)=>{const value=string(x,k,50);if(!governanceCatalog[k].includes(value))fail(400,'Invalid '+k);return value;};
const ref=(x:unknown)=>{const v=string(x,'reference',65);if(!/^DEMO-[A-Z0-9_-]{1,60}$/.test(v))fail(400,'Use DEMO- reference');return v;};
const revisionKeys=['purpose','category','subjectKind','agentRole','sourceKind','sharing','transfer','safeguard','basis','retentionStart','intendedDisposition'] as const;
const fields=[...revisionKeys,'retentionDays','hold'];
const reviewDto=(r:Row)=>({id:r.id,revisionId:r.revision_id,decision:r.decision,evidenceRef:r.evidence_ref,reason:r.reason,reviewedBy:r.reviewed_by,createdAt:r.created_at});
const revisionDto=(r:Row)=>({id:r.id,revision:Number(r.revision),purpose:r.purpose,category:r.category,subjectKind:r.subject_kind,agentRole:r.agent_role,sourceKind:r.source_kind,sharing:r.sharing,transfer:r.transfer,safeguard:r.safeguard,basis:r.basis,retentionStart:r.retention_start,intendedDisposition:r.intended_disposition,retentionDays:r.retention_days,hold:r.hold,createdBy:r.created_by,createdAt:r.created_at});
async function detail(tx:Tx,c:Context,id:string){const args=[...scope(c),id];const o=one((await tx.query('SELECT * FROM governance_operation WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',args)).rows);
 const revisions=(await tx.query('SELECT * FROM governance_revision WHERE tenant_id=$1 AND unit_id=$2 AND operation_id=$3 ORDER BY revision DESC',args)).rows.map(revisionDto);
 const reviews=(await tx.query('SELECT * FROM governance_review WHERE tenant_id=$1 AND unit_id=$2 AND operation_id=$3 ORDER BY created_at DESC',args)).rows.map(reviewDto);
 return {id:o.id,reference:o.reference,createdAt:o.created_at,revisions,reviews,synthetic:true};
}
async function list(tx:Tx,c:Context){const rows=(await tx.query('SELECT id,reference,created_at FROM governance_operation WHERE tenant_id=$1 AND unit_id=$2 ORDER BY created_at DESC LIMIT 101',scope(c))).rows;
 return {synthetic:true,items:rows.slice(0,100).map(r=>({id:r.id,reference:r.reference,createdAt:r.created_at})),page:{truncated:rows.length>100}};}
async function revise(tx:Tx,c:Context,id:string,x:Record<string,unknown>,expected:number){const values=revisionKeys.map(k=>choose(x[k],k));
 const category=choose(x.category,'category'),basis=choose(x.basis,'basis');
 if(category==='health'||category==='biometric'){if(basis!=='unresolved'&&!basis.startsWith('sensitive_'))fail(400,'Sensitive data basis must be reviewed under art. 11');}
 else if(basis.startsWith('sensitive_'))fail(400,'Sensitive basis requires sensitive category');
 if(x.retentionDays!==null&&(!Number.isInteger(x.retentionDays)||Number(x.retentionDays)<1||Number(x.retentionDays)>36525))fail(400,'Invalid proposed retention period');
 if((x.retentionDays===null)!==(x.retentionStart==='unresolved')||typeof x.hold!=='boolean')fail(400,'Invalid retention proposal');
 const version=Number((await tx.query('SELECT coalesce(max(revision),0) AS version FROM governance_revision WHERE tenant_id=$1 AND unit_id=$2 AND operation_id=$3',[...scope(c),id])).rows[0]?.version);
 if(version!==expected||version>=500)fail(409,'Revision conflict');
 await tx.query('INSERT INTO governance_revision(tenant_id,unit_id,id,operation_id,revision,purpose,category,subject_kind,agent_role,source_kind,sharing,transfer,safeguard,basis,retention_start,intended_disposition,retention_days,hold) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)',[...scope(c),randomUUID(),id,version+1,...values,x.retentionDays,x.hold]);return detail(tx,c,id);}
async function create(tx:Tx,c:Context,x:Record<string,unknown>){const id=randomUUID();await tx.query('INSERT INTO governance_operation(tenant_id,unit_id,id,reference) VALUES($1,$2,$3,$4)',[...scope(c),id,ref(x.reference)]);return revise(tx,c,id,x,0);}
async function command(tx:Tx,c:Context,id:string,a:string,x:Record<string,unknown>){const d=await detail(tx,c,id);const latest=d.revisions[0];if(a==='revise'){if(!Number.isSafeInteger(x.expectedRevision))fail(400,'Expected revision');return revise(tx,c,id,x,Number(x.expectedRevision));}
 if(uuid(x.revisionId,'revisionId')!==latest?.id||d.reviews.some(r=>r.revisionId===latest.id))fail(409,'Review already registered or revision changed');
 const decision=choose(x.decision,'decision'),reason=choose(x.reason,'reason');
 if((decision==='recorded_fixture')!==(reason==='proposal_reviewed'))fail(400,'Inconsistent review reason');
 if(decision==='recorded_fixture'&&([latest.basis,latest.agentRole,latest.sourceKind,latest.sharing,latest.transfer,latest.safeguard,latest.intendedDisposition].includes('unresolved')||latest.retentionDays===null))fail(409,'Incomplete proposal');
 await tx.query('INSERT INTO governance_review(tenant_id,unit_id,id,operation_id,revision_id,decision,evidence_ref,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[...scope(c),randomUUID(),id,latest.id,decision,ref(x.evidenceRef),reason]);return detail(tx,c,id);}
export function governanceRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):FinanceRoute|null{
 if(!governanceResources.has(resource))return null;if([...query.keys()].length)fail(400,'Unexpected query');if(id)uuid(id,'id');
 if(resource==='governance-catalog')return method==='GET'&&!id&&!action?{write:false,fields:[],status:200,run:async()=>({synthetic:true,catalog:governanceCatalog})}:null;
 if(method==='GET'&&!action)return {write:false,fields:[],status:200,run:(tx,c)=>id?detail(tx,c,id):list(tx,c)};
 if(method==='POST'&&!id&&!action)return {write:true,fields:['reference',...fields],status:201,run:create};
 if(method==='POST'&&id&&action==='revise')return {write:true,fields:['expectedRevision',...fields],status:200,run:(tx,c,x)=>command(tx,c,id,action,x)};
 if(method==='POST'&&id&&action==='review')return {write:true,fields:['revisionId','decision','reason','evidenceRef'],status:201,run:(tx,c,x)=>command(tx,c,id,action,x)};
 return null;
}
