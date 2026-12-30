// Local only. Start the fixture API (8790) and Next dev (3100) separately.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),{randomUUID}=require("node:crypto");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100",backend="http://127.0.0.1:8790";
 assert(["localhost","127.0.0.1"].includes(new URL(base).hostname));const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],overflow=[];p.on("pageerror",e=>errors.push(e.message));
 const name="DEMO-Contrato "+Date.now(), localHeaders={"x-demo-session":"demo-a-owner"};
 const s=await p.request.get(backend+"/dev/session",{headers:localHeaders});assert.equal(s.status(),200);const {tenantId,unitIds}=await s.json();
 const plan=(await p.request.post(backend+"/api/v1/tenants/"+tenantId+"/units/"+unitIds[0]+"/plans",{headers:{...localHeaders,"Idempotency-Key":randomUUID()},data:{name,priceMinor:9990,currency:"BRL",period:"monthly",contractType:"fixed_term",maxEnrollments:null,entryLimit:null,entryPeriod:null,scheduleDays:[1,2,3,4,5,6,7],scheduleStart:null,scheduleEnd:null}}));assert.equal(plan.status(),201);const dto=await plan.json();
 await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");await p.locator("nav").getByRole("button",{name:"Planos e contratos",exact:true}).click();const editor=p.getByRole("region",{name:"Modelos contratuais"});
 await editor.getByLabel("Plano vinculado").locator("option",{hasText:name}).waitFor({state:"attached"});await editor.getByLabel("Plano vinculado").selectOption(dto.id);
 await editor.getByLabel("Título do modelo").fill("DEMO-Modelo teste "+Date.now());await editor.getByLabel("Direitos do aluno").fill("DEMO-Utilização durante a vigência");
 await editor.getByRole("button",{name:"Regras contratuais",exact:true}).click();
 await editor.getByLabel("Fidelidade (dias)").fill("30");await editor.getByLabel("Aviso prévio (dias)").fill("7");await editor.getByLabel("Regra de eventual multa civil (hipotética)").selectOption("proportional");await editor.getByLabel("Pontos-base (100 = 1%)").fill("1000");await editor.getByLabel("Prever trancamento").check();await editor.getByLabel("Limite de trancamento (dias)").fill("15");
 for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});const d=await p.evaluate(()=>({w:innerWidth,body:document.body.scrollWidth,doc:document.documentElement.scrollWidth}));if(d.doc>d.w+1||d.body>d.w+1)overflow.push({width,...d});}
 await editor.getByRole("button",{name:"Publicar versão local",exact:true}).click();await editor.getByText(/Versão 1 gravada no banco local/).waitFor({timeout:15000});
 async function latest(){const r=await p.request.get(base+"/api/contract-terms-demo?unit=Centro&planId="+dto.id);assert.equal(r.status(),200);const b=await r.json();assert.equal(b.synthetic,true);return b.term;}
 const v1=await latest();assert.equal(v1.cancellationBasisPoints,1000);assert.equal(v1.freezeMaxDays,15);assert.equal(v1.noticeDays,7);
 await editor.getByRole("button",{name:"Direitos e deveres",exact:true}).click();await editor.getByLabel("Direitos do aluno").fill("DEMO-Novas condições do modelo");await editor.getByRole("button",{name:"Publicar versão local",exact:true}).click();await editor.getByText(/Versão 2 gravada no banco local/).waitFor({timeout:15000});
 const v2=await latest();assert.equal(v2.version,2);assert.notEqual(v2.documentHash,v1.documentHash);
 await p.reload();await p.locator("nav").getByRole("button",{name:"Planos e contratos",exact:true}).click();await editor.getByLabel("Plano vinculado").locator("option",{hasText:name}).waitFor({state:"attached"});await editor.getByLabel("Plano vinculado").selectOption(dto.id);
 await editor.getByRole("button",{name:"Versões",exact:true}).click();await editor.getByText("Versão 1",{exact:true}).waitFor();await editor.getByText("Versão 2",{exact:true}).waitFor();
 assert.equal((await latest()).id,v2.id);
 assert.deepEqual(errors,[]);assert.deepEqual(overflow,[]);
 console.log("PASS contrato local UI + BFF + API: publicação duas versões, persistência pós-reload, hash, regras e 4 larguras; Chromium",browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
