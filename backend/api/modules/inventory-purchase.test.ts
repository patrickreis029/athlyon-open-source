import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {startLocalApi} from '../server.ts';import {createDb,seedDemo} from '../../db/index.mjs';import {inventoryPurchaseRoute} from './inventory-purchase.ts';
test('supplier and receipt HTTP: idempotent receipt, rollback duplicate, scoped stock and financial separation',async()=>{
 const app=await startLocalApi({port:0});try{const addr=app.server.address();if(!addr||typeof addr==='string')throw Error('local API missing');const base='http://127.0.0.1:'+addr.port;
 const headers={'x-demo-session':'demo-a-owner'},s=await(await fetch(base+'/dev/session',{headers})).json(),unit=base+'/api/v1/tenants/'+s.tenantId+'/units/'+s.unitIds[0],second=base+'/api/v1/tenants/'+s.tenantId+'/units/'+s.unitIds[1];const otherSession=await(await fetch(base+'/dev/session',{headers:{'x-demo-session':'demo-b-owner'}})).json(),other=base+'/api/v1/tenants/'+otherSession.tenantId+'/units/'+otherSession.unitIds[0];
 async function request(path:string,method='GET',data?:object,key:string=randomUUID(),h=headers){const r=await fetch(path,{method,headers:{...h,...(data?{'Content-Type':'application/json','Idempotency-Key':key}:{})},...(data?{body:JSON.stringify(data)}:{})});return {status:r.status,body:await r.json()}}
 const post=async(path:string,data:object,key?:string)=>request(path,'POST',data,key);
 const suppliers='/inventorypurchase-suppliers',receipts='/inventorypurchase-receipts';
 const p=await post(unit+'/inventory-products',{sku:'DEMO-CHOC',name:'Chocolate DEMO',costMinor:250,priceMinor:500});assert.equal(p.status,201);
 const product=p.body.id;const a=await post(unit+suppliers,{supplierRef:'DEMO-SUPPLIER1',name:'Fornecedor Exemplo Alfa'});assert.equal(a.status,201);
 assert.notEqual((await post(unit+suppliers,{supplierRef:'REAL',name:'Fornecedor Exemplo A'})).status,201);
 const supplierId=a.body.id;
 const foreignSupplier=await post(second+suppliers,{supplierRef:'DEMO-SUPPLIER1',name:'Fornecedor Exemplo Beta'});assert.equal(foreignSupplier.status,201);
 const info={supplierId,productId:product,receiptRef:'DEMO-PURCHASE1',quantity:7,acquisitionUnitMinor:175};
 const key=randomUUID();const created=await post(unit+receipts,info,key);assert.equal(created.status,201,JSON.stringify(created.body));assert.equal(created.body.acquisitionTotalMinor,1225);assert.equal(created.body.catalogUnitMinor,250);assert.equal(created.body.paymentStatus,null);
 const replay=await post(unit+receipts,info,key);assert.equal(replay.status,201);assert.equal(replay.body.id,created.body.id);assert.equal((await request(unit+'/inventory-products/'+product)).body.balance,7);
 assert.notEqual((await post(unit+receipts,{...info,quantity:8},key)).status,201);
 assert.notEqual((await post(unit+receipts,{...info,quantity:8})).status,201);
 assert.notEqual((await post(unit+receipts,{...info,supplierId:foreignSupplier.body.id,receiptRef:'DEMO-FOREIGN'})).status,201);
 assert.equal((await request(unit+'/inventory-products/'+product)).body.balance,7);
 assert.equal((await request(unit+receipts)).body.items.length,1);
 assert.equal((await request(second+receipts)).body.items.length,0);
 assert.equal((await request(other+receipts,'GET',undefined,undefined,{'x-demo-session':'demo-b-owner'})).body.items.length,0);
 assert.equal((await request(unit+receipts,'GET',undefined,undefined,{'x-demo-session':'demo-a-reception'})).status,403);
 const m=(await request(unit+'/inventory-movements')).body.items;assert.equal(m.length,1);assert.equal(m[0].id,created.body.movementId);assert.equal(m[0].kind,'entry');assert.equal(m[0].quantity,7);assert.equal(m[0].costMinor,250);
 const report=(await request(unit+'/inventory-report')).body;assert.equal(report.netSoldMinor,0);assert.equal(report.inventoryCostMinor,1750);assert.equal(report.paymentsRecorded,false);
 }finally{await app.close()}
});
test('purchase ledger reserved prefix requires receipt in same transaction; history immutable',async()=>{
 const db=await createDb();try{const ids=await seedDemo(db),c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
 const pid=await db.withContext(c,async tx=>(await tx.query("INSERT INTO inventory_product(tenant_id,unit_id,sku,name,cost_minor,price_minor) VALUES($1,$2,'DEMO-TEST','Produto DEMO',100,200) RETURNING id",[c.tenantId,c.unitId])).rows[0].id);
 await assert.rejects(()=>db.withContext(c,tx=>tx.query("INSERT INTO inventory_movement(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,cost_minor,price_minor) VALUES($1,$2,$3,$4,'entry',1,'DEMO-ENTRADA COMPRA DEMO-A',0,0)",[c.tenantId,c.unitId,pid,'purchase:'+randomUUID()])));
 assert.equal(Number((await db.query('SELECT count(*) AS n FROM inventory_movement')).rows[0].n),0);
 const totals=async()=>Promise.all(['finance_posting','finance_obligation','invoice'].map(t=>db.query('SELECT count(*) AS n FROM '+t).then(r=>r.rows[0].n)));const finBefore=await totals();
 const sid=await db.withContext(c,async tx=>(await tx.query("INSERT INTO inventory_supplier(tenant_id,unit_id,supplier_ref,name) VALUES($1,$2,'DEMO-S','Fornecedor Exemplo Alfa') RETURNING id",[c.tenantId,c.unitId])).rows[0].id);
 await assert.rejects(()=>db.withContext(c,tx=>tx.query("UPDATE inventory_supplier SET name='Fornecedor Exemplo Alterado' WHERE id=$1",[sid])));
 await assert.rejects(()=>db.withContext(c,tx=>tx.query('DELETE FROM inventory_supplier WHERE id=$1',[sid])));
 const r=inventoryPurchaseRoute('POST','inventorypurchase-receipts',undefined,undefined,new URLSearchParams())!;await db.withContext(c,async tx=>{await r.authorize!(tx,c);await r.run(tx,c,{supplierId:sid,productId:pid,receiptRef:'DEMO-RCP-A',quantity:2,acquisitionUnitMinor:70})});assert.deepEqual(await totals(),finBefore);assert.equal(Number((await db.query('SELECT count(*) AS n FROM inventory_purchase_receipt')).rows[0].n),1);const audit=await db.withContext(c,tx=>tx.query("SELECT entity FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity IN ('inventory_supplier','inventory_purchase_receipt','inventory_movement')",[c.tenantId,c.unitId]));assert.equal(audit.rows.length,3);
 }finally{await db.close()}
});
