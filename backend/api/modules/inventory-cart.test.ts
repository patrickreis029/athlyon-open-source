import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startLocalApi} from '../server.ts';
test('carrinho atômico de múltiplos itens, saldo, compensação integral por linha e isolamento',async t=>{
 const app=await startLocalApi({port:0});t.after(()=>app.close());const addr=app.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
 const owner={'x-demo-session':'demo-a-owner'},scope=await (await fetch(base+'/dev/session',{headers:owner})).json();
 const unit=base+'/api/v1/tenants/'+scope.tenantId+'/units/'+scope.unitIds[0],other=base+'/api/v1/tenants/'+scope.tenantId+'/units/'+scope.unitIds[1];
 async function req(path:string,data?:object,expected=200,key=randomUUID(),root=unit,headers=owner){const r=await fetch(root+path,{method:data?'POST':'GET',headers:{...headers,...(data?{'content-type':'application/json','Idempotency-Key':key}:{})},...(data?{body:JSON.stringify(data)}:{})});const body=await r.json();assert.equal(r.status,expected,path+' '+JSON.stringify(body));return body}
 const sku=randomUUID().slice(0,8).toUpperCase(),a=await req('/inventory-products',{sku:'DEMO-A-'+sku,name:'Produto DEMO A',costMinor:250,priceMinor:550},201),b=await req('/inventory-products',{sku:'DEMO-B-'+sku,name:'Produto DEMO B',costMinor:400,priceMinor:1000},201);
 await req('/inventory-movements',{productId:a.id,kind:'entry',quantity:4,reason:'DEMO ENTRADA'},201);await req('/inventory-movements',{productId:b.id,kind:'entry',quantity:2,reason:'DEMO ENTRADA'},201);
 const stock=async()=>[(await req('/inventory-products/'+a.id)).balance,(await req('/inventory-products/'+b.id)).balance],catalog=()=>req('/inventorycart-carts');
 const oldInvoices=(await req('/invoices?limit=100')).items.length;
 const payload={cartRef:'DEMO-CART-'+sku,reason:'DEMO-VENDA',items:[{productId:a.id,quantity:2},{productId:b.id,quantity:1}]};
 await req('/inventorycart-carts',{...payload,items:[{productId:a.id,quantity:2},{productId:b.id,quantity:3}]},409);assert.deepEqual(await stock(),[4,2]);assert.equal((await catalog()).items.length,0);
 await req('/inventorycart-carts',{...payload,items:[payload.items[0],payload.items[0]]},400);assert.deepEqual(await stock(),[4,2]);
 await req('/inventorycart-carts',payload,404,randomUUID(),other);assert.deepEqual(await stock(),[4,2]);
 await req('/inventorycart-carts',payload,403,randomUUID(),unit,{'x-demo-session':'demo-a-finance'});
 const key=randomUUID(),record=await req('/inventorycart-carts',payload,201,key);assert.equal(record.items.length,2);assert.equal(record.status,'recorded');assert.equal(record.grossMinor,2100);assert.equal(record.netMinor,2100);assert.equal(record.paymentStatus,null);assert.ok(record.companyId);assert.equal(record.unitId,scope.unitIds[0]);assert.deepEqual(await stock(),[2,1]);
 const same=await req('/inventorycart-carts',payload,201,key);assert.equal(same.id,record.id);assert.equal(same.items[0].movementId,record.items[0].movementId);assert.deepEqual(await stock(),[2,1]);
 await req('/inventorycart-carts',{...payload,reason:'DEMO-DIFERENTE'},409,key);
 await req('/inventorycart-carts/'+record.id,undefined,404,randomUUID(),other);
 const get=()=>req('/inventorycart-carts/'+record.id),route='/inventorycart-carts/'+record.id+'/return',first=record.items[0],second=record.items[1];
 await req(route,{movementIds:[second.movementId,randomUUID()],reason:'DEMO-DEVOLUCAO'},404);assert.deepEqual(await stock(),[2,1]);
 const rk=randomUUID(),returned=await req(route,{movementIds:[second.movementId],reason:'DEMO-DEVOLUCAO'},200,rk);assert.equal(returned.status,'partially_returned');assert.equal(returned.returnedMinor,1000);assert.equal(returned.netMinor,1100);assert.equal(returned.items[1].returnReason,'DEMO-DEVOLUCAO');assert.deepEqual(await stock(),[2,2]);
 const rReplay=await req(route,{movementIds:[second.movementId],reason:'DEMO-DEVOLUCAO'},200,rk);assert.equal(rReplay.items[1].returnMovementId,returned.items[1].returnMovementId);assert.deepEqual(await stock(),[2,2]);
 await req(route,{movementIds:[first.movementId,second.movementId],reason:'DEMO-DEVOLUCAO'},409);assert.deepEqual(await stock(),[2,2]);assert.equal((await get()).items[0].returned,false);
 const last=await req(route,{movementIds:[first.movementId],reason:'DEMO-DEVOLUCAO'});assert.equal(last.status,'returned');assert.equal(last.netMinor,0);assert.deepEqual(await stock(),[4,2]);assert.equal((await get()).items[0].returned,true);
 const legacy=await req('/inventorycart-carts',{...payload,cartRef:'DEMO-LEGACY-'+sku,items:[{productId:a.id,quantity:1}]},201);
 await req('/inventory-sales/'+legacy.items[0].movementId+'/cancel',{reason:'DEMO LEGACY'},200);assert.equal((await req('/inventorycart-carts/'+legacy.id)).status,'returned');assert.deepEqual(await stock(),[4,2]);
 // Two local HTTP callers compete for the remaining stock; PGlite is local single instance, not distributed load certification.
 const competing=async(ref:string)=>{const r=await fetch(unit+'/inventorycart-carts',{method:'POST',headers:{...owner,'content-type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify({...payload,cartRef:ref,items:[{productId:b.id,quantity:2}]})});return {status:r.status,data:await r.json()}};
 const rivals=await Promise.all([competing('DEMO-COMP-A-'+sku),competing('DEMO-COMP-B-'+sku)]);assert.deepEqual(rivals.map(x=>x.status).sort(),[201,409]);assert.deepEqual(await stock(),[4,0]);
 const winner=rivals.find(x=>x.status===201)!.data;await req('/inventorycart-carts/'+winner.id+'/return',{movementIds:[winner.items[0].movementId],reason:'DEMO-COMPENSAR'});assert.deepEqual(await stock(),[4,2]);
 assert.equal((await req('/invoices?limit=100')).items.length,oldInvoices);const report=await req('/inventory-report');assert.equal(report.netSoldMinor,0);assert.equal(report.paymentsRecorded,false);
});
