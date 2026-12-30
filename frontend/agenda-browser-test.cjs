// Local development fixtures only; no production, third parties or device APIs.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
(async()=>{const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:process.env.ATHLYON_CHROMIUM_PATH?{executablePath:process.env.ATHLYON_CHROMIUM_PATH,headless:true,args:["--no-sandbox"]}:{headless:true});
try{
 const out=path.join(__dirname,"../evidence/screens-react");fs.mkdirSync(out,{recursive:true});
 const p=await browser.newPage({viewport:{width:1440,height:900}});const errors=[];p.on("pageerror",e=>errors.push(e.message));
 await p.goto(process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3101");
 await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");
 await p.locator("nav").getByRole("button",{name:"Agenda",exact:true}).click();
 await p.getByRole("button",{name:"Configurar agenda"}).click();
 const suffix=Date.now().toString().slice(-6),mod="Pilates fixture "+suffix,room="Sala fixture "+suffix,cls="Turma fixture "+suffix;
 await p.getByLabel("Nome da modalidade").fill(mod);await p.getByRole("button",{name:"Cadastrar modalidade"}).click();
 await p.getByLabel("Modalidade",{exact:true}).locator("option",{hasText:mod}).waitFor({state:"attached"});
 await p.getByLabel("Nome da sala").fill(room);await p.getByRole("button",{name:"Cadastrar sala"}).click();
 await p.getByLabel("Sala",{exact:true}).locator("option",{hasText:room}).waitFor({state:"attached"});
 await p.getByLabel("Nome da turma").fill(cls);await p.getByLabel("Modalidade",{exact:true}).selectOption({label:mod});await p.getByLabel("Sala",{exact:true}).selectOption({label:room});await p.getByRole("button",{name:"Cadastrar turma"}).click();
 await p.getByLabel("Turma",{exact:true}).locator("option",{hasText:cls}).waitFor({state:"attached"});
 await p.getByLabel("Turma",{exact:true}).selectOption({label:cls});await p.screenshot({path:out+"/agenda-persistente-config.png",fullPage:true});await p.getByRole("button",{name:"Criar sessão"}).click();await p.getByText("Alteração registrada.",{exact:true}).waitFor();await p.getByRole("button",{name:"Voltar ao calendário"}).click();
 await p.getByText(cls,{exact:true}).waitFor();await p.screenshot({path:out+"/agenda-persistente-calendario.png",fullPage:true});
 await p.getByLabel("Unidade da agenda",{exact:true}).selectOption("Jardins");await p.getByText("Nenhuma sessão registrada.").waitFor();
 await p.getByLabel("Perfil",{exact:true}).selectOption("recepcao");await p.locator("nav").getByRole("button",{name:"Agenda",exact:true}).click();
 await p.getByLabel("Sessão",{exact:true}).locator("option",{hasText:cls}).waitFor({state:"attached"});
 const sess=await p.getByLabel("Sessão",{exact:true}).locator("option",{hasText:cls}).getAttribute("value");
 await p.getByLabel("Sessão",{exact:true}).selectOption(sess);await p.getByLabel("Aluno fictício",{exact:true}).selectOption({label:"Aluno Exemplo"});
 await p.getByRole("button",{name:"Reservar / entrar na espera"}).click();await p.getByText("Reserva confirmada na agenda local.").waitFor();await p.getByText("Reservada",{exact:true}).waitFor();
 await p.setViewportSize({width:390,height:844});await p.screenshot({path:out+"/agenda-persistente-mobile.png",fullPage:true});await p.getByRole("button",{name:"Cancelar",exact:true}).click();await p.getByText("Cancelada",{exact:true}).waitFor();
 const overflow=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);assert.equal(overflow,false);
 assert.deepEqual(errors,[]);console.log("PASS agenda React/BFF/HTTP local, setup owner, reserva/cancelamento recepção, unidade isolada, mobile sem overflow.");
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
