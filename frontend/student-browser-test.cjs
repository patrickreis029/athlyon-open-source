// Local-only student lifecycle UI + BFF + PGlite test with fixture enrollment.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{randomUUID}=require("node:crypto");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";assert.ok(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],overflow=[];
  p.on("pageerror",e=>errors.push(e.message));
  const name="Aluno Exemplo Ficha "+Date.now(),newName=name+" Editado";
  const headers={"x-demo-session":"demo-a-owner"},backend="http://127.0.0.1:8790",scope=await (await p.request.get(backend+"/dev/session",{headers})).json(),unit=backend+"/api/v1/tenants/"+scope.tenantId+"/units/"+scope.unitIds[0];
  async function setup(route,data){const r=await p.request.post(unit+route,{headers:{...headers,"Idempotency-Key":randomUUID()},data});assert.equal(r.status(),201,await r.text());return r.json()}
  const profile=await setup("/student-profiles",{name,memberRef:"DEMO-FICHA-"+Date.now()});
  const plan=await setup("/plans",{name:"Plano DEMO Ficha "+Date.now(),priceMinor:9990,period:"monthly",currency:"BRL"});
  const terms=await setup("/contractterms-plans/"+plan.id+"/publish",{title:"DEMO Termo Ficha",rights:"DEMO direitos",duties:"DEMO deveres",conduct:"DEMO conduta",durationDays:null,modalities:["DEMO treino"],unitScope:"home_unit",renewal:"manual",initialFeeMinor:0,discountMinor:0,loyaltyDays:0,noticeDays:0,freezeAllowed:true,freezeMaxDays:7,cancellationRule:"none",cancellationFixedMinor:0,cancellationBasisPoints:0});
  const system=await (await p.request.get(unit+"/systemterms-current",{headers})).json();
  const response=await p.request.post(base+"/api/demo",{data:{action:"create",studentId:profile.studentId,planId:plan.id,planVersion:plan.version,termsVersion:terms.term.version,unit:"Centro",terms:true,systemTerms:true,systemTermsVersion:system.term.version,academyRubric:"DEMO-RUBRICA-ACADEMIA",systemRubric:"DEMO-RUBRICA-ATHLYON",finalSignature:"DEMO-ASSINATURA",attempt:randomUUID()}});
  assert.equal(response.status(),200);const enrollment=await response.json();
  const payment=await p.request.post(base+"/api/demo",{data:{action:"payment",unit:"Centro",enrollmentId:enrollment.enrollmentId,invoiceId:enrollment.invoiceId,type:"confirmed"}});
  assert.equal(payment.status(),200);assert.equal((await payment.json()).invoice.status,"paid");
  const listing=await p.request.get(base+"/api/student-demo?unit=Centro");assert.equal(listing.status(),200);
  const student=(await listing.json()).items.find(x=>x.name===name);assert.ok(student);
  async function state(){const r=await p.request.get(base+"/api/student-demo?unit=Centro&id="+student.id);assert.equal(r.status(),200);return r.json()}
  assert.equal((await state()).access.allowed,true);
  await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");await p.locator("nav").getByRole("button",{name:"Alunos",exact:true}).click();
  await p.getByText(name,{exact:true}).waitFor({timeout:15000});
  await p.getByText(name,{exact:true}).locator("../../..").getByRole("button",{name:"Abrir ficha"}).click();
  await p.getByRole("heading",{name:"Ficha do aluno"}).waitFor();await p.getByText("Direito lógico vigente",{exact:true}).waitFor({timeout:15000});
  assert.ok(await p.getByRole("button",{name:"Cadastrar cartão com provedor"}).isDisabled());
  await p.getByRole("button",{name:"Editar dados"}).click();await p.getByLabel("Nome fictício").fill(newName);await p.getByRole("button",{name:"Salvar dados"}).click();await p.getByText("Alteração confirmada pelo backend local.").waitFor({timeout:15000});assert.equal((await state()).student.name,newName);
  async function command(label,expected){await p.getByRole("button",{name:label,exact:true}).click();await p.getByRole("button",{name:"Confirmar "+label.toLowerCase(),exact:true}).click();await p.getByText("Alteração confirmada pelo backend local.").waitFor({timeout:15000});await expected(await state())}
  await command("Bloquear acesso",s=>{assert.equal(s.access.accessBlocked,true);assert.equal(s.access.allowed,false)});
  await command("Desbloquear acesso",s=>{assert.equal(s.access.accessBlocked,false);assert.equal(s.access.allowed,true)});
  assert.equal((await state()).access.enrollments[0].requiresLifecycleRequest,true);
  async function requestLifecycle(button,kind,expected){
    await p.getByRole("button",{name:button,exact:true}).click();
    await p.getByRole("heading",{name:"Solicitações contratuais"}).waitFor();
    const today=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
    await p.getByRole("button",{name:"Nova solicitação",exact:true}).click();
    await p.getByLabel("Tipo de solicitação").selectOption(kind);
    await p.getByLabel("Data efetiva pretendida").fill(today);
    if(kind==="freeze") await p.getByLabel("Data de revisão manual").fill(new Date(Date.parse(today)+5*86400000).toISOString().slice(0,10));
    await p.getByRole("button",{name:"Visualizar prévia",exact:true}).click();
    await p.getByText("Elegível para execução local mediante decisão e confirmação",{exact:true}).waitFor();
    await p.getByRole("button",{name:"Registrar solicitação",exact:true}).click();
    await p.getByRole("button",{name:"Aprovar para execução/revisão",exact:true}).click();
    p.once("dialog",d=>d.accept());
    const done=p.waitForResponse(r=>r.url().includes("/api/enrollment-lifecycle-demo")&&r.request().method()==="POST");
    await p.getByRole("button",{name:"Reavaliar e executar localmente",exact:true}).click();
    assert.equal((await done).status(),200);
    await p.getByText("Executada localmente",{exact:true}).first().waitFor();
    await expected(await state());
    await p.getByRole("group",{name:"Seções da ficha"}).getByRole("button",{name:"Visão geral",exact:true}).click();
  }
  await requestLifecycle("Solicitar trancamento","freeze",s=>{assert.equal(s.access.enrollments[0].status,"frozen");assert.equal(s.access.allowed,false)});
  await command("Reativar matrícula",s=>{assert.equal(s.access.enrollments[0].status,"active");assert.equal(s.access.allowed,true)});
  const out=path.join(__dirname,"../evidence/screens-react");fs.mkdirSync(out,{recursive:true});
  await p.screenshot({path:out+"/desktop-ficha-aluno.png",fullPage:true});
  for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});const d=await p.evaluate(()=>({w:innerWidth,body:document.body.scrollWidth,doc:document.documentElement.scrollWidth}));if(d.doc>d.w+1||d.body>d.w+1)overflow.push({width,...d})}
  await p.setViewportSize({width:390,height:844});await p.screenshot({path:out+"/mobile-ficha-aluno.png",fullPage:true});
  await requestLifecycle("Solicitar cancelamento","cancel",s=>{assert.equal(s.access.enrollments[0].status,"cancelled");assert.equal(s.access.allowed,false)});
  await command("Arquivar cadastro",s=>{assert.equal(s.student.status,"inactive");assert.equal(s.access.allowed,false);assert.equal(s.access.enrollments[0].status,"cancelled")});
  await p.getByRole("button",{name:"Voltar à lista"}).click();await p.getByRole("heading",{name:"Alunos",exact:true}).waitFor();
  await p.getByText(newName,{exact:true}).waitFor({state:"detached"});await p.getByLabel("Mostrar arquivados").check();
  await p.getByText(newName,{exact:true}).waitFor({timeout:15000});
  const archived=await state();assert.equal(archived.access.enrollments[0].status,"cancelled");assert.equal(archived.access.enrollments[0].entitlements.length,1);
  assert.deepEqual(errors,[]);assert.deepEqual(overflow,[]);
  console.log("PASS local UI+BFF+PGlite lifecycle: edit, block/unblock, freeze/reactivate, cancel/archive, retained history, card disabled, 4 viewports, JS errors 0/overflow 0. Chromium",browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
