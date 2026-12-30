import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startLocalApi} from './server.ts';
test('IoT fixture HTTP owner: checklist, recibos locais idempotentes e preferência sem biometria',async()=>{
 const app=await startLocalApi({port:0});
 try{
 const addr=app.server.address();assert.ok(addr&&typeof addr!=='string');const root='http://127.0.0.1:'+addr.port;
 const label='demo-a-owner',s=await(await fetch(root+'/dev/session',{headers:{'x-demo-session':label}})).json();
 const base=(unit:string)=>root+'/api/v1/tenants/'+s.tenantId+'/units/'+unit;
 async function call(path:string,method='GET',payload?:Record<string,unknown>,key=randomUUID(),session=label,uri=base(s.unitIds[0])){
   const r=await fetch(uri+'/'+path,{method,headers:{'x-demo-session':session,...(payload?{'content-type':'application/json','idempotency-key':key}:{})},...(payload?{body:JSON.stringify(payload)}:{})});return {status:r.status,value:await r.json()};
 }
 assert.equal((await call('iot-nodes','GET',undefined,randomUUID(),'demo-a-reception')).status,403);
 assert.equal((await call('iot-nodes','POST',{kind:'gateway',alias:'DEMO-GW',modelAlias:'DEMO-MODEL',modalities:[],ip:'not permitted'})).status,400);
 const gateway=await call('iot-nodes','POST',{kind:'gateway',alias:'DEMO-GW',modelAlias:'DEMO-MODEL',modalities:[]});
 assert.equal(gateway.status,201);assert.equal(gateway.value.heartbeat_status,'not_observed');assert.equal(gateway.value.synthetic,true);
 const device=await call('iot-nodes','POST',{kind:'device',alias:'DEMO-READER',modelAlias:'DEMO-MODEL-B',gatewayId:gateway.value.id,modalities:['qr','facial','digital','rfid']});
 assert.equal(device.status,201);
 const updated=await call('iot-nodes/'+device.value.id+'/checklist','POST',{documentationReviewed:true,privacyReviewed:true,contingencyReviewed:true});
 assert.equal(updated.status,200);assert.equal(updated.value.readiness,'awaiting_homologation');
 const key=randomUUID(),path='iot-nodes/'+device.value.id+'/heartbeat';
 const beat=await call(path,'POST',{},key);assert.equal(beat.status,201);assert.equal(beat.value.kind,'local_fixture_receipt');assert.equal(beat.value.node.heartbeat_status,'fixture_recent');
 const replay=await call(path,'POST',{},key);assert.deepEqual(replay,beat);
 const history=await call('iot-heartbeats?nodeId='+device.value.id);assert.equal(history.status,200);assert.equal(history.value.items.length,1);
 assert.equal((await call('iot-nodes/'+device.value.id,'GET',undefined,randomUUID(),label,base(s.unitIds[1]))).status,404);
 assert.equal((await call('iot-nodes/'+device.value.id+'/release','POST',{})).status,404);
 const students=await call('students'),student=students.value.items[0];
 const p=await call('iot-preferences','POST',{studentId:student.id,preferredMethod:'qr'});assert.equal(p.status,200);assert.equal(p.value.alternative_method,'manual');
 assert.equal((await call('iot-preferences','POST',{studentId:student.id,preferredMethod:'facial'})).status,400);
 assert.equal((await call('iot-preferences','POST',{studentId:student.id,preferredMethod:'rfid',credential:'not permitted'})).status,400);
 const list=await call('iot-preferences');assert.equal(list.value.items[0].preferred_method,'qr');
 assert.equal((await call('iot-preferences','GET',undefined,randomUUID(),label,base(s.unitIds[1]))).value.items.length,0);
 }finally{await app.close()}
});
