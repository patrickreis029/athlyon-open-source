import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDb,seedDemo} from '../db/index.mjs';
import {inventoryRead,inventoryWrite} from './modules/inventory.ts';
test('local inventory ledger keeps sale distinct from payment and prevents negative stock',async()=>{
 const db=await createDb(),ids=await seedDemo(db);
 try{
 const c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
 const write=(r:string,i:Record<string,unknown>,attempt:string,id?:string,a?:string)=>db.withContext(c,tx=>inventoryWrite(tx,c,r,id,a,i,attempt));
 const read=(r:string,id?:string)=>db.withContext(c,tx=>inventoryRead(tx,c,r,id));
 const p=await write('inventory-products',{sku:'water',name:'Água fictícia',costMinor:100,priceMinor:300},'product');
 assert.equal(p.sku,'WATER');
 await assert.rejects(write('inventory-products',{sku:'WATER',name:'Duplicado',costMinor:100,priceMinor:300},'product2'));
 await assert.rejects(write('inventory-sales',{productId:p.id,quantity:1,reason:'Fictício'},'tooearly'));
 await write('inventory-movements',{productId:p.id,quantity:3,kind:'entry',reason:'Lote fictício'},'entry');
 const sale=await write('inventory-sales',{productId:p.id,quantity:2,reason:'Venda fictícia'},'sale');
 assert.equal(sale.paymentStatus,null);assert.equal(sale.totalMinor,600);
 assert.equal((await read('inventory-products',p.id)).balance,1);
 await assert.rejects(write('inventory-movements',{productId:p.id,quantity:2,kind:'exit',reason:'Fictício'},'negative'));
 await assert.rejects(write('inventory-sales',{productId:p.id,quantity:1,reason:'Fictício'},'sale'));
 assert.equal((await read('inventory-products',p.id)).balance,1);
 const report=await read('inventory-report');assert.equal(report.netSoldMinor,600);assert.equal(report.paymentsRecorded,false);
 await write('inventory-sales',{reason:'Cancelamento fictício'},'cancel',sale.id,'cancel');
 assert.equal((await read('inventory-sales',sale.id)).status,'cancelled');
 assert.equal((await read('inventory-products',p.id)).balance,3);
 assert.equal((await read('inventory-report')).netSoldMinor,0);
 await assert.rejects(write('inventory-sales',{reason:'Duplicado'},'cancel2',sale.id,'cancel'));
 const second={...c,unitId:ids.secondUnitId};
 assert.equal((await db.withContext(second,tx=>inventoryRead(tx,second,'inventory-products'))).items.length,0);
 const other={tenantId:ids.otherTenantId,unitId:ids.otherUnitId,actorId:ids.otherActorId};
 assert.equal((await db.withContext(other,tx=>inventoryRead(tx,other,'inventory-products'))).items.length,0);
 const receptionist={...c,actorId:ids.receptionActorId};
 await assert.rejects(db.withContext(receptionist,tx=>inventoryRead(tx,receptionist,'inventory-products')));
 await db.withContext(c,async tx=>{const aud=await tx.query("SELECT count(*) AS n FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity IN('inventory_product','inventory_movement')",[c.tenantId,c.unitId]); assert.equal(Number(aud.rows[0].n),4)});
 }finally{await db.close()}
});

test('HTTP inventory retries return same recorded local sale',async()=>{
 const {startLocalApi}=await import('./server.ts');
 const api=await startLocalApi({port:0});
 try {
  const address=api.server.address();assert(address&&typeof address!=='string');const origin='http://127.0.0.1:'+address.port;
  const session=await fetch(origin+'/dev/session',{headers:{'x-demo-session':'demo-a-owner'}}).then(r=>r.json());
  const base=origin+'/api/v1/tenants/'+session.tenantId+'/units/'+session.unitIds[0]+'/';
  const request=(path:string,payload?:object,key?:string)=>fetch(base+path,{headers:{'x-demo-session':'demo-a-owner',...(payload?{'content-type':'application/json','Idempotency-Key':key!}:{})},...(payload?{method:'POST',body:JSON.stringify(payload)}:{})});
  const r=await request('inventory-products',{sku:'http-prod',name:'Produto fixture',costMinor:100,priceMinor:200},'p-http');
  assert.equal(r.status,201);const p=await r.json();
  assert.equal((await request('inventory-movements',{productId:p.id,kind:'entry',quantity:2,reason:'Fixture'},'entry-http')).status,201);
  const input={productId:p.id,quantity:1,reason:'Fixture'};
  const first=await request('inventory-sales',input,'sale-http');assert.equal(first.status,201);const sale=await first.json();
  const retry=await request('inventory-sales',input,'sale-http');assert.equal(retry.status,201);assert.equal((await retry.json()).id,sale.id);
  assert.equal((await request('inventory-sales',{...input,quantity:2},'sale-http')).status,409);
  const product=await request('inventory-products/'+p.id);assert.equal((await product.json()).balance,1);
  assert.equal((await request('inventory-sales/'+sale.id+'/cancel',{reason:'Fixture cancelamento'},'cancel-http')).status,200);
  assert.equal((await request('inventory-products/'+p.id).then(r=>r.json())).balance,2);
 }finally{await api.close();}
});

test('inventory persists across closing and reopening local database',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const path=await mkdtemp(join(tmpdir(),'athlyon-stock-'));
 let db=await createDb({dataDir:path});
 try{
  const ids=await seedDemo(db),c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
  const p=await db.withContext(c,tx=>inventoryWrite(tx,c,'inventory-products',undefined,undefined,{sku:'RESTART',name:'Persistência fictícia',costMinor:50,priceMinor:100},'restart-product'));
  await db.withContext(c,tx=>inventoryWrite(tx,c,'inventory-movements',undefined,undefined,{productId:p.id,kind:'entry',quantity:5,reason:'Teste local'},'restart-stock'));
  await db.close();db=await createDb({dataDir:path});
  assert.equal((await db.withContext(c,tx=>inventoryRead(tx,c,'inventory-products',p.id))).balance,5);
 }finally{await db.close();await rm(path,{recursive:true,force:true});}
});
