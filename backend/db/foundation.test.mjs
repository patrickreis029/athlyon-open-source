import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDb,seedDemo,DbScopeError} from './index.mjs';

const db=await createDb({allowDevDomain:true});
const d=await seedDemo(db);
const c={tenantId:d.tenantId,unitId:d.unitId,actorId:d.actorId};
const other={tenantId:d.otherTenantId,unitId:d.otherUnitId,actorId:d.otherActorId};
const cash={...c,actorId:d.financeActorId};
const recep={...c,actorId:d.receptionActorId};
const scoped=(ctx,fn)=>db.withContext(ctx,fn);
const domain=(ctx,fn)=>db.withDomainContext(ctx,fn);
const rows=async(tx,sql,params=[]) => (await tx.query(sql,params)).rows;
const q=(ctx,sql,params=[])=>scoped(ctx,tx=>tx.query(sql,params));
const id=()=>randomUUID();
console.log((await db.query('select version() AS backend')).rows[0].backend);
const migrationDir=new URL('./migrations/',import.meta.url);
const expectedMigrations=(await readdir(migrationDir)).filter(n=>/^\d{4}_[a-z0-9_]+\.sql$/.test(n)).sort();
const initialMigrations=await db.query('SELECT name,checksum FROM athlyon_meta.migration ORDER BY name');
await test('migrações locais ordenadas e checksummed, seed repetível',async()=>{
  assert.deepEqual(initialMigrations.rows.map(x=>x.name),expectedMigrations);
  for(const row of initialMigrations.rows)assert.equal(row.checksum,createHash('sha256').update(await readFile(new URL(row.name,migrationDir))).digest('hex'));
  assert.ok(initialMigrations.rows.every(x=>/^[a-f\d]{64}$/.test(x.checksum)));
  await seedDemo(db);
  assert.equal((await q(c,'SELECT id FROM student')).rows.length,1);
  assert.equal((await q(other,'SELECT id FROM student')).rows.length,1);
});
await test('vínculos ativos e isolamento de empresas/unidades, inclusive owner escopo de rota',async()=>{
  assert.deepEqual((await q(c,'SELECT id FROM unit')).rows,[{id:d.unitId}]);
  const a=await scoped({tenantId:c.tenantId,actorId:c.actorId},tx=>rows(tx,'SELECT id FROM unit ORDER BY id'));
  assert.equal(a.length,2);
  assert.equal((await q(other,'SELECT id FROM student WHERE id=$1',[d.studentId])).rows.length,0);
  assert.equal((await q(c,'SELECT id FROM student WHERE id=$1',[d.otherStudentId])).rows.length,0);
  await assert.rejects(q({...other,actorId:d.actorId},'SELECT id FROM student'),DbScopeError);
  await assert.rejects(q({...c,actorId:d.disabledActorId},'SELECT id FROM student'),DbScopeError);
  await assert.rejects(q({...recep,unitId:d.secondUnitId},'SELECT id FROM student'),DbScopeError);
});
await test('CRUD funcional de cadastro (criar, consultar, atualizar e inativar; sem exclusão física)',async()=>{
  const n=id();
  const created=await q(recep,'INSERT INTO student(tenant_id,id,home_unit_id,display_name,member_ref) VALUES($1,$2,$3,$4,$5) RETURNING *',[c.tenantId,n,c.unitId,'Aluno de cadastro sintético','REF-'+n]);
  assert.equal(created.rows[0].version,1);
  assert.equal((await q(recep,'SELECT student_id FROM student_unit WHERE student_id=$1',[n])).rows.length,1);
  const update=await q(recep,"UPDATE student SET display_name='Alterado' WHERE id=$1 AND version=$2 RETURNING *",[n,1]);
  assert.equal(update.rows[0].version,2);
  assert.equal((await q(recep,"UPDATE student SET display_name='Conflito' WHERE id=$1 AND version=1",[n])).affectedRows,0);
  await assert.rejects(q(recep,"UPDATE student SET status='inactive',access_blocked=true WHERE id=$1",[n]),/Owner required/);
  assert.equal((await q(c,"UPDATE student SET status='inactive',access_blocked=true WHERE id=$1 RETURNING status",[n])).rows[0].status,'inactive');
  await assert.rejects(q(c,'DELETE FROM student WHERE id=$1',[n]),/permission denied/);
  await assert.rejects(q(c,'UPDATE student SET version=20 WHERE id=$1',[n]),/permission denied/);
  const audit=(await q(c,'SELECT entity,action,principal_id FROM audit_event WHERE entity_id=$1',[n])).rows;
  assert.equal(audit.length,4);
  assert.equal(audit.filter(r=>r.principal_id===d.receptionActorId).length,3);assert.equal(audit.filter(r=>r.principal_id===d.actorId).length,1);
});
await test('FK composta rejeita vínculo a outra unidade de tenant e app não altera identificadores',async()=>{
  await assert.rejects(db.query('INSERT INTO athlyon.student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[c.tenantId,id(),d.otherUnitId,'Erro de fixture']),/foreign key constraint/);
  await assert.rejects(q(c,'UPDATE student SET tenant_id=$2 WHERE id=$1',[d.studentId,d.otherTenantId]),/permission denied/);
  await assert.rejects(q(recep,'INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[c.tenantId,id(),d.secondUnitId,'Fora do escopo']),/row-level security/);
  await assert.rejects(q(recep,"UPDATE membership SET role_name='owner' WHERE principal_id=$1",[d.receptionActorId]),/permission denied/);
});
const enrollmentId=id(),contractId=id(),invoiceId=id(),rightId=id();
await test('matrícula e contrato iniciam pendentes atomicamente, snapshot plan_version/amount/period',async()=>{
  await scoped(recep,async tx=>{
    const e=(await rows(tx,'INSERT INTO enrollment(tenant_id,id,unit_id,student_id,plan_id,plan_version) VALUES($1,$2,$3,$4,$5,1) RETURNING *',[c.tenantId,enrollmentId,c.unitId,d.studentId,d.planId]))[0];
    assert.equal(e.status,'pending_contract');assert.equal(Number(e.amount_minor_snapshot),9900);assert.equal(e.period_snapshot,'monthly');
    await tx.query('INSERT INTO contract(tenant_id,id,unit_id,enrollment_id,template_version) VALUES($1,$2,$3,$4,1)',[c.tenantId,contractId,c.unitId,enrollmentId]);
  });
  await q(c,"UPDATE plan SET amount_minor=12900,period='annual' WHERE id=$1",[d.planId]);
  const snapshot=(await q(c,'SELECT amount_minor_snapshot,period_snapshot,plan_version FROM enrollment WHERE id=$1',[enrollmentId])).rows[0];
  assert.equal(Number(snapshot.amount_minor_snapshot),9900);assert.equal(snapshot.period_snapshot,'monthly');assert.equal(snapshot.plan_version,1);
  await assert.rejects(q(c,'INSERT INTO enrollment(tenant_id,id,unit_id,student_id,plan_id,plan_version) VALUES($1,$2,$3,$4,$5,1)',[c.tenantId,id(),c.unitId,d.studentId,d.planId]),/Plan is unavailable/);
  await assert.rejects(q(c,"UPDATE enrollment SET status='active' WHERE id=$1",[enrollmentId]),/Administrative transition not permitted/);
  await assert.rejects(q(cash,"INSERT INTO invoice(tenant_id,id,unit_id,enrollment_id,amount_minor,due_on,cycle_key) VALUES($1,$2,$3,$4,9900,CURRENT_DATE,'early')",[c.tenantId,id(),c.unitId,enrollmentId]),/Signed contract/);
});
await test('aceite sintético via domínio owner, financeiro gera fatura elegível, vínculo ao direito pendente',async()=>{
  await assert.rejects(domain(recep,tx=>tx.query('SELECT 1')),DbScopeError);
  await assert.rejects(domain(cash,tx=>tx.query('SELECT 1')),DbScopeError);
  await domain(c,async tx=>{
    await tx.query("UPDATE contract SET status='signed',acceptance_ref='aceite-ficticio',signed_at=now() WHERE id=$1",[contractId]);
    await tx.query("UPDATE enrollment SET status='pending_payment' WHERE id=$1",[enrollmentId]);
  });
  await assert.rejects(q(cash,"INSERT INTO invoice(tenant_id,id,unit_id,enrollment_id,amount_minor,due_on,cycle_key) VALUES($1,$2,$3,$4,12900,CURRENT_DATE,'wrong')",[c.tenantId,id(),c.unitId,enrollmentId]),/correct enrollment amount/);
  await scoped(cash,async tx=>{
    await tx.query("INSERT INTO invoice(tenant_id,id,unit_id,enrollment_id,amount_minor,due_on,cycle_key) VALUES($1,$2,$3,$4,9900,CURRENT_DATE,'initial')",[c.tenantId,invoiceId,c.unitId,enrollmentId]);
    await tx.query("INSERT INTO entitlement(tenant_id,id,unit_id,enrollment_id,invoice_id,valid_from,valid_until) VALUES($1,$2,$3,$4,$5,now()-interval '10 days',now()+interval '20 days')",[c.tenantId,rightId,c.unitId,enrollmentId,invoiceId]);
  });
  await assert.rejects(q(cash,"UPDATE invoice SET status='paid' WHERE id=$1",[invoiceId]),/permission denied/);
  assert.equal((await q(recep,'SELECT id FROM invoice WHERE id=$1',[invoiceId])).rows.length,0);
  assert.equal((await q(c,'SELECT status FROM entitlement WHERE id=$1',[rightId])).rows[0].status,'pending');
  await assert.rejects(domain(c,tx=>tx.query("UPDATE invoice SET status='paid' WHERE id=$1",[invoiceId])),/Confirmed unrefunded/);
});
await test('evento sintético validado, sem duplicação, direito ativa somente após confirmação',async()=>{
  const event=id();let activeAt;
  await assert.rejects(domain(c,tx=>tx.query("INSERT INTO payment_event(tenant_id,unit_id,invoice_id,event_id,type,amount_minor) VALUES($1,$2,$3,$4,'confirmed',1)",[c.tenantId,c.unitId,invoiceId,event])),/must match invoice/);
  await domain(c,async tx=>{
    await tx.query("INSERT INTO payment_event(tenant_id,unit_id,invoice_id,event_id,type,amount_minor) VALUES($1,$2,$3,$4,'confirmed',9900)",[c.tenantId,c.unitId,invoiceId,event]);
    await tx.query("UPDATE invoice SET status='paid' WHERE id=$1",[invoiceId]);
    await tx.query("UPDATE enrollment SET status='active' WHERE id=$1",[enrollmentId]);
    const r=(await rows(tx,"UPDATE entitlement SET status='active',valid_from=now(),valid_until=now()+interval '1 month' WHERE id=$1 RETURNING *",[rightId]))[0];
    activeAt=r.valid_from;
    assert.equal(r.status,'active');assert.ok(new Date(r.valid_until)>new Date(r.valid_from));
    await tx.query("INSERT INTO payment(tenant_id,id,unit_id,invoice_id,amount_minor,merchant_account_ref,status) VALUES($1,$2,$3,$4,9900,'fixture-receiver','confirmed')",[c.tenantId,id(),c.unitId,invoiceId]);
  });
  await assert.rejects(domain(c,tx=>tx.query("INSERT INTO payment_event(tenant_id,unit_id,invoice_id,event_id,type,amount_minor) VALUES($1,$2,$3,$4,'confirmed',9900)",[c.tenantId,c.unitId,invoiceId,event])),/unique constraint/);
  const right=(await q(c,'SELECT status,valid_from,valid_until FROM entitlement WHERE id=$1',[rightId])).rows[0];
  assert.equal(right.status,'active');assert.equal(String(right.valid_from),String(activeAt));
  assert.equal((await q(other,'SELECT id FROM entitlement WHERE id=$1',[rightId])).rows.length,0);
});
await test('rollback de atualização incompleta: refund sem revogação não pode commit',async()=>{
  const rejectedEvent=id();
  await assert.rejects(domain(c,async tx=>{
    await tx.query("INSERT INTO payment_event(tenant_id,unit_id,invoice_id,event_id,type,amount_minor) VALUES($1,$2,$3,$4,'refund',9900)",[c.tenantId,c.unitId,invoiceId,rejectedEvent]);
    await tx.query("UPDATE invoice SET status='refunded' WHERE id=$1",[invoiceId]);
  }),/Commit refused/);
  assert.equal((await q(c,'SELECT status FROM invoice WHERE id=$1',[invoiceId])).rows[0].status,'paid');
  assert.equal((await domain(c,tx=>rows(tx,'SELECT event_id FROM payment_event WHERE event_id=$1',[rejectedEvent]))).length,0);
});
await test('reembolso sintético mantém estados auditáveis e revoga direito',async()=>{
  await domain(c,async tx=>{
    await tx.query("INSERT INTO payment_event(tenant_id,unit_id,invoice_id,event_id,type,amount_minor) VALUES($1,$2,$3,$4,'refund',9900)",[c.tenantId,c.unitId,invoiceId,id()]);
    await tx.query("UPDATE invoice SET status='refunded' WHERE id=$1",[invoiceId]);
    await tx.query("UPDATE enrollment SET status='pending_payment' WHERE id=$1",[enrollmentId]);
    await tx.query("UPDATE entitlement SET status='revoked' WHERE id=$1",[rightId]);
    await tx.query("UPDATE payment SET status='refunded' WHERE invoice_id=$1",[invoiceId]);
  });
  await assert.rejects(domain(c,tx=>tx.query("UPDATE entitlement SET status='active' WHERE id=$1",[rightId])),/terminal/);
  assert.equal((await q(c,'SELECT status FROM invoice WHERE id=$1',[invoiceId])).rows[0].status,'refunded');
  assert.equal((await q(c,'SELECT status FROM entitlement WHERE id=$1',[rightId])).rows[0].status,'revoked');
  assert.ok((await q(c,'SELECT id FROM audit_event WHERE entity_id=$1',[rightId])).rows.length>=3);
});
await test('idempotência escopada e transação rollback de cadastro',async()=>{
  const hash=createHash('sha256').update('corpo sintetico').digest('hex'),key=id();
  await q(c,'INSERT INTO api_idempotency(tenant_id,unit_id,principal_id,operation,idempotency_key,request_hash,response_status,response_body) VALUES($1,$2,$3,$4,$5,$6,201,$7)',[c.tenantId,c.unitId,c.actorId,'test',key,hash,JSON.stringify({id:enrollmentId})]);
  assert.equal((await q(c,'SELECT idempotency_key FROM api_idempotency WHERE idempotency_key=$1',[key])).rows.length,1);
  assert.equal((await q(recep,'SELECT idempotency_key FROM api_idempotency WHERE idempotency_key=$1',[key])).rows.length,0);
  const rollbackId=id();
  await assert.rejects(scoped(c,async tx=>{
    await tx.query('INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[c.tenantId,rollbackId,c.unitId,'rollback']);
    throw new Error('Synthetic transaction aborted');
  }),/Synthetic transaction aborted/);
  assert.equal((await q(c,'SELECT id FROM student WHERE id=$1',[rollbackId])).rows.length,0);
  assert.equal((await q(c,'SELECT id FROM audit_event WHERE entity_id=$1',[rollbackId])).rows.length,0);
});
await test('RLS forçada, papel app sem superuser/login/bypass; auditoria não recebe alteração manual',async()=>{
 const cata=(await db.query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid WHERE n.nspname='athlyon' AND relkind='r'")).rows;
 assert.ok(cata.length>=22);assert.ok(cata.every(x=>x.relrowsecurity&&x.relforcerowsecurity));
 const roles=(await db.query("SELECT rolname,rolsuper,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname IN ('athlyon_app','athlyon_domain','athlyon_link_writer','athlyon_audit_writer')")).rows;
 assert.equal(roles.length,4);assert.ok(roles.every(r=>!r.rolsuper&&!r.rolbypassrls&&!r.rolcanlogin));
 await assert.rejects(q(c,'DELETE FROM audit_event'),/permission denied/);
 assert.equal((await db.query("SELECT has_schema_privilege('athlyon_app','athlyon_meta','USAGE') x")).rows[0].x,false);
 assert.equal((await q(cash,'SELECT id FROM audit_event')).rows.length,0);
});
await test('domínio desativado por padrão e sem contexto o wrapper recusa',async()=>{
 const isolated=await createDb();
 try{await seedDemo(isolated);await assert.rejects(isolated.withDomainContext(c,tx=>tx.query('SELECT 1')),DbScopeError)}finally{await isolated.close()}
 await assert.rejects(db.withContext({},tx=>tx.query('SELECT 1')),DbScopeError);
});
await test('persistência local: reabrir com mesmos checksums não recria fixtures',async()=>{
 const path=await mkdtemp(join(tmpdir(),'athlyon-db-test-'));
 let local;
 try{
  local=await createDb({dataDir:path});await seedDemo(local);
  const newName='Nome persistido sintético';
  await local.withContext(c,tx=>tx.query('UPDATE student SET display_name=$1 WHERE id=$2',[newName,d.studentId]));
  await local.close();local=undefined;
  local=await createDb({dataDir:path});await seedDemo(local);
  const rec=await local.withContext(c,tx=>tx.query('SELECT display_name,version FROM student WHERE id=$1',[d.studentId]));
  assert.equal(rec.rows[0].display_name,newName);assert.equal(rec.rows[0].version,2);
  assert.deepEqual((await local.query('SELECT name FROM athlyon_meta.migration ORDER BY name')).rows.map(x=>x.name),expectedMigrations);
 } finally{if(local)await local.close();await rm(path,{recursive:true,force:true})}
});
await db.close();
