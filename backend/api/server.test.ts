import test from 'node:test';
import assert from 'node:assert/strict';
import {startLocalApi} from './server.ts';
import {createDb} from '../db/index.mjs';

// Match PostgreSQL UTC calendar month arithmetic (clamp to last day).
function monthEnd(start:string) {
  const result=new Date(start);
  const originalDay=result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth()+2,0);
  result.setUTCDate(Math.min(originalDay,result.getUTCDate()));
  return result.valueOf();
}
test('calendar policy fixture: compare expected month-end clamping with PostgreSQL',async t=>{
  const db=await createDb(); t.after(()=>db.close());
  for(const [input,expected] of [['2027-01-31T12:30:00.000Z','2027-02-28T12:30:00.000Z'],
    ['2028-01-31T12:30:00.000Z','2028-02-29T12:30:00.000Z']]) {
    const result=await db.query("SELECT ($1::timestamptz+interval '1 month') AS expiry",[input]);
    assert.equal(monthEnd(input),Date.parse(expected));
    assert.equal(Date.parse(String(result.rows[0].expiry)),Date.parse(expected));
  }
});

test('real local HTTP + PGlite: enroll, sign, invoice, replay and refund',async t=>{
  const app=await startLocalApi({port:0});
  t.after(()=>app.close());
  const address=app.server.address();
  assert(address&&typeof address!=='string');
  assert.equal(address.address,'127.0.0.1');
  const base='http://127.0.0.1:'+address.port;
  const a='/api/v1/tenants/'+app.ids.tenantId+'/units/'+app.ids.unitId;
  const b='/api/v1/tenants/'+app.ids.otherTenantId+'/units/'+app.ids.otherUnitId;
  const dev='/dev/tenants/'+app.ids.tenantId+'/units/'+app.ids.unitId+'/payment-events';
  async function request(path:string,{method='GET',payload,key,session='demo-a-owner'}:{method?:string;payload?:unknown;key?:string;session?:string}={}) {
    const headers:Record<string,string>={'x-demo-session':session};
    if(key) headers['idempotency-key']=key;
    if(payload!==undefined) headers['content-type']='application/json';
    const response=await fetch(base+path,{method,headers,...(payload!==undefined?{body:JSON.stringify(payload)}:{})});
    return {status:response.status,contentType:response.headers.get('content-type'),body:await response.json()};
  }
  const post=(path:string,payload:unknown,key='key-default',session='demo-a-owner')=>request(path,{method:'POST',payload,key,session});
  const success=(result:{status:number;body:any},status:number)=>{assert.equal(result.status,status,JSON.stringify(result.body));return result.body;};
  assert.deepEqual((await request('/api/v1/health')).body,{status:'available'});
  const invalid=await request(a+'/students',{session:'invalid'});
  assert.equal(invalid.status,401);
  assert.match(invalid.contentType??'',/^application\/problem\+json/);
  assert.equal(invalid.body.status,401);
  assert.equal(invalid.body.code,'fixture_session_required'); 
  assert(invalid.body.traceId);
  assert.equal((await request(b+'/students')).status,404);
  assert.equal((await request(a+'/students',{session:'demo-b-owner'})).status,404);
  assert.equal((await post(a+'/plans',{name:'Not permitted',priceMinor:10000,currency:'BRL',period:'monthly'},'denied','demo-a-reception')).status,403);
  const studentData={name:'Aluno sintético HTTP',memberRef:'HTTP-1'};
  const student=success(await post(a+'/students',studentData,'student-key','demo-a-reception'),201);
  assert.equal(student.name,studentData.name);
  assert.deepEqual(success(await post(a+'/students',studentData,'student-key','demo-a-reception'),201),student);
  assert.equal((await post(a+'/students',{...studentData,name:'outro'},'student-key','demo-a-reception')).status,409);
  assert.equal((await request(b+'/students/'+student.id,{session:'demo-b-owner'})).status,404);
  const plan=success(await post(a+'/plans',{name:'Plano sintético HTTP',priceMinor:12000,currency:'BRL',period:'monthly'},'plan-key'),201);
  const enrollment=success(await post(a+'/enrollments',{studentId:student.id,planId:plan.id,planVersion:plan.version},'enroll-key','demo-a-reception'),201);
  assert.equal(enrollment.status,'pending_contract');
  assert.equal((await post(a+'/invoices',{enrollmentId:enrollment.id,dueDate:'2027-01-10'},'premature')).status,409);
  const contracts=success(await request(a+'/contracts'),200);
  const contract=contracts.items.find((x:any)=>x.enrollmentId===enrollment.id);
  assert(contract);
  const signed=success(await post(a+'/contracts/'+contract.id+'/sign',{acceptanceRef:'fixture-explicit-acceptance'},'sign'),200);
  assert.equal(signed.status,'signed');
  const invoice=success(await post(a+'/invoices',{enrollmentId:enrollment.id,dueDate:'2027-01-10'},'invoice-key','demo-a-finance'),201);
  assert.equal(invoice.amountMinor,12000);
  assert.equal(invoice.status,'open');
  const rights=async()=>success(await request(a+'/entitlements'),200).items.find((x:any)=>x.enrollmentId===enrollment.id);
  const pendingRight=await rights();
  assert.equal(pendingRight.status,'pending');
  const event={invoiceId:invoice.id,eventId:'evt-pending',type:'pending'};
  assert.equal((await post(dev,{...event,amount:1},'payment')).status,400);
  assert.equal((await post(dev,event,'payment','demo-a-reception')).status,403);
  success(await post(dev,event),200);
  assert.equal((await rights()).status,'pending');
  const confirmed={invoiceId:invoice.id,eventId:'evt-confirmed',type:'confirmed'};
  const paid=success(await post(dev,confirmed),200);
  assert.equal(paid.invoice.status,'paid');
  assert.equal(success(await post(dev,confirmed),200).duplicate,true);
  const activatedRight=await rights();
  assert.equal(activatedRight.status,'active');
  assert(Date.parse(activatedRight.validFrom)>Date.parse(pendingRight.validFrom));
  assert.equal(Date.parse(activatedRight.validUntil),monthEnd(activatedRight.validFrom));
  assert.equal(success(await request(a+'/enrollments/'+enrollment.id),200).status,'active');
  success(await post(dev,{...event,eventId:'evt-late'}),200);
  assert.deepEqual(await rights(),activatedRight);
  assert.equal(success(await post(dev,{...event,eventId:'evt-refund',type:'refund'}),200).invoice.status,'refunded');
  assert.equal((await rights()).status,'revoked');
  const another=success(await post(a+'/enrollments',{studentId:student.id,planId:plan.id,planVersion:plan.version},'enroll-another'),201);
  const secondContract=success(await request(a+'/contracts'),200).items.find((x:any)=>x.enrollmentId===another.id);
  success(await post(a+'/contracts/'+secondContract.id+'/sign',{acceptanceRef:'fixture-acceptance-second'},'sign-another'),200);
  const secondInvoice=success(await post(a+'/invoices',{enrollmentId:another.id,dueDate:'2027-01-10'},'second-invoice'),201);
  const earlyRefund={invoiceId:secondInvoice.id,eventId:'early-refund',type:'refund'};
  assert.equal(success(await post(dev,earlyRefund),200).invoice.status,'open');
  assert.equal(success(await post(dev,{...earlyRefund,eventId:'confirmed-late',type:'confirmed'}),200).invoice.status,'refunded');
  const secondRight=success(await request(a+'/entitlements'),200).items.find((x:any)=>x.enrollmentId===another.id);
  assert.equal(secondRight.status,'revoked');
  assert.equal((await post(dev,{...earlyRefund,type:'pending'})).status,409);

  assert.equal((await request(a+'/students?limit=1')).status,200);
  assert.equal((await request(a+'/unknown')).status,404);
});
test('local fixture API refuses production',async()=>{
  const original=process.env.NODE_ENV;
  try{process.env.NODE_ENV='production';await assert.rejects(()=>startLocalApi({port:0}),/forbidden in production/);}
  finally{if(original===undefined) delete process.env.NODE_ENV;else process.env.NODE_ENV=original;}
});
