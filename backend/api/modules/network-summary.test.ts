import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDb,seedDemo} from '../../db/index.mjs';
import {startLocalApi} from '../server.ts';
import {networkSummary} from './network-summary.ts';

test('HTTP network owner comparison: distinct people, financial separation, date boundaries, isolation',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'athlyon-network-test-'));
  const db=await createDb({dataDir:folder});const ids=await seedDemo(db);
  const anchor={tenantId:ids.tenantId,actorId:ids.actorId,unitId:ids.unitId};
  try{
    // Register one existing identity in both units; never duplicate the person.
    await db.withContext({tenantId:ids.tenantId,actorId:ids.actorId},tx=>tx.query('INSERT INTO student_unit(tenant_id,student_id,unit_id) VALUES($1,$2,$3)',[ids.tenantId,ids.studentId,ids.secondUnitId]));
    await assert.rejects(()=>db.withContext({tenantId:ids.tenantId,actorId:ids.receptionActorId},tx=>networkSummary(tx,{...anchor,actorId:ids.receptionActorId},'2027-01-01','2027-01-31')),/owner authorization/);
    await assert.rejects(()=>db.withContext(anchor,tx=>networkSummary(tx,anchor,'2027-01-01','2027-01-31')),/owner authorization/);
    // Separate timezone to ensure per-unit cash calendar, not UTC.
    await db.query("UPDATE unit SET timezone='America/Manaus' WHERE tenant_id=$1 AND id=$2",[ids.tenantId,ids.secondUnitId]);
  }finally{await db.close();}
  const app=await startLocalApi({port:0,dataDir:folder});
  t.after(async()=>{await app.close();await rm(folder,{recursive:true,force:true})});
  const address=app.server.address();assert(address&&typeof address!=='string');
  const base='http://127.0.0.1:'+address.port;
  const unit=(tenant:string,id:string)=>'/api/v1/tenants/'+tenant+'/units/'+id;
  const a=unit(ids.tenantId,ids.unitId),b=unit(ids.tenantId,ids.secondUnitId),other=unit(ids.otherTenantId,ids.otherUnitId);
  const q='/network-summary?start=2027-01-01&end=2027-01-31';
  async function call(path:string,payload?:unknown,session='demo-a-owner',method=payload===undefined?'GET':'POST'){
    const headers={'x-demo-session':session,'content-type':'application/json','idempotency-key':randomUUID()};
    const r=await fetch(base+path,{method,headers,...(payload===undefined?{}:{body:JSON.stringify(payload)})});
    return {status:r.status,body:await r.json()};
  }
  const ok=(r:any,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
  const post=async(path:string,payload:unknown,session='demo-a-owner',status=201)=>ok(await call(path,payload,session),status);
  const initial=ok(await call(a+q));assert.equal(initial.units.length,2);
  assert.deepEqual(initial.totals.students,{registered:1,active:0,activeEnrollments:0});
  assert.equal(initial.units.reduce((n:number,u:any)=>n+u.students.registered,0),2);
  assert.equal(initial.totals.invoiceBilling.issuedMinor,0);
  assert.equal((await call(a+q,undefined,'demo-a-reception')).status,403);
  assert.equal((await call(a+q,undefined,'demo-a-finance')).status,403);
  assert.equal((await call(a+q,undefined,'demo-b-owner')).status,404);
  assert.equal((await call(a+q,{},'demo-a-owner')).status,404);
  assert.equal((await call(a+'/network-summary?start=2027-02-01&end=2027-01-31')).status,400);
  assert.equal((await call(a+q+'&start=2027-01-01')).status,400);

  const studentB=await post(b+'/students',{name:'Aluno fictício Norte'});
  const planA=ok(await call(a+'/plans/'+ids.planId));
  const planB=await post(b+'/plans',{name:'Plano B',priceMinor:12300,currency:'BRL',period:'monthly'});
  // HTTP single-unit enrollment creation normally requires a home-unit identity.
  // Keep cross-link registration distinct and test multiple active plans in A.
  const makeInvoice=async(path:string,studentId:string,plan:any,dueDate:string)=>{
    const e=await post(path+'/enrollments',{studentId,planId:plan.id,planVersion:plan.version});
    const contract=ok(await call(path+'/contracts')).items.find((r:any)=>r.enrollmentId===e.id);
    await post(path+'/contracts/'+contract.id+'/sign',{acceptanceRef:'fixture'},'demo-a-owner',200);
    return post(path+'/invoices',{enrollmentId:e.id,dueDate});
  };
  const i1=await makeInvoice(a,ids.studentId,planA,'2027-01-01');
  const i2=await makeInvoice(a,ids.studentId,planA,'2027-01-31');
  const i3=await makeInvoice(b,studentB.id,planB,'2027-02-01');
  const payment=async(unitId:string,id:string,type:string)=>post('/dev/tenants/'+ids.tenantId+'/units/'+unitId+'/payment-events',{invoiceId:id,eventId:randomUUID(),type},'demo-a-owner',200);
  await payment(ids.unitId,i1.id,'confirmed');
  await payment(ids.unitId,i2.id,'confirmed');
  await payment(ids.secondUnitId,i3.id,'confirmed');
  const acc=await post(a+'/finance-accounts',{name:'Banco teste',kind:'bank'});
  await post(a+'/finance-invoice-settlements',{invoiceId:i1.id,accountId:acc.id,feeMinor:100});
  await post(b+'/finance-obligations',{direction:'receivable',label:'Manual Norte',category:'Serviço',amountMinor:2000,competenceOn:'2027-01-01',dueOn:'2027-02-01'});
  await post(other+'/finance-obligations',{direction:'receivable',label:'Outro tenant',category:'Serviço',amountMinor:7777,competenceOn:'2027-01-01',dueOn:'2027-01-01'},'demo-b-owner');
  const wide='/network-summary?start=2020-01-01&end=2030-12-31';
  const report=ok(await call(a+q));
  assert.equal(report.synthetic,true);assert.equal(report.scope,'tenant_network');assert.equal(report.currency,'BRL');
  assert.deepEqual(report.totals.students,{registered:2,active:2,activeEnrollments:3});
  assert.equal(report.units.reduce((n:number,u:any)=>n+u.students.registered,0),3);
  assert.equal(report.totals.invoiceBilling.issuedMinor,19800);
  assert.equal(report.totals.invoiceBilling.paidMinor,19800);
  assert.equal(report.totals.paymentStatus.confirmedMinor,19800);
  assert.equal(report.totals.manualCompetence.revenueMinor,2000);
  assert.equal(report.units.find((u:any)=>u.unitId===ids.secondUnitId).invoiceBilling.issuedMinor,0);
  const broad=ok(await call(b+wide));
  assert.equal(broad.totals.invoiceBilling.paidMinor,32100);
  assert.equal(broad.totals.cash.inflowMinor,9800);assert.equal(broad.totals.cash.feeMinor,100);
  assert.deepEqual(broad.units.map((u:any)=>u.unitId).sort(),[ids.unitId,ids.secondUnitId].sort());
  await payment(ids.unitId,i1.id,'refund');
  await post(a+'/finance-invoice-settlements/'+i1.id+'/refund',{});
  const refund=ok(await call(a+wide));
  assert.equal(refund.totals.invoiceBilling.refundedMinor,9900);
  assert.equal(refund.totals.paymentStatus.refundedMinor,9900);
  assert.equal(refund.totals.cash.outflowMinor,9900);assert.equal(refund.totals.cash.netMinor,-100);
  assert.equal(refund.totals.students.activeEnrollments,2);
  const separate=ok(await call(other+q,undefined,'demo-b-owner'));
  assert.equal(separate.totals.manualCompetence.revenueMinor,7777);
  assert.equal(separate.totals.students.registered,1);
});

