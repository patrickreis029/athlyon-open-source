// Operator-run recovery drill, separate disposable source and target clusters.
// Never accepts a database URI, existing data directory, backup, or external host.
// Only fixture roles/data; archives/password files are private temporary material.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {execFile as execFileCallback} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,readFile,rm,stat,chmod} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:net';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {readNativeManifest,applyNativeMigrations,verifyRuntime,localGateConfig} from './pg-native-gate.mjs';
import {seedDemo} from './seed.mjs';
import {createLocalPgDb} from '../auth/pg-local.mjs';
import {inventoryCountRoute} from '../api/modules/inventory-count.ts';
import {idempotent} from '../api/idempotency.ts';
const {Client}=createRequire(new URL('../auth/package.json',import.meta.url))('pg');
const execFile=promisify(execFileCallback);
const cleanEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('PG')&&k!=='DATABASE_URL'&&!k.startsWith('ATHLYON_NATIVE_')));
async function freePort(){const socket=createServer();await new Promise((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve)});const {port}=socket.address();await new Promise((resolve,reject)=>socket.close(e=>e?reject(e):resolve()));return port;}
const passwd=()=>randomBytes(24).toString('hex');
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export async function runNativeBackupRestoreHarness({bindir,sharedir}={}){
 if(process.env.NODE_ENV==='production'||process.getuid?.()===0)throw new Error('Non-root disposable development environment required');
 if(typeof bindir!=='string'||!isAbsolute(bindir)||bindir.includes("'")||bindir.includes('\n')||sharedir!==undefined&&(typeof sharedir!=='string'||!isAbsolute(sharedir)))throw new Error('Explicit absolute PG17 bin directory required');
 for(const bin of ['initdb','pg_ctl','postgres','pg_dump','pg_dumpall','pg_restore','psql'])assert((await stat(join(bindir,bin))).isFile());
 const run=(bin,args,env={})=>execFile(join(bindir,bin),args,{env:{...cleanEnv,...env},timeout:120000,maxBuffer:4*1024*1024});
 const version=await run('postgres',['--version']);if(!/PostgreSQL\) 17\./.test(version.stdout))throw new Error('PostgreSQL 17 executable required');
 const dumpVersion=await run('pg_dump',['--version']);if(!/PostgreSQL\) 17\./.test(dumpVersion.stdout))throw new Error('PostgreSQL 17 dump tools required');
 const root=await mkdtemp(join(tmpdir(),'athlyon-native-recovery-'));
 const database='athlyon_test_recovery_'+randomBytes(5).toString('hex'),archive=join(root,'fixture.dump'),rolesFile=join(root,'fixture-roles.sql');
 const configs=[],clients=[],pools=[],checks=[];let stage='initialization';
 const connect=async(cfg)=>{const client=new Client(cfg);await client.connect();clients.push(client);return client};
 async function cluster(label,bootstrap){
   const port=await freePort(),password=passwd(),data=join(root,label),pwfile=join(root,label+'-bootstrap'),passfile=join(root,label+'-pass'),log=join(root,label+'.log');
   const cfg={port,password,data,passfile,bootstrap,started:false};configs.push(cfg);
   await writeFile(pwfile,password+'\n',{mode:0o600,flag:'wx'});
   await run('initdb',['-D',data,'-U',bootstrap,'--auth=scram-sha-256','--pwfile='+pwfile,'--no-locale','--encoding=UTF8',...(sharedir?['-L',sharedir]:[])]);
   await rm(pwfile,{force:true});await writeFile(passfile,'127.0.0.1:'+port+':*:'+bootstrap+':'+password+'\n',{mode:0o600,flag:'wx'});
   await run('pg_ctl',['-D',data,'-l',log,'-w','-o',"-h 127.0.0.1 -p "+port+" -c unix_socket_directories='' -c shared_buffers=32MB -c max_connections=12 -c log_statement=none",'start']);cfg.started=true;return cfg;
 }
 const bootCfg=(c,db='postgres')=>({host:'127.0.0.1',port:c.port,user:c.bootstrap,password:c.password,database:db,ssl:false,connectionTimeoutMillis:4000,statement_timeout:30000,options:''});
 const cliArgs=(c,db)=>['--host=127.0.0.1','--port='+c.port,'--username='+c.bootstrap,'--dbname='+db,'--no-password'];
 const cli=(c,bin,args)=>run(bin,args,{PGPASSFILE:c.passfile});
 const gateCfg=(c,action,password)=>localGateConfig(action,{ATHLYON_NATIVE_DATABASE:database,ATHLYON_NATIVE_CONFIRM:database,ATHLYON_NATIVE_PORT:String(c.port),ATHLYON_NATIVE_USER:action==='apply'?'athlyon_dev_migrator':'athlyon_dev_runtime',ATHLYON_NATIVE_PASSWORD:password});
 const manifest=await readNativeManifest();
 async function snapshot(client){
   // These tables deliberately cover identity, financial, inventory and audit history.
   const tables=['athlyon_meta.migration','athlyon.tenant','athlyon.company','athlyon.unit','athlyon.principal','athlyon.membership','athlyon.student','athlyon.plan','athlyon.enrollment','athlyon.contract','athlyon.invoice','athlyon.entitlement','athlyon.inventory_product','athlyon.inventory_movement','athlyon.inventory_physical_count','athlyon.api_idempotency','athlyon.audit_event'];
   const data={};for(const table of tables){const r=await client.query('SELECT to_jsonb(t)::text AS row FROM '+table+' t ORDER BY to_jsonb(t)::text');data[table]={rows:r.rowCount,sha256:digest(r.rows.map(x=>x.row))}}
   const objects=(await client.query("SELECT n.nspname,c.relname,c.relkind,r.rolname AS owner,c.relrowsecurity,c.relforcerowsecurity,coalesce((SELECT array_agg(a::text ORDER BY a::text) FROM unnest(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::\"char\" ELSE 'r'::\"char\" END,c.relowner))) a),ARRAY[]::text[]) acl FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_roles r ON r.oid=c.relowner WHERE n.nspname IN ('athlyon','athlyon_meta','athlyon_platform') ORDER BY n.nspname,c.relname")).rows;
   const policies=(await client.query("SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname IN ('athlyon','athlyon_meta','athlyon_platform') ORDER BY schemaname,tablename,policyname")).rows;
   const grants=(await client.query("SELECT table_schema,table_name,column_name,grantor,grantee,privilege_type,is_grantable FROM information_schema.column_privileges WHERE table_schema IN ('athlyon','athlyon_meta','athlyon_platform') ORDER BY table_schema,table_name,column_name,grantor,grantee,privilege_type,is_grantable")).rows;
   const schemas=(await client.query("SELECT nspname,r.rolname AS owner,ARRAY(SELECT a::text FROM unnest(coalesce(nspacl,acldefault('n',nspowner))) a ORDER BY a::text) AS acl FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE nspname IN ('athlyon','athlyon_meta','athlyon_platform','public') ORDER BY nspname")).rows;
   const routines=(await client.query("SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS args,r.rolname AS owner,p.prosecdef,p.proconfig,ARRAY(SELECT a::text FROM unnest(coalesce(p.proacl,acldefault('f',p.proowner))) a ORDER BY a::text) AS acl FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname IN ('athlyon','athlyon_meta','athlyon_platform') ORDER BY n.nspname,p.proname,args")).rows;
   const roles=(await client.query("SELECT rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls,rolconnlimit FROM pg_roles WHERE rolname LIKE 'athlyon_%' OR rolname='fixture_source_admin' ORDER BY rolname")).rows;
   const memberships=(await client.query("SELECT g.rolname AS role,m.rolname AS member,a.rolname AS grantor,admin_option,inherit_option,set_option FROM pg_auth_members x JOIN pg_roles g ON g.oid=x.roleid JOIN pg_roles m ON m.oid=x.member JOIN pg_roles a ON a.oid=x.grantor WHERE g.rolname LIKE 'athlyon_%' OR m.rolname LIKE 'athlyon_%' ORDER BY role,member,grantor")).rows;
   const dbAcl=(await client.query("SELECT rolname AS owner,ARRAY(SELECT a::text FROM unnest(coalesce(datacl,acldefault('d',datdba))) a ORDER BY a::text) AS acl FROM pg_database JOIN pg_roles ON pg_roles.oid=datdba WHERE datname=current_database()")).rows[0];
   return {data,objects,policies,grants,schemas,routines,roles,memberships,dbAcl};
 }
 try{
   stage='source creation and synthetic seed';const source=await cluster('source','fixture_source_admin'),sourceAdmin=await connect(bootCfg(source));
   const mp=passwd(),rp=passwd();
   await sourceAdmin.query("CREATE ROLE athlyon_dev_migrator LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB CREATEROLE NOREPLICATION NOINHERIT PASSWORD '"+mp+"'; CREATE ROLE athlyon_dev_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT PASSWORD '"+rp+"';");
   await sourceAdmin.query('CREATE DATABASE '+database+' OWNER athlyon_dev_migrator');await sourceAdmin.query('REVOKE ALL ON DATABASE '+database+' FROM PUBLIC; GRANT CONNECT ON DATABASE '+database+' TO athlyon_dev_runtime');
   const sourceDb=await connect(bootCfg(source,database));await sourceDb.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
   const srcM=gateCfg(source,'apply',mp),srcR=gateCfg(source,'runtime-check',rp);const migrator=await connect(srcM);assert.equal((await applyNativeMigrations(migrator,srcM,manifest)).applied,manifest.length);await sourceDb.query("GRANT athlyon_app,athlyon_auth_lookup TO athlyon_dev_runtime WITH ADMIN FALSE, INHERIT FALSE, SET TRUE");
   const srcRuntime=await connect(srcR);await verifyRuntime(srcRuntime,srcR);const appDb=createLocalPgDb(srcR);pools.push(appDb);
   const privileged={query:(sql,p)=>sourceDb.query(sql,p),transaction:async fn=>{await sourceDb.query('BEGIN');try{const v=await fn({query:(sql,p)=>sourceDb.query(sql,p),exec:sql=>sourceDb.query(sql)});await sourceDb.query('COMMIT');return v}catch(e){await sourceDb.query('ROLLBACK');throw e}},withContext:(c,fn)=>appDb.withContext(c,fn)};
   const d=await seedDemo(privileged),c={tenantId:d.tenantId,unitId:d.unitId,actorId:d.actorId},scope=[c.tenantId,c.unitId];
   const product=await appDb.withContext(c,async tx=>(await tx.query("INSERT INTO inventory_product(tenant_id,unit_id,sku,name,cost_minor,price_minor) VALUES($1,$2,'DEMO-RECOVERY','Produto Exemplo Recovery',250,500) RETURNING id",scope)).rows[0].id);
   const command=inventoryCountRoute('POST','inventorycount-counts',undefined,undefined,new URLSearchParams()),input={productId:product,countRef:'DEMO-RECOVERY-COUNT',reason:'periodic',expected:0,counted:4,ledgerVersion:'0',confirmed:true},key=randomUUID(),invoke=db=>db.withContext(c,async tx=>{await command.authorize(tx,c);return idempotent(tx,c,'native-fixture-recovery',key,input,()=>command.run(tx,c,input,key),201)});
   const first=await invoke(appDb);assert.equal(first.value.delta,4);
   const before=await snapshot(sourceDb);
   assert.equal(before.data['athlyon_meta.migration'].rows,manifest.length);assert.ok(before.data['athlyon.inventory_physical_count'].rows>0);assert.ok(before.data['athlyon.audit_event'].rows>0);
   stage='custom archive and separate global role manifest';
   await cli(source,'pg_dump',[...cliArgs(source,database),'--format=custom','--file='+archive,'--create']);
   stage='global roles dump';await cli(source,'pg_dumpall',['--host=127.0.0.1','--port='+source.port,'--username='+source.bootstrap,'--database=postgres','--no-password','--roles-only','--no-role-passwords','--file='+rolesFile]);
   await chmod(archive,0o600);await chmod(rolesFile,0o600);
   const archiveSize=(await stat(archive)).size;assert.ok(archiveSize>0);
   stage='archive catalog';const catalog=await run('pg_restore',['--list',archive]);assert.ok(catalog.stdout.includes('inventory_physical_count')&&catalog.stdout.includes('athlyon_meta'));
   stage='restore in independent empty cluster';
   const target=await cluster('target','fixture_source_admin');assert.notEqual(source.port,target.port);
   const targetAdmin=await connect(bootCfg(target));assert.equal((await targetAdmin.query("SELECT count(*) n FROM pg_database WHERE datname=$1",[database])).rows[0].n,'0');
   stage='restore role manifest';
   // initdb already creates the bootstrap role with the cluster superuser's
   // canonical identity. Omit only its identical CREATE ROLE statement;
   // retain its ALTER ROLE and all memberships/grantors. Never suppress errors.
   const roleSql=await readFile(rolesFile,'utf8'),bootstrapCreate='CREATE ROLE fixture_source_admin;';
   assert.equal(roleSql.split(bootstrapCreate).length,2);
   await writeFile(rolesFile,roleSql.replace(bootstrapCreate,'-- Bootstrap role already created by initdb.'),{mode:0o600});
   await cli(target,'psql',[...cliArgs(target,'postgres'),'--no-psqlrc','--set=ON_ERROR_STOP=1','--file='+rolesFile]);
   stage='restore database archive';await cli(target,'pg_restore',[...cliArgs(target,'postgres'),'--create','--exit-on-error',archive]);
   stage='verify restored credentials absent';const targetDb=await connect(bootCfg(target,database));
   // Role manifest contains no login password hashes. Rotate only fixture runtime identities.
   const targetPasswords=await targetAdmin.query("SELECT rolname,rolpassword IS NULL AS absent FROM pg_authid WHERE rolname IN ('athlyon_dev_runtime','athlyon_dev_migrator') ORDER BY rolname");assert.equal(targetPasswords.rows.length,2);assert.ok(targetPasswords.rows.every(x=>x.absent));
   const tmp=passwd(),trp=passwd();await targetAdmin.query("ALTER ROLE athlyon_dev_migrator PASSWORD '"+tmp+"'; ALTER ROLE athlyon_dev_runtime PASSWORD '"+trp+"';");
   stage='restore parity, privileges and runtime';
   const after=await snapshot(targetDb);assert.deepEqual(after,before);
   const targetM=gateCfg(target,'apply',tmp),targetR=gateCfg(target,'runtime-check',trp);
   const tm=await connect(targetM);assert.equal((await applyNativeMigrations(tm,targetM,manifest)).applied,0);
   const tr=await connect(targetR);const runtimeGate=await verifyRuntime(tr,targetR);assert.deepEqual(runtimeGate.roles,['athlyon_app','athlyon_auth_lookup']);
   const restoredApp=createLocalPgDb(targetR);pools.push(restoredApp);
   const restoredReplay=await invoke(restoredApp);assert.equal(restoredReplay.value.id,first.value.id);
   await assert.rejects(()=>restoredApp.withContext({...c,actorId:d.receptionActorId},tx=>command.authorize(tx,{...c,actorId:d.receptionActorId})));
   await assert.rejects(()=>restoredApp.withContext(c,tx=>tx.query('UPDATE inventory_physical_count SET counted=1 WHERE id=$1',[first.value.id])));
   const balance=await restoredApp.withContext(c,tx=>tx.query("SELECT coalesce(sum(CASE WHEN kind IN('entry','cancel_sale') THEN quantity ELSE -quantity END),0) n FROM inventory_movement WHERE tenant_id=$1 AND unit_id=$2 AND product_id=$3",[...scope,product]));
   assert.equal(Number(balance.rows[0].n),4);assert.deepEqual((await snapshot(targetDb)).data,after.data);
   checks.push({migrations:manifest.length,restoreReplay:0,format:'custom',archiveBytes:archiveSize,independentClusters:2,rolePasswordsOmitted:true,tableSnapshots:Object.keys(before.data).length,objects:before.objects.length,policies:before.policies.length,columnGrants:before.grants.length,schemas:before.schemas.length,routines:before.routines.length,roles:before.roles.length,memberships:before.memberships.length,aclRlsMatch:true,ownerMatch:true,dataMatch:true,idempotencyRestored:true,leastPrivilegeRuntime:true,syntheticBalance:4});
   return {synthetic:true,postgresVersion:version.stdout.trim(),dumpVersion:dumpVersion.stdout.trim(),checks};
 }catch(e){const code=typeof e?.code==='string'&&/^[0-9A-Z]{5}$/.test(e.code)?' ('+e.code+')':'';throw new Error(stage+' failed'+code)}
 finally{
   for(const pool of pools.reverse())await pool.close().catch(()=>{});for(const client of clients.reverse())await client.end().catch(()=>{});
   let failed=false;for(const conf of configs.reverse()){try{await run('pg_ctl',['-D',conf.data,'-m','immediate','-w','stop'])}catch{if(conf.started)failed=true}}
   if(failed)throw new Error('Disposable cluster stop failed; local operator cleanup needed');
   await rm(root,{recursive:true,force:true});
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length<3||process.argv.length>4){console.error('Usage: node pg-native-backup-restore-harness.mjs /absolute/pg17/bin [/absolute/pg17/share]');process.exitCode=1}
 else runNativeBackupRestoreHarness({bindir:process.argv[2],sharedir:process.argv[3]}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error('Native backup recovery drill: '+e.message);process.exitCode=1})
}
