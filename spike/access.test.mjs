import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccessModel} from './access.mjs';

const a = {tenantId:'fixture-tenant-A',unitId:'fixture-unit-A'};
const b = {tenantId:'fixture-tenant-B',unitId:'fixture-unit-A'};
const other = {tenantId:a.tenantId,unitId:'fixture-unit-B'};
const credential='synthetic-token';
const right = {...a,personId:'fixture-student',state:'active',version:1,expiresAt:100};
const request = {...a,requestId:'synthetic-request',credential,now:10};
const passage = {...a,sourceId:'fake-sensor',eventId:'event-1',requestId:request.requestId,
  state:'confirmed',direction:'entry',at:11};
function setup() {
  const m=createAccessModel();
  m.registerIdentity({...a,credential,personId:right.personId});
  m.putRight(right);
  return m;
}
test('admission, delivery and physical evidence are independent',()=>{
  const m=setup();
  assert.equal(m.decide(request).state,'authorized');
  m.recordDelivery({...a,requestId:request.requestId,state:'received',at:10});
  assert.equal(m.listPresences(a).length,0);
  assert.ok(m.recordPassage(passage).presence);
  assert.equal(m.listPresences(a).length,1);
});
test('event replay is idempotent; conflicting duplicate never silently accepted',()=>{
  const m=setup();
  m.decide(request);
  assert.equal(m.recordPassage(passage).duplicate,false);
  assert.equal(m.recordPassage(passage).duplicate,true);
  assert.equal(m.listPresences(a).length,1);
  assert.throws(()=>m.recordPassage({...passage,at:12}),/conflict/);
  assert.throws(()=>m.recordPassage({...passage,eventId:'event-2'}),/settled/);
  assert.equal(m.listPresences(a).length,1);
});
test('unknown passage is not presence; subsequent confirmed evidence is distinct',()=>{
  const m=setup();
  m.decide(request);
  assert.equal(m.recordPassage({...passage,state:'unknown'}).presence,null);
  assert.equal(m.listPresences(a).length,0);
  assert.ok(m.recordPassage({...passage,eventId:'event-2',at:12}).presence);
});
test('confirmed exit is not an entry presence',()=>{
  const m=setup();
  m.decide(request);
  assert.equal(m.recordPassage({...passage,direction:'exit'}).presence,null);
  assert.equal(m.listPresences(a).length,0);
});
test('tenant and unit are both mandatory scope boundaries',()=>{
  const m=setup();
  assert.equal(m.decide({...request,...b}).state,'denied');
  assert.equal(m.decide({...request,...other}).state,'denied');
  m.decide(request);
  assert.throws(()=>m.recordPassage({...passage,...b}),/outside/);
  assert.throws(()=>m.recordDelivery({...other,requestId:request.requestId,state:'received',at:10}),/matching/);
  m.recordPassage(passage);
  assert.equal(m.listPresences(b).length,0);
  assert.equal(m.listPresences(other).length,0);
  assert.equal(m.listPresences(a).length,1);
});
test('identity alone does not imply entitlement; expired and revoked rights deny online',()=>{
  const m=createAccessModel();
  m.registerIdentity({...a,credential,personId:right.personId});
  assert.equal(m.decide(request).state,'denied');
  m.putRight({...right,expiresAt:11});
  assert.equal(m.decide({...request,requestId:'expired',now:11}).state,'denied');
  m.putRight({...right,state:'revoked',version:2});
  assert.equal(m.decide({...request,requestId:'revoked'}).state,'denied');
});
test('offline revocation uncertainty is explicit and policy expiry is enforced',()=>{
  const m=setup();
  m.installSyntheticOfflinePolicy({...a,version:1,expiresAt:25,rightsSnapshot:[right]});
  m.putRight({...right,state:'revoked',version:2});
  assert.equal(m.revocationStatus({...a,personId:right.personId}).state,'pending');
  assert.equal(m.decide({...request,mode:'offline'}).reason,'cached-right-revocations-may-be-pending');
  assert.equal(m.decide({...request,requestId:'central'}).state,'denied');
  assert.equal(m.decide({...request,requestId:'expired-policy',now:25,mode:'offline'}).state,'indeterminate');
  m.installSyntheticOfflinePolicy({...a,version:2,expiresAt:50,rightsSnapshot:[{...right,state:'revoked',version:2}]});
  m.acknowledgeRevocation({...a,personId:right.personId,version:2});
  assert.equal(m.revocationStatus({...a,personId:right.personId}).state,'acknowledged');
  assert.equal(m.decide({...request,requestId:'revoked-local',now:26,mode:'offline'}).state,'denied');
});
test('offline policy rejects rights of another tenant or unit',()=>{
  const m=setup();
  assert.throws(()=>m.installSyntheticOfflinePolicy({...b,version:1,expiresAt:20,rightsSnapshot:[right]}),/scope mismatch/);
  assert.throws(()=>m.installSyntheticOfflinePolicy({...other,version:1,expiresAt:20,rightsSnapshot:[right]}),/scope mismatch/);
});
test('request replay yields original decision; conflicting reuse rejected',()=>{
  const m=setup();
  assert.deepEqual(m.decide(request),m.decide(request));
  assert.throws(()=>m.decide({...request,now:11}),/request conflict/);
});
test('emergency egress is outside admission logic; no hardware instructions',()=>{
  const m=createAccessModel();
  const result=m.decide({...request,credential:'unknown',purpose:'emergency-egress',mode:'offline'});
  assert.equal(result.state,'not-applicable');
  assert.equal(result.reason,'egress-independent-of-saas');
  assert.equal(m.listPresences(a).length,0);
  assert.throws(()=>m.recordDelivery({...a,requestId:request.requestId,state:'received',at:10}),/matching/);
});
