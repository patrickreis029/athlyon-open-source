import test from 'node:test';
import assert from 'node:assert/strict';
import {startLocalApi} from './server.ts';
test('agenda through local HTTP: owner setup, reception reservation, scope and replay',async t=>{
 const app=await startLocalApi({port:0});t.after(()=>app.close());
 const address=app.server.address();assert(address&&typeof address!=='string');
 const base='http://127.0.0.1:'+address.port;
 const a='/api/v1/tenants/'+app.ids.tenantId+'/units/'+app.ids.unitId;
 const b='/api/v1/tenants/'+app.ids.otherTenantId+'/units/'+app.ids.otherUnitId;
 const a2='/api/v1/tenants/'+app.ids.tenantId+'/units/'+app.ids.secondUnitId;
 async function call(path:string,payload?:object,key?:string,session='demo-a-owner'){
 const r=await fetch(base+path,{method:payload?'POST':'GET',headers:{'x-demo-session':session,...(payload?{'content-type':'application/json','idempotency-key':key!}:{})},...(payload?{body:JSON.stringify(payload)}:{})});return{status:r.status,body:await r.json()};}
 function ok(r:any,status:number){assert.equal(r.status,status,JSON.stringify(r.body));return r.body}
 const m=ok(await call(a+'/agenda-modalities',{name:'Modalidade HTTP'},'modality'),201);
 assert.deepEqual(ok(await call(a+'/agenda-modalities',{name:'Modalidade HTTP'},'modality'),201),m);
 assert.equal((await call(a+'/agenda-modalities',{name:'Outra'},'modality')).status,409);
 assert.equal((await call(a+'/agenda-rooms',{name:'Proibida',capacity:1},'bad','demo-a-reception')).status,403);
 const room=ok(await call(a+'/agenda-rooms',{name:'Sala HTTP',capacity:1},'room'),201);
 const cls=ok(await call(a+'/agenda-classes',{name:'Turma HTTP',modalityId:m.id,roomId:room.id,capacity:1},'class'),201);
 const startsAt=new Date(Date.now()+3600000).toISOString(),endsAt=new Date(Date.now()+7200000).toISOString();
 const s=ok(await call(a+'/agenda-sessions',{classId:cls.id,startsAt,endsAt},'session'),201);
 const person=ok(await call(a+'/students',{name:'Outra pessoa fictícia',memberRef:'AGENDA-HTTP'},'student','demo-a-reception'),201);
 const reserve=(studentId:string,key:string)=>call(a+'/agenda-reservations',{sessionId:s.id,studentId},key,'demo-a-reception');
 const [r1,r2]=await Promise.all([reserve(app.ids.studentId,'first'),reserve(person.id,'second')]);
 const bookings=[ok(r1,201),ok(r2,201)];
 assert.equal(bookings.filter(x=>x.state==='booked').length,1);
 assert.equal(bookings.filter(x=>x.state==='waiting').length,1);
 const booked=bookings.find(x=>x.state==='booked'),waiting=bookings.find(x=>x.state==='waiting');
 assert.deepEqual(ok(await reserve(booked.studentId,booked.studentId===app.ids.studentId?'first':'second'),201),booked);
 assert.equal((await call(a+'/agenda-reservations',{sessionId:s.id,studentId:app.ids.otherStudentId},'wrong','demo-a-reception')).status,404);
 assert.equal(ok(await call(b+'/agenda-sessions',undefined,undefined,'demo-b-owner'),200).items.length,0);
 assert.equal(ok(await call(a2+'/agenda-sessions'),200).items.length,0);
 assert.equal((await call(b+'/agenda-sessions/'+s.id)).status,404);
 assert.equal((await call(a+'/agenda-sessions/'+s.id+'/cancel',{},'not-owner','demo-a-reception')).status,403);
 assert.equal(ok(await call(a+'/agenda-reservations/'+booked.id+'/cancel',{},'cancel','demo-a-reception'),200).state,'cancelled');
 assert.equal(ok(await call(a+'/agenda-reservations/'+waiting.id),200).state,'booked');
 assert.equal(ok(await call(a+'/agenda-sessions/'+s.id+'/cancel',{},'cancel-session'),200).status,'cancelled');
 assert.equal(ok(await call(a+'/agenda-reservations/'+waiting.id),200).state,'cancelled');
});
