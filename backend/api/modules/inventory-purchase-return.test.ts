import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {startLocalApi} from '../server.ts';import {createDb,seedDemo} from '../../db/index.mjs';import {inventoryPurchaseRoute} from './inventory-purchase.ts';
test('supplier return HTTP partial/full, balance and receipt limits, replay, rollback and scoped histories',async()=>{
 const app=await startLocalApi({port:0});try{const a=app.server.address();if(!a||typeof a==='string')throw Error('No local fixture');const base='http://127.0.0.1:'+a.port,h={'x-demo-session':'demo-a-owner'},s=await(await fetch(base+'/dev/session',{headers:h})).json(),b=await(await fetch(base+'/dev/session',{headers:{'x-demo-session':'demo-b-owner'}})).json(),unit=base+'/api/v1/tenants/'+s.tenantId+'/units/'+s.unitIds[0],other=base+'/api/v1/tenants/'+b.tenantId+'/units/'+b.unitIds[0],second=base+'/api/v1/tenants/'+s.tenantId+'/units/'+s.unitIds[1];
 async function req(path:string,data?:object,key:string=randomUUID(),headers=h){const r=await fetch(path,{headers:{...headers,...(data?{'Content-Type':'application/json','Idempotency-Key':key}:{})},...(data?{method:'POST',body:JSON.stringify(data)}:{})});return {status:r.status,body:await r.json()}}
 const suppliers='/inventorypurchase-suppliers',receipts='/inventorypurchase-receipts',returns='/inventorypurchase-returns';
 const product=(await req(unit+'/inventory-products',{name:'Produto DEMO',sku:'DEMO-P',costMinor:250,priceMinor:500})).body.id,supplier=(await req(unit+suppliers,{supplierRef:'DEMO-S',name:'Fornecedor Exemplo A'})).body.id;
 async function purchase(ref:string,qty:number){const r=await req(unit+receipts,{supplierId:supplier,productId:product,receiptRef:ref,quantity:qty,acquisitionUnitMinor:175});assert.equal(r.status,201,JSON.stringify(r.body));return r.body}
 const p=await purchase('DEMO-P1',5),path=unit+receipts+'/'+p.id+'/return',key=randomUUID(),input={returnRef:'DEMO-R1',quantity:2};
 const first=await req(path,input,key);assert.equal(first.status,200,JSON.stringify(first.body));assert.equal(first.body.quantity,5);assert.equal(first.body.returnedQty,2);assert.equal(first.body.remainingQty,3);assert.equal(first.body.acquisitionReturnedMinor,350);assert.equal(first.body.returnCount,1);assert.equal(first.body.returnHistory[0].returnRef,'DEMO-R1');assert.equal(first.body.paymentStatus,null);
 const balance=async()=>(await req(unit+'/inventory-products/'+product)).body.balance;
 assert.equal(await balance(),3);const replay=await req(path,input,key);assert.equal(replay.status,200);assert.equal(replay.body.returnHistory[0].id,first.body.returnHistory[0].id);assert.equal(await balance(),3);
 assert.notEqual((await req(path,{...input,quantity:1},key)).status,200);
 assert.notEqual((await req(path,{...input,quantity:1})).status,200);assert.equal(await balance(),3);
 const move=async(kind:string,qty:number)=>(await req(unit+'/inventory-movements',{productId:product,kind,quantity:qty,reason:'DEMO-MOVIMENTO'})).status;
 assert.equal(await move('exit',2),201);assert.equal(await balance(),1);
 assert.notEqual((await req(path,{returnRef:'DEMO-UNAVAILABLE',quantity:2})).status,200);assert.equal(await balance(),1);
 assert.equal(await move('entry',3),201);const full=await req(path,{returnRef:'DEMO-R2',quantity:3});assert.equal(full.status,200);assert.equal(full.body.remainingQty,0);assert.equal(full.body.returnedQty,5);assert.equal(await balance(),1);
 assert.notEqual((await req(path,{returnRef:'DEMO-EXCESS',quantity:1})).status,200);assert.equal(await balance(),1);
 const history=await req(unit+returns+'?receiptId='+p.id);assert.equal(history.status,200);assert.equal(history.body.items.length,2);assert.equal(history.body.items.reduce((n:number,r:Record<string,number>)=>n+r.quantity,0),5);
 assert.notEqual((await req(second+receipts+'/'+p.id+'/return',{returnRef:'DEMO-OTHER-UNIT',quantity:1})).status,200);
 assert.notEqual((await req(other+receipts+'/'+p.id+'/return',{returnRef:'DEMO-OTHER-TENANT',quantity:1},undefined,{'x-demo-session':'demo-b-owner'})).status,200);
 assert.notEqual((await req(unit+returns+'?receiptId='+p.id,undefined,undefined,{'x-demo-session':'demo-a-reception'})).status,200);
 const p2=await purchase('DEMO-P2',4),path2=unit+receipts+'/'+p2.id+'/return';
 const parallel=await Promise.all([req(path2,{returnRef:'DEMO-C1',quantity:3}),req(path2,{returnRef:'DEMO-C2',quantity:3})]);assert.equal(parallel.filter(r=>r.status===200).length,1);
 const detail=await req(unit+receipts+'/'+p2.id);assert.equal(detail.body.returnedQty,3);assert.equal(detail.body.remainingQty,1);assert.equal(await balance(),2);
 const report=(await req(unit+'/inventory-report')).body;assert.equal(report.netSoldMinor,0);assert.equal(report.inventoryCostMinor,500);assert.equal(report.paymentsRecorded,false);
 const moves=(await req(unit+'/inventory-movements')).body.items;assert.equal(moves.filter((m:{reason:string})=>m.reason.startsWith('DEMO-DEVOLUCAO COMPRA')).length,3);assert.equal(moves.some((m:{kind:string})=>m.kind==='sale'),false);
 }finally{await app.close()}
});
test('return ledger rejects orphan reserved exit, over-return, and mutation; no financial writes',async()=>{
 const db=await createDb();try{const ids=await seedDemo(db),c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId},scope=[c.tenantId,c.unitId];
 const total=()=>Promise.all(['invoice','finance_obligation','finance_posting'].map(t=>db.query('SELECT count(*) AS n FROM '+t).then(r=>r.rows[0].n))),before=await total();
 const pid=await db.withContext(c,async tx=>(await tx.query("INSERT INTO inventory_product(tenant_id,unit_id,sku,name,cost_minor,price_minor) VALUES($1,$2,'DEMO-RP','Produto DEMO',250,500) RETURNING id",scope)).rows[0].id);
 const sid=await db.withContext(c,async tx=>(await tx.query("INSERT INTO inventory_supplier(tenant_id,unit_id,supplier_ref,name) VALUES($1,$2,'DEMO-RS','Fornecedor Exemplo A') RETURNING id",scope)).rows[0].id);
 const run=(resource:string,id:string|undefined,action:string|undefined,x:Record<string,unknown>)=>db.withContext(c,async tx=>{const route=inventoryPurchaseRoute('POST',resource,id,action,new URLSearchParams())!;await route.authorize!(tx,c);return route.run(tx,c,x)});
 const p:any=await run('inventorypurchase-receipts',undefined,undefined,{supplierId:sid,productId:pid,receiptRef:'DEMO-RP1',quantity:3,acquisitionUnitMinor:175});
 const rid=randomUUID(),rows=async()=>Number((await db.query('SELECT count(*) AS n FROM inventory_movement')).rows[0].n);
 await assert.rejects(()=>db.withContext(c,tx=>tx.query("INSERT INTO inventory_movement(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,cost_minor,price_minor) VALUES($1,$2,$3,$4,'exit',1,'DEMO-DEVOLUCAO COMPRA DEMO-ORPHAN',0,0)",[...scope,pid,'purchase-return:'+rid])));
 assert.equal(await rows(),1);
 // Add unrelated stock so outstanding receipt is distinct from available balance.
 await db.withContext(c,tx=>tx.query("INSERT INTO inventory_movement(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,cost_minor,price_minor) VALUES($1,$2,$3,'external-fixture','entry',3,'DEMO-MOVIMENTO',0,0)",[...scope,pid]));
 await assert.rejects(()=>db.withContext(c,async tx=>{const ret=randomUUID(),m=(await tx.query("INSERT INTO inventory_movement(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,cost_minor,price_minor) VALUES($1,$2,$3,$4,'exit',4,'DEMO-DEVOLUCAO COMPRA DEMO-OVER',0,0) RETURNING id",[...scope,pid,'purchase-return:'+ret])).rows[0];await tx.query("INSERT INTO inventory_purchase_return(tenant_id,unit_id,id,receipt_id,supplier_id,product_id,movement_id,return_ref,quantity) VALUES($1,$2,$3,$4,$5,$6,$7,'DEMO-OVER',4)",[...scope,ret,p.id,sid,pid,m.id])}));
 assert.equal(await rows(),2);
 const result:any=await run('inventorypurchase-receipts',p.id,'return',{returnRef:'DEMO-RT1',quantity:2});const id=result.returnHistory[0].id;
 await assert.rejects(()=>db.withContext(c,tx=>tx.query('UPDATE inventory_purchase_return SET quantity=1 WHERE id=$1',[id])));await assert.rejects(()=>db.withContext(c,tx=>tx.query('DELETE FROM inventory_purchase_return WHERE id=$1',[id])));
 assert.deepEqual(await total(),before);assert.equal((await db.query('SELECT quantity FROM inventory_purchase_receipt WHERE id=$1',[p.id])).rows[0].quantity,3);
 const audit=await db.withContext(c,tx=>tx.query("SELECT entity FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity='inventory_purchase_return'",scope));assert.equal(audit.rows.length,1);
 }finally{await db.close()}
});
