const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{chromium}=require("playwright");
(async()=>{
 const base=process.env.ATHLYON_TEST_UI_URL||"http://127.0.0.1:3100";
 assert(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true,...(process.env.ATHLYON_CHROMIUM_PATH?{executablePath:process.env.ATHLYON_CHROMIUM_PATH,args:["--no-sandbox"]}:{})});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];p.on("pageerror",e=>errors.push(e.message));p.on("response",async r=>{if(r.url().includes("/api/privacy-incidents-demo")&&r.status()>=400)console.log("Local BFF error",r.status(),await r.text(),r.request().postData());});
 await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");await p.locator("nav").getByRole("button",{name:"Incidentes de segurança",exact:true}).click();
 const ref="DEMO-INC-UI-"+Date.now();
 await p.getByLabel("Referência de teste").fill(ref);await p.getByRole("button",{name:"Registrar exemplo"}).click();await p.getByRole("heading",{name:"1. Triagem",exact:true}).waitFor();
 await p.getByLabel("Dados pessoais afetados?").selectOption("yes");await p.getByLabel("Impacto significativo?").selectOption("yes");
 await p.getByLabel("Dados sensíveis",{exact:true}).check();await p.getByLabel("Ciência do controlador (agora ou registrada)").check();
 await p.getByLabel("Cláusula TotalPass",{exact:true}).selectOption("applicable_fixture");await p.getByLabel("Marco contratual TotalPass (agora ou registrado)").check();
 await p.getByRole("button",{name:"Salvar triagem"}).click();await p.getByText("Possível risco relevante",{exact:false}).first().waitFor();
 const ev="DEMO-EV-"+Date.now();await p.getByLabel("Referência de evidência (fictícia)").fill(ev);
 await p.getByLabel("Tipo",{exact:true}).selectOption("decision");await p.getByRole("button",{name:"Registrar evidência"}).click();await p.getByText(ev,{exact:true}).waitFor();
 const row=await p.request.get(base+"/api/privacy-incidents-demo?unit=Centro");assert.equal(row.status(),200);
 const rec=(await row.json()).items.find(x=>x.caseRef===ref);assert(rec);const detail=await (await p.request.get(base+"/api/privacy-incidents-demo?unit=Centro&id="+rec.id)).json();assert(detail.evidence.some(x=>x.evidenceRef===ev));assert(detail.deadlines.totalpass.dueAt);
 await p.getByLabel("Evidência associada").selectOption(detail.evidence.find(x=>x.evidenceRef===ev).id);await p.getByRole("button",{name:"Registrar avaliação"}).click();await p.getByRole("cell",{name:"Relevante",exact:true}).waitFor();
 const after=await (await p.request.get(base+"/api/privacy-incidents-demo?unit=Centro&id="+rec.id)).json();assert(after.reviews.some(x=>x.reviewType==="risk"&&x.decision==="relevant"));
 for(const w of [320,390,768,1440]){await p.setViewportSize({width:w,height:900});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,"overflow at "+w)}
 const out=path.join(__dirname,"../evidence/screens-react");await fs.mkdir(out,{recursive:true});await p.screenshot({path:out+"/desktop-lgpd-incidentes.png",fullPage:true});await p.setViewportSize({width:390,height:844});await p.screenshot({path:out+"/mobile-lgpd-incidentes.png",fullPage:true});
 assert.deepEqual(errors,[]);console.log("PASS incident UI: created local case, triage, deadline, evidence, human decision; load API persisted; zero JS errors/overflow at 4 widths. Chromium",browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
