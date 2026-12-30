// Fixture-only browser tests, requires isolated local servers managed by root.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),{randomUUID}=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";assert.ok(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],overflow=[];p.on("pageerror",e=>errors.push(e.message));const suffix=Date.now().toString();
 const name="Aluno Exemplo Perfil "+suffix,ref="DEMO-PERFIL-"+suffix,otherName="Aluno Exemplo Vínculo "+suffix;
 const ctx={unit:"Centro",attempt:randomUUID(),action:"register",name:otherName,memberRef:"DEMO-VINCULO-"+suffix,profile:{}};
 const other=await p.request.post(base+"/api/student-profile-demo",{data:ctx});assert.equal(other.status(),200);const otherId=(await other.json()).result.studentId;assert.ok(otherId);
 await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");await p.locator("nav").getByRole("button",{name:"Alunos",exact:true}).click();
 await p.getByRole("button",{name:"Novo aluno",exact:true}).click();await p.getByLabel("Nome fictício").fill(name);await p.getByLabel("Referência fictícia").fill(ref);
 await p.getByText("Dados complementares opcionais",{exact:true}).click();await p.getByLabel("E-mail",{exact:true}).fill("demo-"+suffix+"@example.invalid");await p.getByRole("button",{name:"Cadastrar aluno",exact:true}).click();
 await p.getByRole("heading",{name:"Identificação, contato e emergência"}).waitFor({timeout:20000});await p.getByText("demo-"+suffix+"@example.invalid",{exact:true}).waitFor();
 const list=await p.request.get(base+"/api/student-demo?unit=Centro");const rec=(await list.json()).items.find(x=>x.memberRef===ref);assert.ok(rec);
 async function state(){const r=await p.request.get(base+"/api/student-profile-demo?unit=Centro&studentId="+rec.id);assert.equal(r.status(),200);return r.json()}
 assert.equal((await state()).profile.email,"demo-"+suffix+"@example.invalid");
 const evidence=path.join(__dirname,"../evidence/screens-react");fs.mkdirSync(evidence,{recursive:true});await p.screenshot({path:path.join(evidence,"desktop-ficha-complementar.png"),fullPage:true});
 const access=await p.request.get(base+"/api/student-demo?unit=Centro&id="+rec.id);assert.equal((await access.json()).access.enrollments.length,0);
 await p.getByRole("button",{name:"Editar ficha complementar"}).click();await p.getByLabel("Telefone",{exact:true}).fill("DEMO-TELEFONE-01");await p.getByLabel("Endereço",{exact:true}).fill("DEMO-RUA 01");await p.getByRole("button",{name:"Salvar ficha complementar"}).click();await p.getByText("DEMO-TELEFONE-01",{exact:true}).waitFor({timeout:15000});assert.equal((await state()).profile.phone,"DEMO-TELEFONE-01");
 await p.getByRole("button",{name:"Responsáveis e dependentes",exact:true}).click();await p.getByLabel("Cadastro relacionado").selectOption(otherId);await p.getByRole("button",{name:"Registrar vínculo"}).click();await p.getByText("Responsável legal: "+otherName,{exact:true}).waitFor({timeout:15000});assert.equal((await state()).relations.length,1);
 for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});for(const tab of ["Visão geral","Dados complementares","Responsáveis e dependentes"]){await p.getByRole("group",{name:"Seções da ficha"}).getByRole("button",{name:tab,exact:true}).click();await p.waitForTimeout(400);const d=await p.evaluate(()=>({w:innerWidth,body:document.body.scrollWidth,doc:document.documentElement.scrollWidth}));if(d.doc>d.w+1||d.body>d.w+1)overflow.push({width,tab,...d})}}
 await p.setViewportSize({width:390,height:844});await p.screenshot({path:path.join(evidence,"mobile-vinculos-aluno.png"),fullPage:true});await p.setViewportSize({width:1440,height:900});await p.getByLabel("Tema",{exact:true}).selectOption("light");assert.equal(await p.locator("html").getAttribute("data-theme"),"light");await p.getByRole("button",{name:"Revogar vínculo"}).click();await p.getByRole("button",{name:"Confirmar revogação"}).click();await p.getByText("Revogado",{exact:true}).waitFor({timeout:15000});assert.equal((await state()).relations[0].status,"revoked");
 const rejected=await p.request.post(base+"/api/student-profile-demo",{data:{...ctx,attempt:randomUUID(),unrecognized:"DEMO-NOT-ALLOWED"}});assert.equal(rejected.status(),400);
 await p.getByRole("button",{name:"Voltar à lista"}).click();await p.getByPlaceholder("Nome, referência ou contato fictício").waitFor({timeout:15000});await p.getByLabel("Buscar aluno").fill("demo-"+suffix+"@example.invalid");await p.getByText(name,{exact:true}).waitFor();assert.equal(await p.getByText(otherName,{exact:true}).count(),0);
 assert.deepEqual(overflow,[]);assert.deepEqual(errors,[]);
 console.log("PASS fixture profile UI: independent registration, complementary data, no enrollment, relationship, revocation, all tabs at 4 viewports, JS errors 0/overflow 0.");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
