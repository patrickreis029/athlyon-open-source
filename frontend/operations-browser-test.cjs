// Local playwright UI test only; requires isolated running fixture backend and frontend.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {chromium}=require("playwright");
(async()=>{
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const b=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
  const p=await b.newPage({viewport:{width:1440,height:900},locale:"pt-BR"});const errors=[],overflow=[];p.on("pageerror",e=>errors.push(e.message));
  await p.goto(process.env.ATHLYON_TEST_UI_URL||"http://127.0.0.1:3100");
  await p.getByRole("heading",{name:"Visão geral"}).waitFor({timeout:20000});
  await p.locator("nav").getByRole("button",{name:"Indicadores e dados",exact:true}).click();
  await p.getByText("Definições dos indicadores",{exact:true}).waitFor({timeout:15000});
  await p.getByRole("button",{name:"Importação",exact:true}).click();
  await p.getByLabel("Linhas de demonstração").fill("Aluno Exemplo Operação;DEMO-OP-TEST-01");
  await p.getByRole("button",{name:"Gerar prévia auditada"}).click();await p.getByText("Prévia da importação",{exact:true}).waitFor();
  await p.getByText("válido no escopo consultado",{exact:true}).waitFor();p.once("dialog",d=>d.accept());
  await p.getByRole("button",{name:"Confirmar importação"}).click();await p.getByText(/1 linhas · committed/).waitFor();
  await p.getByRole("button",{name:"Eventos e webhooks",exact:true}).click();await p.getByRole("heading",{name:"Assinaturas locais de eventos"}).waitFor();
  await p.getByRole("button",{name:"Registrar assinatura local"}).click();
  await p.locator("label").filter({hasText:/^Assinatura/}).locator("select").selectOption({label:"Monitor local"});
  const values=await p.locator("label").filter({hasText:/^Evento/}).locator("select").locator("option").allTextContents();assert(values.length>1);
  await p.locator("label").filter({hasText:/^Evento/}).locator("select").selectOption({index:1});
  await p.getByRole("button",{name:"Registrar recibo simulado"}).click();await p.getByText("1 recibos locais. Não houve envio externo.").waitFor();
  const out=path.join(__dirname,"../evidence/screens-react");await fs.mkdir(out,{recursive:true});
  for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});for(const name of ["Indicadores","Eventos e webhooks","Importação"]){await p.getByRole("button",{name,exact:true}).click();const v=await p.evaluate(()=>({width:innerWidth,doc:document.documentElement.scrollWidth}));if(v.doc>v.width+1)overflow.push({width,name,...v});}}
  await p.setViewportSize({width:1440,height:900});await p.getByRole("button",{name:"Indicadores",exact:true}).click();await p.evaluate(()=>window.scrollTo(0,0));await p.screenshot({path:out+"/desktop-indicadores-reais.png",fullPage:true});
  await p.getByRole("button",{name:"Eventos e webhooks",exact:true}).click();await p.evaluate(()=>window.scrollTo(0,0));await p.screenshot({path:out+"/desktop-eventos-locais.png",fullPage:true});
  await p.setViewportSize({width:390,height:844});await p.getByRole("button",{name:"Importação",exact:true}).click();await p.evaluate(()=>window.scrollTo(0,0));await p.screenshot({path:out+"/mobile-importacao-local.png",fullPage:true});
  assert.deepEqual(errors,[]);assert.deepEqual(overflow,[]);console.log("PASS local UI/import preview→commit→outbox event→subscription→local receipt and 4 responsive views, errors 0, overflow 0. Chromium",b.version())
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)})
