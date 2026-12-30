import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {startLocalApi} from '../server.ts';import {createDb,seedDemo} from '../../db/index.mjs';import {inventoryCountRoute} from './inventory-count.ts';
test('absolute inventory count with positive, zero, negative, stale net-zero, replay and scoped histories',async()=>{
 const app=await startLocalApi({port:0});try{const a=app.server.address();if(!a||typeof a==='string')throw Error('No fixture');const base='http://127.0.0.1:'+a.port,h={'x-demo-session':'demo-a-owner'},s=await(await fetch(base+'/dev/session',{headers:h})).json(),b=await(await fetch(base+'/dev/session',{headers:{'x-demo-session':'demo-b-owner'}})).json(),unit=base+'/api/v1/tenants/'+s.tenantId+'/units/'+s.unitIds[0],other=base+'/api/v1/tenants/'+b.tenantId+'/units/'+b.unitIds[0],second=base+'/api/v1/tenants/'+s.tenantId+'/units/'+s.unitIds[1];
 async function req(path:string,data?:object,key:string=randomUUID(),headers=h){const r=await fetch(path,{headers:{...headers,...(data?{'Content-Type':'application/json','Idempotency-Key':key}:{})},...(data?{method:'POST',body:JSON.stringify(data)}:{})});return {status:r.status,body:await r.json()}}
 const p=(await req(unit+'/inventory-products',{sku:'DEMO-COUNT',name:'Produto Exemplo Contagem',costMinor:250,priceMinor:500})).body.id;
 const preview=async()=>(await req(unit+'/inventorycount-preview?productId='+p)).body,counts=unit+'/inventorycount-counts',balance=async()=>(await req(unit+'/inventory-products/'+p)).body.balance;
 const payload=(v:any,counted:number,ref:string)=>({productId:p,countRef:ref,reason:'periodic',expected:v.expected,counted,ledgerVersion:v.ledgerVersion,confirmed:true});
 const v=await preview();assert.equal(v.expected,0);const input=payload(v,5,'DEMO-C1'),key=randomUUID();const first=await req(counts,input,key);assert.equal(first.status,201,JSON.stringify(first.body));assert.equal(first.body.delta,5);assert.equal(await balance(),5);const replay=await req(counts,input,key);assert.equal(replay.body.id,first.body.id);assert.equal(await balance(),5);
 assert.notEqual((await req(counts,{...input,counted:6},key)).status,201);
 const zero=await req(counts,payload(await preview(),5,'DEMO-C2'));assert.equal(zero.status,201);assert.equal(zero.body.movementId,null);
 const stale=await preview();for(const kind of ['entry','exit'])assert.equal((await req(unit+'/inventory-movements',{productId:p,kind,quantity:1,reason:'DEMO-MOVIMENTO'})).status,201);assert.equal(await balance(),5);assert.equal((await req(counts,payload(stale,2,'DEMO-STALE'))).status,409);
 const negative=await req(counts,payload(await preview(),0,'DEMO-C3'));assert.equal(negative.status,201);assert.equal(negative.body.delta,-5);assert.equal(await balance(),0);
 assert.notEqual((await req(counts,payload(await preview(),2,'DEMO-C3'))).status,201);assert.equal(await balance(),0);
 const ready=await preview();const parallel=await Promise.all([req(counts,payload(ready,3,'DEMO-C4')),req(counts,payload(ready,4,'DEMO-C5'))]);assert.equal(parallel.filter(r=>r.status===201).length,1);
 const history=await req(counts+'?productId='+p);assert.equal(history.body.items.length,4);assert.equal(history.body.items.filter((x:any)=>x.movementId!==null).length,3);
 assert.notEqual((await req(second+'/inventorycount-preview?productId='+p)).status,200);assert.notEqual((await req(other+'/inventorycount-preview?productId='+p,undefined,undefined,{'x-demo-session':'demo-b-owner'})).status,200);assert.notEqual((await req(counts,undefined,undefined,{'x-demo-session':'demo-a-reception'})).status,200);
 const report=(await req(unit+'/inventory-report')).body;assert.equal(report.netSoldMinor,0);assert.equal(report.paymentsRecorded,false);
 }finally{await app.close()}
});
test('count transaction audit and protected journal; financial records unchanged',async()=>{
 const db=await createDb();try{const ids=await seedDemo(db),c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId},scope=[c.tenantId,c.unitId];
 const totals=()=>Promise.all(['invoice','finance_obligation','finance_posting'].map(t=>db.query('SELECT count(*) AS n FROM '+t).then(r=>r.rows[0].n))),before=await totals();
 const product=await db.withContext(c,async tx=>(await tx.query("INSERT INTO inventory_product(tenant_id,unit_id,sku,name,cost_minor,price_minor) VALUES($1,$2,'DEMO-D','Produto Exemplo',250,500) RETURNING id",scope)).rows[0].id);
 const run=(input:Record<string,unknown>)=>db.withContext(c,async tx=>{const r=inventoryCountRoute('POST','inventorycount-counts',undefined,undefined,new URLSearchParams())!;return r.run(tx,c,input)});
 const result:any=await run({productId:product,countRef:'DEMO-DB',reason:'periodic',expected:0,counted:3,ledgerVersion:'0',confirmed:true});assert.equal(result.delta,3);
 await assert.rejects(()=>db.withContext(c,tx=>tx.query('UPDATE inventory_physical_count SET counted=2 WHERE id=$1',[result.id])));
 await assert.rejects(()=>db.withContext(c,tx=>tx.query('DELETE FROM inventory_physical_count WHERE id=$1',[result.id])));
 assert.deepEqual(await totals(),before);const audit=await db.withContext(c,tx=>tx.query("SELECT entity FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity='inventory_physical_count'",scope));assert.equal(audit.rows.length,1);
 const m=await db.withContext(c,tx=>tx.query("SELECT kind,quantity FROM inventory_movement WHERE id=$1",[result.movementId]));assert.equal(m.rows[0].kind,'entry');assert.equal(m.rows[0].quantity,3);
 }finally{await db.close()}
});
