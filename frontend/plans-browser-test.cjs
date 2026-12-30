// Local-only plan policy UI/BFF + actual fixture API + PGlite snapshot verification.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{randomUUID}=require("node:crypto");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100",backend="http://127.0.0.1:8790";assert.ok(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],overflow=[];p.on("pageerror",e=>errors.push(e.message));
  const localHeaders={"x-demo-session":"demo-a-owner"};
  const session=await p.request.get(backend+"/dev/session",{headers:localHeaders});assert.equal(session.status(),200);
  const {tenantId,unitIds}=await session.json();const unitPath=backend+"/api/v1/tenants/"+tenantId+"/units/"+unitIds[0];
  const name="Plano Demo Config "+Date.now();
  await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");await p.locator("nav").getByRole("button",{name:"Planos e contratos",exact:true}).click();
  await p.getByRole("heading",{name:"Planos e contratos"}).waitFor();
  await p.getByRole("button",{name:"Novo plano",exact:true}).click();
  await p.getByLabel("Nome do plano").fill(name);await p.getByLabel("Preço (R$)").fill("124,95");
  await p.getByRole("checkbox",{name:"Limitar matrículas deste plano na unidade"}).check();await p.getByLabel("Quantidade máxima de vagas").fill("1");
  await p.getByRole("checkbox",{name:"Limitar quantidade de entradas"}).check();await p.getByLabel("Quantidade de entradas",{exact:true}).fill("8");await p.getByLabel("Limite por",{exact:true}).selectOption("week");
  await p.getByRole("checkbox",{name:"Dom",exact:true}).uncheck();await p.getByRole("checkbox",{name:"Limitar faixa de horário"}).check();
  await p.getByLabel("Horário inicial").fill("07:00");await p.getByLabel("Horário final").fill("19:00");
  await p.getByRole("button",{name:"Salvar plano",exact:true}).click();await p.getByText(name,{exact:true}).waitFor({timeout:15000});
  async function catalog(unit="Centro"){const r=await p.request.get(base+"/api/plans-demo?unit="+unit);assert.equal(r.status(),200);return r.json()}
  let current=(await catalog()).items.find(z=>z.name===name);assert.ok(current);
  assert.equal(current.priceMinor,12495);assert.equal(current.maxEnrollments,1);assert.equal(current.entryLimit,8);assert.equal(current.entryPeriod,"week");assert.deepEqual(current.scheduleDays,[1,2,3,4,5,6]);assert.equal(current.scheduleStart,"07:00");assert.equal(current.scheduleEnd,"19:00");assert.equal(current.seatsAvailable,1);
  async function command(route,data,status){const r=await p.request.post(unitPath+route,{headers:{...localHeaders,"Idempotency-Key":randomUUID()},data});assert.equal(r.status(),status);return r.json()}
  const first=await command("/students",{name:"Aluno Exemplo Plano "+Date.now(),memberRef:"DEMO-PLANO-"+randomUUID()},201);
  const enrollment=await command("/enrollments",{studentId:first.id,planId:current.id,planVersion:current.version},201);
  assert.equal(enrollment.policySnapshot.priceMinor,12495);assert.equal(enrollment.policySnapshot.entryLimit,8);
  const second=await command("/students",{name:"Aluno Exemplo Segunda "+Date.now(),memberRef:"DEMO-PLANO-"+randomUUID()},201);
  await command("/enrollments",{studentId:second.id,planId:current.id,planVersion:current.version},409);
  await p.getByRole("button",{name:"Atualizar",exact:true}).click();await p.getByText("0 de 1 livres",{exact:true}).waitFor();await p.getByText("Lotado",{exact:true}).waitFor();
  assert.equal((await catalog()).items.find(z=>z.id===current.id).seatsOccupied,1);
  const out=path.join(__dirname,"../evidence/screens-react");fs.mkdirSync(out,{recursive:true});
  await p.screenshot({path:out+"/desktop-planos.png",fullPage:true});
  await p.getByText(name,{exact:true}).locator("../..").getByRole("button",{name:"Editar",exact:true}).click();
  await p.getByLabel("Preço (R$)").fill("180,50");await p.getByLabel("Quantidade de entradas",{exact:true}).fill("12");
  await p.getByRole("button",{name:"Salvar plano",exact:true}).click();await p.getByText("Nova versão gravada. Matrículas anteriores preservam condições contratadas.").waitFor({timeout:15000});
  const updated=(await catalog()).items.find(z=>z.id===current.id);assert.equal(updated.priceMinor,18050);assert.equal(updated.entryLimit,12);assert.ok(updated.version>current.version);
  const existing=await p.request.get(unitPath+"/enrollments/"+enrollment.id,{headers:localHeaders});assert.equal(existing.status(),200);
  const frozen=(await existing.json()).policySnapshot;assert.equal(frozen.priceMinor,12495);assert.equal(frozen.entryLimit,8);
  const other=await catalog("Jardins");assert.ok(!other.items.some(z=>z.id===current.id));
  await p.getByRole("button",{name:"Novo plano",exact:true}).click();await p.getByLabel("Tipo de contrato").selectOption("recurring");await p.getByText(/motor de cobrança automática ainda não está homologado/).waitFor();await p.getByLabel("Tipo de contrato").selectOption("package");await p.getByText(/faturamento integral dessa modalidade ainda não está disponível/).waitFor();
  for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});const d=await p.evaluate(()=>({w:innerWidth,body:document.body.scrollWidth,doc:document.documentElement.scrollWidth}));if(d.doc>d.w+1||d.body>d.w+1)overflow.push({width,...d})}
  await p.getByLabel("Tipo de contrato").selectOption("fixed_term");await p.getByLabel("Nome do plano").fill("Plano Exemplo Acesso Semanal");await p.getByLabel("Preço (R$)").fill("149,90");await p.getByRole("checkbox",{name:"Limitar matrículas deste plano na unidade"}).check();await p.getByLabel("Quantidade máxima de vagas").fill("50");await p.getByRole("checkbox",{name:"Limitar quantidade de entradas"}).check();await p.getByLabel("Quantidade de entradas",{exact:true}).fill("3");await p.getByLabel("Limite por",{exact:true}).selectOption("week");await p.getByRole("checkbox",{name:"Dom",exact:true}).uncheck();await p.getByRole("checkbox",{name:"Limitar faixa de horário"}).check();await p.getByLabel("Horário inicial").fill("07:00");await p.getByLabel("Horário final").fill("19:00");await p.setViewportSize({width:1440,height:900});await p.screenshot({path:out+"/desktop-planos-formulario.png",fullPage:true});await p.setViewportSize({width:390,height:844});await p.screenshot({path:out+"/mobile-planos-formulario.png",fullPage:true});
  assert.deepEqual(errors,[]);assert.deepEqual(overflow,[]);
  console.log("PASS local plans UI+BFF+PGlite: create/edit policy, exact centavos, capacity full rejected and labeled Lotado, enrollment policy/price snapshot unchanged, unit isolation, readiness notices, 4 responsive views; 0 JS errors/overflow; Chromium",browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
