import type {Context,Tx,Row} from '../domain.ts';
import type {ModuleCommand} from '../module-router.ts';
import {fail,string,uuid} from '../http.ts';
export const privacyResources=new Set(['privacy-requests','privacy-policy']);
const rights=['access','correction','export','blocking','deletion'];
const representations=['self','representative'];
const decisions=['approved','partially_approved','denied'];
const retentions=['not_applicable','no_hold_identified','legal_hold','review_required'];
const reasons=['scope_confirmed','restricted_scope','legal_retention','no_record','requires_legal_review'];
const p=(c:Context)=>[c.tenantId,c.unitId];
const sql="SELECT id,subject_ref,right_kind,representation,target_days,status,identity_verified,representative_verified,decision,retention,reason_code,created_at,due_at,updated_at,executed_at,closed_at,(coalesce(closed_at,now())>due_at) AS overdue FROM privacy_request_local WHERE tenant_id=$1 AND unit_id=$2";
async function auth(tx:Tx,c:Context){
 if(process.env.NODE_ENV==='production')fail(403,'Local fixture only');
 if(!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",p(c))).rows[0]?.allowed)fail(403,'Only fixture owner can manage privacy protocol');
}
const first=(r:Row[])=>r[0]??fail(404,'Privacy request not found');
const enumValue=(v:unknown,values:string[],name:string)=>typeof v==='string'&&values.includes(v)?v:fail(400,'Invalid '+name);
const out=(r:Row)=>({id:r.id,subjectRef:r.subject_ref,right:r.right_kind,representation:r.representation,targetDays:Number(r.target_days),status:r.status,identityVerified:r.identity_verified??null,representativeVerified:r.representative_verified??null,decision:r.decision??null,retention:r.retention??null,reasonCode:r.reason_code??null,createdAt:r.created_at,dueAt:r.due_at,updatedAt:r.updated_at,executedAt:r.executed_at??null,closedAt:r.closed_at??null,overdue:Boolean(r.overdue),synthetic:true});
export async function privacyRead(tx:Tx,c:Context,id?:string){
 await auth(tx,c);
 if(!id){const rows=(await tx.query(sql+' ORDER BY created_at DESC,id LIMIT 201',p(c))).rows;if(rows.length>200)fail(409,'Local list limit exceeded');return {items:rows.map(out),synthetic:true}}
 const req=first((await tx.query(sql+' AND id=$3',[...p(c),uuid(id,'request')])).rows);
 const history=(await tx.query('SELECT id,from_status,to_status,actor_id,identity_verified,representative_verified,decision,retention,reason_code,occurred_at FROM privacy_history_local WHERE tenant_id=$1 AND unit_id=$2 AND request_id=$3 ORDER BY occurred_at,id',[...p(c),id])).rows;
 return {...out(req),history};
}
export async function privacyCreate(tx:Tx,c:Context,input:Record<string,unknown>){
 await auth(tx,c);
 const subjectRef=string(input.subjectRef,'subjectRef',85);
 if(!/^DEMO-[A-Z0-9_-]{1,80}$/.test(subjectRef))fail(400,'Use a synthetic DEMO- reference; do not enter personal data');
 const right=enumValue(input.right,rights,'right'),representation=enumValue(input.representation,representations,'representation');
 const days=input.targetDays;if(!Number.isInteger(days)||Number(days)<0||Number(days)>90)fail(400,'Invalid internal target days');
 const r=first((await tx.query('INSERT INTO privacy_request_local(tenant_id,unit_id,subject_ref,right_kind,representation,target_days) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[...p(c),subjectRef,right,representation,days])).rows);
 return privacyRead(tx,c,r.id);
}
export async function privacyAction(tx:Tx,c:Context,id:string,action:string,input:Record<string,unknown>){
 await auth(tx,c);uuid(id,'request');
 const old=first((await tx.query('SELECT * FROM privacy_request_local WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 FOR UPDATE',[...p(c),id])).rows);
 let query:string;let args:unknown[];
 if(action==='verify'){
  if(old.status!=='submitted')fail(409,'Verification unavailable in current state');
  if(typeof input.identityVerified!=='boolean'||typeof input.representativeVerified!=='boolean'||old.representation==='self'&&input.representativeVerified)fail(400,'Invalid synthetic verification');
  const verified=input.identityVerified&&(old.representation==='self'||input.representativeVerified);
  query='UPDATE privacy_request_local SET status=$4,identity_verified=$5,representative_verified=$6';args=[verified?'verified':'verification_failed',input.identityVerified,input.representativeVerified];
 }else if(action==='review'){
  if(old.status!=='verified')fail(409,'Verified representation required');
  const decision=enumValue(input.decision,decisions,'decision'),retention=enumValue(input.retention,retentions,'retention'),reason=enumValue(input.reasonCode,reasons,'reasonCode');
  if((decision==='approved')!==(reason==='scope_confirmed')||retention==='legal_hold'&&reason!=='legal_retention'||retention==='review_required'&&(decision!=='denied'||reason!=='requires_legal_review')||['blocking','deletion'].includes(old.right_kind)&&(retention==='not_applicable'||retention==='legal_hold'&&decision==='approved'))fail(409,'Review conflicts with retention or decision');
  query='UPDATE privacy_request_local SET status=$4,decision=$4,retention=$5,reason_code=$6';args=[decision,retention,reason];
 }else if(action==='execute'){
  if(!['approved','partially_approved'].includes(old.status))fail(409,'An approved review is required');
  query='UPDATE privacy_request_local SET status=$4';args=['executed_simulated'];
 }else if(action==='close'){
  if(!['verification_failed','denied','executed_simulated'].includes(old.status))fail(409,'Review or simulated execution remains pending');
  query='UPDATE privacy_request_local SET status=$4';args=['closed'];
 }else return fail(404,'Privacy action unavailable');
 const changed=(await tx.query(query+' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 RETURNING id',[...p(c),id,...args])).rows;
 if(changed.length!==1)fail(409,'Request not updated');
 return privacyRead(tx,c,id);
}
export const privacyPolicy=()=>({synthetic:true,legalReviewPending:true,targets:{access:0,correction:10,export:10,blocking:10,deletion:10},note:'Internal demonstration targets, not statutory deadlines. Confirmation and simplified access should be immediate; art. 19 LGPD provides up to 15 days for the complete declaration. Other deadlines/requirements and retention grounds require legal review. No data is accessed, corrected, blocked, exported, deleted or sent by this workflow.',sources:['https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados/direito-dos-titulares','https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm']});
export function privacyRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):ModuleCommand|null{
 if(query.size)fail(400,'Unexpected query');if(!privacyResources.has(resource))return null;
 if(method==='GET'&&!action&&resource==='privacy-requests')return{write:false,fields:[],status:200,run:(tx,c)=>privacyRead(tx,c,id)};
 if(method==='GET'&&!id&&!action&&resource==='privacy-policy')return{write:false,fields:[],status:200,run:async(tx,c)=>{await auth(tx,c);return privacyPolicy()}};
 if(method==='POST'&&!id&&!action&&resource==='privacy-requests')return{write:true,fields:['subjectRef','right','representation','targetDays'],status:201,run:privacyCreate};
 if(method==='POST'&&id&&action&&resource==='privacy-requests'&&['verify','review','execute','close'].includes(action)){
 const fields=action==='verify'?['identityVerified','representativeVerified']:action==='review'?['decision','retention','reasonCode']:[];
 return{write:true,fields,status:200,run:(tx,c,input)=>privacyAction(tx,c,id,action,input)};
 }
 return null;
}
