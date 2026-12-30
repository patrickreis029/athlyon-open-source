import test from 'node:test';
import assert from 'node:assert/strict';
import {startLocalApi} from './server.ts';

test('local contract policy: capacity, immutable snapshots, schedule and entry-limit safeguards',async t=>{
  const app=await startLocalApi({port:0});t.after(()=>app.close());
  const addr=app.server.address();assert(addr&&typeof addr!=='string');
  const base='http://127.0.0.1:'+addr.port;
  const a='/api/v1/tenants/'+app.ids.tenantId+'/units/'+app.ids.unitId;
  const other='/api/v1/tenants/'+app.ids.tenantId+'/units/'+app.ids.secondUnitId;
  const dev='/dev/tenants/'+app.ids.tenantId+'/units/'+app.ids.unitId+'/payment-events';
  type Options={method?:string;payload?:unknown;key?:string;version?:number;session?:string};
  async function req(path:string,{method='GET',payload,key,version,session='demo-a-owner'}:Options={}) {
    const headers:Record<string,string>={'x-demo-session':session};
    if(key) headers['idempotency-key']=key;
    if(version!==undefined) headers['if-match']='"'+version+'"';
    if(payload!==undefined) headers['content-type']='application/json';
    const r=await fetch(base+path,{method,headers,...(payload!==undefined?{body:JSON.stringify(payload)}:{})});
    return {status:r.status,body:await r.json()};
  }
  const ok=(r:{status:number;body:any},status:number)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
  const post=(path:string,payload:unknown,key:string,session='demo-a-owner')=>req(path,{method:'POST',payload,key,session});
  const patch=(path:string,payload:unknown,key:string,version:number,session='demo-a-owner')=>req(path,{method:'PATCH',payload,key,version,session});
  const planInput={name:'Contrato limitado',priceMinor:12500,currency:'BRL',period:'monthly',contractType:'recurring',maxEnrollments:1};
  assert.equal((await post(a+'/plans',{...planInput,entryLimit:2},'invalid-pair')).status,400);
  assert.equal((await post(a+'/plans',{...planInput,scheduleDays:[1,1]},'invalid-days')).status,400);
  assert.equal((await post(a+'/plans',{...planInput,scheduleStart:'22:00',scheduleEnd:'06:00'},'overnight')).status,400);
  assert.equal((await post(a+'/plans',planInput,'role-denial','demo-a-reception')).status,403);
  let plan=ok(await post(a+'/plans',planInput,'plan'),201);
  assert.equal(plan.maxEnrollments,1);
  assert.equal(plan.seatsAvailable,1);
  assert.equal(plan.contractType,'recurring');
  assert.equal(plan.entryLimit,null);
  assert.equal((await req(other+'/plans/'+plan.id)).status,404);
  const student=app.ids.studentId;
  let first=ok(await post(a+'/enrollments',{studentId:student,planId:plan.id,planVersion:plan.version},'first'),201);
  assert.equal(first.policySnapshot.priceMinor,12500);
  assert.equal(first.policySnapshot.maxEnrollments,1);
  assert.equal(ok(await req(a+'/plans/'+plan.id),200).seatsAvailable,0);
  assert.equal((await post(a+'/enrollments',{studentId:student,planId:plan.id,planVersion:plan.version},'full')).status,409);
  const oldVersion=plan.version;
  plan=ok(await patch(a+'/plans/'+plan.id,{priceMinor:13500,contractType:'fixed_term',entryLimit:2,entryPeriod:'week'},'policy-update',plan.version),200);
  assert.equal(plan.priceMinor,13500);
  assert.equal(plan.entryPeriod,'week');
  assert.equal((await patch(a+'/plans/'+plan.id,{priceMinor:1},'stale',oldVersion)).status,412);
  const sameFirst=ok(await req(a+'/enrollments/'+first.id),200);
  assert.deepEqual(sameFirst.policySnapshot,first.policySnapshot);
  async function pay(enrollment:any,suffix:string) {
    const contract=ok(await req(a+'/contracts'),200).items.find((x:any)=>x.enrollmentId===enrollment.id);
    ok(await post(a+'/contracts/'+contract.id+'/sign',{acceptanceRef:'fixture-'+suffix},'sign-'+suffix),200);
    const invoice=ok(await post(a+'/invoices',{enrollmentId:enrollment.id,dueDate:'2027-01-10'},'invoice-'+suffix),201);
    ok(await post(dev,{invoiceId:invoice.id,eventId:'confirmed-'+suffix,type:'confirmed'},'pay-'+suffix),200);
    return invoice;
  }
  assert.equal((await pay(first,'first')).amountMinor,12500);
  assert.equal(ok(await req(a+'/students/'+student+'/access-state'),200).allowed,true);
  first=ok(await req(a+'/enrollments/'+first.id),200);
  ok(await req(a+'/enrollments/'+first.id+'/cancel',{method:'POST',payload:{},key:'cancel-first',version:first.version}),200);
  assert.equal(ok(await req(a+'/plans/'+plan.id),200).seatsAvailable,1);
  const next=ok(await post(a+'/enrollments',{studentId:student,planId:plan.id,planVersion:plan.version},'next'),201);
  assert.equal(next.policySnapshot.entryLimit,2);
  assert.equal(next.policySnapshot.priceMinor,13500);
  assert.equal((await pay(next,'next')).amountMinor,13500);
  let state=ok(await req(a+'/students/'+student+'/access-state'),200);
  assert.equal(state.allowed,true);
  assert.equal(state.synthetic,true);
  const usage=state.enrollments.find((e:any)=>e.id===next.id).usage;
  assert.deepEqual(usage,{source:'synthetic_local',count:0,limit:2,period:'week',remaining:2});
  // A paid member with schedule-only policy on a day other than the fixture
  // day remains ineligible. No usage or physical entry is recorded.
  const weekday=new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:'America/Sao_Paulo'}).format(new Date());
  const today=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(weekday)+1;
  const excluded= today===7?1:today+1;
  const scheduled=ok(await post(a+'/plans',{name:'Horário limitado',priceMinor:1500,currency:'BRL',period:'daily',scheduleDays:[excluded],scheduleStart:'08:00',scheduleEnd:'18:00'},'scheduled'),201);
  const scheduledEnrollment=ok(await post(a+'/enrollments',{studentId:student,planId:scheduled.id,planVersion:scheduled.version},'enroll-schedule'),201);
  await pay(scheduledEnrollment,'schedule');
  state=ok(await req(a+'/students/'+student+'/access-state'),200);
  const policyRow=state.enrollments.find((e:any)=>e.id===scheduledEnrollment.id);
  assert.equal(policyRow.scheduleAllowed,false);
  assert.equal(policyRow.entitlements[0].eligible,false);
});
