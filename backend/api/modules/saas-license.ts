// Synthetic commercial SaaS obligation and license projection only. No actual
// service provisioning, student finance, payment gateway or external events.
import {randomUUID} from 'node:crypto';
import type {Context,Tx,Row} from '../domain.ts';
import type {ModuleCommand} from '../module-router.ts';
import {fail,string,uuid} from '../http.ts';
export const saasLicenseResources=new Set(['saaslicense-obligations']);
const one=(rows:Row[])=>rows[0]??fail(404,'SaaS fixture record not found');
const stamp=(v:unknown)=>v instanceof Date?v.toISOString():String(v);
const civil=(v:unknown)=>stamp(v).slice(0,10);
const amount=(v:unknown)=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<=0)fail(409,'Invalid obligation amount');return n;};
const ref=(v:unknown)=>{const x=string(v,'eventRef',65);if(!/^DEMO-[A-Z0-9_-]{1,60}$/.test(x))fail(400,'Synthetic DEMO- reference required');return x;};
async function company(tx:Tx){const rows=(await tx.query('SELECT * FROM saas_company_scope()')).rows;if(rows.length!==1)fail(403,'Commercial fixture scope unavailable');return rows[0].company_id as string;}
const scope=(c:Context,companyId:string)=>[c.tenantId,companyId];
const query='SELECT * FROM saas_license_obligation WHERE tenant_id=$1 AND company_id=$2';
export function projectSaasLicense(status:string,validFrom:string,validUntil:string,now:Date){
 if(status==='refunded_fixture')return 'revoked_fixture';
 if(status!=='confirmed_fixture')return 'awaiting_payment_fixture';
 const today=now.toISOString().slice(0,10);
 return today<validFrom?'scheduled_fixture':today>=validUntil?'expired_fixture':'active_fixture';
}
async function dto(tx:Tx,c:Context,row:Row,now:Date){
 const events=(await tx.query('SELECT * FROM saas_license_event WHERE tenant_id=$1 AND company_id=$2 AND obligation_id=$3 ORDER BY created_at,id',[c.tenantId,row.company_id,row.id])).rows.map(e=>({id:e.id,eventRef:e.event_ref,kind:e.kind,amountMinor:amount(e.amount_minor),createdAt:stamp(e.created_at),synthetic:true}));
 const status=events.some(e=>e.kind==='refunded')?'refunded_fixture':events.some(e=>e.kind==='confirmed')?'confirmed_fixture':'pending_fixture';
 const validFrom=civil(row.valid_from),validUntil=civil(row.valid_until);
 return {id:row.id,calculationId:row.calculation_id,companyId:row.company_id,cnpj:row.cnpj,competence:civil(row.competence).slice(0,7),policyId:row.policy_id,policyVersion:Number(row.policy_version),clauseHash:row.clause_hash,amountMinor:amount(row.amount_minor),status,licenseState:projectSaasLicense(status,validFrom,validUntil,now),validFrom,validUntil,asOf:now.toISOString(),events,createdAt:stamp(row.created_at),synthetic:true,commercialValidity:false,charged:false,grantsRealAccess:false};
}
async function read(tx:Tx,c:Context,id?:string){
 const co=await company(tx),now=new Date();
 if(id)return dto(tx,c,one((await tx.query(query+' AND id=$3',[...scope(c,co),id])).rows),now);
 const rows=(await tx.query(query+' ORDER BY competence DESC,id LIMIT 101',scope(c,co))).rows;
 return {synthetic:true,items:await Promise.all(rows.slice(0,100).map(r=>dto(tx,c,r,now))),page:{nextCursor:null,truncated:rows.length>100}};
}
async function create(tx:Tx,c:Context,x:Record<string,unknown>){
 const co=await company(tx),calcId=uuid(x.calculationId,'calculationId');
 await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[c.tenantId+':saas-calculation:'+calcId]);
 const old=(await tx.query(query+' AND calculation_id=$3',[...scope(c,co),calcId])).rows[0];
 if(old)return dto(tx,c,old,new Date());
 const calc=one((await tx.query('SELECT total_minor,quote_units FROM saas_commercial_calculation WHERE tenant_id=$1 AND company_id=$2 AND id=$3',[...scope(c,co),calcId])).rows);
 if(calc.total_minor==null||calc.quote_units.length||Number(calc.total_minor)<=0)fail(409,'Complete positive calculation required');
 const id=randomUUID();await tx.query('INSERT INTO saas_license_obligation(tenant_id,unit_id,company_id,id,calculation_id) VALUES($1,$2,$3,$4,$5)',[c.tenantId,c.unitId,co,id,calcId]);
 return read(tx,c,id);
}
async function payment(tx:Tx,c:Context,id:string,x:Record<string,unknown>){
 const co=await company(tx),eventRef=ref(x.eventRef),kind=string(x.kind,'kind',20);
 if(kind!=='confirmed'&&kind!=='refunded')fail(400,'Invalid synthetic payment event');
 if(!Number.isSafeInteger(x.amountMinor)||Number(x.amountMinor)<=0)fail(400,'Positive integer amount required');
 const n=Number(x.amountMinor);
 await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[c.tenantId+':saas-license:'+id]);
 const ob=one((await tx.query(query+' AND id=$3',[...scope(c,co),id])).rows);
 const prior=(await tx.query('SELECT * FROM saas_license_event WHERE tenant_id=$1 AND company_id=$2 AND event_ref=$3',[...scope(c,co),eventRef])).rows[0];
 if(prior){if(prior.obligation_id!==id||prior.kind!==kind||amount(prior.amount_minor)!==n)fail(409,'Conflicting fixture event reference');return dto(tx,c,ob,new Date());}
 if(n!==amount(ob.amount_minor))fail(409,'Amount differs from obligation');
 const state=await dto(tx,c,ob,new Date());
 if(kind==='confirmed'&&state.status!=='pending_fixture'||kind==='refunded'&&state.status!=='confirmed_fixture')fail(409,'Invalid synthetic payment transition');
 await tx.query('INSERT INTO saas_license_event(tenant_id,unit_id,company_id,id,obligation_id,event_ref,kind,amount_minor) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[c.tenantId,c.unitId,co,randomUUID(),id,eventRef,kind,n]);
 return read(tx,c,id);
}
export function saasLicenseRoute(method:string,resource:string,id:string|undefined,action:string|undefined,queryParams:URLSearchParams):ModuleCommand|null{
 if(!saasLicenseResources.has(resource))return null;if(queryParams.size)fail(400,'Unexpected query');if(id)uuid(id,'id');
 const authorize=async(tx:Tx)=>{await company(tx);};
 if(method==='GET'&&!action)return{write:false,fields:[],status:200,authorize,run:(tx,c)=>read(tx,c,id)};
 if(method==='POST'&&!id&&!action)return{write:true,fields:['calculationId'],status:201,authorize,run:create};
 if(method==='POST'&&id&&action==='payment')return{write:true,fields:['eventRef','kind','amountMinor'],status:200,authorize,run:(tx,c,x)=>payment(tx,c,id,x)};
 return null;
}
