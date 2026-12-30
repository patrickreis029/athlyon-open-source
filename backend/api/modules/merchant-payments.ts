// Local-only student payment operations. Not PSP processing or SaaS billing.
import {randomUUID} from 'node:crypto';
import type {Context,Tx,Row} from '../domain.ts';
import {fail,string,uuid,money} from '../http.ts';
import type {FinanceRoute} from './finance.ts';
export const merchantPaymentResources=new Set(['merchantpay-accounts','merchantpay-terminals','merchantpay-orders','merchantpay-quotes']);
const tables:Record<string,string>={'merchantpay-accounts':'merchantpay_account','merchantpay-terminals':'merchantpay_terminal','merchantpay-orders':'merchantpay_order','merchantpay-quotes':'merchantpay_quote'};
const scope=(c:Context)=>[c.tenantId,c.unitId];
const one=(r:Row[])=>r[0]??fail(404,'Merchant payment fixture not found');
const choose=(v:unknown,n:string,values:string[])=>{const s=string(v,n,40);if(!values.includes(s))fail(400,'Invalid '+n);return s;};
const ref=(v:unknown,n:string)=>{const s=string(v,n,85);if(!/^DEMO-[A-Z0-9_-]{1,80}$/.test(s))fail(400,'Synthetic DEMO- reference required');return s;};
const amount=(v:unknown)=>{const n=money(v);if(n===0)fail(400,'Positive amount required');return n;};
const stamp=(v:unknown)=>v instanceof Date?v.toISOString():String(v);
const accountDto=(r:Row)=>({id:r.id,unitId:r.unit_id,companyId:r.company_id,provider:r.provider,channel:r.channel,isDefault:r.is_default,accountRef:r.account_ref,readiness:r.readiness,createdAt:stamp(r.created_at),synthetic:true});
const terminalDto=(r:Row)=>({id:r.id,accountId:r.account_id,terminalRef:r.terminal_ref,enabled:r.enabled,createdAt:stamp(r.created_at),synthetic:true});
const outcomeDto=(r:Row)=>({id:r.id,eventRef:r.event_ref,outcome:r.outcome,createdAt:stamp(r.created_at),synthetic:true});
const receiptDto=(r:Row)=>({id:r.id,receiptRef:r.receipt_ref,amountMinor:r.amount_minor,createdAt:stamp(r.created_at),synthetic:true});
const bounded=(v:unknown,n:string,max:number)=>{if(!Number.isSafeInteger(v)||Number(v)<0||Number(v)>max)fail(400,'Invalid '+n);return Number(v);};
const quoteDto=(r:Row)=>{const fee=Math.floor((r.sample_amount_minor*r.basis_points+5000)/10000)+r.fixed_minor;return {id:r.id,accountId:r.account_id,quoteRef:r.quote_ref,method:r.method,basisPoints:r.basis_points,fixedMinor:r.fixed_minor,payoutDays:r.payout_days,sampleAmountMinor:r.sample_amount_minor,estimatedFeeMinor:fee,estimatedNetMinor:r.sample_amount_minor-fee,createdAt:stamp(r.created_at),source:'manual_hypothetical',synthetic:true};};
async function lookup(tx:Tx,c:Context,t:string,id:string){return one((await tx.query('SELECT * FROM '+t+' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),id])).rows);}
async function orderDto(tx:Tx,c:Context,r:Row){
 const args=[...scope(c),r.id];
 const events=(await tx.query('SELECT * FROM merchantpay_outcome WHERE tenant_id=$1 AND unit_id=$2 AND order_id=$3 ORDER BY created_at DESC,id DESC LIMIT 101',args)).rows.map(outcomeDto);
 if(events.length>100)fail(409,'Local event history limit reached');
 const rr=(await tx.query('SELECT * FROM merchantpay_receipt WHERE tenant_id=$1 AND unit_id=$2 AND order_id=$3',args)).rows[0];
 return {id:r.id,accountId:r.account_id,terminalId:r.terminal_id,orderRef:r.order_ref,amountMinor:r.amount_minor,currency:'BRL',method:r.method,status:events[0]?.outcome??'pending',reconciliationStatus:rr?'matched_fixture':'unmatched',events,receipt:rr?receiptDto(rr):null,createdAt:stamp(r.created_at),synthetic:true};
}
async function dto(tx:Tx,c:Context,t:string,r:Row){return t==='merchantpay_account'?accountDto(r):t==='merchantpay_terminal'?terminalDto(r):t==='merchantpay_quote'?quoteDto(r):orderDto(tx,c,r);}
async function read(tx:Tx,c:Context,t:string,id?:string){
 if(id)return dto(tx,c,t,await lookup(tx,c,t,id));
 const rows=(await tx.query('SELECT * FROM '+t+' WHERE tenant_id=$1 AND unit_id=$2 ORDER BY created_at DESC,id DESC LIMIT 101',scope(c))).rows;
 if(rows.length>100)fail(409,'Local list limit reached');
 const items=[];for(const row of rows)items.push(await dto(tx,c,t,row));
 return {synthetic:true,items,page:{nextCursor:null}};
}
async function create(tx:Tx,c:Context,t:string,x:Record<string,unknown>){
 const id=randomUUID();
 if(t==='merchantpay_account'){
  const provider=choose(x.provider,'provider',['stone','pagarme','cielo','getnet','rede','mercadopago','pagbank','asaas','vindi','stripe','efi']);
  const channel=choose(x.channel,'channel',['online','in_person']);
  const company=one((await tx.query('SELECT company_id FROM unit WHERE tenant_id=$1 AND id=$2',scope(c))).rows);
  await tx.query('INSERT INTO merchantpay_account(tenant_id,unit_id,id,company_id,provider,channel,account_ref) VALUES($1,$2,$3,$4,$5,$6,$7)',[...scope(c),id,company.company_id,provider,channel,ref(x.accountRef,'accountRef')]);
 }else if(t==='merchantpay_terminal'){
  const account=await lookup(tx,c,'merchantpay_account',uuid(x.accountId,'accountId'));
  if(account.channel!=='in_person')fail(409,'Only in-person accounts may have terminal fixtures');
  await tx.query('INSERT INTO merchantpay_terminal(tenant_id,unit_id,id,account_id,terminal_ref) VALUES($1,$2,$3,$4,$5)',[...scope(c),id,account.id,ref(x.terminalRef,'terminalRef')]);
 }else if(t==='merchantpay_quote'){
  const account=await lookup(tx,c,'merchantpay_account',uuid(x.accountId,'accountId'));
  await tx.query('INSERT INTO merchantpay_quote(tenant_id,unit_id,id,account_id,quote_ref,method,basis_points,fixed_minor,payout_days,sample_amount_minor) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[...scope(c),id,account.id,ref(x.quoteRef,'quoteRef'),choose(x.method,'method',['credit','debit','pix']),bounded(x.basisPoints,'basisPoints',10000),money(x.fixedMinor),bounded(x.payoutDays,'payoutDays',365),amount(x.sampleAmountMinor)]);
 }else{
  const terminal=await lookup(tx,c,'merchantpay_terminal',uuid(x.terminalId,'terminalId'));
  if(!terminal.enabled)fail(409,'Terminal fixture disabled');
  await tx.query('INSERT INTO merchantpay_order(tenant_id,unit_id,id,account_id,terminal_id,order_ref,amount_minor,method) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[...scope(c),id,terminal.account_id,terminal.id,ref(x.orderRef,'orderRef'),amount(x.amountMinor),choose(x.method,'method',['credit','debit','pix'])]);
 }
 return read(tx,c,t,id);
}
async function command(tx:Tx,c:Context,t:string,id:string,a:string,x:Record<string,unknown>){
 const row=await lookup(tx,c,t,id);
 const args=[...scope(c),id];
 if(a==='readiness')await tx.query('UPDATE merchantpay_account SET readiness=$4 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...args,choose(x.status,'status',['not_started','local_checklist','awaiting_homologation'])]);
 else if(a==='default'){
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[c.tenantId+':'+c.unitId+':'+row.channel]);
  await tx.query('UPDATE merchantpay_account SET is_default=false WHERE tenant_id=$1 AND unit_id=$2 AND channel=$3 AND is_default', [...scope(c),row.channel]);
  await tx.query('UPDATE merchantpay_account SET is_default=true WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',args);
 }else if(a==='disable'){
  if(row.enabled)await tx.query('UPDATE merchantpay_terminal SET enabled=false WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',args);
 }else {
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[c.tenantId+':'+id]);
  const order=await orderDto(tx,c,row);
  if(a==='outcome'){
   const eventRef=ref(x.eventRef,'eventRef'),outcome=choose(x.outcome,'outcome',['confirmed','declined','ambiguous']);
   const existing=order.events.find(e=>e.eventRef===eventRef);
   if(existing){if(existing.outcome!==outcome)fail(409,'Conflicting event reference');return order;}
   if(order.events.length>=100)fail(409,'Local event history limit reached');
   if(order.status==='confirmed'||order.status==='declined')fail(409,'Terminal outcome cannot change');
   await tx.query('INSERT INTO merchantpay_outcome(tenant_id,unit_id,id,order_id,event_ref,outcome) VALUES($1,$2,$3,$4,$5,$6)',[...scope(c),randomUUID(),id,eventRef,outcome]);
  }else{
   const receiptRef=ref(x.receiptRef,'receiptRef'),amountMinor=amount(x.amountMinor);
   if(order.receipt){if(order.receipt.receiptRef===receiptRef&&order.receipt.amountMinor===amountMinor)return order;fail(409,'Receipt already reconciled');}
   if(order.status!=='confirmed'||order.amountMinor!==amountMinor)fail(409,'Exact confirmed fixture receipt required');
   await tx.query('INSERT INTO merchantpay_receipt(tenant_id,unit_id,id,order_id,receipt_ref,amount_minor) VALUES($1,$2,$3,$4,$5,$6)',[...scope(c),randomUUID(),id,receiptRef,amountMinor]);
  }
 }
 return read(tx,c,t,id);
}
export function merchantPaymentRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):FinanceRoute|null{
 if(!merchantPaymentResources.has(resource))return null;
 if([...query.keys()].length)fail(400,'Unexpected query');
 if(id)uuid(id,'id');
 const t=tables[resource];
 if(method==='GET'&&!action)return {write:false,fields:[],status:200,run:(tx,c)=>read(tx,c,t,id)};
 if(method==='POST'&&!id&&!action){const fields=t==='merchantpay_account'?['provider','channel','accountRef']:t==='merchantpay_terminal'?['accountId','terminalRef']:t==='merchantpay_quote'?['accountId','quoteRef','method','basisPoints','fixedMinor','payoutDays','sampleAmountMinor']:['terminalId','orderRef','amountMinor','method'];return {write:true,fields,status:201,run:(tx,c,x)=>create(tx,c,t,x)};}
 const allowed:Record<string,Record<string,string[]>>={merchantpay_quote:{},merchantpay_account:{readiness:['status'],default:[]},merchantpay_terminal:{disable:[]},merchantpay_order:{outcome:['eventRef','outcome'],reconcile:['receiptRef','amountMinor']}};
 if(method==='POST'&&id&&action&&Object.hasOwn(allowed[t],action))return {write:true,fields:allowed[t][action],status:200,run:(tx,c,x)=>command(tx,c,t,id,action,x)};
 return null;
}
