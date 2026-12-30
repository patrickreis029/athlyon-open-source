import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
// Resolve the pinned package by name (NODE_PATH can point to an already-installed
// local copy). No network connection or live Supabase database is used.
const { PGlite } = createRequire(import.meta.url)('@electric-sql/pglite');

const id = (n) => '00000000-0000-4000-8000-' + n.toString().padStart(12, '0');
const [t1,t2,p1,p2,pReception,pFinance,pDisabled,c1,c2,u1,u12,u2,s1,s2,sTemp,pl1,pl2,en1,en2,co1,in1,ent1] =
  Array.from({length:22}, (_,i)=>id(i+1));
const schema = await readFile(new URL('./schema.sql',import.meta.url),'utf8');
const db = new PGlite();
await db.waitReady;
await db.exec(schema);
console.log('PGlite local Postgres:',(await db.query('select version() as version')).rows[0].version);
const qry = async (sql, args = []) => (await db.query(sql,args)).rows;
const exec = async (sql,args=[]) => db.query(sql,args);
const as = async (actor, tenant, fn) => {
  return db.transaction(async tx => {
    await tx.exec('SET LOCAL ROLE athlyon_spike_app; SET LOCAL search_path = athlyon_spike, pg_catalog');
    if (actor) await tx.query("SELECT set_config('athlyon_spike.actor',$1,true)",[actor]);
    if (tenant) await tx.query("SELECT set_config('athlyon_spike.tenant',$1,true)",[tenant]);
    return fn(tx);
  });
};
const rows = async (tx,sql,args=[]) => (await tx.query(sql,args)).rows;
const count = async (tx,table) => Number((await rows(tx,'SELECT count(*) n FROM '+table))[0].n);
// table identifiers in count() are literal test cases only; data is parameterized.
await db.transaction(async tx => {
  for (const [tenant,name] of [[t1,'Rede fictícia A'],[t2,'Rede fictícia B']]) {
    await tx.query('INSERT INTO tenant VALUES($1,$2)',[tenant,name]);
  }
  for (const [tenant,company,cnpj] of [[t1,c1,'FAKE0000000001'],[t2,c2,'FAKE0000000002']]) {
    await tx.query('INSERT INTO company VALUES($1,$2,$3,$4)',[tenant,company,'Empresa sintética',cnpj]);
  }
  for(const [tenant,unit,company,name] of [[t1,u1,c1,'A1'],[t1,u12,c1,'A2'],[t2,u2,c2,'B1']]) {
    await tx.query('INSERT INTO unit VALUES($1,$2,$3,$4)',[tenant,unit,company,name]);
  }
  for(const [principal,enabled] of [[p1,true],[p2,true],[pReception,true],[pFinance,true],[pDisabled,false]]) {
    await tx.query('INSERT INTO principal VALUES($1,$2,$3)',[principal,'synthetic-'+principal,enabled]);
  }
  for(const [i,tenant,principal,unit,role] of [[101,t1,p1,null,'owner'],[102,t2,p2,null,'owner'],[103,t1,pReception,u1,'reception'],[104,t1,pFinance,u1,'finance'],[105,t1,pDisabled,null,'owner']]) {
    await tx.query('INSERT INTO membership(tenant_id,id,principal_id,unit_id,role_name) VALUES($1,$2,$3,$4,$5)',[tenant,id(i),principal,unit,role]);
  }
});
await test('sem contexto: nenhuma linha de organização e escrita negada',async()=>{
  await as(null,null,async tx=>{
    assert.equal(await count(tx,'tenant'),0);
    assert.equal(await count(tx,'student'),0);
  });
  await assert.rejects(as(null,null,tx=>tx.query('INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[t1,s1,u1,'Sem autorização'])),/row-level security/);
});
await test('owner A/B criam alunos, links, planos e matrículas pendentes',async()=>{
  for(const [tenant,actor,unit,student,plan,enrollment] of [[t1,p1,u1,s1,pl1,en1],[t2,p2,u2,s2,pl2,en2]]) {
    await as(actor,tenant,async tx=>{
      await tx.query('INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[tenant,student,unit,'Aluno sintético']);
      await tx.query('INSERT INTO plan(tenant_id,id,unit_id,name,amount_minor) VALUES($1,$2,$3,$4,$5)',[tenant,plan,unit,'Mensal fictício',4990]);
      await tx.query("INSERT INTO enrollment(tenant_id,id,unit_id,student_id,plan_id,starts_on) VALUES($1,$2,$3,$4,$5,'2027-01-01')",[tenant,enrollment,unit,student,plan]);
      assert.equal(await count(tx,'student'),1);
      assert.equal(await count(tx,'plan'),1);
      assert.equal((await rows(tx,'SELECT status FROM enrollment'))[0].status,'pending');
    });
  }
});
await test('tenant A não lê/edita/exclui tenant B; tenant B não lê A',async()=>{
  await as(p1,t1,async tx=>{
    assert.deepEqual((await rows(tx,'SELECT id FROM student')).map(r=>r.id),[s1]);
    assert.deepEqual((await rows(tx,'SELECT id FROM plan')).map(r=>r.id),[pl1]);
    assert.equal((await tx.query('UPDATE student SET display_name=$1 WHERE tenant_id=$2 AND id=$3',['não ocorre',t2,s2])).affectedRows,0);
    assert.equal((await tx.query('DELETE FROM student WHERE tenant_id=$1 AND id=$2',[t2,s2])).affectedRows,0);
  });
  await as(p2,t2,async tx=>assert.deepEqual((await rows(tx,'SELECT id FROM student')).map(r=>r.id),[s2]));
  await as(p1,t2,async tx=>assert.equal(await count(tx,'student'),0));
  await as(pDisabled,t1,async tx=>assert.equal(await count(tx,'student'),0));
  await assert.rejects(as(p1,t1,tx=>tx.query('INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[t2,id(50),u2,'não ocorre'])),/row-level security/);
});
await test('FKs compostas impedem unidade/plano/aluno de outro tenant, mesmo dados em uma operação privilegiada de fixture',async()=>{
  await assert.rejects(exec('INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[t1,id(51),u2,'inconsistente']),/foreign key constraint/);
  await assert.rejects(exec('INSERT INTO student_unit VALUES($1,$2,$3)',[t1,s2,u1]),/foreign key constraint/);
  await assert.rejects(exec("INSERT INTO enrollment(tenant_id,id,unit_id,student_id,plan_id,starts_on) VALUES($1,$2,$3,$4,$5,'2027-01-01')",[t1,id(52),u1,s1,pl2]),/foreign key constraint/);
});
await test('CRUD local: owner cria, altera e apaga aluno sintético sem vínculos; auditoria sem conteúdo pessoal',async()=>{
  await as(p1,t1,async tx=>{
    await tx.query('INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[t1,sTemp,u1,'Temp']);
    await tx.query('UPDATE student SET display_name=$1 WHERE tenant_id=$2 AND id=$3',['Renomeado',t1,sTemp]);
    assert.equal((await rows(tx,'SELECT display_name FROM student WHERE id=$1',[sTemp]))[0].display_name,'Renomeado');
    await tx.query('DELETE FROM student_unit WHERE tenant_id=$1 AND student_id=$2 AND unit_id=$3',[t1,sTemp,u1]);
    await tx.query('DELETE FROM student WHERE tenant_id=$1 AND id=$2',[t1,sTemp]);
    assert.equal((await rows(tx,'SELECT id FROM student WHERE id=$1',[sTemp])).length,0);
    assert.deepEqual((await rows(tx,"SELECT action FROM audit_event WHERE entity_id=$1 AND entity='student' ORDER BY id",[sTemp])).map(r=>r.action),['INSERT','UPDATE','DELETE']);
  });
});
await test('escopo por unidade: recepção A1 não vê unidade A2 ou B',async()=>{
  const sOther=id(53);
  await as(p1,t1,tx=>tx.query('INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[t1,sOther,u12,'Aluno unidade 2']));
  await as(pReception,t1,async tx=>{
    assert.deepEqual((await rows(tx,'SELECT id FROM unit')).map(r=>r.id),[u1]);
    assert.deepEqual((await rows(tx,'SELECT id FROM student')).map(r=>r.id),[s1]);
    assert.equal((await tx.query('UPDATE student SET display_name=$1 WHERE id=$2',['não ocorre',sOther])).affectedRows,0);
  });
  await assert.rejects(as(pReception,t1,tx=>tx.query('INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[t1,id(54),u12,'fora do escopo'])),/row-level security/);
});
await test('mesma identidade reaproveitada dentro do tenant, ligação permitida a owner',async()=>{
  const pOther=id(55), eOther=id(56);
  await as(p1,t1,async tx=>{
    await tx.query('INSERT INTO student_unit VALUES($1,$2,$3)',[t1,s1,u12]);
    await tx.query('INSERT INTO plan(tenant_id,id,unit_id,name,amount_minor) VALUES($1,$2,$3,$4,$5)',[t1,pOther,u12,'Plano unidade 2',6000]);
    await tx.query("INSERT INTO enrollment(tenant_id,id,unit_id,student_id,plan_id,starts_on) VALUES($1,$2,$3,$4,$5,'2027-01-01')",[t1,eOther,u12,s1,pOther]);
    assert.equal((await rows(tx,'SELECT count(*) n FROM enrollment WHERE student_id=$1',[s1]))[0].n,2);
  });
  await assert.rejects(as(pReception,t1,tx=>tx.query('INSERT INTO student_unit VALUES($1,$2,$3)',[t1,s1,u1])),/row-level security/);
});
await test('financeiro cria fatura de ciclo, recepção não lê/gera fatura; aluno/contrato não implica direito de acesso',async()=>{
  await as(p1,t1,tx=>tx.query('INSERT INTO contract(tenant_id,id,unit_id,enrollment_id,version) VALUES($1,$2,$3,$4,$5)',[t1,co1,u1,en1,1]));
  await as(pFinance,t1,tx=>tx.query("INSERT INTO invoice(tenant_id,id,unit_id,enrollment_id,amount_minor,due_on,cycle_key) VALUES($1,$2,$3,$4,$5,'2027-02-01',$6)",[t1,in1,u1,en1,4990,'2027-02']));
  await as(pReception,t1,async tx=>{
    assert.equal(await count(tx,'invoice'),0);
    assert.equal(await count(tx,'entitlement'),0);
    assert.equal((await rows(tx,'SELECT status FROM contract'))[0].status,'draft');
  });
  await assert.rejects(as(pReception,t1,tx=>tx.query("INSERT INTO invoice(tenant_id,id,unit_id,enrollment_id,amount_minor,due_on,cycle_key) VALUES($1,$2,$3,$4,$5,'2027-03-01',$6)",[t1,id(61),u1,en1,4990,'2027-03'])),/row-level security/);
  await assert.rejects(as(pFinance,t1,tx=>tx.query("INSERT INTO invoice(tenant_id,id,unit_id,enrollment_id,amount_minor,due_on,cycle_key) VALUES($1,$2,$3,$4,$5,'2027-02-01',$6)",[t1,id(62),u1,en1,4990,'2027-02'])),/unique constraint/);
});
await test('nenhuma transição paga/ativa/assinada manual, nem alteração de papel/auditoria',async()=>{
  await assert.rejects(as(p1,t1,tx=>tx.query("UPDATE invoice SET status='paid' WHERE id=$1",[in1])),/permission denied/);
  await assert.rejects(as(p1,t1,tx=>tx.query("UPDATE enrollment SET status='active' WHERE id=$1",[en1])),/permission denied/);
  await assert.rejects(as(p1,t1,tx=>tx.query("UPDATE contract SET status='signed' WHERE id=$1",[co1])),/permission denied/);
  await assert.rejects(as(p1,t1,tx=>tx.query("INSERT INTO entitlement(tenant_id,id,unit_id,enrollment_id,invoice_id,valid_from,valid_until,status) VALUES($1,$2,$3,$4,$5,now(),now()+interval '1 day','active')",[t1,ent1,u1,en1,in1])),/permission denied/);
  await assert.rejects(as(pReception,t1,tx=>tx.query("UPDATE membership SET role_name='owner' WHERE principal_id=$1",[pReception])),/permission denied/);
  await assert.rejects(as(p1,t1,tx=>tx.query("DELETE FROM audit_event WHERE tenant_id=$1",[t1])),/permission denied/);
});
await test('auditoria isolada e papel financeiro sem alteração de perfil de aluno',async()=>{
  await as(p2,t2,async tx=>{
    const audited = await rows(tx,'SELECT tenant_id,entity,action FROM audit_event');
    assert.ok(audited.length>0);
    assert.ok(audited.every(r=>r.tenant_id===t2));
  });
  await as(pFinance,t1,async tx=>{
    assert.equal(await count(tx,'audit_event'),0);
    assert.equal((await tx.query('UPDATE student SET display_name=$1 WHERE id=$2',['não ocorre',s1])).affectedRows,0);
  });
});
await test('contexto transacional não vaza para próxima requisição',async()=>{
  await as(p1,t1,async tx=>assert.ok(await count(tx,'student')>0));
  await as(null,null,async tx=>assert.equal(await count(tx,'student'),0));
});
await test('recepção registra aluno e matrícula pendente na própria unidade, com vínculo e auditoria atômicos',async()=>{
  const sNew=id(71),eNew=id(72);
  await as(pReception,t1,async tx=>{
    await tx.query('INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[t1,sNew,u1,'Cadastro de recepção sintético']);
    assert.equal((await rows(tx,'SELECT count(*) n FROM student_unit WHERE student_id=$1 AND unit_id=$2',[sNew,u1]))[0].n,1);
    await tx.query("INSERT INTO enrollment(tenant_id,id,unit_id,student_id,plan_id,starts_on) VALUES($1,$2,$3,$4,$5,'2027-01-01')",[t1,eNew,u1,sNew,pl1]);
    assert.equal((await rows(tx,'SELECT status FROM enrollment WHERE id=$1',[eNew]))[0].status,'pending');
    assert.equal(await count(tx,'entitlement'),0);
  });
  await as(p1,t1,async tx=>{
    const actions=await rows(tx,'SELECT entity,action,principal_id FROM audit_event WHERE entity_id=$1 ORDER BY id',[sNew]);
    assert.equal(actions.length,2);
    assert.ok(actions.every(a=>a.principal_id===pReception&&a.action==='INSERT'));
  });
});
await test('vínculo de entitlement inclui tenant, unidade, matrícula e fatura; fixture pendente não é autorização real',async()=>{
  const invoiceB=id(73);
  await as(p2,t2,tx=>tx.query("INSERT INTO invoice(tenant_id,id,unit_id,enrollment_id,amount_minor,due_on,cycle_key) VALUES($1,$2,$3,$4,$5,'2027-02-01',$6)",[t2,invoiceB,u2,en2,4990,'2027-02']));
  await assert.rejects(exec("INSERT INTO entitlement(tenant_id,id,unit_id,enrollment_id,invoice_id,valid_from,valid_until) VALUES($1,$2,$3,$4,$5,now(),now()+interval '1 day')",[t1,ent1,u1,en1,invoiceB]),/foreign key constraint/);
  // Trusted fixture only: no student is granted real access.
  await exec("INSERT INTO entitlement(tenant_id,id,unit_id,enrollment_id,invoice_id,valid_from,valid_until) VALUES($1,$2,$3,$4,$5,now(),now()+interval '1 day')",[t1,ent1,u1,en1,in1]);
  await as(p1,t1,async tx=>assert.deepEqual((await rows(tx,'SELECT status FROM entitlement')).map(x=>x.status),['pending']));
  await as(p2,t2,async tx=>assert.equal(await count(tx,'entitlement'),0));
});
await test('catálogo verifica RLS forçada, roles sem bypass e sem grants de schema ao público',async()=>{
 const tables=await qry("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid WHERE n.nspname='athlyon_spike' AND relkind='r'");
 assert.equal(tables.length,13);
 assert.ok(tables.every(r=>r.relrowsecurity&&r.relforcerowsecurity));
 const roles=await qry("SELECT rolname,rolsuper,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname IN ('athlyon_spike_app','athlyon_spike_audit_writer','athlyon_spike_link_writer')");
 assert.equal(roles.length,3);
 assert.ok(roles.every(r=>!r.rolsuper&&!r.rolbypassrls&&!r.rolcanlogin));
 await db.exec('CREATE ROLE athlyon_spike_guest NOLOGIN NOINHERIT');
 assert.equal((await qry("SELECT has_schema_privilege('athlyon_spike_guest','athlyon_spike','USAGE') AS allowed"))[0].allowed,false);
 assert.equal((await qry("SELECT pg_has_role('athlyon_spike_app','athlyon_spike_audit_writer','MEMBER') AS allowed"))[0].allowed,false);
 assert.equal((await qry("SELECT pg_has_role('athlyon_spike_app','athlyon_spike_link_writer','MEMBER') AS allowed"))[0].allowed,false);
});
await db.close();
