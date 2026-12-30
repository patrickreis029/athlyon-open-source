import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createDb,seedDemo} from '../db/index.mjs';
import {create} from './domain.ts';
import {csvCell,exportLocal,importReport,portabilityRoute} from './modules/portability.ts';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
test('CSV quoting protects potentially active spreadsheet cells',()=>{
 for(const value of ['=1+1','+1','-1','@A1','  =1','\tordinary','\r\n=1']) assert(csvCell(value).startsWith('"\''));
 assert.equal(csvCell('A"B'),'"A""B"');assert.equal(csvCell(3),'"3"');assert.equal(csvCell(null),'""');
});
test('authorized fixture export coherent and scoped, with checksum and audit receipt; no deletion',async()=>{
 const db=await createDb(),ids=await seedDemo(db);try{
 const c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId};
 const other={tenantId:ids.otherTenantId,unitId:ids.otherUnitId,actorId:ids.otherActorId};
 const ref='DEMO-PORTABILITY-TEST';
 const student=await db.withContext(c,tx=>create(tx,c,'students',{name:'Aluno Exemplo Portabilidade',memberRef:ref}));
 const excluded=await db.withContext(other,tx=>create(tx,other,'students',{name:'Aluno Exemplo Outra Empresa',memberRef:'DEMO-PORTABILITY-OTHER'}));
 const result=await db.withContext(c,tx=>exportLocal(tx,c,{format:'json'}));
 const data=JSON.parse(result.packageContent);
 assert.equal(result.checksum,sha(result.packageContent));
 assert.equal(data.manifest.synthetic,true);
 for(const e of Object.values(data.manifest.entities) as any[]){assert.equal(sha(data.files[e.filename]),e.sha256);assert.equal(JSON.parse(data.files[e.filename]).length,e.count);}
 assert(JSON.parse(data.files['students.json']).some((s:any)=>s.id===student.id));
 assert(!result.packageContent.includes(excluded.id));assert(!result.packageContent.includes(ref));assert(!result.packageContent.includes('Aluno Exemplo Portabilidade'));
 const otherUnit={...c,unitId:ids.secondUnitId};
 const csv=await db.withContext(otherUnit,tx=>exportLocal(tx,otherUnit,{format:'csv'}));assert(!csv.packageContent.includes(student.id));
 const receptionist={...c,actorId:ids.receptionActorId};await assert.rejects(db.withContext(receptionist,tx=>exportLocal(tx,receptionist,{format:'json'})));
 const read=portabilityRoute('GET','portability-exports',undefined,undefined,new URLSearchParams())!;
 const receipts=await db.withContext(c,tx=>read.run(tx,c,{}));assert.equal(receipts.items.length,1);assert.equal(receipts.items[0].package_sha256,result.checksum);
 await db.withContext(c,async tx=>{assert.equal((await tx.query('SELECT id FROM student WHERE id=$1',[student.id])).rows.length,1);assert.equal((await tx.query("SELECT id FROM audit_event WHERE entity='portability_receipt' AND entity_id=$1",[result.receiptId])).rows.length,1)});
 const report=await db.withContext(c,tx=>importReport(tx,c));assert.equal(report.synthetic,true);
 }finally{await db.close()}
});

test('HTTP export receipt replays and import report reflects synthetic commit',async()=>{
 const {startLocalApi}=await import('./server.ts');
 const api=await startLocalApi({port:0});
 try{
 const addr=api.server.address();assert(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
 const session=await fetch(base+'/dev/session',{headers:{'x-demo-session':'demo-a-owner'}}).then(r=>r.json());
 const path=base+'/api/v1/tenants/'+session.tenantId+'/units/'+session.unitIds[0]+'/';
 const request=(part:string,payload?:object,key?:string,label='demo-a-owner')=>fetch(path+part,{headers:{'x-demo-session':label,...(payload?{'content-type':'application/json','Idempotency-Key':key!}:{})},...(payload?{method:'POST',body:JSON.stringify(payload)}:{})});
 let r=await request('operations-imports',{rows:[{name:'Aluno Exemplo Relatório',memberRef:'DEMO-REPORT-1'}]},'preview-report');
 assert.equal(r.status,201);const batch=await r.json();
 r=await request('operations-imports/'+batch.id+'/commit',{},'commit-report');assert.equal(r.status,200);
 const report=await request('portability-import-report').then(r=>r.json());const item=report.items.find((i:any)=>i.id===batch.id);
 assert.equal(item.inputCount,1);assert.equal(item.committedCount,1);assert.equal(item.status,'committed');
 r=await request('portability-exports',{format:'csv'},'export-report');assert.equal(r.status,201);const first=await r.json();
 r=await request('portability-exports',{format:'csv'},'export-report');assert.equal(r.status,201);assert.equal((await r.json()).receiptId,first.receiptId);
 r=await request('portability-exports',{format:'json'},'export-report');assert.equal(r.status,409);
 r=await request('portability-exports',undefined,undefined,'demo-a-reception');assert.equal(r.status,403);
 assert.equal((await request('portability-exports').then(r=>r.json())).items.length,1);
 }finally{await api.close()}
});
