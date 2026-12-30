// Audit only: real local Next/browser on synthetic in-memory database.
// No product changes or external service requests. Separate admin fixture is scoped server-side.
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';import path from 'node:path';
import {startLocalApi} from '../backend/api/server.ts';
import {createDb,seedDemo} from '../backend/db/index.mjs';
import {createSyntheticAuth} from '../backend/auth/session.mjs';
import {seedPlatformFixture,createPlatformService} from '../backend/admin/platform.mjs';
import {startPlatformLocalApi} from '../backend/admin/server.mjs';
import {navs} from './lib/demo.ts';
const require=createRequire(import.meta.url),{chromium}=require('playwright');
const frontend=fileURLToPath(new URL('.',import.meta.url));
const out=path.resolve(frontend,process.env.ATHLYON_VISUAL_AUDIT_OUTPUT || '../evidence/visual-audit-local');fs.mkdirSync(out,{recursive:true});
const focus=new Set((process.env.ATHLYON_VISUAL_AUDIT_FOCUS || '').split(',').filter(Boolean));
const base='http://127.0.0.1:3100',api='http://127.0.0.1:8790';
let ordinary,adminDb,admin,next,browser,records=[],errors=[],httpErrors=[],navigationFailures=[],missingNav=[],trainingRequests=[],logs=[],authToken='';
function persist(){fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({records,errors,httpErrors,navigationFailures,missingNav},null,2));}
try{
 ordinary=await startLocalApi({port:8790});adminDb=await createDb();await seedDemo(adminDb);const sub=randomUUID();await seedPlatformFixture(adminDb,sub);
 const auth=await createSyntheticAuth({subjects:[sub],maxAgeSeconds:900});const signed=await auth.issueFixtureSession(sub,{assurance:'aal2',ttlSeconds:900});authToken=signed.authorization;
 admin=await startPlatformLocalApi({service:createPlatformService({db:adminDb,verifySession:auth.verifySession})});
 next=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'dev','--hostname','127.0.0.1','--port','3100'],{cwd:frontend,env:{...process.env,NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',ATHLYON_PLATFORM_DEMO_PORT:String(admin.server.address().port),ATHLYON_PLATFORM_DEMO_AUTHORIZATION:authToken},stdio:['ignore','pipe','pipe']});
 const collect=x=>{logs.push(String(x).split(authToken).join('[redacted]'));if(logs.length>30)logs.shift()};next.stdout.on('data',collect);next.stderr.on('data',collect);
 let ready=false;for(let i=0;i<60;i++){if(next.exitCode!==null)throw Error('Next dev exited');try{if((await fetch(base,{signal:AbortSignal.timeout(2000)})).ok){ready=true;break}}catch{}await sleep(1000)}if(!ready)throw Error('Next dev not ready');
 const owner={'x-demo-session':'demo-a-owner'},sess=await (await fetch(api+'/dev/session',{headers:owner})).json(),scope=api+'/api/v1/tenants/'+sess.tenantId+'/units/'+sess.unitIds[0];
 async function fixture(route,data){const r=await fetch(scope+route,{method:'POST',headers:{...owner,'content-type':'application/json','idempotency-key':randomUUID()},body:JSON.stringify(data)});if(!r.ok){console.log('Fixture skipped',route,r.status);return null}return r.json()}
 // A few real synthetic records so lists aren't all empty. No browser data mocking.
 for(const name of ['Aline','Bruno','Camila','Diego'])await fixture('/student-profiles',{name:'Aluno Exemplo '+name,memberRef:'DEMO-AUDIT-'+name.toUpperCase(),email:'demo-'+name.toLowerCase()+'@example.invalid'});
 for(const [name,origin] of [['Pilates','website'],['Musculação','referral']]){const lead=await fixture('/crm-leads',{name:'Lead Exemplo '+name,origin});if(lead)await fixture('/crm-opportunities',{leadId:lead.id,title:'Oportunidade Exemplo '+name})}
 const prod=await fixture('/inventory-products',{sku:'DEMO-AUDIT-AGUA',name:'Água DEMO',costMinor:200,priceMinor:400});if(prod)await fixture('/inventory-movements',{productId:prod.id,kind:'entry',quantity:8,reason:'DEMO AUDITORIA'});
 await fixture('/plans',{name:'Plano Demo Mensal',currency:'BRL',period:'monthly',priceMinor:10000});
 const pkg=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 browser=await chromium.launch(pkg?{executablePath:await pkg.executablePath(),args:pkg.args,headless:true}:{headless:true});
 const p=await browser.newPage({locale:"pt-BR",viewport:{width:1440,height:900}});let current='boot';
 p.on('pageerror',e=>errors.push({view:current,error:e.message}));
 p.on('request',r=>{if(r.url().startsWith(base+'/api/training-demo'))trainingRequests.push(current)});
 p.on('response',r=>{if(r.status()>=400&&r.url().startsWith(base+'/api/'))httpErrors.push({view:current,status:r.status(),path:new URL(r.url()).pathname})});
 await p.goto(base);const nav=p.locator('nav[aria-label="Navegação principal"]');
 const frames=[['desktop',1440,900],['mobile',390,844]];
 async function capture(role,id,label){
  for(const [device,width,height] of frames)for(const theme of ['dark','light']){
   current=role+'/'+id+'/'+device+'/'+theme;
   await p.setViewportSize({width,height});await p.getByLabel('Tema',{exact:true}).selectOption(theme);
   await p.evaluate(()=>scrollTo(0,0));await p.waitForTimeout(120);
   const metrics=await p.evaluate(()=>{const main=document.querySelector('main');const body=main?.innerText??'';const box=main?.getBoundingClientRect();const visible=e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;const horizontal=[...main.querySelectorAll('*')].filter(e=>visible(e)&&e.scrollWidth>e.clientWidth+4&&/auto|scroll/.test(getComputedStyle(e).overflowX)).length;const tiny=[...main.querySelectorAll('button,a,input,select')].filter(e=>visible(e)&&e.getBoundingClientRect().height<32).length;return {viewport:innerWidth,docWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,height:document.documentElement.scrollHeight,heading:main.querySelector('h1')?.innerText??'',buttons:[...main.querySelectorAll('button')].filter(visible).length,inputs:[...main.querySelectorAll('input,select,textarea')].filter(visible).length,horizontalScrollRegions:horizontal,smallControls:tiny,mainTextLength:body.length,alerts:[...main.querySelectorAll('[role=alert]')].filter(visible).map(e=>e.innerText.slice(0,200)),theme:document.documentElement.dataset.theme}}).catch(e=>({error:e.message}));
   const name=role+'--'+id+'--'+device+'--'+theme+'.png';
   await p.screenshot({path:path.join(out,name),fullPage:true,animations:'disabled',timeout:15000});
   records.push({role,id,label,device,theme,file:name,...metrics});persist();
  }
 }
 for(const [role,entries] of Object.entries(navs)){
  if(focus.size&&![...focus].some(k=>k.startsWith(role+'/')))continue;
  current=role+'/select';await p.setViewportSize({width:1440,height:900});await p.getByLabel('Perfil',{exact:true}).selectOption(role);
  const actual=await nav.locator('[data-module]').evaluateAll(es=>es.map(e=>e.dataset.module));
  for(const [id,label] of entries){
   if(focus.size&&!focus.has(role+'/'+id))continue;
   if(!actual.includes(id)){missingNav.push({role,id,label});continue}
   try{current=role+'/'+id;await p.setViewportSize({width:1440,height:900});await nav.locator('[data-module="'+id+'"]').click();await p.locator('.erp-shell[data-page="'+id+'"]').waitFor({timeout:5000});await p.waitForTimeout(500);await capture(role,id,label);console.log('CAPTURE',role,id,records.length)}
   catch(e){navigationFailures.push({role,id,error:e.message.split('\n')[0]});persist();console.log('FAILED_VIEW',role,id,e.message.split('\n')[0])}
   if(focus.size&&role==='recepcao'&&id==='home'){current='recepcao/home/mobile-cta';try{await p.setViewportSize({width:390,height:844});const btn=p.getByRole('button',{name:'Começar matrícula',exact:true});await btn.scrollIntoViewIfNeeded();const r=await btn.boundingBox();if(!r||r.x<0||r.x+r.width>390)throw Error('Reception CTA clipped');await btn.click();await p.locator('.erp-shell[data-page=matricula]').waitFor();console.log('RECEPTION CTA PASS')}catch(e){navigationFailures.push({role,id,error:e.message.split('\n')[0]});persist()}}
   if(focus.size&&role==='aluno'&&id==='treinos'){current='aluno/treinos/identity';try{const body=await p.locator('main').innerText();if(!body.includes('Nenhum vínculo de aluno confirmado.'))throw Error('Missing unbound student notice');if(/Aluno Exemplo (Aline|Bruno|Camila|Diego)/.test(body)||await p.getByLabel('Aluno',{exact:true}).count())throw Error('Unbound student role exposes another fixture identity');if(trainingRequests.some(v=>v.startsWith('aluno/treinos')))throw Error('Unbound student requested owner training endpoint');console.log('STUDENT IDENTITY PASS')}catch(e){navigationFailures.push({role,id,error:e.message.split('\n')[0]});persist()}}
   if(focus.size&&role==='gestor'&&id==='integracoes'){current='gestor/integracoes/mobile-selector';try{await p.setViewportSize({width:390,height:844});const toggle=p.getByRole('button',{name:/Integração selecionada/});const catalog=p.locator('#integration-catalog');if(await catalog.isVisible())throw Error('Catalog should be closed by default');await toggle.click();await p.getByLabel('Buscar integração',{exact:true}).fill('Stone');await catalog.getByRole('button',{name:/Stone/}).click();await p.getByRole('heading',{name:'Stone',exact:true}).waitFor();if(await catalog.isVisible())throw Error('Catalog did not close');if(!await toggle.evaluate(e=>document.activeElement===e))throw Error('Selector focus not restored');await p.screenshot({path:path.join(out,'gestor--integracoes--mobile--stone.png'),fullPage:true});console.log('INTEGRATION SELECTOR PASS')}catch(e){navigationFailures.push({role,id,error:e.message.split('\n')[0]});persist()}}
  }
 }
 // Public institutional/developer landing and three dedicated mobile portal entries.
 if(!focus.size)for(const [id,route] of [['institucional','/institucional'],['desenvolvedores','/desenvolvedores'],['portal','/app'],['portal-aluno','/app/aluno'],['portal-professor','/app/professor'],['portal-gestor','/app/gestor']]){
  for(const [device,width,height] of frames)for(const theme of ['dark','light']){
   current='extra/'+id+'/'+device+'/'+theme;
   try{await p.setViewportSize({width,height});await p.goto(base+route);await p.evaluate(t=>{localStorage.setItem('athlyon-theme',t);document.documentElement.dataset.theme=t},theme);await p.reload();await p.waitForTimeout(350);const name='extra--'+id+'--'+device+'--'+theme+'.png';const metrics=await p.evaluate(()=>({viewport:innerWidth,docWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,height:document.documentElement.scrollHeight,heading:document.querySelector('h1')?.innerText??'',theme:document.documentElement.dataset.theme}));await p.screenshot({path:path.join(out,name),fullPage:true,animations:'disabled',timeout:15000});records.push({role:'extra',id,device,theme,file:name,...metrics});persist()}catch(e){navigationFailures.push({id,device,theme,error:e.message.split('\n')[0]});persist()}
  }
 }
 if(process.env.ATHLYON_VISUAL_AUDIT_FINANCE==='1'){
  await browser.close();browser=null;
  const child=spawn(process.execPath,[path.join(frontend,'finance-visual-test.cjs')],{cwd:frontend,env:{...process.env,ATHLYON_FRONTEND_URL:base},stdio:'inherit'});
  const code=await new Promise(resolve=>child.once('exit',resolve));if(code!==0){navigationFailures.push({role:'gestor',id:'finance-visual-test',error:'Child exit '+code});persist();}
 }
 console.log(JSON.stringify({count:records.length,overflow:records.filter(x=>x.docWidth>x.viewport+1||x.bodyWidth>x.viewport+1).map(x=>({role:x.role,id:x.id,device:x.device,theme:x.theme,docWidth:x.docWidth,viewport:x.viewport})),errors,httpErrors,navigationFailures,missingNav}));
}finally{persist();if(browser)await browser.close();if(next&&next.exitCode===null){next.kill('SIGTERM');await Promise.race([new Promise(r=>next.once('exit',r)),sleep(5000).then(()=>next.kill('SIGKILL'))]);}if(admin)await admin.close();if(adminDb)await adminDb.close();if(ordinary)await ordinary.close();if(navigationFailures.length)fs.writeFileSync(path.join(out,'next-log-tail.txt'),logs.join('').slice(-5000).split(authToken).join('[redacted]'))}
