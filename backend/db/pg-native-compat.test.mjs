import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {nativeMigrationSql,nativeTriggerAccessSql} from './pg-native-compat.mjs';
import {readNativeManifest} from './pg-native-gate.mjs';
test('pinned fixture ownership transfers preserve all 16 original owners and pair temporary schema CREATE',async()=>{
 const manifest=await readNativeManifest();let transfers=0, explicitPaths=0;
 for(const migration of manifest){
  const sql=nativeMigrationSql(migration);
  const old=[...migration.sql.matchAll(/^ALTER FUNCTION .* OWNER TO (athlyon_\w+);$/gm)];
  if(old.length){
   transfers+=old.length;
   for(const [statement,owner] of old){
    assert.ok(sql.includes(statement));
    assert.equal(sql.split(statement).length,2);
    const schema=['athlyon_platform_audit','athlyon_company_provisioner'].includes(owner)?'athlyon_platform':'athlyon';
    assert.ok(sql.includes('GRANT CREATE ON SCHEMA '+schema+' TO '+owner+';\n'+statement+'\nREVOKE CREATE ON SCHEMA '+schema+' FROM '+owner+';'));
   }
   assert.throws(()=>nativeMigrationSql({...migration,sql:migration.sql+'\n'}),/checksum/);
  }
  if(!/^SET (LOCAL )?search_path/im.test(migration.sql)){
   assert.ok(sql.startsWith('SET search_path=athlyon,pg_catalog;\n'));
   explicitPaths++;
  }
  assert.equal(createHash('sha256').update(migration.sql).digest('hex'),migration.checksum);
 }
 assert.equal(transfers,16);
 assert.equal(explicitPaths,3);
});
test('unknown ownership transfer and altered historical path fail closed',async()=>{
 assert.throws(()=>nativeMigrationSql({name:'9999_unknown.sql',sql:'ALTER FUNCTION fixture() OWNER TO athlyon_domain;',checksum:'x'}),/Unreviewed/);
 const pinned=(await readNativeManifest()).find(x=>x.name.startsWith('0020'));
 assert.throws(()=>nativeMigrationSql({...pinned,checksum:'x'}),/checksum/);
});

test('migration-only trigger grants and cleanup are symmetrical and narrowly pinned',async()=>{
 const manifest=await readNativeManifest();
 const grant=nativeTriggerAccessSql(manifest,true),revoke=nativeTriggerAccessSql(manifest,false);
 assert.equal(grant.match(/GRANT EXECUTE ON FUNCTION/g).length,9);
 assert.equal(revoke.match(/REVOKE EXECUTE ON FUNCTION/g).length,9);
 assert.equal(grant.replaceAll('GRANT EXECUTE','REVOKE EXECUTE').replaceAll(' TO athlyon_dev_migrator',' FROM athlyon_dev_migrator'),revoke);
 assert.ok(!/TO athlyon_app|TO athlyon_auth_lookup|TO PUBLIC/.test(grant));
 assert.equal(nativeTriggerAccessSql(manifest.slice(0,1),true),'');
});