test('DB snapshot deduplicates active cross-unit identity, uses unit civil dates, revocation denies',async t=>{
  const db=await createDb({allowDevDomain:true});t.after(()=>db.close());const ids=await seedDemo(db);
  const c={tenantId:ids.tenantId,actorId:ids.actorId,unitId:ids.unitId};
  const {create,signed}=await import('../domain.ts');
  const {syntheticPayment}=await import('../payment.ts');
  const {unitId,...scope}=c;
  const c2={...c,unitId:ids.secondUnitId};
  const summary=()=>db.withContext(scope,tx=>networkSummary(tx,c,'2027-01-01','2027-01-01'));
  await db.withContext(scope,tx=>tx.query('INSERT INTO student_unit(tenant_id,student_id,unit_id) VALUES($1,$2,$3)',[c.tenantId,ids.studentId,c2.unitId]));
  await db.query("UPDATE unit SET timezone='America/Manaus' WHERE tenant_id=$1 AND id=$2",[c.tenantId,c2.unitId]);
  const plan2=await db.withContext(c2,tx=>create(tx,c2,'plans',{name:'Segundo plano',priceMinor:10100,currency:'BRL',period:'monthly'}));
  for(const [context,planId] of [[c,ids.planId],[c2,plan2.id]] as const){
    const enrollment=randomUUID(),contract=randomUUID();
    await db.withContext(context,async tx=>{
      await tx.query('INSERT INTO enrollment(id,tenant_id,unit_id,student_id,plan_id,plan_version) VALUES($1,$2,$3,$4,$5,1)',[enrollment,c.tenantId,context.unitId,ids.studentId,planId]);
      await tx.query('INSERT INTO contract(id,tenant_id,unit_id,enrollment_id,template_version) VALUES($1,$2,$3,$4,1)',[contract,c.tenantId,context.unitId,enrollment]);
    });
    await db.withDomainContext(context,tx=>signed(tx,context,contract,{acceptanceRef:'fixture'}));
    const invoice=await db.withContext(context,tx=>create(tx,context,'invoices',{enrollmentId:enrollment,dueDate:'2027-01-01'}));
    await db.withDomainContext(context,tx=>syntheticPayment(tx,context,{invoiceId:invoice.id,eventId:randomUUID(),type:'confirmed'}));
    // Same UTC timestamp, different civil day in the two units.
    const account=randomUUID(),obligation=randomUUID();
    await db.withContext(context,async tx=>{
      await tx.query("INSERT INTO finance_account(tenant_id,unit_id,id,name,kind) VALUES($1,$2,$3,'Demo bank','bank')",[c.tenantId,context.unitId,account]);
      await tx.query("INSERT INTO finance_obligation(tenant_id,unit_id,id,direction,label,category,amount_minor,competence_on,due_on) VALUES($1,$2,$3,'receivable','Demo','Demo',100,'2027-01-01','2027-01-01')",[c.tenantId,context.unitId,obligation]);
    });
    // Controlled synthetic fixture date; not an app write or a bypass of normal guards.
    await db.query("INSERT INTO finance_posting(tenant_id,unit_id,id,account_id,kind,direction,amount_minor,gross_minor,obligation_id,posted_at) VALUES($1,$2,$3,$4,'obligation_settlement','in',100,100,$5,'2027-01-01 03:30:00+00')",[c.tenantId,context.unitId,randomUUID(),account,obligation]);
  }
  const result=await summary();
  assert.deepEqual(result.totals.students,{registered:1,active:1,activeEnrollments:2});
  assert.equal(result.units.reduce((s,u)=>s+u.students.active,0),2);
  assert.equal(result.totals.invoiceBilling.paidMinor,20000);
  assert.equal(result.totals.cash.inflowMinor,100);
  assert.equal(result.units.find(u=>u.unitId===c2.unitId)?.cash.inflowMinor,0);
  assert.equal(result.totals.manualCompetence.revenueMinor,200);
  // Real owner lifecycle action archives the identity while preserving
  // nominal active enrollment rows and their financial history.
  const {manageStudent}=await import('../lifecycle.ts');
  const {get}=await import('../domain.ts');
  const existing=await db.withContext(c,tx=>get(tx,c,'students',ids.studentId));
  await db.withContext(c,tx=>manageStudent(tx,c,ids.studentId,'archive',{},existing.version));
  const archived=await summary();
  assert.deepEqual(archived.totals.students,{registered:0,active:0,activeEnrollments:0});
  assert.equal(archived.units.every(u=>u.students.activeEnrollments===0),true);
  assert.equal(archived.totals.invoiceBilling.paidMinor,20000);
  assert.equal(archived.totals.cash.inflowMinor,100);
  const rawActive=await db.withContext(scope,tx=>tx.query("SELECT count(*)::int AS count FROM enrollment WHERE tenant_id=$1 AND status='active'",[c.tenantId]));
  assert.equal(rawActive.rows[0].count,2);
  // Disabled live owner cannot use old session scope.
  await db.query('UPDATE principal SET enabled=false WHERE id=$1',[ids.actorId]);
  await assert.rejects(summary);
});
