// Explicit opt-in browser/Next dev harness. Run only when no other frontend
// dev process is using the workspace. Token lives inside this process and
// child server env; never passed to Chromium/localStorage or printed.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth} from '../auth/session.mjs';
import {seedPlatformFixture,createPlatformService} from './platform.mjs';
import {startPlatformLocalApi} from './server.mjs';
if(process.env.ATHLYON_RUN_PLATFORM_BROWSER_TEST!=='1')throw new Error('Explicit local browser smoke opt-in required');
const frontend=fileURLToPath(new URL('../../frontend/',import.meta.url));
const require=createRequire(new URL('../../frontend/package.json',import.meta.url));
const {chromium}=require('playwright');
const portFinder=createServer();await new Promise((r,j)=>{portFinder.once('error',j);portFinder.listen(0,'127.0.0.1',r)});
const port=portFinder.address().port;await new Promise(r=>portFinder.close(r));
const db=await createDb();let backend,next,browser,logs=[];
try{
 const d=await seedDemo(db);const sub=randomUUID();await seedPlatformFixture(db,sub);
 const fixture=await createSyntheticAuth({subjects:[sub]});const signed=await fixture.issueFixtureSession(sub,{assurance:'aal2',ttlSeconds:300});
 backend=await startPlatformLocalApi({service:createPlatformService({db,verifySession:fixture.verifySession})});
 next=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'dev','--hostname','127.0.0.1','--port',String(port)],{
  cwd:frontend,env:{...process.env,NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',ATHLYON_PLATFORM_DEMO_PORT:String(backend.server.address().port),
   ATHLYON_PLATFORM_DEMO_AUTHORIZATION:signed.authorization},stdio:['ignore','pipe','pipe']});
 const collect=chunk=>{logs.push(String(chunk).replaceAll(signed.authorization,'[redacted]').replaceAll(signed.authorization.slice(7),'[redacted]'));if(logs.length>20)logs.shift()};
 next.stdout.on('data',collect);next.stderr.on('data',collect);
 const base='http://127.0.0.1:'+port;
 let ready=false;
 for(let i=0;i<45;i++){
  if(next.exitCode!==null)throw new Error('Next dev exited');
  try{const response=await fetch(base+'/api/platform-demo',{signal:AbortSignal.timeout(1500)});if(response.ok){const v=await response.json();assert.equal(v.synthetic,true);assert.equal(v.items.length,2);ready=true;break}}catch{}await sleep(1000);
 }
 assert.ok(ready,'Next route did not become ready');
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.getByLabel('Perfil',{exact:true}).selectOption('admin');
 await page.getByRole('heading',{name:'Admin SaaS',exact:true}).waitFor();
 await page.getByRole('button',{name:/Rede Demo Athlyon/}).waitFor({timeout:15000});
 await page.getByRole('button',{name:/Rede Demo Athlyon/}).click();
 await page.getByLabel('Estado de preparação').selectOption('ready_for_review');
 await page.getByLabel('Preparação de cobrança').selectOption('awaiting_homologation');
 await page.getByRole('checkbox',{name:'Alunos',exact:true}).check();
 const savedHttp=page.waitForResponse(r=>r.url().endsWith('/api/platform-demo')&&r.request().method()==='PATCH');
 await page.getByRole('button',{name:'Salvar configuração local'}).click();
 const response=await savedHttp;const headers=await response.request().allHeaders();assert.equal(response.status(),200,(await response.text())+' browser origin='+String(headers.origin)+' fetch-site='+String(headers['sec-fetch-site']));
 await page.getByText('Configuração local registrada e auditada.').waitFor();
 await page.getByRole('table').getByText('Alteração',{exact:true}).waitFor();
 const saved=await db.query('SELECT version,local_status,billing_readiness FROM athlyon_platform.organization_control WHERE tenant_id=$1',[d.tenantId]);
 assert.deepEqual(saved.rows[0],{version:2,local_status:'ready_for_review',billing_readiness:'awaiting_homologation'});
 for(const width of [320,390,768,1280]){
  await page.setViewportSize({width,height:900});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow at '+width);
 }
 // Browser storage/DOM must not contain signed fixture credential.
 assert.equal((await page.content()).includes(signed.authorization),false);
 const stored=await page.evaluate(()=>JSON.stringify(Object.entries(localStorage))+' '+JSON.stringify(Object.entries(sessionStorage)));
 assert.equal(stored.includes(signed.authorization),false);
 fixture.revokeFixtureSession(signed.sessionId);
 await page.getByRole('button',{name:'Atualizar',exact:true}).click();
 await page.getByRole('heading',{name:'Administração indisponível',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:/Rede Demo Athlyon/}).count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS Admin SaaS Next/browser: authenticated fixture, update and audit, revocation, four viewports; no credential exposed.');
}catch(e){console.error('Platform browser smoke failed:',e?.message);console.error(logs.join('').slice(-2000));process.exitCode=1;}
finally{
 if(browser)await browser.close();if(next&&next.exitCode===null){next.kill('SIGTERM');await Promise.race([new Promise(r=>next.once('exit',r)),sleep(5000).then(()=>next.kill('SIGKILL'))]);}
 if(backend)await backend.close();await db.close();
}
