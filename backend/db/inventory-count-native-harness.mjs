// Explicit operator-run integration harness. Creates and removes its own
// disposable PG17 cluster. No DSN, hosted databases, existing cluster, real
// data or credentials. Generated secrets never appear in argv or output.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {execFile as execFileCallback} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,rm,stat} from 'node:fs/promises';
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
const stageError=(phase,e)=>new Error(phase+' failed'+(typeof e?.code==='string'&&/^[0-9A-Z]{5}$/.test(e.code)?' ('+e.code+')':''));
const expectDenied=(fn)=>assert.rejects(fn);
async function freePort(){
 const socket=createServer();
 await new Promise((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve)});
 const {port}=socket.address();await new Promise((resolve,reject)=>socket.close(e=>e?reject(e):resolve()));return port;
}
export async function runNativeInventoryCountHarness({bindir,sharedir}={}){
 if(process.env.NODE_ENV==='production'||process.getuid?.()===0)throw new Error('Non-root disposable development environment required');
 if(typeof bindir!=='string'||!isAbsolute(bindir)||bindir.includes("'")||bindir.includes('\n')||sharedir!==undefined&&(typeof sharedir!=='string'||!isAbsolute(sharedir)))throw new Error('Explicit absolute PG17 bin directory required');
 for(const bin of ['initdb','pg_ctl','postgres'])assert((await stat(join(bindir,bin))).isFile());
 const run=(bin,args)=>execFile(join(bindir,bin),args,{env:cleanEnv,timeout:90000,maxBuffer:1024*1024});
 const version=await run('postgres',['--version']);
 if(!/PostgreSQL\) 17\./.test(version.stdout))throw new Error('PostgreSQL 17 executable required');
 const port=await freePort();
 const root=await mkdtemp(join(tmpdir(),'athlyon-native-count-'));
 const data=join(root,'data'),pwfile=join(root,'bootstrap-password'),log=join(root,'postgres.log');
 const database='athlyon_test_count_'+randomBytes(5).toString('hex');
 const bootstrap='fixture_cluster_admin',bootstrapPassword=randomBytes(24).toString('hex');
 const migratePassword=randomBytes(24).toString('hex'),runtimePassword=randomBytes(24).toString('hex');
 const config=(action)=>localGateConfig(action,{ATHLYON_NATIVE_DATABASE:database,ATHLYON_NATIVE_CONFIRM:database,ATHLYON_NATIVE_PORT:String(port),ATHLYON_NATIVE_USER:action==='apply'?'athlyon_dev_migrator':'athlyon_dev_runtime',ATHLYON_NATIVE_PASSWORD:action==='apply'?migratePassword:runtimePassword});
 const mcfg=config('apply'),rcfg=config('runtime-check');
 let boot,migrator,runtimeGate,appDb,started=false,stage='cluster initialization';
 const check=[];
 const connect=async cfg=>{const client=new Client(cfg);try{await client.connect();return client}catch{await client.end().catch(()=>{});throw new Error('Local connection failed')}};
 const bootConfig={host:'127.0.0.1',port,user:bootstrap,password:bootstrapPassword,database:'postgres',ssl:false,connectionTimeoutMillis:4000,statement_timeout:30000,options:''};
 try{
   await writeFile(pwfile,bootstrapPassword+'\n',{mode:0o600,flag:'wx'});
   await run('initdb',['-D',data,'-U',bootstrap,'--auth=scram-sha-256','--pwfile='+pwfile,'--no-locale','--encoding=UTF8',...(sharedir?['-L',sharedir]:[])]);
   await rm(pwfile,{force:true});
   // TCP listens strictly on loopback and requires SCRAM for all roles.
   // The sandbox does not permit Unix-domain sockets.
   await run('pg_ctl',['-D',data,'-l',log,'-w','-o',"-h 127.0.0.1 -p "+port+" -c unix_socket_directories='' -c shared_buffers=32MB -c max_connections=12 -c log_statement=none",'start']);started=true;
   boot=await connect(bootConfig);
   stage='disposable role bootstrap';
   // Identifiers are constants or harness-generated hex. Passwords are
   // generated in memory, never printed or passed as command arguments.
   await boot.query("CREATE ROLE athlyon_dev_migrator LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB CREATEROLE NOREPLICATION NOINHERIT PASSWORD '"+migratePassword+"'; CREATE ROLE athlyon_dev_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT PASSWORD '"+runtimePassword+"';");
   await boot.query('CREATE DATABASE '+database+' OWNER athlyon_dev_migrator');
   await boot.query('REVOKE ALL ON DATABASE '+database+' FROM PUBLIC; GRANT CONNECT ON DATABASE '+database+' TO athlyon_dev_runtime');
   await boot.end();boot=await connect({...bootConfig,database});
   await boot.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
   migrator=await connect(mcfg);
   stage='ordered migration and noop replay';
   const manifest=await readNativeManifest();
   const first=await applyNativeMigrations(migrator,mcfg,manifest);
   assert.equal(first.applied,manifest.length);
   const second=await applyNativeMigrations(migrator,mcfg,manifest);assert.equal(second.applied,0);
   const names=async()=> (await migrator.query('SELECT name,checksum FROM athlyon_meta.migration ORDER BY name')).rows;
   assert.deepEqual(await names(),manifest.map(({name,checksum})=>({name,checksum})));
   check.push({migrationCount:manifest.length,replayApplied:0});
   stage='rollback on failed pending migration';
   const sql="CREATE TABLE athlyon_meta.harness_rollback(id int); CREATE ROLE athlyon_harness_rollback NOLOGIN; SELECT 1/0;";
   const bad={name:String(manifest.length+1).padStart(4,'0')+'_harness_rollback.sql',checksum:createHash('sha256').update(sql).digest('hex'),sql};
   await assert.rejects(()=>applyNativeMigrations(migrator,mcfg,[...manifest,bad]),e=>e.message==='Migration failed: '+bad.name+' (22012)');
   const residue=(await boot.query("SELECT to_regclass('athlyon_meta.harness_rollback') IS NULL AS table_absent, NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='athlyon_harness_rollback') AS role_absent")).rows[0];
   assert.deepEqual(residue,{table_absent:true,role_absent:true});assert.equal((await names()).length,manifest.length);assert.equal((await applyNativeMigrations(migrator,mcfg,manifest)).applied,0);
   check.push({rollback:true,metadataUnchanged:true});
   stage='runtime grants and identity checks';
   // Distinct login receives precisely SET-only app and subject-lookup memberships.
   await boot.query("GRANT athlyon_app,athlyon_auth_lookup TO athlyon_dev_runtime WITH ADMIN FALSE, INHERIT FALSE, SET TRUE");
   runtimeGate=await connect(rcfg);
   const gate=await verifyRuntime(runtimeGate,rcfg);assert.deepEqual(gate.roles,['athlyon_app','athlyon_auth_lookup']);
   check.push({runtimeRoles:gate.roles});
   stage='trusted synthetic seed';
   // This bootstrap connection never passes to an HTTP handler. The native
   // adapter independently provides request-time RLS/role transactions.
   appDb=createLocalPgDb(rcfg);
   const privileged={query:(sql,params)=>boot.query(sql,params),transaction:async fn=>{
      await boot.query('BEGIN');try{const v=await fn({query:(sql,p)=>boot.query(sql,p),exec:sql=>boot.query(sql)});await boot.query('COMMIT');return v;}catch(e){await boot.query('ROLLBACK');throw e;}
    },withContext:(c,fn)=>appDb.withContext(c,fn)};
   const d=await seedDemo(privileged);
   const c={tenantId:d.tenantId,unitId:d.unitId,actorId:d.actorId};
   const scope=[c.tenantId,c.unitId];
   stage='physical count native grants and RLS';
   const acl=(await boot.query("SELECT relrowsecurity,relforcerowsecurity,has_table_privilege('athlyon_app','athlyon.inventory_physical_count','SELECT') read_ok,has_table_privilege('athlyon_app','athlyon.inventory_physical_count','UPDATE') update_ok,has_table_privilege('athlyon_app','athlyon.inventory_physical_count','DELETE') delete_ok FROM pg_class WHERE oid='athlyon.inventory_physical_count'::regclass")).rows[0];
   assert.deepEqual(acl,{relrowsecurity:true,relforcerowsecurity:true,read_ok:true,update_ok:false,delete_ok:false});
   const trigger=(await boot.query("SELECT tgdeferrable,tginitdeferred FROM pg_trigger WHERE tgname='inventory_count_movement_complete' AND tgrelid='athlyon.inventory_movement'::regclass")).rows[0];assert.deepEqual(trigger,{tgdeferrable:true,tginitdeferred:true});
   const product=await appDb.withContext(c,async tx=>(await tx.query("INSERT INTO inventory_product(tenant_id,unit_id,sku,name,cost_minor,price_minor) VALUES($1,$2,'DEMO-NATIVE-COUNT','Produto Exemplo Contagem',250,500) RETURNING id",scope)).rows[0].id);
   const route=inventoryCountRoute('POST','inventorycount-counts',undefined,undefined,new URLSearchParams());
   const previewRoute=inventoryCountRoute('GET','inventorycount-preview',undefined,undefined,new URLSearchParams({productId:product}));
   const preview=(ctx=c)=>appDb.withContext(ctx,tx=>previewRoute.run(tx,ctx,{}));
   const submit=(x,key=randomUUID(),ctx=c)=>appDb.withContext(ctx,async tx=>{await route.authorize(tx,ctx);return idempotent(tx,ctx,'native-fixture-inventorycount',key,x,()=>route.run(tx,ctx,x,key),201)});
   const payload=(v,n,ref)=>({productId:product,countRef:ref,reason:'periodic',expected:v.expected,counted:n,ledgerVersion:v.ledgerVersion,confirmed:true});
   const count=async()=>Number((await boot.query('SELECT count(*) n FROM athlyon.inventory_physical_count WHERE tenant_id=$1 AND unit_id=$2',scope)).rows[0].n);
   const movement=async()=>Number((await boot.query('SELECT count(*) n FROM athlyon.inventory_movement WHERE tenant_id=$1 AND unit_id=$2 AND product_id=$3',[...scope,product])).rows[0].n);
   const financial=async()=>{const result=[];for(const t of ['invoice','finance_obligation','finance_posting'])result.push((await boot.query('SELECT count(*) AS n FROM athlyon.'+t)).rows[0].n);return result};
   const financialBefore=await financial();
   stage='native positive count, replay, zero and negative';
   const v=await preview(),key=randomUUID(),x=payload(v,5,'DEMO-NATIVE-C1');
   assert.equal(v.expected,0);const original=await submit(x,key);assert.equal(original.status,201);assert.equal(original.value.delta,5);
   const replay=await submit(x,key);assert.equal(replay.value.id,original.value.id);assert.equal(await count(),1);assert.equal(await movement(),1);
   await assert.rejects(()=>submit({...x,counted:6},key));
   const zero=await submit(payload(await preview(),5,'DEMO-NATIVE-C2'));assert.equal(zero.value.movementId,null);assert.equal(await movement(),1);
   const stale=await preview();
   for(const kind of ['entry','exit'])await appDb.withContext(c,tx=>tx.query("INSERT INTO inventory_movement(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,cost_minor,price_minor) VALUES($1,$2,$3,$4,$5,1,'DEMO-NATIVE-MOVE',0,0)",[...scope,product,randomUUID(),kind]));
   assert.equal((await preview()).expected,5);await assert.rejects(()=>submit(payload(stale,0,'DEMO-NATIVE-STALE')),e=>e.status===409&&e.message==='Count preview is stale');assert.equal(await count(),2);
   const neg=await submit(payload(await preview(),0,'DEMO-NATIVE-C3'));assert.equal(neg.value.delta,-5);assert.equal((await preview()).expected,0);
   check.push({positive:true,negative:true,zero:true,replay:true,netZeroStaleRejected:true});
   stage='native multisession concurrent count';
   // Both independent pooled transactions are established before attempting writes.
   const ready=await preview(),pids=[];let release;
   let rejectGate;const raceGate=new Promise((r,reject)=>{release=r;rejectGate=reject});const deadline=setTimeout(()=>rejectGate(new Error('Native race barrier timed out')),10000);
   const competing=(n,ref)=>appDb.withContext(c,async tx=>{
      pids.push((await tx.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
      if(pids.length===2)release();
      await raceGate;
      const input=payload(ready,n,ref),k=randomUUID();await route.authorize(tx,c);
      return idempotent(tx,c,'native-fixture-count-race',k,input,()=>route.run(tx,c,input,k),201);
   });
   const results=await Promise.allSettled([competing(3,'DEMO-NATIVE-RACE-A'),competing(4,'DEMO-NATIVE-RACE-B')]);clearTimeout(deadline);
   assert.equal(new Set(pids).size,2);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);
   const loser=results.find(r=>r.status==='rejected').reason;assert.equal(loser.status,409);assert.equal(loser.message,'Count preview is stale');
   const winner=results.find(r=>r.status==='fulfilled').value;
   assert.equal((await preview()).expected,winner.value.counted);assert.equal(await count(),4);assert.equal(await movement(),5);
   check.push({independentBackends:2,concurrentAccepted:1,concurrentStaleRejected:1,stockMatchesWinner:true});
   stage='native isolation, immutable journal and audit';
   await assert.rejects(()=>preview({...c,unitId:d.secondUnitId}));await assert.rejects(()=>preview({...c,tenantId:d.otherTenantId,unitId:d.otherUnitId,actorId:d.otherActorId}));await assert.rejects(()=>preview({...c,actorId:d.receptionActorId}));
   await assert.rejects(()=>appDb.withContext(c,tx=>tx.query('UPDATE inventory_physical_count SET counted=1 WHERE id=$1',[original.value.id])));
   await assert.rejects(()=>appDb.withContext(c,tx=>tx.query('DELETE FROM inventory_physical_count WHERE id=$1',[original.value.id])));
   const before=await movement();await assert.rejects(async()=>submit(payload(await preview(),1,'DEMO-NATIVE-C1')));assert.equal(await movement(),before);
   const audit=(await appDb.withContext(c,tx=>tx.query("SELECT count(*) n FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity='inventory_physical_count'",scope))).rows[0].n;
   assert.equal(Number(audit),4);assert.deepEqual(await financial(),financialBefore);
   check.push({scopedReads:true,forcedRls:true,deferredJournalLink:true,immutable:true,duplicateRefRollback:true,auditCount:4,financialRecordsUnchanged:true});
   return {synthetic:true,postgresVersion:version.stdout.trim(),checks:check};
 }catch(e){throw stageError(stage,e)}
 finally{
   await appDb?.close().catch(()=>{});await runtimeGate?.end().catch(()=>{});await migrator?.end().catch(()=>{});await boot?.end().catch(()=>{});
   try{await run('pg_ctl',['-D',data,'-m','immediate','-w','stop']).catch(e=>{if(started)throw e});}
   catch{throw new Error('Disposable cluster stop failed; cleanup requires local operator');}
   await rm(root,{recursive:true,force:true});
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length<3||process.argv.length>4){console.error('Usage: node inventory-count-native-harness.mjs /absolute/pg17/bin [/absolute/pg17/share]');process.exitCode=1;}
 else runNativeInventoryCountHarness({bindir:process.argv[2],sharedir:process.argv[3]}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error('Native inventory count harness failed: '+e.message);process.exitCode=1;});
}
