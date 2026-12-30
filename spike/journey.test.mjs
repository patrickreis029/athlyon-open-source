import test from 'node:test';
import assert from 'node:assert/strict';
import {FinanceSpike} from './finance.mjs';
import {createAccessModel} from './access.mjs';

// Integration fixture only: explicit, trusted mapping of a subscription to a
// person and unit. Not a production auth boundary, event bus, or atomic outbox.
// No hardware, PSP, external identity, network, or real payment is involved.
test('synthetic journey: enrollment, payment, scoped access decision, independent passage, refund', () => {
  const finance = new FinanceSpike();
  const access = createAccessModel();
  const date = '2027-01-15';
  const now = Date.parse(date);
  const expiresAt = Date.parse('2027-02-01');
  const unitId = 'unit-1';
  const otherUnit = 'unit-2';
  const personId = 'person-1';
  const credential = 'fixture-credential';
  const subscriptionId = 'student-1';
  const invoiceId = 'invoice-1';
  const projected = new Map();
  const mapping = new Map();
  for (const tenantId of ['academy-a','academy-b']) {
    finance.createSubscription({
      tenantId,id:subscriptionId,kind:'student',subjectId:personId,start:'2027-01-01',end:'2027-02-01'
    });
    finance.createInvoice({
      tenantId,id:invoiceId,subscriptionId,amount:12000,due:'2027-01-10',
      start:'2027-01-01',end:'2027-02-01'
    });
    access.registerIdentity({tenantId,unitId,credential,personId});
    access.registerIdentity({tenantId,unitId:otherUnit,credential,personId});
    mapping.set(tenantId,{tenantId,unitId,personId,subscriptionId});
  }
  function project(tenantId) {
    const m = mapping.get(tenantId);
    if (!m) throw new Error('unmapped fixture tenant');
    const entitlement = finance.studentAccess({tenantId,subscriptionId:m.subscriptionId,date});
    const previous = projected.get(tenantId);
    const state = entitlement.allowed ? 'active' :
      previous?.state === 'active' || previous?.state === 'revoked' ? 'revoked' : 'pending';
    if (previous?.state === state) return previous;
    const right = {tenantId:m.tenantId,unitId:m.unitId,personId:m.personId,
      state,version:(previous?.version ?? 0)+1,expiresAt};
    access.putRight(right);
    projected.set(tenantId,right);
    return right;
  }
  const request = (tenantId,requestId,unit=unitId) =>
    access.decide({tenantId,unitId:unit,credential,requestId,now});
  const payEvent = (overrides={}) => finance.applyEvent({
    tenantId:'academy-a',provider:'synthetic-psp',eventId:'payment-event-1',paymentId:'payment-1',
    invoiceId,type:'payment.pending',amount:12000,...overrides
  });

  assert.equal(project('academy-a').state,'pending');
  assert.equal(project('academy-b').state,'pending');
  assert.equal(request('academy-a','before').state,'denied');

  payEvent();
  assert.equal(project('academy-a').version,1);
  assert.equal(request('academy-a','payment-pending').state,'denied');

  const confirmed = {eventId:'payment-event-2',type:'payment.confirmed'};
  payEvent(confirmed);
  assert.equal(finance.invoice({tenantId:'academy-a',invoiceId,date}).status,'paid');
  assert.equal(project('academy-a').version,2);
  assert.equal(payEvent(confirmed).applied,false);
  assert.equal(project('academy-a').version,2);
  assert.equal(request('academy-a','after-confirmation').state,'authorized');
  assert.equal(request('academy-a','other-unit',otherUnit).state,'denied');
  assert.equal(request('academy-b','other-tenant').state,'denied');
  assert.equal(finance.invoice({tenantId:'academy-b',invoiceId,date}).net,0);

  // Authorization is not proof of physical passage or presence.
  assert.equal(access.listPresences({tenantId:'academy-a',unitId}).length,0);
  access.recordDelivery({tenantId:'academy-a',unitId,requestId:'after-confirmation',state:'received',at:now+1});
  assert.equal(access.listPresences({tenantId:'academy-a',unitId}).length,0);
  const passage = {tenantId:'academy-a',unitId,sourceId:'synthetic-sensor',
    eventId:'passage-1',requestId:'after-confirmation',state:'confirmed',direction:'entry',at:now+2};
  assert.equal(access.recordPassage(passage).duplicate,false);
  assert.equal(access.recordPassage(passage).duplicate,true);
  assert.equal(access.listPresences({tenantId:'academy-a',unitId}).length,1);
  assert.equal(access.listPresences({tenantId:'academy-b',unitId}).length,0);

  payEvent({eventId:'refund-event-1',type:'payment.refund',refundId:'refund-1',refundAmount:12000});
  assert.equal(finance.invoice({tenantId:'academy-a',invoiceId,date}).net,0);
  const revoked = project('academy-a');
  assert.equal(revoked.state,'revoked');
  assert.equal(revoked.version,3);
  assert.equal(access.revocationStatus({tenantId:'academy-a',unitId,personId}).state,'pending');
  assert.equal(request('academy-a','after-refund').state,'denied');
  assert.equal(request('academy-b','still-isolated').state,'denied');
  assert.equal(access.listPresences({tenantId:'academy-a',unitId}).length,1);
  // Historical passage stays recorded; revocation is not retroactive deletion.
  // Acknowledgement is synthetic; no physical device is contacted.
  access.acknowledgeRevocation({tenantId:'academy-a',unitId,personId,version:revoked.version});
  assert.equal(access.revocationStatus({tenantId:'academy-a',unitId,personId}).state,'acknowledged');
});
