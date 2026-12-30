// Owner-only local financial cashbook. All actions record synthetic facts;
// no external payments, bank calls, fiscal issuance or credentials.
import {randomUUID} from 'node:crypto';
import type {Context,Tx,Row} from '../domain.ts';
import {fail,string,uuid} from '../http.ts';

export type FinanceRoute={write:boolean;fields:string[];status:number;run:(tx:Tx,context:Context,input:Record<string,unknown>)=>Promise<unknown>};
export const financeResources=new Set(['finance-accounts','finance-obligations','finance-cash-sessions','finance-postings','finance-recurrences','finance-reports','finance-invoice-settlements','finance-reconciliation']);
const scope=(c:Context)=>[c.tenantId,c.unitId];
const date=(v:unknown)=>v instanceof Date?v.toISOString():String(v);
const day=(v:unknown,label:string)=>{
  const s=string(v,label,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s) fail(400,'Invalid '+label);
  return s;
};
const cents=(v:unknown,label='amountMinor',zero=false)=>{
  if(!Number.isSafeInteger(v)||Number(v)<(zero?0:1)||Number(v)>100000000) fail(400,'Invalid '+label);
  return Number(v);
};
const total=(v:unknown)=>{
  const n=Number(v??0);
  if(!Number.isSafeInteger(n)) fail(409,'Report exceeds safe numeric range');
  return n;
};
const one=(rows:Row[])=>rows[0]??fail(404,'Finance record not found');
const kind=(v:unknown,name:string,opts:string[])=>{const s=string(v,name);if(!opts.includes(s)) fail(400,'Invalid '+name);return s;};
const accounts=(r:Row)=>({id:r.id,name:r.name,kind:r.kind,balanceMinor:total(r.balance),createdAt:date(r.created_at)});
const obligations=(r:Row)=>{
  const amount=total(r.amount_minor),settled=total(r.settled);
  return {id:r.id,direction:r.direction,label:r.label,category:r.category,amountMinor:amount,settledMinor:settled,balanceMinor:amount-settled,
    competenceOn:date(r.competence_on).slice(0,10),dueOn:date(r.due_on).slice(0,10),recurrenceId:r.recurrence_id,
    status:r.cancelled_at?'cancelled':settled===amount?'settled':settled>0?'partial':r.overdue?'overdue':'open',createdAt:date(r.created_at)};
};
const sessions=(r:Row)=>({id:r.id,accountId:r.account_id,openingCountMinor:total(r.opening_count_minor),closingCountMinor:r.closing_count_minor==null?null:total(r.closing_count_minor),
  expectedClosingMinor:r.closed_at?total(r.expected_closing_minor):total(r.opening_count_minor)+total(r.net),
  discrepancyMinor:r.closed_at?total(r.closing_count_minor)-total(r.expected_closing_minor):null,status:r.closed_at?'closed':'open',openedAt:date(r.opened_at),closedAt:r.closed_at?date(r.closed_at):null});
