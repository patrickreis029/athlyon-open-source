import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {ResendFixtureAdapter,TransactionalEmailFixture,renderFixtureEmail,sampleFixture} from './transactional-email-fixture.ts';
import type {EmailKind} from './transactional-email-fixture.ts';
const kinds:EmailKind[]=['invitation','password_recovery','email_verification','payment_receipt'];
test('all four templates have accessible HTML, plain-text alternatives and only fictional routing',()=>{
 for(const kind of kinds){
  const event=sampleFixture(kind),m=renderFixtureEmail({...event,displayName:'Pessoa Exemplo <b>&" Ana'});
  assert.equal(m.to[0],'pessoa@athlyon.invalid');
  assert(m.html.includes('<html lang="pt-BR" dir="ltr">'));assert(m.html.includes('<main lang="pt-BR" dir="ltr"'));
  assert.equal((m.html.match(/<h1/g)||[]).length,1);assert(m.html.includes('<title>'));
  assert(!m.html.includes('<b>&" Ana'));assert(m.html.includes('&lt;b&gt;&amp;&quot; Ana'));
  assert(m.text.includes('Pessoa Exemplo <b>&" Ana'));assert(m.text.includes('DEMONSTRAÇÃO LOCAL'));
  assert(!m.html.includes('javascript:'));if(kind==='payment_receipt'){assert(!m.html.includes(' href='));assert(m.text.includes('100,00'));}else{assert(m.html.includes('href="https://athlyon.invalid/'));assert(m.text.includes('30 minuto(s)'));}
 }
 assert.throws(()=>renderFixtureEmail({...sampleFixture('invitation'),to:'external@example.com'}));
 assert.throws(()=>renderFixtureEmail({...sampleFixture('invitation'),actionRef:'https://example.com'}));
 assert.throws(()=>renderFixtureEmail({...sampleFixture('invitation'),displayName:'Pessoa Exemplo A\r\nBcc: x'}));
 assert.throws(()=>renderFixtureEmail({...sampleFixture('payment_receipt'),amountMinor:-1}));
 assert.throws(()=>renderFixtureEmail({...sampleFixture('invitation'),extra:'not allowed'}));
});
test('default blocked, fixture accepts once, deterministic scoped key and changed payload fails',()=>{
 const event=sampleFixture('invitation'),disabled=new TransactionalEmailFixture();
 const first=disabled.enqueue(event);assert.equal(disabled.process(first.idempotencyKey).state,'blocked');assert.equal(disabled.process(first.idempotencyKey).attempts,0);
 const adapter=new ResendFixtureAdapter(),sender=new TransactionalEmailFixture(adapter);
 const queued=sender.enqueue(event);assert.equal(sender.enqueue({...event}).idempotencyKey,queued.idempotencyKey);
 const done=sender.process(queued.idempotencyKey);assert.equal(done.state,'accepted_simulated');assert.equal(done.externalDelivery,false);assert.equal(done.attempts,1);
 assert.deepEqual(sender.process(queued.idempotencyKey),done);assert.equal(adapter.recordedRequests().length,1);
 assert.throws(()=>sender.enqueue({...event,displayName:'Pessoa Exemplo Diferente'}),/Idempotency conflict/);
 const different=sender.enqueue({...event,tenantRef:'DEMO-TENANT-2'});assert.notEqual(different.idempotencyKey,queued.idempotencyKey);
 assert(!JSON.stringify(done).includes('pessoa@'));assert(!JSON.stringify(done).includes('DEMO-ACAO'));
});
test('ambiguous accepted request is recovered with same payload/key; rate limits and permanent failures have distinct states',()=>{
 let t=1000;const event=sampleFixture('payment_receipt');
 const adapter=new ResendFixtureAdapter(['unknown_after_acceptance']);const outbox=new TransactionalEmailFixture(adapter,()=>t);
 const r=outbox.enqueue(event);let a=outbox.process(r.idempotencyKey);
 assert.equal(a.state,'retry_pending');assert.equal(a.lastOutcome,'unknown_outcome');assert.equal(a.nextAttemptAt,t+1000);
 assert.equal(outbox.process(r.idempotencyKey).attempts,1);
 t+=1000;a=outbox.process(r.idempotencyKey);assert.equal(a.state,'accepted_simulated');assert.equal(a.attempts,2);assert.deepEqual(adapter.recordedRequests()[0],adapter.recordedRequests()[1]);
 const limited=new TransactionalEmailFixture(new ResendFixtureAdapter(['rate_limited','server_error','unknown_outcome']),()=>t);
 const q=limited.enqueue(event);let l=limited.process(q.idempotencyKey);assert.equal(l.nextAttemptAt,t+60_000);t+=60_000;l=limited.process(q.idempotencyKey);assert.equal(l.nextAttemptAt,t+2000);t+=2000;l=limited.process(q.idempotencyKey);assert.equal(l.state,'manual_review');assert.equal(l.attempts,3);
 const failed=new TransactionalEmailFixture(new ResendFixtureAdapter(['permanent_error']),()=>t);const f=failed.enqueue(event);assert.equal(failed.process(f.idempotencyKey).state,'failed_permanent');assert.equal(failed.process(f.idempotencyKey).attempts,1);
 const expired=new TransactionalEmailFixture(new ResendFixtureAdapter(),()=>t);const e=expired.enqueue(sampleFixture('invitation'));t+=31*60_000;assert.equal(expired.process(e.idempotencyKey).state,'manual_review');assert.equal(expired.process(e.idempotencyKey).attempts,0);
});
test('actual CLI default is blocked and explicit fixture exercises all templates; no real delivery',()=>{
 const module=new URL('./transactional-email-fixture.ts',import.meta.url);
 const invoke=(...args:string[])=>JSON.parse(execFileSync(process.execPath,[module.pathname,...args],{encoding:'utf8'}));
 assert.equal(invoke('invitation').state,'blocked');
 for(const k of kinds){const a=invoke(k,'resend-fixture');assert.equal(a.kind,k);assert.equal(a.state,'accepted_simulated');assert.equal(a.externalDelivery,false);}
 assert.throws(()=>invoke('invite','real'));
});
