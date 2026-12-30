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
import {readNativeManifest,applyNativeMigrations,localGateConfig} from '../db/pg-native-gate.mjs';
import {createSyntheticAuth} from '../auth/session.mjs';
import {seedPlatformFixture} from './platform.mjs';
import {createCompanyApplicationService,seedApplicationApplicantFixture,APPLICATION_NOTICE_VERSION} from './company-application.mjs';
import {applicationReviewChecklist} from './company-review-policy.mjs';
import {createCompanyProvisioningService} from './company-provisioning.mjs';
import {createCompanyIdentityLifecycleService} from './company-identity-lifecycle.mjs';
const {Client,Pool}=createRequire(new URL('../auth/package.json',import.meta.url))('pg');
const execFile=promisify(execFileCallback);
const cleanEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('PG')&&k!=='DATABASE_URL'&&!k.startsWith('ATHLYON_NATIVE_')));
const stageError=(phase,e)=>new Error(phase+' failed'+(typeof e?.code==='string'&&/^[0-9A-Z]{5}$/.test(e.code)?' ('+e.code+')':''));
const expectDenied=(fn)=>assert.rejects(fn);
async function freePort(){
 const socket=createServer();
 await new Promise((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve)});
 const {port}=socket.address();await new Promise((resolve,reject)=>socket.close(e=>e?reject(e):resolve()));return port;
}
export async function runNativeCompanyIdentityHarness({bindir,sharedir}={}){
 if(process.env.NODE_ENV==='production'||process.getuid?.()===0)throw new Error('Non-root disposable development environment required');
 if(typeof bindir!=='string'||!isAbsolute(bindir)||bindir.includes("'")||bindir.includes('\n')||sharedir!==undefined&&(typeof sharedir!=='string'||!isAbsolute(sharedir)))throw new Error('Explicit absolute PG17 bin directory required');
 for(const bin of ['initdb','pg_ctl','postgres'])assert((await stat(join(bindir,bin))).isFile());
 const run=(bin,args)=>execFile(join(bindir,bin),args,{env:cleanEnv,timeout:90000,maxBuffer:1024*1024});
 const version=await run('postgres',['--version']);
 if(!/PostgreSQL\) 17\./.test(version.stdout))throw new Error('PostgreSQL 17 executable required');
 const port=await freePort();
 const root=await mkdtemp(join(tmpdir(),'athlyon-native-identity-'));
 const data=join(root,'data'),pwfile=join(root,'bootstrap-password'),log=join(root,'postgres.log');
 const database='athlyon_test_identity_'+randomBytes(5).toString('hex');
 const bootstrap='fixture_cluster_admin',bootstrapPassword=randomBytes(24).toString('hex');
 const migratePassword=randomBytes(24).toString('hex'),runtimePassword=randomBytes(24).toString('hex');
 const config=(action)=>localGateConfig(action,{ATHLYON_NATIVE_DATABASE:database,ATHLYON_NATIVE_CONFIRM:database,ATHLYON_NATIVE_PORT:String(port),ATHLYON_NATIVE_USER:action==='apply'?'athlyon_dev_migrator':'athlyon_dev_runtime',ATHLYON_NATIVE_PASSWORD:action==='apply'?migratePassword:runtimePassword});
 const mcfg=config('apply'),rcfg=config('runtime-check');
 let boot,migrator,pool,started=false,stage='cluster initialization';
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
   stage='isolated synthetic review roles';
   await boot.query("GRANT athlyon_platform_admin,athlyon_application_applicant,athlyon_company_provision_executor TO athlyon_dev_runtime WITH ADMIN FALSE, INHERIT FALSE, SET TRUE");
   pool=new Pool(rcfg);
   const adapter={transaction:async fn=>{const c=await pool.connect();try{await c.query('BEGIN');const v=await fn({query:(q,p)=>c.query(q,p),exec:q=>c.query(q)});await c.query('COMMIT');return v}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}}};
   const privileged={transaction:async fn=>{await boot.query('BEGIN');try{const v=await fn({query:(q,p)=>boot.query(q,p),exec:q=>boot.query(q)});await boot.query('COMMIT');return v}catch(e){await boot.query('ROLLBACK').catch(()=>{});throw e}}};
   const applicant=randomUUID(),other=randomUUID(),reviewer=randomUUID();
   await seedApplicationApplicantFixture(privileged,applicant);await seedApplicationApplicantFixture(privileged,other);const reviewerId=await seedPlatformFixture(privileged,reviewer);
   const auth=await createSyntheticAuth({subjects:[applicant,other,reviewer]}),session=async(s,assurance='aal1')=>(await auth.issueFixtureSession(s,{assurance})).authorization;
   const [a,b,r,weak]=await Promise.all([session(applicant),session(other),session(reviewer,'aal2'),session(reviewer)]);
   const svc=createCompanyApplicationService({db:adapter,verifySession:auth.verifySession});
   stage='synthetic application and evidence';
   const app=await svc.submit(a,{requestKey:randomUUID(),cnpj:'DEMO0000000162',legalName:'Empresa Exemplo Native',tradeName:'Academia Exemplo Native',addressLine:'Endereco Exemplo Native',city:'Cidade Exemplo Native',region:'RJ',postalCode:'00000000',contactEmail:'demo-native@example.invalid',representativeName:'Representante Exemplo Native',representativeRole:'owner',declaredUnits:1,noticeVersion:APPLICATION_NOTICE_VERSION,consentAcknowledged:true});
   const c=applicationReviewChecklist(app),evidence={policyVersion:c.policyVersion,applicationFingerprint:c.applicationFingerprint,checks:c.required.map((x,i)=>({checkId:x.checkId,source:x.source,result:'confirmed_fixture',evidenceRef:'DEMO-NATIVE-'+i,evidenceSha256:createHash('sha256').update(app.id+':'+i).digest('hex')}))},partial={...evidence,checks:evidence.checks.slice(0,2)};
   await assert.rejects(()=>svc.getOwn(b,app.id),e=>e.status===404);await assert.rejects(()=>svc.listReviewHistory(a,app.id),e=>e.status===403);await assert.rejects(()=>svc.reviewChecklist(weak,app.id),e=>e.status===403);
   const attempt={requestKey:randomUUID(),evidence:partial},parallel=await Promise.all([svc.recordAssessment(r,app.id,1,attempt),svc.recordAssessment(r,app.id,1,attempt)]);assert.deepEqual(parallel[0],parallel[1]);assert.equal(parallel[0].sequence,1);assert.equal(parallel[0].complete,false);
   stage='native approval evidence guard and atomic rollback';
   const adminTx=fn=>adapter.transaction(async tx=>{await tx.exec('SET LOCAL ROLE athlyon_platform_admin; SET LOCAL search_path=athlyon_platform,pg_catalog');await tx.query("SELECT set_config('athlyon.platform_subject',$1,true)",[reviewer]);return fn(tx)});
   await assert.rejects(()=>adminTx(tx=>tx.query("INSERT INTO company_application_review_fixture(application_id,reviewer_id,decision,reason_code,company_checks_fixture_complete) VALUES($1,$2,'approved_fixture','company_checks_fixture_complete',true)",[app.id,reviewerId])),e=>e.code==='23514');
   const full=await svc.assessReview(r,app.id,1,evidence);
   await assert.rejects(()=>adminTx(tx=>tx.query("INSERT INTO company_application_assessment_fixture(application_id,reviewer_id,request_key,policy_version,application_fingerprint,service_evidence_digest,checks,outcome,reason_code) VALUES($1,$2,$3,$4,$5,$6,$7,'approved_fixture','company_checks_fixture_complete')",[app.id,reviewerId,randomUUID(),full.policyVersion,full.applicationFingerprint,full.evidenceDigest,JSON.stringify(evidence.checks)])),e=>e.code==='23514');
   assert.equal((await svc.listReviewHistory(r,app.id)).items.length,1);
   stage='native final review and replay';
   const decision={requestKey:randomUUID(),decision:'approved_fixture',reasonCode:'company_checks_fixture_complete',companyChecksFixtureComplete:true,evidence};
   const approved=await svc.decide(r,app.id,1,decision);assert.equal(approved.status,'approved_fixture');assert.equal(approved.reviewEvidencePersisted,true);assert.deepEqual(await svc.decide(r,app.id,1,decision),approved);
   const durable=(await svc.listReviewHistory(r,app.id)).items;assert.equal(durable.length,2);assert.equal(durable[1].outcome,'approved_fixture');assert.equal(durable[0].applicationDbHash,durable[1].applicationDbHash);assert.notEqual(durable[0].evidenceDbHash,durable[1].evidenceDbHash);
   const acl=(await boot.query("SELECT relrowsecurity,relforcerowsecurity,has_table_privilege('athlyon_application_applicant','athlyon_platform.company_application_assessment_fixture','SELECT') applicant_read,has_table_privilege('athlyon_platform_admin','athlyon_platform.company_application_assessment_fixture','UPDATE') admin_update,has_table_privilege('athlyon_platform_admin','athlyon_platform.company_application_assessment_fixture','DELETE') admin_delete FROM pg_class WHERE oid='athlyon_platform.company_application_assessment_fixture'::regclass")).rows[0];assert.deepEqual(acl,{relrowsecurity:true,relforcerowsecurity:true,applicant_read:false,admin_update:false,admin_delete:false});
   check.push({assessmentReplay:true,oldBooleanRejected:true,orphanFinalRolledBack:true,approvalPersisted:true,finalReplay:true,applicantIsolation:true,aal2Required:true,appendOnly:true});
   stage='native identity receipt lifecycle';
   const provision=createCompanyProvisioningService({db:adapter,verifySession:auth.verifySession}), lifecycle=createCompanyIdentityLifecycleService({db:adapter,verifySession:auth.verifySession});
   const pr=await provision.provision(r,{applicationId:app.id,requestKey:randomUUID(),expectedVersion:2});
   const newEvent=(state,expectedVersion=0,previousEvidenceRef=null)=>{const evidenceRef=randomUUID();return {state,expectedVersion,previousEvidenceRef,requestKey:randomUUID(),evidenceRef,evidenceSha256:createHash('sha256').update(evidenceRef).digest('hex')}};
   const invite=newEvent('invited');
   await assert.rejects(()=>lifecycle.append(weak,app.id,invite),e=>e.status===403);
   await assert.rejects(()=>lifecycle.append(a,app.id,invite),e=>e.status===403);
   await assert.rejects(()=>lifecycle.append(r,app.id,newEvent('accepted')),e=>e.status===409);
   const [i1,i2]=await Promise.all([lifecycle.append(r,app.id,invite),lifecycle.append(r,app.id,invite)]);assert.deepEqual(i1,i2);
   let previous=i1;
   for(const [state,version] of [['revoked',1],['invited',2],['accepted',3],['identity_reviewed',4],['signature_pending',5],['activation_pending',6]])previous=await lifecycle.append(r,app.id,newEvent(state,version,previous.evidenceRef));
   assert.equal(previous.realAccessEnabled,false);assert.equal(previous.officialSignatureVerified,false);assert.equal(previous.trialStarted,false);
   assert.equal((await lifecycle.history(r,app.id)).items.length,7);
   assert.equal((await boot.query('SELECT enabled FROM athlyon.principal WHERE id=$1',[pr.principalId])).rows[0].enabled,false);
   assert.equal((await boot.query('SELECT enabled FROM athlyon.membership WHERE tenant_id=$1 AND id=$2',[pr.tenantId,pr.membershipId])).rows[0].enabled,false);
   check.push({orderedIdentityReceipts:true,concurrentReplay:true,revocationAndReissue:true,disabledPrincipal:true,disabledMembership:true});
   return {synthetic:true,postgresVersion:version.stdout.trim(),checks:check};
 }catch(e){throw stageError(stage,e)}finally{
   await pool?.end().catch(()=>{});await migrator?.end().catch(()=>{});await boot?.end().catch(()=>{});
   try{await run('pg_ctl',['-D',data,'-m','immediate','-w','stop']).catch(e=>{if(started)throw e});}catch{throw new Error('Disposable cluster stop failed; cleanup requires local operator');}
   await rm(root,{recursive:true,force:true});
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length<3||process.argv.length>4){console.error('Usage: node company-identity-native-harness.mjs /absolute/pg17/bin [/absolute/pg17/share]');process.exitCode=1;}
 else runNativeCompanyIdentityHarness({bindir:process.argv[2],sharedir:process.argv[3]}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error('Native company review harness failed: '+e.message);process.exitCode=1;});
}
