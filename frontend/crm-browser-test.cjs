// Run only against local fixture backend and frontend, no external messages.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";assert.ok(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],overflow=[];p.on("pageerror",e=>errors.push(e.message));
  async function state(unit="Centro"){const r=await p.request.get(base+"/api/crm-demo?unit="+unit);assert.equal(r.status(),200);return r.json()}
  const leadName="Lead Exemplo CRM "+Date.now(),oppName="Oportunidade Exemplo CRM "+Date.now();
  await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");await p.locator("nav").getByRole("button",{name:"Comercial",exact:true}).click();
  await p.getByRole("heading",{name:"CRM comercial"}).waitFor();
  await p.getByRole("tab",{name:"Leads",exact:true}).click();await p.getByRole("button",{name:"Novo lead"}).click();await p.getByLabel("Nome fictício do lead").fill(leadName);await p.getByLabel("Origem",{exact:true}).selectOption("referral");await p.getByRole("button",{name:"Salvar",exact:true}).click();await p.getByText(leadName,{exact:true}).waitFor({timeout:15000});
  const lead=(await state()).leads.find(l=>l.name===leadName);assert.equal(lead.origin,"referral");
  await p.getByRole("tab",{name:"Funil",exact:true}).click();await p.getByRole("button",{name:"Nova oportunidade"}).click();await p.getByLabel("Lead",{exact:true}).selectOption(lead.id);await p.getByLabel("Título fictício").fill(oppName);await p.getByRole("button",{name:"Salvar",exact:true}).click();await p.getByText(oppName,{exact:true}).waitFor({timeout:15000});
  const opp=(await state()).opportunities.find(o=>o.title===oppName);assert.equal(opp.stage,"new");
  await p.getByLabel("Mover "+oppName).selectOption("contacted");await p.getByRole("region",{name:"Contato registrado"}).getByText(oppName,{exact:true}).waitFor({timeout:15000});
  await p.getByLabel("Mover "+oppName).selectOption("qualified");await p.getByRole("region",{name:"Qualificado"}).getByText(oppName,{exact:true}).waitFor({timeout:15000});
  const tile=p.getByText(oppName,{exact:true}).locator("..");await tile.getByRole("button",{name:"Planejar contato"}).click();await p.getByRole("button",{name:"Salvar",exact:true}).click();await p.getByText(/Tarefa planejada no CRM/).waitFor({timeout:15000});
  await p.getByRole("tab",{name:"Tarefas",exact:true}).click();await p.getByText(oppName,{exact:true}).waitFor();await p.getByRole("button",{name:"Concluir",exact:true}).click();await p.getByRole("button",{name:"Confirmar",exact:true}).click();await p.getByText("Concluída",{exact:true}).waitFor({timeout:15000});assert.ok((await state()).tasks.some(t=>t.opportunityId===opp.id&&t.status==="completed"));
  await p.getByRole("tab",{name:"Funil",exact:true}).click();await p.getByText(oppName,{exact:true}).locator("..").getByRole("button",{name:"Converter",exact:true}).click();const student=(await state()).students[0];assert.ok(student);await p.getByLabel("Aluno já cadastrado").selectOption(student.id);await p.getByRole("button",{name:"Confirmar vínculo"}).click();await p.getByRole("region",{name:"Convertido"}).getByText(oppName,{exact:true}).waitFor({timeout:15000});
  const s=await state();assert.equal(s.opportunities.find(o=>o.id===opp.id).studentId,student.id);assert.equal(s.metrics.won,1);assert.equal(s.metrics.conversion,1);assert.equal(s.metrics.byStage.won,1);assert.equal(s.metrics.byOrigin.referral,1);assert.ok(s.activities.some(a=>a.action==="converted"));
  const exported=await p.request.get(base+"/api/crm-demo?unit=Centro&export=opportunities");assert.equal(exported.status(),200);assert.match(exported.headers()["content-type"],/text\/csv/);const csv=await exported.text();assert.ok(csv.includes(oppName)&&csv.includes(leadName)&&csv.includes("won"));assert.ok(!csv.includes(student.id));
  const out=path.join(__dirname,"../evidence/screens-react");fs.mkdirSync(out,{recursive:true});await p.screenshot({path:out+"/desktop-crm-local.png",fullPage:true});
  for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});for(const tab of ["Funil","Leads","Tarefas","Histórico"]){await p.getByRole("tab",{name:tab,exact:true}).click();const d=await p.evaluate(()=>({w:innerWidth,body:document.body.scrollWidth,doc:document.documentElement.scrollWidth}));if(d.doc>d.w+1||d.body>d.w+1)overflow.push({width,tab,...d})}}
  await p.setViewportSize({width:390,height:844});await p.screenshot({path:out+"/mobile-crm-historico.png",fullPage:true});const other=await state("Jardins");assert.equal(other.leads.length,0);
  assert.deepEqual(errors,[]);assert.deepEqual(overflow,[]);
  console.log("PASS CRM local UI+BFF+PGlite: lead, opportunity stage, task plan/complete, controlled conversion and metrics, scoped synthetic CSV, history, unit isolation, 16 responsive views, 0 JS/overflow. Chromium",browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
