// Explicit browser/Next smoke, fixture only. Requires exclusive Next dev slot
// and unused localhost fixture API port 8790.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {startLocalApi} from './server.ts';
if(process.env.ATHLYON_RUN_IOT_BROWSER_TEST!=='1')throw new Error('Explicit local browser smoke opt-in required');
const frontend=fileURLToPath(new URL('../../frontend/',import.meta.url));
const require=createRequire(new URL('../../frontend/package.json',import.meta.url));
const {chromium}=require('playwright');
const net=createServer();await new Promise((r,j)=>{net.once('error',j);net.listen(0,'127.0.0.1',r)});const port=net.address().port;await new Promise(r=>net.close(r));
let api,next,browser,logs=[];
try{
 api=await startLocalApi({port:8790});
 next=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'dev','--hostname','127.0.0.1','--port',String(port)],{cwd:frontend,env:{...process.env,NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});
 for(const stream of [next.stdout,next.stderr])stream.on('data',chunk=>{logs.push(String(chunk));if(logs.length>15)logs.shift()});
 const base='http://127.0.0.1:'+port;let ready=false;
 for(let i=0;i<45;i++){if(next.exitCode!==null)throw new Error('Next dev exited');try{const r=await fetch(base+'/api/iot-demo?unit=Centro',{signal:AbortSignal.timeout(1500)});if(r.ok){assert.equal((await r.json()).synthetic,true);ready=true;break;}}catch{}await sleep(1000);}
 assert.ok(ready,'Next IoT route did not become ready');
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 const p=await browser.newPage({viewport:{width:1280,height:900}}),errs=[];
 p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(12000);
 await p.goto(base);await p.getByLabel('Perfil',{exact:true}).selectOption('gestor');
 const nav=p.locator('nav[aria-label="Navegação principal"]');
 await nav.getByRole('button',{name:/Dispositivos/}).click();
 await p.getByRole('heading',{name:'Dispositivos e identificação',exact:true}).waitFor();
 await p.getByRole('button',{name:'Registrar fixture'}).click();
 await p.getByRole('button',{name:/DEMO-GATEWAY/}).waitFor();
 await p.getByLabel('Tipo de fixture',{exact:true}).selectOption('device');
 await p.getByLabel('Gateway fictício',{exact:true}).selectOption({label:'DEMO-GATEWAY'});
 await p.getByRole('checkbox',{name:'Facial (declaração)',exact:true}).check();
 await p.getByRole('button',{name:'Registrar fixture'}).click();
 await p.getByRole('button',{name:/DEMO-DEVICE/}).click();
 await p.getByRole('checkbox',{name:'Documentação revisada'}).check();
 await p.getByRole('checkbox',{name:'Privacidade revisada'}).check();
 await p.getByRole('checkbox',{name:'Contingência revisada'}).check();
 await p.getByRole('button',{name:'Salvar checklist'}).click();
 await p.getByText(/Aguardando homologação/).first().waitFor();
 await p.getByRole('button',{name:'Registrar recibo de teste'}).click();
 await p.getByText(/Recibo de teste registrado no banco/).waitFor();
 await p.getByText('Teste local, sem conexão',{exact:true}).waitFor();
 const studentSelect=p.getByLabel('Aluno',{exact:true});
 const first=await studentSelect.locator('option').nth(1).getAttribute('value');assert.ok(first);
 await studentSelect.selectOption(first);
 await p.getByLabel('Método preferencial').selectOption('rfid');
 await p.getByRole('button',{name:'Salvar preferência'}).click();
 await p.getByRole('cell',{name:'RFID (preferência)',exact:true}).waitFor();
 const row=(await(await fetch(base+'/api/iot-demo?unit=Centro')).json());
 assert.equal(row.nodes.length,2);assert.equal(row.heartbeats.length,1);assert.equal(row.preferences[0].alternative_method,'manual');
 for(const width of [320,390,768,1280]){await p.setViewportSize({width,height:900});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow '+width)}
 assert.deepEqual(errs,[]);
 console.log('PASS IoT UI Next + localhost API: readiness and local receipt, preference, four viewports. No device contacted.');
}catch(e){console.error('IoT smoke failed:',e?.message);console.error(logs.join('').slice(-2000));process.exitCode=1;}
finally{if(browser)await browser.close();if(next&&next.exitCode===null){next.kill('SIGTERM');await Promise.race([new Promise(r=>next.once('exit',r)),sleep(5000).then(()=>next.kill('SIGKILL'))]);}if(api)await api.close();}
