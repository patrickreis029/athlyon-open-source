// Local synthetic LGPD flow only: no actual person data or external communication.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{chromium}=require("playwright");
(async()=>{
 const base=process.env.ATHLYON_TEST_UI_URL||"http://127.0.0.1:3100";assert(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true,...(process.env.ATHLYON_CHROMIUM_PATH?{executablePath:process.env.ATHLYON_CHROMIUM_PATH,args:["--no-sandbox"]}:{})});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900}});const errors=[];p.on("pageerror",e=>errors.push(e.message));
 await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");
 await p.locator("nav").getByRole("button",{name:"Privacidade e LGPD",exact:true}).click();
 await p.getByRole("button",{name:"Novo protocolo fictício",exact:true}).click();
 await p.getByLabel("Referência fictícia",{exact:true}).fill("DEMO-LGPD-UI-"+Date.now());
 await p.getByLabel("Direito",{exact:true}).selectOption("deletion");
 await p.getByLabel("Solicitante",{exact:true}).selectOption("representative");
 await p.getByRole("button",{name:"Registrar solicitação"}).click();await p.getByRole("heading",{name:"1. Verificação fictícia"}).waitFor();
 await p.getByLabel("Identidade conferida na simulação").check();await p.getByLabel("Representação conferida na simulação").check();
 await p.getByRole("button",{name:"Registrar verificação"}).click();await p.getByRole("heading",{name:"2. Análise e retenção"}).waitFor();
 await p.getByLabel("Decisão",{exact:true}).selectOption("partially_approved");await p.getByLabel("Retenção",{exact:true}).selectOption("legal_hold");await p.getByLabel("Motivo",{exact:true}).selectOption("legal_retention");
 await p.getByRole("button",{name:"Registrar análise"}).click();await p.getByRole("heading",{name:"3. Execução simulada"}).waitFor();
 p.once("dialog",d=>d.accept());await p.getByRole("button",{name:"Registrar execução simulada"}).click();await p.getByRole("heading",{name:"4. Encerramento"}).waitFor();
 await p.getByRole("button",{name:"Encerrar protocolo local"}).click();await p.getByRole("button",{name:"Encerrar protocolo local"}).waitFor({state:"detached"});
 await p.getByRole("heading",{name:"Histórico auditado"}).waitFor();assert.equal(await p.locator("ol li").count(),5);
 const result=await p.request.get(base+"/api/privacy-demo?unit=Centro");assert.equal(result.status(),200);assert((await result.json()).requests.some(x=>x.subjectRef.startsWith("DEMO-LGPD-UI-")&&x.status==="closed"));
 const out=path.join(__dirname,"../evidence/screens-react");await fs.mkdir(out,{recursive:true});await p.screenshot({path:out+"/desktop-lgpd.png",fullPage:true});
 for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});const overflow=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);assert.equal(overflow,false)}
 await p.setViewportSize({width:390,height:844});await p.screenshot({path:out+"/mobile-lgpd.png",fullPage:true});
 assert.deepEqual(errors,[]);console.log("PASS local privacy UI: request, representative verification, partial legal-retention review, explicit simulated execution, closure, immutable history, 4 responsive widths, 0 JS errors. Chromium",browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
