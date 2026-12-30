import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,copyFile,readdir,symlink,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';

// Disposable fixture, no remote DSN. Reproduce upgrading an existing 0037
// database rather than relying on search_path left by fresh earlier DDL.
for(const baselineVersion of [37,40,42,43,44,45,46])test('persisted '+baselineVersion+' fixture upgrades to current migrations without losing scoped data or reapplying checksums',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'athlyon-upgrade-fixture-')),migrations=join(temp,'migrations'),directory=join(temp,'database');let db;
 try{
  await mkdir(migrations);await symlink(fileURLToPath(new URL('../../node_modules',import.meta.url)),join(temp,'node_modules'),'dir');
  for(const file of ['index.mjs','seed.mjs'])await copyFile(new URL(file,import.meta.url),join(temp,file));
  const names=(await readdir(new URL('migrations/',import.meta.url))).filter(n=>/^\d{4}_[a-z0-9_]+\.sql$/.test(n)).sort();
  const baseline=names.filter(n=>Number(n.slice(0,4))<=baselineVersion),pending=names.filter(n=>Number(n.slice(0,4))>baselineVersion);assert.equal(baseline.length,baselineVersion);assert.ok(pending.length>=1);
  for(const name of baseline)await copyFile(new URL('migrations/'+name,import.meta.url),join(migrations,name));
  const adapter=await import(pathToFileURL(join(temp,'index.mjs')).href);
  db=await adapter.createDb({dataDir:directory});
  const ids=await adapter.seedDemo(db);
  const baseCount=(await db.query('SELECT count(*) AS n FROM athlyon.student WHERE tenant_id=$1',[ids.tenantId])).rows[0].n;
  const history=(await db.query('SELECT name,checksum FROM athlyon_meta.migration ORDER BY name')).rows;assert.equal(history.length,baselineVersion);
  await db.close();db=undefined;
  for(const name of pending)await copyFile(new URL('migrations/'+name,import.meta.url),join(migrations,name));
  db=await adapter.createDb({dataDir:directory});
  const upgraded=(await db.query('SELECT name,checksum FROM athlyon_meta.migration ORDER BY name')).rows;
  assert.deepEqual(upgraded.slice(0,baselineVersion),history);assert.equal(upgraded.length,names.length);
  assert.equal((await db.query('SELECT count(*) AS n FROM student WHERE tenant_id=$1',[ids.tenantId])).rows[0].n,baseCount);
  for(const table of ['athlyon.saas_license_obligation','athlyon.team_bound_invite','athlyon_platform.candidate_onboarding','athlyon.inventory_purchase_return','athlyon.agenda_credit_allowance','athlyon.agenda_credit_movement','athlyon_platform.application_applicant_fixture','athlyon_platform.company_application_fixture','athlyon_platform.company_application_review_fixture','athlyon_platform.company_provisioning_fixture','athlyon.inventory_physical_count','athlyon_platform.company_application_assessment_fixture','athlyon_platform.company_identity_event_fixture'])assert.ok((await db.query('SELECT to_regclass($1) AS table_name',[table])).rows[0].table_name);
  await db.close();db=undefined;
  db=await adapter.createDb({dataDir:directory});
  assert.deepEqual((await db.query('SELECT name,checksum FROM athlyon_meta.migration ORDER BY name')).rows,upgraded);
  assert.equal((await db.query('SELECT count(*) AS n FROM student WHERE tenant_id=$1',[ids.tenantId])).rows[0].n,baseCount);
 }finally{if(db)await db.close();await rm(temp,{recursive:true,force:true})}
});
