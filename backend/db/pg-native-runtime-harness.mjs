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
import {createAuthAdapter} from '../auth/adapter.mjs';
import {createSyntheticAuth} from '../auth/session.mjs';
import {startVerifiedOperationalApi} from '../auth/verified-operations.mjs';
import {networkSummary} from '../api/modules/network-summary.ts';
import {resolveModuleCommand} from '../api/module-router.ts';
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
export async function runNativeRuntimeHarness({bindir,sharedir}={}){
 if(process.env.NODE_ENV==='production'||process.getuid?.()===0)throw new Error('Non-root disposable development environment required');
 if(typeof bindir!=='string'||!isAbsolute(bindir)||bindir.includes("'")||bindir.includes('\n')||sharedir!==undefined&&(typeof sharedir!=='string'||!isAbsolute(sharedir)))throw new Error('Explicit absolute PG17 bin directory required');
 for(const bin of ['initdb','pg_ctl','postgres'])assert((await stat(join(bindir,bin))).isFile());
 const run=(bin,args)=>execFile(join(bindir,bin),args,{env:cleanEnv,timeout:90000,maxBuffer:1024*1024});
 const version=await run('postgres',['--version']);
 if(!/PostgreSQL\) 17\./.test(version.stdout))throw new Error('PostgreSQL 17 executable required');
 const port=await freePort();
 const root=await mkdtemp(join(tmpdir(),'athlyon-native-runtime-'));
 const data=join(root,'data'),pwfile=join(root,'bootstrap-password'),log=join(root,'postgres.log');
 const database='athlyon_test_runtime_'+randomBytes(5).toString('hex');
 const bootstrap='fixture_cluster_admin',bootstrapPassword=randomBytes(24).toString('hex');
 const migratePassword=randomBytes(24).toString('hex'),runtimePassword=randomBytes(24).toString('hex');
 const config=(action)=>localGateConfig(action,{ATHLYON_NATIVE_DATABASE:database,ATHLYON_NATIVE_CONFIRM:database,ATHLYON_NATIVE_PORT:String(port),ATHLYON_NATIVE_USER:action==='apply'?'athlyon_dev_migrator':'athlyon_dev_runtime',ATHLYON_NATIVE_PASSWORD:action==='apply'?migratePassword:runtimePassword});
 const mcfg=config('apply'),rcfg=config('runtime-check');
 let boot,migrator,runtimeGate,appDb,api,started=false,stage='cluster initialization';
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
   const subject=async id=>(await boot.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[id])).rows[0].auth_subject;
   const ownerSub=await subject(d.actorId),otherSub=await subject(d.otherActorId),receptionSub=await subject(d.receptionActorId),financeSub=await subject(d.financeActorId);
   const auth=await createSyntheticAuth({subjects:[ownerSub,otherSub,receptionSub,financeSub]});
   const [owner,other,reception,weak,finance]=await Promise.all([auth.issueFixtureSession(ownerSub,{assurance:'aal2'}),auth.issueFixtureSession(otherSub,{assurance:'aal2'}),auth.issueFixtureSession(receptionSub,{assurance:'aal2'}),auth.issueFixtureSession(ownerSub),auth.issueFixtureSession(financeSub)]);
   stage='native signed HTTP student journey';
   const adapter=createAuthAdapter({db:appDb,verifySession:auth.verifySession});
   api=await startVerifiedOperationalApi({adapter,port:0});
   const origin='http://127.0.0.1:'+api.server.address().port;
   const path=(t=d.tenantId,u=d.unitId)=>origin+'/api/v1/tenants/'+t+'/units/'+u+'/students';
   function req(url,session,method='GET',data,key,etag){return fetch(url,{method,headers:{...(session?{authorization:session.authorization}:{}),...(data?{'content-type':'application/json'}:{}),...(key?{'idempotency-key':key}:{}),...(etag?{'if-match':etag}:{})},...(data?{body:JSON.stringify(data)}:{})})}
   assert.equal((await req(path(),null)).status,401);
   assert.equal((await req(path(),other)).status,403);
   assert.equal((await req(path(d.tenantId,d.secondUnitId),reception)).status,403);
   const list=await req(path(),owner);assert.equal(list.status,200);const items=(await list.json()).items;
   assert.equal(items.length,1);assert.equal(items[0].id,d.studentId);
   const sibling=await req(path(d.tenantId,d.secondUnitId),owner);assert.equal(sibling.status,200);assert.deepEqual((await sibling.json()).items,[]);
   const otherOwn=await req(path(d.otherTenantId,d.otherUnitId),other);assert.equal(otherOwn.status,200);assert.equal((await otherOwn.json()).items[0].id,d.otherStudentId);
   const network=await adapter.withVerifiedContext(owner.authorization,{tenantId:d.tenantId},(tx,c)=>networkSummary(tx,{...c,unitId:d.unitId},'2026-01-01','2027-12-31'),{allowTenantScope:true});
   assert.equal(network.units.length,2);assert.equal(network.totals.students.registered,1);
   await expectDenied(()=>adapter.withVerifiedContext(reception.authorization,{tenantId:d.tenantId},()=>null,{allowTenantScope:true}));
   stage='native signed HTTP network summary and unit indicators';
   const report=(t=d.tenantId,u=d.unitId)=>origin+'/api/v1/tenants/'+t+'/units/'+u+'/network-summary?start=2026-01-01&end=2027-12-31';
   const indicators=(t=d.tenantId,u=d.unitId)=>origin+'/api/v1/tenants/'+t+'/units/'+u+'/operations-overview';
   const withoutAsOf=({asOf,...x})=>x,withoutCheckedAt=({checkedAt,...x})=>x;
   for(const resource of [report(),indicators()]){
    assert.equal((await req(resource,null)).status,401);
    assert.equal((await req(resource,reception)).status,403);
    assert.equal((await req(resource,finance)).status,403);
    assert.equal((await req(resource,other)).status,403);
    assert.equal((await fetch(resource,{headers:{authorization:owner.authorization,'x-demo-session':'demo-a-owner'}})).status,401);
   }
   const reportHttp=await req(report(),weak);assert.equal(reportHttp.status,200);assert.equal(reportHttp.headers.get('cache-control'),'no-store');
   assert.deepEqual(withoutAsOf(await reportHttp.json()),withoutAsOf(network));
   assert.equal((await req(report(d.tenantId,d.otherUnitId),owner)).status,403);
   assert.equal((await req(report(d.otherTenantId,d.otherUnitId),owner)).status,403);
   const reportAlt=await req(report(d.tenantId,d.secondUnitId),owner);assert.equal(reportAlt.status,200);
   assert.deepEqual(withoutAsOf(await reportAlt.json()),withoutAsOf(network));
   const command=await resolveModuleCommand('GET','operations-overview',undefined,undefined,new URLSearchParams());
   for(const unitId of [d.unitId,d.secondUnitId]){
    const expected=await adapter.withVerifiedContext(owner.authorization,{tenantId:d.tenantId,unitId},(tx,c)=>command.run(tx,c,{}));
    const r=await req(indicators(d.tenantId,unitId),weak);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
    assert.deepEqual(withoutCheckedAt(await r.json()),withoutCheckedAt(expected));
   }
   assert.equal((await req(indicators(d.tenantId,d.otherUnitId),owner)).status,403);
   assert.equal((await req(indicators(d.otherTenantId,d.otherUnitId),owner)).status,403);
   check.push({signedNetworkHttp:true,signedUnitIndicators:true,ownerOnly:true,crossScopeDenied:true,noStore:true,domainSqlParity:true});
   stage='native signed HTTP student journey';

   const input={name:'Aluno Exemplo Native Harness',memberRef:'DEMO-NATIVE-HARNESS'},key=randomUUID();
   assert.equal((await req(path(),weak,'POST',input,key)).status,403);
   const created=await req(path(),reception,'POST',input,key);assert.equal(created.status,201);const student=await created.json();
   const replay=await req(path(),reception,'POST',input,key);assert.equal(replay.status,201);assert.equal((await replay.json()).id,student.id);
   const change={name:'Aluno Exemplo Native Corrected'};
   const edited=await req(path()+'/'+student.id,owner,'PATCH',change,randomUUID(),created.headers.get('etag'));
   assert.equal(edited.status,200);assert.equal((await edited.json()).name,change.name);
   assert.equal((await req(path(d.tenantId,d.secondUnitId)+'/'+student.id,owner)).status,404);
   assert.equal((await req(path(d.otherTenantId,d.otherUnitId),owner)).status,403);
   await boot.query('UPDATE athlyon.membership SET enabled=false WHERE tenant_id=$1 AND principal_id=$2 AND unit_id=$3',[d.tenantId,d.receptionActorId,d.unitId]);
   assert.equal((await req(path(),reception,'POST',input,key)).status,403);
   auth.revokeFixtureSession(reception.sessionId);assert.equal((await req(path(),reception)).status,401);
   check.push({signedHttp:true,registrationReplay:true,correction:true,liveRevocation:true,scopeIsolation:true,tenantOwnerConsolidation:true});
   stage='runtime transaction rollback and context reset';
   const c={tenantId:d.tenantId,unitId:d.unitId,actorId:d.actorId};const rollbackRef='DEMO-NATIVE-ROLLBACK';
   await expectDenied(()=>appDb.withContext(c,async tx=>{
      await tx.query('INSERT INTO student(tenant_id,id,home_unit_id,display_name,member_ref) VALUES($1,$2,$3,$4,$5)',[c.tenantId,randomUUID(),c.unitId,'Aluno Exemplo Rollback',rollbackRef]);
      throw new Error('deliberate fixture rollback');
   }));
   assert.equal(Number((await boot.query('SELECT count(*) n FROM athlyon.student WHERE member_ref=$1',[rollbackRef])).rows[0].n),0);
   const reset=await appDb.transaction(async tx=>(await tx.query("SELECT current_user role, NULLIF(current_setting('athlyon.actor',true),'') IS NULL actor_clear, NULLIF(current_setting('athlyon.tenant',true),'') IS NULL tenant_clear, NULLIF(current_setting('athlyon.unit',true),'') IS NULL unit_clear")).rows[0]);
   assert.deepEqual(reset,{role:'athlyon_dev_runtime',actor_clear:true,tenant_clear:true,unit_clear:true});
   check.push({transactionRollback:true,contextReset:true});
   return {synthetic:true,postgresVersion:version.stdout.trim(),checks:check};
 }catch(e){throw stageError(stage,e)}
 finally{
   await api?.close().catch(()=>{});await appDb?.close().catch(()=>{});
   await runtimeGate?.end().catch(()=>{});await migrator?.end().catch(()=>{});await boot?.end().catch(()=>{});
   // Only stop cluster created under root; never target pre-existing one.
   try{await run('pg_ctl',['-D',data,'-m','immediate','-w','stop']).catch(e=>{if(started)throw e});}
   catch{throw new Error('Disposable cluster stop failed; cleanup requires local operator');}
   await rm(root,{recursive:true,force:true});
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length<3||process.argv.length>4){console.error('Usage: node pg-native-runtime-harness.mjs /absolute/pg17/bin [/absolute/pg17/share]');process.exitCode=1;}
 else runNativeRuntimeHarness({bindir:process.argv[2],sharedir:process.argv[3]}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error('Native runtime harness failed: '+e.message);process.exitCode=1;});
}
