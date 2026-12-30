import test from 'node:test';
import assert from 'node:assert/strict';
import {startLocalApi} from '../server.ts';
import {createDb,seedDemo} from '../../db/index.mjs';
import {merchantPaymentRoute} from './merchant-payments.ts';

test('merchant payment fixture scope, account/terminal defaults by channel, outcome and receipt evidence',async t=>{
 const db=await createDb();t.after(()=>db.close());const ids=await seedDemo(db);
 const c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
 const exec=(method:string,resource:string,input:Record<string,unknown>={},id?:string,action?:string)=>db.withContext(c,tx=>merchantPaymentRoute(method,'merchantpay-'+resource,id,action,new URLSearchParams())!.run(tx,c,input));
 const account=await exec('POST','accounts',{provider:'stone',channel:'in_person',accountRef:'DEMO-ACCOUNT-1'}) as any;
 const online=await exec('POST','accounts',{provider:'pagarme',channel:'online',accountRef:'DEMO-ONLINE'}) as any;
 const a2=await exec('POST','accounts',{provider:'cielo',channel:'in_person',accountRef:'DEMO-ACCOUNT-2'}) as any;
 await exec('POST','accounts',{},account.id,'default');await exec('POST','accounts',{},online.id,'default');await exec('POST','accounts',{},a2.id,'default');
 const accounts=await exec('GET','accounts') as any;
 assert.equal(accounts.items.find((r:any)=>r.id===account.id).isDefault,false);
 assert.equal(accounts.items.find((r:any)=>r.id===online.id).isDefault,true);
 assert.equal(accounts.items.find((r:any)=>r.id===a2.id).isDefault,true);
 assert.equal(account.companyId,ids.companyId);
 const q=await exec('POST','quotes',{accountId:account.id,quoteRef:'DEMO-RATE',method:'credit',basisPoints:250,fixedMinor:25,payoutDays:2,sampleAmountMinor:1000}) as any;
 assert.equal(q.estimatedFeeMinor,50);assert.equal(q.estimatedNetMinor,950);assert.equal(q.source,'manual_hypothetical');
 await assert.rejects(()=>exec('POST','quotes',{accountId:account.id,quoteRef:'DEMO-RATE-BAD',method:'credit',basisPoints:10001,fixedMinor:0,payoutDays:2,sampleAmountMinor:1000}));
 await assert.rejects(()=>exec('POST','terminals',{accountId:online.id,terminalRef:'DEMO-ONLINE-TERMINAL'}));
 const terminal=await exec('POST','terminals',{accountId:account.id,terminalRef:'DEMO-TERMINAL-1'}) as any;
 const order=await exec('POST','orders',{terminalId:terminal.id,orderRef:'DEMO-ORDER-1',amountMinor:499,method:'credit'}) as any;
 assert.equal(order.status,'pending');
 await exec('POST','orders',{eventRef:'DEMO-AMB',outcome:'ambiguous'},order.id,'outcome');
 await assert.rejects(()=>exec('POST','orders',{receiptRef:'DEMO-RECEIPT',amountMinor:499},order.id,'reconcile'));
 await exec('POST','orders',{eventRef:'DEMO-OK',outcome:'confirmed'},order.id,'outcome');
 await assert.rejects(()=>exec('POST','orders',{eventRef:'DEMO-DECLINE',outcome:'declined'},order.id,'outcome'));
 await assert.rejects(()=>exec('POST','orders',{receiptRef:'DEMO-RECEIPT',amountMinor:498},order.id,'reconcile'));
 const reconciled=await exec('POST','orders',{receiptRef:'DEMO-RECEIPT',amountMinor:499},order.id,'reconcile') as any;
 assert.equal(reconciled.status,'confirmed');assert.equal(reconciled.reconciliationStatus,'matched_fixture');
 assert.equal((await exec('POST','orders',{eventRef:'DEMO-OK',outcome:'confirmed'},order.id,'outcome') as any).events.length,2);
 assert.equal((await exec('POST','orders',{receiptRef:'DEMO-RECEIPT',amountMinor:499},order.id,'reconcile') as any).receipt.id,reconciled.receipt.id);
 await exec('POST','terminals',{},terminal.id,'disable');
 await assert.rejects(()=>exec('POST','orders',{terminalId:terminal.id,orderRef:'DEMO-NO',amountMinor:499,method:'pix'}));
 await db.withContext(c,async tx=>{
  assert.equal((await tx.query('SELECT * FROM merchantpay_receipt')).rows.length,1);
  assert((await tx.query("SELECT * FROM audit_event WHERE entity='merchantpay_receipt'")).rows.length>=1);
  assert.equal((await tx.query('SELECT * FROM invoice')).rows.length,0);
  assert.equal((await tx.query('SELECT * FROM finance_obligation')).rows.length,0);
 });
 for(const context of [{...c,unitId:ids.secondUnitId},{tenantId:ids.otherTenantId,unitId:ids.otherUnitId,actorId:ids.otherActorId},{...c,actorId:ids.receptionActorId}])
  await db.withContext(context,async tx=>assert.equal((await tx.query('SELECT * FROM merchantpay_account')).rows.length,0));
 await assert.rejects(()=>db.withContext(c,tx=>tx.query('DELETE FROM merchantpay_receipt')));
});
test('HTTP merchant payments local rejects invalid fields and roles, replays and confines scope',async t=>{
 const app=await startLocalApi({port:0});t.after(()=>app.close());
 const addr=app.server.address();assert(addr&&typeof addr!=='string');
 const prefix='http://127.0.0.1:'+addr.port+'/api/v1/tenants/'+app.ids.tenantId+'/units/';
 const base=prefix+app.ids.unitId+'/merchantpay-',other=prefix+app.ids.secondUnitId+'/merchantpay-';
 async function call(url:string,payload?:unknown,key='key',session='demo-a-owner'){
  const headers:Record<string,string>={'x-demo-session':session};if(payload!==undefined){headers['content-type']='application/json';headers['idempotency-key']=key;}
  const r=await fetch(url,{headers,method:payload===undefined?'GET':'POST',...(payload===undefined?{}:{body:JSON.stringify(payload)})});return {status:r.status,body:await r.json()};
 }
 const ok=(r:any,status:number)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
 const x={provider:'stone',channel:'in_person',accountRef:'DEMO-HTTP'};
 assert.equal((await call(base+'accounts',{...x,secret:'demo'},'invalid')).status,400);
 assert.equal((await call(base+'accounts',x,'bad-role','demo-a-finance')).status,403);
 const a=ok(await call(base+'accounts',x,'acct'),201);
 assert.equal(ok(await call(base+'accounts',x,'acct'),201).id,a.id);
 assert.equal((await call(other+'accounts/'+a.id)).status,404);
 assert.equal((await call(other+'terminals',{accountId:a.id,terminalRef:'DEMO-WRONG'},'wrong-unit')).status,404);
 const terminal=ok(await call(base+'terminals',{accountId:a.id,terminalRef:'DEMO-T'},'term'),201);
 const order=ok(await call(base+'orders',{terminalId:terminal.id,orderRef:'DEMO-O',amountMinor:1000,method:'debit'},'order'),201);
 const route=base+'orders/'+order.id;
 ok(await call(route+'/outcome',{eventRef:'DEMO-DECLINED',outcome:'declined'},'no'),200);
 assert.equal((await call(route+'/outcome',{eventRef:'DEMO-OK',outcome:'confirmed'},'yes')).status,409);
 assert.equal((await call(route+'/reconcile',{receiptRef:'DEMO-REC',amountMinor:1000},'rec')).status,409);
 assert.equal(ok(await call(route),200).status,'declined');
 const list=ok(await call(base+'accounts'),200);assert.equal(list.synthetic,true);
});
