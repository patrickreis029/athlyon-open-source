import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startLocalApi} from '../server.ts';
import {createDb,seedDemo} from '../../db/index.mjs';
import {studentProfileRoute} from './student-profile.ts';
test('profile atomic synthetic creation, versioning, unit/tenant isolation, relationship history, no access or financial effects',async()=>{
 const db=await createDb();try{
 const ids=await seedDemo(db),ctx={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId},second={...ctx,unitId:ids.secondUnitId},other={tenantId:ids.otherTenantId,unitId:ids.otherUnitId,actorId:ids.otherActorId};
 async function run(resource:string,m:string,id?:string,action?:string,x:Record<string,unknown>={},c=ctx,query=''){return db.withContext(c,async tx=>{const route=studentProfileRoute(m,resource,id,action,new URLSearchParams(query))!;await route.authorize!(tx,c);return route.run(tx,c,x)})}
 const totals=async()=>Promise.all(['enrollment','invoice','contract','entitlement','finance_posting'].map(t=>db.query('SELECT count(*) AS n FROM '+t).then(r=>r.rows[0].n)));
 const before=await totals(),count0=(await db.query('SELECT count(*) AS n FROM student')).rows[0].n;
 await assert.rejects(()=>run('student-profiles','POST',undefined,undefined,{name:'Aluno Exemplo X',email:'real@example.com'}));
 assert.equal((await db.query('SELECT count(*) AS n FROM student')).rows[0].n,count0);
 const p:any=await run('student-profiles','POST',undefined,undefined,{name:'Aluno Exemplo Ficha',memberRef:'DEMO-FICHA',preferredName:'DEMO-PREF',email:'demo-ficha@example.invalid',phone:'DEMO-PHONE',birthDate:'2012-01-01',documentRef:'DEMO-DOC',address:'DEMO-RUA 01',emergencyName:'DEMO-RESP',emergencyPhone:'DEMO-FONE'});
 assert.equal(p.name,'Aluno Exemplo Ficha');assert.equal(p.version,1);assert.equal(p.birthDate,'2012-01-01');assert.equal(p.status,'registered');
 await assert.rejects(()=>run('student-profiles','POST',undefined,undefined,{name:'Aluno Exemplo Outro',documentRef:'DEMO-DOC'}));
 assert.equal(Number((await db.query('SELECT count(*) AS n FROM student')).rows[0].n),Number(count0)+1);
 const next:any=await run('student-profiles','PATCH',p.studentId,undefined,{expectedVersion:1,email:null});assert.equal(next.email,null);assert.equal(next.version,2);
 await assert.rejects(()=>run('student-profiles','PATCH',p.id,undefined,{expectedVersion:1,phone:'DEMO-ALT'}));
 await assert.rejects(()=>run('student-profiles','PATCH',p.id,undefined,{expectedVersion:2,emergencyPhone:null}));
 assert.equal((await run('student-profiles','GET',undefined,undefined,{},ctx,'search=FICHA') as any).items.length,1);
 assert.equal((await run('student-profiles','GET',undefined,undefined,{},second) as any).items.length,0);
 assert.equal((await run('student-profiles','GET',undefined,undefined,{},other) as any).items.length,0);
 await assert.rejects(()=>run('student-profiles','GET',p.id,undefined,{},second));
 const rel:any=await run('student-relations','POST',undefined,undefined,{studentId:p.id,relatedStudentId:ids.studentId,role:'legal_guardian',startsOn:'2020-01-01'});
 await assert.rejects(()=>run('student-relations','POST',undefined,undefined,{studentId:p.id,relatedStudentId:ids.otherStudentId,role:'financial_guardian',startsOn:'2020-01-01'}));
 await assert.rejects(()=>run('student-relations','POST',undefined,undefined,{studentId:p.id,relatedStudentId:p.id,role:'dependent',startsOn:'2020-01-01'}));
 assert.equal((await run('student-relations','POST',rel.id,'revoke') as any).status,'revoked');
 assert.equal((await run('student-relations','GET',undefined,undefined,{},ctx,'studentId='+p.id) as any).items.length,1);
 const newRel:any=await run('student-relations','POST',undefined,undefined,{studentId:p.id,relatedStudentId:ids.studentId,role:'legal_guardian',startsOn:'2021-01-01'});assert.notEqual(newRel.id,rel.id);
 await assert.rejects(()=>run('student-relations','GET',undefined,undefined,{}, {...ctx,actorId:ids.receptionActorId}));
 const read:any=await run('student-profiles','GET',p.id,undefined,{}, {...ctx,actorId:ids.receptionActorId});assert.equal(read.id,p.id);
 await assert.rejects(()=>db.withContext(ctx,t=>t.query('DELETE FROM student_relation WHERE id=$1',[rel.id])));
 assert.deepEqual(await totals(),before);
 const audit=await db.withContext(ctx,t=>t.query("SELECT entity,action FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity IN ('student_profile','student_relation')",[ctx.tenantId,ctx.unitId]));assert.ok(audit.rows.length>=5);
 }finally{await db.close()}
});
test('student profile HTTP replay, valid atomic creation, delegated profile and owner-only relation',async()=>{
 const app=await startLocalApi({port:0});try{
 const addr=app.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port,owner={'x-demo-session':'demo-a-owner'};
 const s=await fetch(base+'/dev/session',{headers:owner}).then(r=>r.json()),unit=base+'/api/v1/tenants/'+s.tenantId+'/units/'+s.unitIds[0];
 async function post(path:string,body:object,status:number,key=randomUUID(),session='demo-a-owner'){const r=await fetch(unit+path,{method:'POST',headers:{'x-demo-session':session,'content-type':'application/json','Idempotency-Key':key},body:JSON.stringify(body)});assert.equal(r.status,status);return r.json()}
 const key=randomUUID(),body={name:'Aluno Exemplo HTTP',documentRef:'DEMO-HTTP'};
 const x=await post('/student-profiles',body,201,key,'demo-a-reception');assert.equal((await post('/student-profiles',body,201,key,'demo-a-reception')).id,x.id);
 await post('/student-profiles',{...body,documentRef:'DEMO-OTHER'},409,key,'demo-a-reception');
 const core=await fetch(unit+'/students/'+x.studentId,{headers:owner}).then(r=>r.json());assert.equal(core.name,body.name);
 const denied=await fetch(unit+'/student-relations',{headers:{'x-demo-session':'demo-a-reception'}});assert.equal(denied.status,403);
 assert.equal((await fetch(unit+'/student-profiles',{headers:{'x-demo-session':'demo-a-finance'}})).status,403);
 const other=base+'/api/v1/tenants/'+s.tenantId+'/units/'+s.unitIds[1];assert.equal((await fetch(other+'/student-profiles/'+x.id,{headers:owner})).status,404);
 }finally{await app.close()}
});
