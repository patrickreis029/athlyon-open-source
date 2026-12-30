import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import {MercadoPagoPointFixture} from './mercadopago-point-fixture.ts';
const t=Date.parse('2030-01-01T00:00:00Z');
const c={mode:'fixture' as const,tenantId:'DEMO-TENANT',companyId:'DEMO-COMPANY',unitId:'DEMO-UNIT-A',sellerId:'900000000001',applicationId:'900000000002',storeId:'900000000003',posId:900000000004,terminalId:'MODEL_DEMO__DEMO01',clientSecret:'DEMO-CLIENT',webhookSecret:'DEMO-WEBHOOK'};
const ref='DEMO-SALE',oid='ORDDEMO00001',pid='PAYDEMO00001';
const token=(sellerId=c.sellerId,expires=60)=>({access_token:'DEMO-ACCESS',refresh_token:'DEMO-REFRESH',scope:'read write offline_access',token_type:'bearer',expires_in:expires,user_id:Number(sellerId),live_mode:false});
const terminal=(id=c.terminalId,store=c.storeId,pos=c.posId)=>({data:{terminals:[{id,store_id:store,pos_id:pos,operating_mode:'PDV'}]}});
function response(status='created',updated=t,overrides:object={}){
 return{id:oid,type:'point',user_id:c.sellerId,external_reference:ref,currency:'BRL',country_code:'BR',integration_data:{application_id:c.applicationId},status,status_detail:status,last_updated_date:new Date(updated).toISOString(),config:{point:{terminal_id:c.terminalId}},transactions:{payments:[{id:pid,amount:'49.99',status,status_detail:status==='processed'?'accredited':status,...(status==='processed'?{paid_amount:'49.99'}:status==='refunded'?{refunded_amount:'49.99'}:{})}]},...overrides};
}
async function auth(a:MercadoPagoPointFixture){const s=a.beginOAuthFixture();await a.completeOAuthFixture(s.state,'DEMO-CODE');}
const sig=(id=oid,request='fixture-001',ts=String(t),secret=c.webhookSecret)=>'ts='+ts+',v1='+createHmac('sha256',secret).update('id:'+id+';request-id:'+request+';ts:'+ts+';').digest('hex');
const body=(overrides:object={})=>JSON.stringify({type:'order',action:'order.processed',user_id:c.sellerId,application_id:c.applicationId,live_mode:false,data:{id:oid,status:'processed'},...overrides});
const hook=(override:Partial<{query:URLSearchParams;xSignature:string;xRequestId:string;rawBody:string}>={})=>({query:new URLSearchParams({'type':'order','data.id':oid}),xSignature:sig(),xRequestId:'fixture-001',rawBody:body(),...override});
test('OAuth state one use, seller mismatch fails, separate refresh credentials and terminal scope',async()=>{
 let now=t,requests:any[]=[];
 const a=new MercadoPagoPointFixture(c,async r=>{requests.push(r);return r.operation==='oauth_exchange'||r.operation==='oauth_refresh'?{status:200,body:token()} : r.operation==='list_terminals'?{status:200,body:terminal()} : {status:201,body:response()}},()=>now);
 const s=a.beginOAuthFixture();await assert.rejects(()=>a.completeOAuthFixture('WRONG','DEMO-CODE'));await a.completeOAuthFixture(s.state,'DEMO-CODE');await assert.rejects(()=>a.completeOAuthFixture(s.state,'DEMO-CODE'));
 now+=31000;const result=await a.createFixture(ref,4999,randomUUID());assert.equal(result.state,'created');assert.equal(requests[1].operation,'oauth_refresh');assert.equal(requests[2].filters.store_id,c.storeId);
 const b=new MercadoPagoPointFixture({...c,sellerId:'900000000009',unitId:'DEMO-UNIT-B'},async()=>({status:200,body:token()}),()=>t);await assert.rejects(()=>auth(b));
 assert.throws(()=>new MercadoPagoPointFixture({...c,clientSecret:'real-secret'},async()=>({status:200,body:{}})));
});
test('terminal mismatch never creates order, dedup and conflict never double submits',async()=>{
 let writes=0;
 const a=new MercadoPagoPointFixture(c,async r=>r.operation==='oauth_exchange'?{status:200,body:token()}:r.operation==='list_terminals'?{status:200,body:terminal(c.terminalId,'900000000099')}:(writes++,{status:201,body:response()}),()=>t);
 await auth(a);assert.equal((await a.createFixture(ref,4999,randomUUID())).state,'rejected');assert.equal(writes,0);
 const b=new MercadoPagoPointFixture(c,async r=>{if(r.operation==='oauth_exchange')return {status:200,body:token()};if(r.operation==='list_terminals')return {status:200,body:terminal()};writes++;assert.equal((r.body as any).transactions.payments[0].amount,'49.99');assert.ok(r.idempotencyKey);return {status:201,body:response()}},()=>t);
 await auth(b);const key=randomUUID();const [x,y]=await Promise.all([b.createFixture(ref,4999,key),b.createFixture(ref,4999,key)]);assert.equal(x.orderId,y.orderId);assert.equal(writes,1);
 await assert.rejects(()=>b.createFixture(ref,5000,key));await assert.rejects(()=>b.createFixture('DEMO-OTHER',4999,randomUUID()));
 assert.equal(x.paymentRecorded,false);assert.equal(x.accessGranted,false);assert.equal(x.settlementRecorded,false);
});
test('signed notification only triggers scoped GET; replay, bad signature/time/tenant and state regression',async()=>{
 let now=t,gets=0,current:any=response('created');
 const a=new MercadoPagoPointFixture(c,async r=>r.operation==='oauth_exchange'?{status:200,body:token()}:r.operation==='list_terminals'?{status:200,body:terminal()}:r.operation==='get_order'?(gets++,{status:200,body:current}):{status:201,body:response()},()=>now);
 await auth(a);await a.createFixture(ref,4999,randomUUID());
 // Valid signed body saying processed cannot mark paid when GET remains created.
 assert.equal((await a.receiveWebhookFixture(hook({xSignature:'ts=1893456000000,v1=4dda7710fc7f864ac152277305289331db56fe273613fb4e0d801250ec56b267'}))).state,'created');assert.equal(gets,1);
 await a.receiveWebhookFixture(hook());assert.equal(gets,1);
 await assert.rejects(()=>a.receiveWebhookFixture(hook({xSignature:sig(oid,'fixture-001',String(t),'DEMO-WRONG')})));
 await assert.rejects(()=>a.receiveWebhookFixture(hook({rawBody:body({user_id:'900000000099'})})));
 await assert.rejects(()=>a.receiveWebhookFixture(hook({query:new URLSearchParams('data.id='+oid+'&data.id='+oid+'&type=order')})));
 await assert.rejects(()=>a.receiveWebhookFixture(hook({xSignature:sig(oid,'fixture-001',String(t-301000))})));
 now=t+1000;current=response('processed',now);assert.equal((await a.reconcileFixture(ref)).state,'processed');
 current=response('created',t);assert.equal((await a.reconcileFixture(ref)).state,'processed'); // stale snapshot ignored
 now+=1000;current=response('created',now);assert.equal((await a.reconcileFixture(ref)).state,'needs_reconciliation');
 now+=1000;current=response('refunded',now);assert.equal((await a.reconcileFixture(ref)).state,'refunded');
 assert.equal(a.list()[0].paymentRecorded,false);
});
test('409 and action_required remain nonpaying unresolved, reconciliation validates amount and scope',async()=>{
 const a=new MercadoPagoPointFixture(c,async r=>{
 if(r.operation==='oauth_exchange')return{status:200,body:token()};
 if(r.operation==='list_terminals')return{status:200,body:terminal()};
 if(r.operation==='create_order')return {status:409,body:{errors:[{code:'already_queued_order_on_terminal'}]}};
 throw Error('unexpected');
 },()=>t);await auth(a);const key=randomUUID();assert.equal((await a.createFixture(ref,4999,key)).state,'needs_reconciliation');assert.equal((await a.createFixture(ref,4999,key)).state,'needs_reconciliation');await assert.rejects(()=>a.createFixture('DEMO-OTHER',4999,randomUUID()));
 let current:any=response('action_required',t+1000);
 const b=new MercadoPagoPointFixture(c,async r=>r.operation==='oauth_exchange'?{status:200,body:token()}:r.operation==='list_terminals'?{status:200,body:terminal()}:r.operation==='create_order'?{status:201,body:response()}:{status:200,body:current},()=>t);
 await auth(b);await b.createFixture(ref,4999,randomUUID());assert.equal((await b.reconcileFixture(ref)).state,'action_required');
 current=response('processed',t+2000);assert.equal((await b.reconcileFixture(ref)).state,'needs_reconciliation'); // requires terminal verification, not fabricated resolution
 current=response('action_required',t+3000,{user_id:'900000000099'});assert.equal((await b.reconcileFixture(ref)).state,'needs_reconciliation');
});
test('injected transport timeout stays unresolved with no second submission',async()=>{
 let writes=0;const a=new MercadoPagoPointFixture(c,async r=>{
 if(r.operation==='oauth_exchange')return{status:200,body:token()};if(r.operation==='list_terminals')return{status:200,body:terminal()};
 writes++;return new Promise(()=>{});
 },()=>t);await auth(a);const key=randomUUID();assert.equal((await a.createFixture(ref,4999,key)).state,'needs_reconciliation');
 assert.equal((await a.createFixture(ref,4999,key)).state,'needs_reconciliation');assert.equal(writes,1);
});
