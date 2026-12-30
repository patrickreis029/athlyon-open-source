import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startLocalApi} from './server.ts';
test('owner operations: live unit indicators, atomic synthetic import, event outbox and local delivery receipts',async()=>{
 const app=await startLocalApi({port:0});
 try{
 const addr=app.server.address();assert.ok(addr&&typeof addr!=='string');const root='http://127.0.0.1:'+addr.port;
 const session='demo-a-owner';const sessionData=await (await fetch(root+'/dev/session',{headers:{'x-demo-session':session}})).json();
 const {tenantId,unitIds}=sessionData;const route=(unit:string)=>root+'/api/v1/tenants/'+tenantId+'/units/'+unit;
 const uri=route(unitIds[0]);
 async function call(path:string,method='GET',payload?:Record<string,unknown>,key=randomUUID(),label=session,base=uri){
  const r=await fetch(base+'/'+path,{method,headers:{'x-demo-session':label,...(payload?{'content-type':'application/json','idempotency-key':key}:{})},...(payload?{body:JSON.stringify(payload)}:{})});
  return {status:r.status,value:await r.json()};
 }
 const initial=await call('operations-overview');assert.equal(initial.status,200);
 assert.equal(initial.value.synthetic,true);assert.ok(Number.isInteger(initial.value.studentsRegistered));
 const invalid=await call('operations-imports','POST',{rows:[{name:'Real Person',memberRef:'PII-01'}]});assert.equal(invalid.status,400);
 const dup=await call('operations-imports','POST',{rows:[{name:'Aluno Exemplo A',memberRef:'DEMO-DUP'},{name:'Aluno Exemplo B',memberRef:'DEMO-DUP'}]});
 assert.equal(dup.status,201);assert.equal(dup.value.rows[1].valid,false);
 const failed=await call('operations-imports/'+dup.value.id+'/commit','POST',{});assert.equal(failed.status,409);
 const afterFail=await call('operations-overview');assert.equal(afterFail.value.studentsRegistered,initial.value.studentsRegistered);
 const batch=await call('operations-imports','POST',{rows:[{name:'Aluno Exemplo Import A',memberRef:'DEMO-IMP-A'},{name:'Aluno Exemplo Import B',memberRef:'DEMO-IMP-B'}]});
 assert.equal(batch.status,201);assert.ok(batch.value.rows.every((x:{valid:boolean})=>x.valid));
 const key=randomUUID(),commit=await call('operations-imports/'+batch.value.id+'/commit','POST',{},key);assert.equal(commit.status,200);assert.equal(commit.value.imported.length,2);
 const replay=await call('operations-imports/'+batch.value.id+'/commit','POST',{},key);assert.deepEqual(replay,commit);
 const after=await call('operations-overview');assert.equal(after.value.studentsRegistered,initial.value.studentsRegistered+2);
 const cross=await call('operations-imports/'+batch.value.id,'GET',undefined,randomUUID(),session,route(unitIds[1]));assert.equal(cross.status,404);
 const staff=await call('operations-overview','GET',undefined,randomUUID(),'demo-a-reception');assert.equal(staff.status,403);
 const events=await call('operations-events');assert.ok(events.value.items.some((e:{event_type:string;entity_id:string})=>e.event_type==='student.created'&&e.entity_id===commit.value.imported[0]));
 assert.ok(events.value.items.every((e:Record<string,unknown>)=>!Object.hasOwn(e,'display_name')));
 const subscription=await call('operations-subscriptions','POST',{name:'Integração local teste',eventTypes:['student.created']});assert.equal(subscription.status,201);
 const event=events.value.items.find((e:{event_type:string;entity_id:string})=>e.event_type==='student.created'&&e.entity_id===commit.value.imported[0]);
 const delivery=await call('operations-deliveries','POST',{subscriptionId:subscription.value.id,eventId:event.id});assert.equal(delivery.status,201);assert.equal(delivery.value.status,'simulated_recorded');
 const duplicateDelivery=await call('operations-deliveries','POST',{subscriptionId:subscription.value.id,eventId:event.id});assert.equal(duplicateDelivery.status,201);assert.equal(duplicateDelivery.value.id,delivery.value.id);
 const noUrl=await call('operations-subscriptions','POST',{name:'url',eventTypes:['student.created'],url:'https://example.invalid'});assert.equal(noUrl.status,400);
 const denied=await call('operations-subscriptions/'+subscription.value.id+'/disable','POST',{});assert.equal(denied.status,200);
 const disabled=await call('operations-deliveries','POST',{subscriptionId:subscription.value.id,eventId:event.id});assert.equal(disabled.status,409);
 const history=await call('operations-deliveries');assert.equal(history.value.items.length,1);
 }finally{await app.close()}
});
