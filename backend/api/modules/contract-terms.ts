// Local synthetic contract documentation only. Never enforce a penalty or
// create an invoice, charge, refund, card token or legally valid signature.
import type {Tx,Context,Row} from '../domain.ts';
import type {ModuleCommand} from '../module-router.ts';
import {fail,string,uuid,money} from '../http.ts';
export const contractTermsResources=new Set(['contractterms-plans','contractterms-enrollments']);
const fields=['title','rights','duties','conduct','durationDays','modalities','unitScope','renewal','initialFeeMinor','discountMinor','loyaltyDays','noticeDays','freezeAllowed','freezeMaxDays','cancellationRule','cancellationFixedMinor','cancellationBasisPoints'];
const scoped=(c:Context)=>[c.tenantId,c.unitId];
const first=(rows:Row[])=>rows[0]??fail(404,'Contract terms record not found');
const pick=(x:unknown,options:string[],name:string)=>typeof x==='string'&&options.includes(x)?x:fail(400,'Invalid '+name);
const integer=(x:unknown,min:number,max:number,name:string)=>Number.isSafeInteger(x)&&Number(x)>=min&&Number(x)<=max?Number(x):fail(400,'Invalid '+name);
const nullableDays=(x:unknown,max:number,name:string)=>x===null?null:integer(x,1,max,name);
async function authorize(tx:Tx,c:Context,write=false) {
 if(process.env.NODE_ENV==='production')fail(403,'Only local fixture');
 if(!(await tx.query('SELECT can_unit($1,$2,$3) AS allowed',[...scoped(c),write?'identity.link':'read'])).rows[0]?.allowed)fail(403,'Contract terms outside authorized scope');
}
export function contractTermsInput(input:Record<string,unknown>){
 if(Object.keys(input).length!==fields.length||fields.some(k=>!Object.hasOwn(input,k)))fail(400,'Complete contract document policy is required');
 const title=string(input.title,'title',100),rights=string(input.rights,'rights',1000),duties=string(input.duties,'duties',1000),conduct=string(input.conduct,'conduct',1000);
 const durationDays=nullableDays(input.durationDays,3660,'durationDays'),loyaltyDays=integer(input.loyaltyDays,0,3660,'loyaltyDays'),noticeDays=integer(input.noticeDays,0,3660,'noticeDays');
 if(durationDays!==null&&loyaltyDays>durationDays)fail(400,'Loyalty exceeds configured duration');
 if(!Array.isArray(input.modalities)||input.modalities.length<1||input.modalities.length>10)fail(400,'Choose fixture modalities');
 const modalities=(input.modalities as unknown[]).map(x=>string(x,'modality',60));
 if(new Set(modalities).size!==modalities.length)fail(400,'Duplicate modality');
 const unitScope=pick(input.unitScope,['home_unit'],'unitScope'),renewal=pick(input.renewal,['none','manual','recurring_fixture'],'renewal');
 const initialFeeMinor=money(input.initialFeeMinor),discountMinor=money(input.discountMinor);
 if(typeof input.freezeAllowed!=='boolean')fail(400,'Invalid freezeAllowed');
 const freezeAllowed=input.freezeAllowed as boolean,freezeMaxDays=nullableDays(input.freezeMaxDays,365,'freezeMaxDays');
 if(freezeAllowed!==(freezeMaxDays!==null))fail(400,'Specify a maximum suspension period when enabled');
 const cancellationRule=pick(input.cancellationRule,['none','fixed','proportional'],'cancellationRule'),cancellationFixedMinor=money(input.cancellationFixedMinor),cancellationBasisPoints=integer(input.cancellationBasisPoints,0,10000,'cancellationBasisPoints');
 if(cancellationRule==='none'&&(cancellationFixedMinor!==0||cancellationBasisPoints!==0)||cancellationRule==='fixed'&&(loyaltyDays===0||cancellationFixedMinor===0||cancellationBasisPoints!==0)||cancellationRule==='proportional'&&(loyaltyDays===0||cancellationBasisPoints===0||cancellationFixedMinor!==0))fail(400,'Inconsistent hypothetical cancellation rule');
 return {title,rights,duties,conduct,durationDays,modalities,unitScope,renewal,initialFeeMinor,discountMinor,loyaltyDays,noticeDays,freezeAllowed,freezeMaxDays,cancellationRule,cancellationFixedMinor,cancellationBasisPoints,hypothetical:true,legalReviewPending:true};
}
const parse=(x:unknown)=>typeof x==='string'?JSON.parse(x):x;
export type ContractTerm=ReturnType<typeof contractTermsInput>&{id:string;planId:string;version:number;createdAt:string;documentHash:string;synthetic:true};
const termDto=(r:Row):ContractTerm=>({...parse(r.policy),id:r.id,planId:r.plan_id,version:Number(r.version),createdAt:r.created_at,documentHash:r.document_hash,synthetic:true});
const termQuery='SELECT * FROM contract_term_version WHERE tenant_id=$1 AND unit_id=$2 AND plan_id=$3';
export async function lockContractTerms(tx:Tx,c:Context,planId:string){await tx.query('SELECT contract_terms_lock($1,$2,$3)',[...scoped(c),uuid(planId,'planId')]);}
export async function currentContractTerms(tx:Tx,c:Context,planId:string):Promise<ContractTerm|null>{
 await authorize(tx,c);uuid(planId,'planId');
 first((await tx.query('SELECT id FROM plan WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scoped(c),planId])).rows);
 const r=(await tx.query(termQuery+' ORDER BY version DESC LIMIT 1',[...scoped(c),planId])).rows[0];
 return r?termDto(r):null;
}
async function versions(tx:Tx,c:Context,planId:string){
 await currentContractTerms(tx,c,planId);
 const rows=(await tx.query(termQuery+' ORDER BY version DESC LIMIT 101',[...scoped(c),planId])).rows;
 if(rows.length>100)fail(409,'Contract versions limit exceeded');
 return {synthetic:true,planId,items:rows.map(termDto)};
}
export async function publishContractTerms(tx:Tx,c:Context,planId:string,input:Record<string,unknown>){
 await authorize(tx,c,true);uuid(planId,'planId');const policy=contractTermsInput(input);
 await lockContractTerms(tx,c,planId);
 const plan=first((await tx.query('SELECT id,status,amount_minor,contract_type FROM plan WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scoped(c),planId])).rows);
 if(plan.status!=='active')fail(409,'Plan unavailable');
 if(policy.discountMinor>Number(plan.amount_minor))fail(400,'Discount exceeds plan price');
 if(policy.renewal==='recurring_fixture'&&plan.contract_type!=='recurring')fail(400,'Recurring renewal requires recurring plan');
 const r=first((await tx.query('INSERT INTO contract_term_version(tenant_id,unit_id,plan_id,policy) VALUES($1,$2,$3,$4::jsonb) RETURNING *',[...scoped(c),planId,JSON.stringify(policy)])).rows);
 return {synthetic:true,planId,term:termDto(r)};
}
export async function enrollmentContractTerms(tx:Tx,c:Context,enrollmentId:string) {
 await authorize(tx,c);uuid(enrollmentId,'enrollmentId');
 first((await tx.query('SELECT id FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scoped(c),enrollmentId])).rows);
 const r=(await tx.query('SELECT x.document,x.document_hash AS snapshot_hash,t.* FROM enrollment_contract_term x JOIN contract_term_version t ON (t.tenant_id,t.unit_id,t.id)=(x.tenant_id,x.unit_id,x.term_version_id) WHERE x.tenant_id=$1 AND x.unit_id=$2 AND x.enrollment_id=$3',[...scoped(c),enrollmentId])).rows[0];
 const receipt=(await tx.query('SELECT id,acceptance_ref,document_hash,actor_id,created_at FROM contract_term_acceptance WHERE tenant_id=$1 AND unit_id=$2 AND enrollment_id=$3',[...scoped(c),enrollmentId])).rows[0];
 return {synthetic:true,enrollmentId,term:r?termDto(r):null,document:r?parse(r.document):null,documentHash:r?.snapshot_hash??null,acceptance:receipt?{id:receipt.id,acceptanceRef:receipt.acceptance_ref,documentHash:receipt.document_hash,actorId:receipt.actor_id,createdAt:receipt.created_at,synthetic:true,legalSignature:false}:null};
}
export async function acceptContractTerms(tx:Tx,c:Context,enrollmentId:string,input:Record<string,unknown>){
 await authorize(tx,c,true);uuid(enrollmentId,'enrollmentId');
 const acceptanceRef=string(input.acceptanceRef,'acceptanceRef',85);
 if(!/^DEMO-[A-Z0-9_-]{1,80}$/.test(acceptanceRef))fail(400,'Synthetic DEMO- acceptance reference required');
 const e=first((await tx.query('SELECT status FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 FOR UPDATE',[...scoped(c),enrollmentId])).rows);
 const snapshot=await enrollmentContractTerms(tx,c,enrollmentId);
 if(!snapshot.term||!snapshot.documentHash)fail(409,'No published document was captured on enrollment creation');
 if(snapshot.acceptance){if(snapshot.acceptance.acceptanceRef!==acceptanceRef)fail(409,'Acceptance already recorded');return snapshot;}
 if(e.status!=='pending_contract')fail(409,'Acceptance only while contract is pending');
 await tx.query('INSERT INTO contract_term_acceptance(tenant_id,unit_id,enrollment_id,acceptance_ref,document_hash) VALUES($1,$2,$3,$4,$5)',[...scoped(c),enrollmentId,acceptanceRef,snapshot.documentHash]);
 return enrollmentContractTerms(tx,c,enrollmentId);
}
function rounded(n:bigint,d:bigint){return (n+d/2n)/d}
export async function previewContractCancellation(tx:Tx,c:Context,enrollmentId:string,input:Record<string,unknown>){
 await authorize(tx,c);const elapsedDays=integer(input.elapsedDays,0,3660,'elapsedDays');
 const s=await enrollmentContractTerms(tx,c,enrollmentId);
 if(!s.term||!s.document)fail(409,'No historical term snapshot');
 const t=s.term,remaining=Math.max(0,t.loyaltyDays-elapsedDays);
 const price=BigInt(s.document.priceMinor);
 // Explicit hypothetical basis: proportional to remaining loyalty days and
 // the single snapshot plan price. NOT a legally determined debt, unpaid
 // balance, cancellation fee or collected charge.
 const hypotheticalBase=t.loyaltyDays>0?rounded(price*BigInt(remaining),BigInt(t.loyaltyDays)):0n;
 const hypothetical=t.cancellationRule==='none'||remaining===0?0n:t.cancellationRule==='fixed'?BigInt(t.cancellationFixedMinor):rounded(hypotheticalBase*BigInt(t.cancellationBasisPoints),10000n);
 if(hypotheticalBase>BigInt(Number.MAX_SAFE_INTEGER)||hypothetical>BigInt(Number.MAX_SAFE_INTEGER))fail(409,'Preview total outside safe range');
 return {synthetic:true,enrollmentId,termVersion:t.version,documentHash:s.documentHash,elapsedDays,remainingLoyaltyDays:remaining,rule:t.cancellationRule,hypotheticalBaseMinor:Number(hypotheticalBase),hypotheticalFeeMinor:Number(hypothetical),legalReviewPending:true,createsCharge:false,noticeDays:t.noticeDays,explanation:'Projeção hipotética configurada sobre o preço registrado e período de fidelidade restante. Não representa dívida, multa legal, aprovação jurídica ou cobrança.'};
}
export function contractTermsRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):ModuleCommand|null{
 if(query.size)fail(400,'Unexpected query');if(!contractTermsResources.has(resource)||!id)return null;
 if(resource==='contractterms-plans'){
  if(method==='GET'&&!action)return{write:false,fields:[],status:200,run:async(tx,c)=>({synthetic:true,planId:id,term:await currentContractTerms(tx,c,id)})};
  if(method==='GET'&&action==='versions')return{write:false,fields:[],status:200,run:(tx,c)=>versions(tx,c,id)};
  if(method==='POST'&&action==='publish')return{write:true,fields,status:201,run:(tx,c,input)=>publishContractTerms(tx,c,id,input)};
 }
 if(resource==='contractterms-enrollments'){
  if(method==='GET'&&!action)return{write:false,fields:[],status:200,run:(tx,c)=>enrollmentContractTerms(tx,c,id)};
  if(method==='POST'&&action==='accept')return{write:true,fields:['acceptanceRef'],status:200,run:(tx,c,input)=>acceptContractTerms(tx,c,id,input)};
  if(method==='POST'&&action==='preview-cancellation')return{write:true,fields:['elapsedDays'],status:200,run:(tx,c,input)=>previewContractCancellation(tx,c,id,input)};
 }
 return null;
}
