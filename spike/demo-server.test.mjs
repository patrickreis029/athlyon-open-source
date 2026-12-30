import test from 'node:test';
import assert from 'node:assert/strict';
import {startDemoServer} from './demo-server.mjs';

test('local HTTP synthetic journey with fixture scoping and replay', async t=>{
  const server = await startDemoServer();
  t.after(()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve())));
  assert.equal(server.address().address,'127.0.0.1');
  const base = 'http://127.0.0.1:'+server.address().port;
  async function request(path,{tenant='demo-a',method='GET',body}={}) {
    const res = await fetch(base+path,{method,
      headers:{'x-demo-tenant':tenant,...(body===undefined?{}:{'content-type':'application/json'})},
      ...(body===undefined?{}:{body:JSON.stringify(body)})});
    return {status:res.status,body:await res.json()};
  }
  const get = (path,tenant) => request(path,{tenant});
  const post = (path,body,tenant) => request(path,{method:'POST',body,tenant});
  assert.equal((await get('/demo/enrollment','invalid')).status,401);
  assert.equal((await get('/v1/invoices')).status,404);
  const start = await get('/demo/enrollment');
  assert.equal(start.body.entitlement.state,'pending');
  assert.equal(start.body.invoice.net,0);
  assert.equal((await post('/demo/decisions',{requestId:'before'})).body.state,'denied');
  assert.equal((await post('/demo/payment-events',{eventId:'pending',type:'pending',card:'forbidden-fixture-field'})).status,400);
  assert.equal((await post('/demo/payment-events',{eventId:'pending',type:'pending',tenantId:'demo-b'})).status,400);
  assert.equal((await post('/demo/payment-events',{eventId:'pending',type:'pending'})).body.entitlement.state,'pending');
  assert.equal((await post('/demo/decisions',{requestId:'still-pending'})).body.state,'denied');
  const confirmed = await post('/demo/payment-events',{eventId:'confirmed',type:'confirmed'});
  assert.equal(confirmed.status,200);
  assert.equal(confirmed.body.invoice.net,12000);
  assert.equal(confirmed.body.entitlement.state,'active');
  const replay = await post('/demo/payment-events',{eventId:'confirmed',type:'confirmed'});
  assert.equal(replay.body.event.applied,false);
  assert.equal(replay.body.entitlement.version,confirmed.body.entitlement.version);
  assert.equal((await post('/demo/decisions',{requestId:'admitted'})).body.state,'authorized');
  assert.equal((await get('/demo/decisions?requestId=admitted')).body.state,'authorized');
  assert.equal((await get('/demo/decisions?requestId=admitted','demo-b')).status,404);
  assert.equal((await post('/demo/passages',{requestId:'admitted',eventId:'entry'},'demo-b')).status,409);
  assert.equal((await get('/demo/enrollment')).body.presences.length,0);
  assert.equal((await post('/demo/passages',{requestId:'admitted',eventId:'entry'})).body.duplicate,false);
  assert.equal((await post('/demo/passages',{requestId:'admitted',eventId:'entry'})).body.duplicate,true);
  assert.equal((await get('/demo/enrollment')).body.presences.length,1);
  assert.equal((await get('/demo/enrollment','demo-b')).body.presences.length,0);
  assert.equal((await get('/demo/enrollment','demo-b')).body.invoice.net,0);
  const refunded = await post('/demo/payment-events',{eventId:'refund',type:'refund'});
  assert.equal(refunded.body.invoice.net,0);
  assert.equal(refunded.body.entitlement.state,'revoked');
  assert.equal(refunded.body.presences.length,1);
  assert.equal((await post('/demo/decisions',{requestId:'after-refund'})).body.state,'denied');
  assert.equal((await post('/demo/passages',{requestId:'admitted',eventId:'new-entry'})).status,409);
});
test('refuses production environment', async ()=>{
  const original = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    await assert.rejects(()=>startDemoServer(),/forbidden in production/);
  } finally {
    if (original === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original;
  }
});
