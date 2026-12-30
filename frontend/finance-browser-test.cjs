// Local, synthetic finance workflow. Requires backend and Next dev on loopback.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
(async()=>{
const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";
assert.ok(["localhost","127.0.0.1"].includes(new URL(base).hostname));
const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
const b=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
try{
 const p=await b.newPage({viewport:{width:1440,height:900}}),err=[];
 p.on("pageerror",e=>err.push(e.message));await p.goto(base);
 await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");
 await p.locator('nav[aria-label="Navegação principal"]').getByRole("button",{name:"Financeiro",exact:true}).click();
 await p.getByRole("heading",{name:"Financeiro",exact:true}).waitFor();
 await p.getByRole("tab",{name:"Caixa e contas"}).click();
 await p.getByRole("button",{name:"Nova conta",exact:true}).click();await p.getByLabel("Nome fictício").fill("DEMO Banco Financeiro");await p.getByRole("button",{name:"Confirmar registro"}).click();
 await p.getByText("DEMO Banco Financeiro",{exact:true}).waitFor();
 await p.getByRole("tab",{name:"Contas a pagar / receber"}).click();
 await p.getByRole("button",{name:"Nova conta",exact:true}).click();
 await p.getByLabel("Descrição fictícia").fill("DEMO obrigação financeira");await p.getByLabel("Categoria",{exact:true}).fill("DEMO");await p.getByLabel("Valor (R$)",{exact:true}).fill("100,00");
 await p.getByRole("button",{name:"Confirmar registro"}).click();
 let row=p.getByRole("row").filter({hasText:"DEMO obrigação financeira"});await row.waitFor();await row.getByRole("button",{name:"Dar baixa"}).click();
 const option=p.getByLabel("Conta financeira",{exact:true}).locator("option").filter({hasText:"DEMO Banco Financeiro"});await option.waitFor({state:"attached"});const accountId=await option.getAttribute("value");assert.ok(accountId);
 await p.getByLabel("Conta financeira",{exact:true}).selectOption({value:accountId});await p.getByLabel("Valor da baixa (R$)").fill("40,00");
 await p.getByRole("button",{name:"Confirmar registro"}).click();await row.getByText("Parcial",{exact:true}).waitFor();assert.match(await row.innerText(),/60,00/);
 await p.getByRole("tab",{name:"Relatórios"}).click();
 const categoryPanel=p.getByRole("heading",{name:"Contas manuais por categoria (competência)"}).locator("..").locator("..");
 await categoryPanel.getByRole("row").filter({hasText:"DEMO"}).waitFor();
 const cat=await categoryPanel.getByRole("row").filter({hasText:"DEMO"}).innerText();
 assert.match(cat,/100,00/);assert.match(cat,/0,00/);
 assert.match(await categoryPanel.innerText(),/Não representa dinheiro recebido/);
 await p.getByRole("tab",{name:"Contas a pagar \/ receber"}).click();
 fs.mkdirSync(path.join(__dirname,"../evidence/screens-react"),{recursive:true});
 await p.screenshot({path:path.join(__dirname,"../evidence/screens-react/desktop-financeiro-local.png")});
 for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});const d=await p.evaluate(()=>({w:innerWidth,doc:document.documentElement.scrollWidth}));assert.ok(d.doc<=d.w+1,JSON.stringify(d));}
 await p.setViewportSize({width:390,height:844});await p.screenshot({path:path.join(__dirname,"../evidence/screens-react/mobile-financeiro-local.png")});
 await p.getByLabel("Unidade",{exact:true}).last().selectOption("Jardins");await p.waitForFunction(()=>!document.body.innerText.includes("DEMO obrigação financeira"));assert.deepEqual(err,[]);
 console.log("PASS finance UI Chromium",b.version(),"account, obligation, partial settlement, category competence report, unit isolation, 4 widths; synthetic only.");
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)})
