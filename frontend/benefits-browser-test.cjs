const {chromium}=require("playwright"),assert=require("node:assert/strict"),path=require("node:path");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";assert.ok(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];p.on("pageerror",e=>errors.push(e.message));
 const state=async(unit="Centro")=>{const r=await p.request.get(base+"/api/benefits-demo?unit="+unit);assert.equal(r.status(),200);return r.json()};
 await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");await p.locator("nav").getByRole("button",{name:"Benefícios corporativos",exact:true}).click();
 await p.getByRole("heading",{name:"Benefícios corporativos"}).waitFor();
 const ref="DEMO-BROWSER-"+Date.now();
 async function request(source,reference){await p.getByLabel("Provedor simulado").selectOption(source);await p.getByLabel("Referência fictícia").fill(reference);await p.getByRole("button",{name:"Registrar solicitação"}).click();await p.getByText(new RegExp("Registro local:")).waitFor({timeout:15000});}
 await request("wellhub",ref);
 const first=p.locator("article").filter({hasText:"Wellhub · "+ref});await first.waitFor();
 await first.getByRole("button",{name:"Simular validação"}).click();await p.getByRole("button",{name:"Confirmar simulação"}).click();await first.getByText("Validado (simulação)",{exact:true}).waitFor();
 await first.getByRole("button",{name:"Cancelar solicitação"}).click();await p.getByRole("button",{name:"Confirmar simulação"}).click();await first.getByText("Cancelado",{exact:true}).waitFor();
 await request("totalpass",ref);const second=p.locator("article").filter({hasText:"TotalPass · "+ref});await second.getByRole("button",{name:"Simular negativa"}).click();await p.getByRole("button",{name:"Confirmar simulação"}).click();await second.getByText("Negado (simulação)",{exact:true}).waitFor();
 const data=await state();assert.equal(data.items.length,2);assert.equal(data.items.find(x=>x.source==="wellhub").resolution,"validated_fixture");assert.equal(data.items.find(x=>x.source==="totalpass").status,"denied_fixture");assert.ok(data.items.every(x=>x.access==="not_evaluated"&&x.physicalEntry==="not_recorded"&&x.settlement==="not_recorded"));
 const out=path.join(__dirname,"../evidence/screens-react");await p.screenshot({path:out+"/desktop-beneficios.png",fullPage:true});
 for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true)}
 await p.setViewportSize({width:390,height:844});await p.screenshot({path:out+"/mobile-beneficios.png",fullPage:true});
 await p.getByLabel("Unidade benefícios").selectOption("Jardins");await p.getByText("Nenhuma solicitação fictícia nesta unidade.").waitFor();assert.equal((await state("Jardins")).items.length,0);assert.deepEqual(errors,[]);
 console.log("PASS Benefits local synthetic browser UI+BFF+API+PGlite; requests both providers, simulated validation/cancellation and denial, preserved validation history, unit scope, no access/entry/settlement; four widths, no JS/overflow. Chromium",browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
