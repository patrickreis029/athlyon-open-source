import test from 'node:test';
import assert from 'node:assert/strict';
import {FinanceSpike} from './finance.mjs';

const date = '2027-01-15';
const fixture = () => {
  const finance = new FinanceSpike();
  for (const tenantId of ['gym-a','gym-b']) {
    for (const [id, kind] of [['s','student'],['platform','saas']]) {
      finance.createSubscription({tenantId,id,kind,subjectId:'subject-'+id,start:'2027-01-01',end:'2027-03-01'});
      finance.createInvoice({tenantId,id:'invoice-'+id,subscriptionId:id,amount:10000,due:'2027-01-10',start:'2027-01-01',end:'2027-02-01'});
    }
  }
  const event = (overrides={}) => finance.applyEvent({
    tenantId:'gym-a',provider:'synthetic',eventId:'evt',paymentId:'pay',
    invoiceId:'invoice-s',type:'payment.confirmed',amount:10000,...overrides
  });
  const invoice = (tenantId='gym-a',invoiceId='invoice-s') => finance.invoice({tenantId,invoiceId,date});
  const access = (tenantId='gym-a',subscriptionId='s') => finance.studentAccess({tenantId,subscriptionId,date});
  return {finance,event,invoice,access};
};

test('CA-01/02: subscription and unpaid invoice grant no access', () => {
  const {access,invoice} = fixture();
  assert.equal(access().allowed,false);
  assert.equal(invoice().status,'overdue');
});

test('CA-03: confirmed money pays coverage; settlement not represented', () => {
  const {event,access,invoice} = fixture();
  event();
  assert.deepEqual(access(),{allowed:true,reason:'paid-coverage'});
  assert.equal(invoice().paid,10000);
});

test('CA-04: replay and equivalent confirmation under new event ID do not double count', () => {
  const {event,invoice} = fixture();
  event();
  for (let n=0;n<5;n++) assert.equal(event().applied,false);
  event({eventId:'another'});
  assert.equal(invoice().net,10000);
});

test('CA-05: pending after confirmation cannot reverse paid state', () => {
  const {event,invoice,access} = fixture();
  event();
  event({eventId:'late',type:'payment.pending'});
  assert.equal(invoice().status,'paid');
  assert.equal(invoice().unresolved,0);
  assert.equal(access().allowed,true);
});

test('pending alone is unresolved, grants no access', () => {
  const {event,invoice,access} = fixture();
  event({type:'payment.pending'});
  assert.equal(invoice().unresolved,1);
  assert.equal(invoice().net,0);
  assert.equal(access().allowed,false);
});

test('CA-12/20: refund before confirmation is deferred; final result equals reverse order', () => {
  const a=fixture(), b=fixture();
  const refund = {eventId:'r',type:'payment.refund',refundId:'refund1',refundAmount:2000};
  a.event(refund);
  assert.equal(a.invoice().deferredRefunds,2000);
  assert.equal(a.invoice().status,'overdue');
  a.event();
  b.event(); b.event(refund);
  assert.deepEqual(a.invoice(),b.invoice());
  assert.equal(a.invoice().net,8000);
  assert.equal(a.invoice().balance,2000);
  assert.equal(a.access().allowed,false);
});

test('refund replay with distinct event IDs and same refund ID does not duplicate adjustment', () => {
  const {event,invoice} = fixture();
  event();
  const refund = {eventId:'r',type:'payment.refund',refundId:'refund1',refundAmount:1000};
  event(refund); event({...refund,eventId:'r2'});
  assert.equal(invoice().refunded,1000);
});

test('invalid refund and conflicting event/payment ID fail without poisoning state', () => {
  const {event,invoice} = fixture();
  event();
  assert.throws(()=>event({amount:9999}),/event identity conflict/);
  assert.throws(()=>event({eventId:'other',invoiceId:'invoice-platform'}),/payment identity conflict/);
  assert.throws(()=>event({eventId:'r',type:'payment.refund',refundId:'r1',refundAmount:10001}),/refund exceeds/);
  assert.equal(invoice().net,10000);
  event({eventId:'r',type:'payment.refund',refundId:'r1',refundAmount:10000});
  assert.equal(invoice().net,0);
});

test('CA-16: matching IDs across tenants cannot attribute payments to wrong tenant', () => {
  const {event,invoice,access} = fixture();
  event();
  assert.equal(invoice('gym-b').net,0);
  assert.equal(access('gym-b').allowed,false);
  event({tenantId:'gym-b'});
  assert.equal(invoice('gym-b').net,10000);
  assert.equal(invoice('gym-a').net,10000);
  assert.throws(()=>event({tenantId:'other'}),/unknown invoice/);
});

test('CA-19: SaaS and student obligations remain separate', () => {
  const {event,access,invoice,finance} = fixture();
  event({invoiceId:'invoice-platform'});
  assert.equal(invoice('gym-a','invoice-platform').status,'paid');
  assert.equal(access('gym-a','platform').allowed,false);
  assert.equal(access().allowed,false);
  event({eventId:'student',paymentId:'studentpay'});
  finance.cancelRenewal({tenantId:'gym-a',subscriptionId:'platform'});
  assert.equal(access().allowed,true);
});

test('CA-09: cancellation stops new invoice generation, not already paid period', () => {
  const {event,access,finance} = fixture();
  event();
  finance.cancelRenewal({tenantId:'gym-a',subscriptionId:'s'});
  assert.equal(access().allowed,true);
  assert.throws(()=>finance.createInvoice({tenantId:'gym-a',id:'new',subscriptionId:'s',amount:10000,due:'2027-02-10',start:'2027-02-01',end:'2027-03-01'}),/not renewable/);
  assert.equal(finance.studentAccess({tenantId:'gym-a',subscriptionId:'s',date:'2027-02-01'}).allowed,false);
});

test('partial payment, explicit overpayment, integer validation', () => {
  const {event,invoice} = fixture();
  event({amount:4000});
  assert.equal(invoice().status,'partial');
  event({eventId:'other',paymentId:'other',amount:7000});
  assert.equal(invoice().overpayment,1000);
  assert.throws(()=>event({eventId:'bad',paymentId:'bad',amount:0.5}),/payment gross/);
  assert.equal(invoice().net,11000);
});