const postings=(r:Row)=>({id:r.id,accountId:r.account_id,cashSessionId:r.cash_session_id,kind:r.kind,direction:r.direction,amountMinor:total(r.amount_minor),grossMinor:total(r.gross_minor),feeMinor:total(r.fee_minor),obligationId:r.obligation_id,invoiceId:r.invoice_id,reversalOf:r.reversal_of,postedAt:date(r.posted_at),reconciled:Boolean(r.reconciled)});
const recurrences=(r:Row)=>({id:r.id,direction:r.direction,label:r.label,category:r.category,amountMinor:total(r.amount_minor),monthlyDay:r.monthly_day,startsOn:date(r.starts_on).slice(0,10),endsOn:date(r.ends_on).slice(0,10),status:r.revoked_at?'revoked':'active'});
const reconciliations=(r:Row)=>({id:r.id,postingId:r.posting_id,statementRef:r.statement_ref,amountMinor:total(r.amount_minor),direction:r.direction,statementOn:date(r.statement_on).slice(0,10),createdAt:date(r.created_at)});
const serializers:Record<string,(r:Row)=>unknown>={'finance-accounts':accounts,'finance-obligations':obligations,'finance-cash-sessions':sessions,'finance-postings':postings,'finance-recurrences':recurrences,'finance-reconciliation':reconciliations};
const selects:Record<string,string>={
  'finance-accounts':"SELECT a.*, (SELECT coalesce(sum(CASE direction WHEN 'in' THEN amount_minor ELSE -amount_minor END),0) FROM finance_posting p WHERE p.tenant_id=a.tenant_id AND p.unit_id=a.unit_id AND p.account_id=a.id) AS balance FROM finance_account a",
  'finance-obligations':"SELECT o.*, o.due_on < ((now() AT TIME ZONE (SELECT timezone FROM unit WHERE tenant_id=o.tenant_id AND id=o.unit_id))::date) AS overdue,(SELECT coalesce(sum(CASE kind WHEN 'obligation_settlement' THEN amount_minor ELSE -amount_minor END),0) FROM finance_posting p WHERE p.tenant_id=o.tenant_id AND p.unit_id=o.unit_id AND p.obligation_id=o.id) AS settled FROM finance_obligation o",
  'finance-cash-sessions':"SELECT s.*, (SELECT coalesce(sum(CASE direction WHEN 'in' THEN amount_minor ELSE -amount_minor END),0) FROM finance_posting p WHERE p.tenant_id=s.tenant_id AND p.unit_id=s.unit_id AND p.cash_session_id=s.id) AS net FROM finance_cash_session s",
  'finance-postings':"SELECT p.*,EXISTS(SELECT 1 FROM finance_reconciliation r WHERE r.tenant_id=p.tenant_id AND r.unit_id=p.unit_id AND r.posting_id=p.id) AS reconciled FROM finance_posting p",
  'finance-recurrences':"SELECT * FROM finance_recurrence",
  'finance-reconciliation':"SELECT * FROM finance_reconciliation",
};
async function list(tx:Tx,c:Context,resource:string,id?:string) {
  const query=selects[resource];
  if(!query) fail(404,'Unknown finance resource');
  if(id) return serializers[resource](one((await tx.query(query+' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),id])).rows));
  const rows=(await tx.query(query+' WHERE tenant_id=$1 AND unit_id=$2 ORDER BY id LIMIT 101',scope(c))).rows;
  if(rows.length>100) fail(409,'Local fixture list exceeds limit');
  return {items:rows.map(serializers[resource]),page:{nextCursor:null}};
}
const createFields:Record<string,string[]>={
  'finance-accounts':['name','kind'],
  'finance-obligations':['direction','label','category','amountMinor','competenceOn','dueOn'],
  'finance-cash-sessions':['accountId','openingCountMinor'],
  'finance-recurrences':['direction','label','category','amountMinor','monthlyDay','startsOn','endsOn'],
  'finance-reconciliation':['postingId','statementRef','amountMinor','direction','statementOn'],
  'finance-invoice-settlements':['invoiceId','accountId','feeMinor']
};
const postFields=['accountId','cashSessionId','amountMinor'];
const obligationInput=(x:Record<string,unknown>)=>[kind(x.direction,'direction',['payable','receivable']),string(x.label,'label',150),string(x.category,'category',80),cents(x.amountMinor)];
async function createEntry(tx:Tx,c:Context,r:string,x:Record<string,unknown>) {
  const id=randomUUID();const prefix=[...scope(c),id];
  if(r==='finance-accounts') await tx.query('INSERT INTO finance_account(tenant_id,unit_id,id,name,kind) VALUES($1,$2,$3,$4,$5)',[...prefix,string(x.name,'name',100),kind(x.kind,'kind',['cash','bank'])]);
  else if(r==='finance-obligations') await tx.query('INSERT INTO finance_obligation(tenant_id,unit_id,id,direction,label,category,amount_minor,competence_on,due_on) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[...prefix,...obligationInput(x),day(x.competenceOn,'competenceOn'),day(x.dueOn,'dueOn')]);
  else if(r==='finance-cash-sessions') await tx.query('INSERT INTO finance_cash_session(tenant_id,unit_id,id,account_id,opening_count_minor) VALUES($1,$2,$3,$4,$5)',[...prefix,uuid(x.accountId,'accountId'),cents(x.openingCountMinor,'openingCountMinor',true)]);
  else if(r==='finance-recurrences') {
    const d=Number(x.monthlyDay),start=day(x.startsOn,'startsOn'),end=day(x.endsOn,'endsOn');
    if(!Number.isInteger(x.monthlyDay)||d<1||d>31||end<start) fail(400,'Invalid recurrence calendar');
    await tx.query('INSERT INTO finance_recurrence(tenant_id,unit_id,id,direction,label,category,amount_minor,monthly_day,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[...prefix,...obligationInput(x),d,start,end]);
  } else if(r==='finance-reconciliation') {
    const ref=string(x.statementRef,'statementRef',85);
    if(!/^DEMO-[A-Z0-9_-]{1,80}$/.test(ref)) fail(400,'Use synthetic DEMO- statement reference');
    await tx.query('INSERT INTO finance_reconciliation(tenant_id,unit_id,id,posting_id,statement_ref,amount_minor,direction,statement_on) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [...prefix,uuid(x.postingId,'postingId'),ref,cents(x.amountMinor),kind(x.direction,'direction',['in','out']),day(x.statementOn,'statementOn')]);
  } else if(r==='finance-invoice-settlements') {
    const invoiceId=uuid(x.invoiceId,'invoiceId'),accountId=uuid(x.accountId,'accountId'),fee=cents(x.feeMinor,'feeMinor',true);
    const invoice=one((await tx.query('SELECT amount_minor,status FROM invoice WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),invoiceId])).rows);
    const gross=total(invoice.amount_minor);
    if(invoice.status!=='paid'||fee>=gross||gross<=0) fail(409,'Paid positive invoice and valid fee required');
    await tx.query("INSERT INTO finance_posting(tenant_id,unit_id,id,account_id,kind,direction,amount_minor,gross_minor,fee_minor,invoice_id) VALUES($1,$2,$3,$4,'invoice_settlement','in',$5,$6,$7,$8)",[...prefix,accountId,gross-fee,gross,fee,invoiceId]);
    return list(tx,c,'finance-postings',id);
  } else fail(404,'Finance command unavailable');
  return list(tx,c,r,id);
}
async function command(tx:Tx,c:Context,r:string,id:string,a:string,x:Record<string,unknown>) {
  const prefix=[...scope(c),id];
  if(r==='finance-obligations'&&a==='cancel') {
    const result=await tx.query('UPDATE finance_obligation SET cancelled_at=now() WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND cancelled_at IS NULL RETURNING id',prefix);
    if(!result.rows.length) fail(409,'Obligation unavailable for cancellation');
    return list(tx,c,r,id);
  }
  if(r==='finance-obligations'&&a==='settle') {
    const o=await list(tx,c,r,id) as ReturnType<typeof obligations>;
    const amount=cents(x.amountMinor);
    if(o.status==='cancelled'||amount>o.balanceMinor) fail(409,'Amount exceeds open balance');
    const postingId=randomUUID();
    await tx.query("INSERT INTO finance_posting(tenant_id,unit_id,id,account_id,cash_session_id,kind,direction,amount_minor,gross_minor,obligation_id) VALUES($1,$2,$3,$4,$5,'obligation_settlement',$6,$7,$7,$8)",
      [...scope(c),postingId,uuid(x.accountId,'accountId'),x.cashSessionId==null?null:uuid(x.cashSessionId,'cashSessionId'),o.direction==='receivable'?'in':'out',amount,id]);
    return list(tx,c,'finance-postings',postingId);
  }
  if(r==='finance-postings'&&a==='reverse') {
    const o=await list(tx,c,r,id) as ReturnType<typeof postings>;
    if(o.kind!=='obligation_settlement') fail(409,'Only a manual settlement can be reversed here');
    const postingId=randomUUID();
    await tx.query("INSERT INTO finance_posting(tenant_id,unit_id,id,account_id,cash_session_id,kind,direction,amount_minor,gross_minor,obligation_id,reversal_of) VALUES($1,$2,$3,$4,$5,'obligation_reversal',$6,$7,$7,$8,$9)",
      [...scope(c),postingId,o.accountId,x.cashSessionId==null?null:uuid(x.cashSessionId,'cashSessionId'),o.direction==='in'?'out':'in',o.amountMinor,o.obligationId,id]);
    return list(tx,c,r,postingId);
  }
  if(r==='finance-invoice-settlements'&&a==='refund') {
    // id is invoice ID, not posting ID. Refund is cash outflow only after
    // financial fixture confirmed refund and a prior recorded settlement.
    const original=one((await tx.query("SELECT * FROM finance_posting WHERE tenant_id=$1 AND unit_id=$2 AND invoice_id=$3 AND kind='invoice_settlement'",prefix)).rows);
    const postingId=randomUUID();
    await tx.query("INSERT INTO finance_posting(tenant_id,unit_id,id,account_id,kind,direction,amount_minor,gross_minor,invoice_id) VALUES($1,$2,$3,$4,'invoice_refund','out',$5,$5,$6)",[...scope(c),postingId,original.account_id,total(original.gross_minor),id]);
    return list(tx,c,'finance-postings',postingId);
  }
  if(r==='finance-cash-sessions'&&a==='close') {
    const result=await tx.query('UPDATE finance_cash_session SET closed_at=now(),closing_count_minor=$4 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND closed_at IS NULL RETURNING id',[...prefix,cents(x.closingCountMinor,'closingCountMinor',true)]);
    if(!result.rows.length) fail(409,'Cash session unavailable for closing');
    return list(tx,c,r,id);
  }
  if(r==='finance-recurrences'&&a==='revoke') {
    const result=await tx.query('UPDATE finance_recurrence SET revoked_at=now() WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND revoked_at IS NULL RETURNING id',prefix);
    if(!result.rows.length) fail(409,'Recurrence unavailable for revocation');
    return list(tx,c,r,id);
  }
  if(r==='finance-recurrences'&&a==='generate') {
    const month=string(x.month,'month',7);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail(400,'Invalid month');
    const cycle=day(month+'-01','month');
    const existing=(await tx.query('SELECT id FROM finance_obligation WHERE tenant_id=$1 AND unit_id=$2 AND recurrence_id=$3 AND cycle_month=$4',[...prefix,cycle])).rows[0];
    if(existing) return list(tx,c,'finance-obligations',existing.id);
    const rec=await list(tx,c,r,id) as ReturnType<typeof recurrences>;
    if(rec.status!=='active') fail(409,'Recurrence revoked');
    const due=date(one((await tx.query('SELECT finance_due($1::date,$2) AS due',[cycle,rec.monthlyDay])).rows).due).slice(0,10);
    if(due<rec.startsOn||due>rec.endsOn) fail(409,'Occurrence outside recurrence calendar');
    const obligationId=randomUUID();
    await tx.query('INSERT INTO finance_obligation(tenant_id,unit_id,id,direction,label,category,amount_minor,competence_on,due_on,recurrence_id,cycle_month) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$8)',
      [...scope(c),obligationId,rec.direction,rec.label,rec.category,rec.amountMinor,cycle,due,id]);
    return list(tx,c,'finance-obligations',obligationId);
  }
  fail(404,'Finance command unavailable');
}
async function report(tx:Tx,c:Context,start:string,end:string) {
  if(start>end) fail(400,'Invalid report period');
  const args=[...scope(c),start,end];
  const cash=one((await tx.query("SELECT coalesce(sum(CASE direction WHEN 'in' THEN amount_minor ELSE 0 END),0) AS inflow,coalesce(sum(CASE direction WHEN 'out' THEN amount_minor ELSE 0 END),0) AS outflow,coalesce(sum(fee_minor),0) AS fees FROM finance_posting WHERE tenant_id=$1 AND unit_id=$2 AND (posted_at AT TIME ZONE (SELECT timezone FROM unit WHERE tenant_id=$1 AND id=$2))::date BETWEEN $3 AND $4",args)).rows);
  const competence=one((await tx.query("SELECT coalesce(sum(CASE direction WHEN 'receivable' THEN amount_minor ELSE 0 END),0) AS revenue,coalesce(sum(CASE direction WHEN 'payable' THEN amount_minor ELSE 0 END),0) AS expense FROM finance_obligation WHERE tenant_id=$1 AND unit_id=$2 AND cancelled_at IS NULL AND competence_on BETWEEN $3 AND $4",args)).rows);
  // Exact categories from non-cancelled obligations only. Do not allocate
  // invoice billing or cash postings to these nominal competence groups.
  const grouped=(await tx.query("SELECT category,count(*) AS obligation_count,coalesce(sum(CASE direction WHEN 'receivable' THEN amount_minor ELSE 0 END),0) AS revenue,coalesce(sum(CASE direction WHEN 'payable' THEN amount_minor ELSE 0 END),0) AS expense FROM finance_obligation WHERE tenant_id=$1 AND unit_id=$2 AND cancelled_at IS NULL AND competence_on BETWEEN $3 AND $4 GROUP BY category ORDER BY category LIMIT 501",args)).rows;
  if(grouped.length>500) fail(409,'Manual competence category report exceeds local limit');
  const manualCategoryBreakdown=grouped.map(row=>{const revenueMinor=total(row.revenue),expenseMinor=total(row.expense);return {category:row.category,obligationCount:total(row.obligation_count),revenueMinor,expenseMinor,netMinor:total(revenueMinor-expenseMinor)}});
  if(total(manualCategoryBreakdown.reduce((sum,row)=>sum+row.revenueMinor,0))!==total(competence.revenue)||total(manualCategoryBreakdown.reduce((sum,row)=>sum+row.expenseMinor,0))!==total(competence.expense)) fail(409,'Manual category report not reconciled');
  const billing=one((await tx.query("SELECT coalesce(sum(amount_minor),0) AS issued,coalesce(sum(CASE WHEN status='paid' THEN amount_minor ELSE 0 END),0) AS paid FROM invoice WHERE tenant_id=$1 AND unit_id=$2 AND status NOT IN('cancelled','refunded') AND due_on BETWEEN $3 AND $4",args)).rows);
  return {synthetic:true,start,end,cash:{inflowMinor:total(cash.inflow),outflowMinor:total(cash.outflow),netMinor:total(cash.inflow)-total(cash.outflow),feeMinor:total(cash.fees)},manualCompetence:{revenueMinor:total(competence.revenue),expenseMinor:total(competence.expense),netMinor:total(competence.revenue)-total(competence.expense)},invoiceBilling:{issuedMinor:total(billing.issued),paidMinor:total(billing.paid)},manualCategoryBreakdown,limitations:'Manual competence and invoice billing are separate; no full DRE or formal accounting. Synthetic cash postings only.'};
}
const actions:Record<string,Record<string,string[]>>={
  'finance-obligations':{cancel:[],settle:postFields},'finance-postings':{reverse:['cashSessionId']},
  'finance-cash-sessions':{close:['closingCountMinor']},'finance-recurrences':{generate:['month'],revoke:[]},
  'finance-invoice-settlements':{refund:[]}
};
export function financeRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):FinanceRoute|null {
  if(!financeResources.has(resource)) return null;
  if(id) uuid(id,'id');
  if(method==='GET'&&resource==='finance-reports'&&!id&&!action) {
    if([...query.keys()].length!==2||!query.has('start')||!query.has('end')) fail(400,'Expected start and end report dates');
    const start=day(query.get('start'),'start'),end=day(query.get('end'),'end');
    return {write:false,fields:[],status:200,run:(tx,c)=>report(tx,c,start,end)};
  }
  if([...query.keys()].length) fail(400,'Unexpected finance query');
  if(method==='GET'&&!action&&selects[resource]) return {write:false,fields:[],status:200,run:(tx,c)=>list(tx,c,resource,id)};
  if(method==='POST'&&!id&&!action&&createFields[resource]) return {write:true,fields:createFields[resource],status:201,run:(tx,c,x)=>createEntry(tx,c,resource,x)};
  if(method==='POST'&&id&&action&&actions[resource]?.[action]) return {write:true,fields:actions[resource][action],status:['settle','reverse','generate','refund'].includes(action)?201:200,run:(tx,c,x)=>command(tx,c,resource,id,action,x)};
  return null;
}
