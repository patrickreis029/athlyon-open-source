// Loopback UI, BFF and synthetic merchant operations only.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{chromium}=require("playwright"),{randomUUID}=require("node:crypto");
(async()=>{
 const base=process.env.ATHLYON_TEST_UI_URL||"http://127.0.0.1:3100";assert(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true,...(process.env.ATHLYON_CHROMIUM_PATH?{executablePath:process.env.ATHLYON_CHROMIUM_PATH,args:["--no-sandbox"]}:{})});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];p.on("pageerror",e=>errors.push(e.message));
 await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");await p.locator("nav").getByRole("button",{name:"Central de pagamentos",exact:true}).click();
 await p.getByRole("heading",{name:"Central de pagamentos"}).waitFor();
 const button=(text)=>p.getByRole("button",{name:text,exact:true});
 const api=async(unit="Centro")=>{const r=await p.request.get(base+"/api/merchant-payments-demo?unit="+unit);assert.equal(r.status(),200);return r.json()};
 async function submit(){await button("Confirmar registro local").click();await p.getByText("Operação registrada na demonstração local.",{exact:true}).waitFor();await button("Confirmar registro local").waitFor({state:"detached"});}
 async function account(provider,ref){await button("Nova conta fictícia").click();await p.getByLabel("Provedor",{exact:true}).selectOption(provider);await p.getByLabel("Referência da conta fictícia").fill(ref);await submit();}
 const suffix=Date.now();const ref1="DEMO-ONLINE-A-"+suffix,ref2="DEMO-ONLINE-B-"+suffix,ref3="DEMO-POS-"+suffix,terminalRef="DEMO-TERMINAL-"+suffix,orderRef="DEMO-ORDER-"+suffix;
 await account("pagarme",ref1);await account("stripe",ref2);
 let row=p.getByRole("row").filter({hasText:ref1});await row.getByRole("button",{name:"Definir padrão"}).click();await submit();
 await button("Maquininhas").click();await account("stone",ref3);row=p.getByRole("row").filter({hasText:ref3});await row.getByRole("button",{name:"Definir padrão"}).click();await submit();
 let data=await api();const online=data.accounts.find(a=>a.accountRef===ref1),second=data.accounts.find(a=>a.accountRef===ref2),pos=data.accounts.find(a=>a.accountRef===ref3);assert(online.isDefault&&pos.isDefault&&!second.isDefault);
 await row.getByRole("button",{name:"Prontidão"}).click();await p.getByLabel("Estado da análise").selectOption("awaiting_homologation");await submit();
 await button("Novo terminal fictício").click();await p.getByLabel("Conta fictícia").selectOption(pos.id);await p.getByLabel("Referência do terminal fictício").fill(terminalRef);await submit();
 data=await api();const terminal=data.terminals.find(t=>t.terminalRef===terminalRef);assert(terminal.enabled);
 await button("Comparador de taxas").click();
 async function quote(a,reference,percentage){await button("Nova projeção").click();await p.getByLabel("Conta fictícia").selectOption(a.id);await p.getByLabel("Referência da projeção").fill(reference);await p.getByLabel("Forma de pagamento").selectOption("credit");await p.getByLabel("Taxa percentual hipotética (%)").fill(percentage);await p.getByLabel("Tarifa fixa hipotética (R$)").fill("0,50");await p.getByLabel("Prazo hipotético de repasse (dias)").fill("2");await p.getByLabel("Valor de referência (R$)").fill("100,00");await submit();}
 await quote(online,"DEMO-QUOTE-A-"+suffix,"2,00");await quote(second,"DEMO-QUOTE-B-"+suffix,"3,00");
 data=await api();const q1=data.quotes.find(q=>q.quoteRef==="DEMO-QUOTE-A-"+suffix);assert.equal(Number(q1.estimatedFeeMinor),250);assert.equal(Number(q1.estimatedNetMinor),9750);
 await p.getByRole("heading",{name:/Crédito · R\$/}).waitFor();const dir=path.join(__dirname,"../evidence/screens-react");await fs.mkdir(dir,{recursive:true});await p.screenshot({path:dir+"/desktop-pagamentos-comparador.png",fullPage:true});
 await button("Operações simuladas").click();await button("Nova operação fictícia").click();await p.getByLabel("Terminal fictício").selectOption(terminal.id);await p.getByLabel("Referência da operação fictícia").fill(orderRef);await p.getByLabel("Valor simulado (R$)").fill("100,00");await p.getByLabel("Forma de pagamento").selectOption("credit");await submit();
 row=p.getByRole("row").filter({hasText:orderRef});await row.getByRole("button",{name:"Resultado"}).click();await p.getByLabel("Referência do evento fictício").fill("DEMO-AMB-"+suffix);await p.getByLabel("Resultado simulado").selectOption("ambiguous");await submit();
 await row.getByRole("button",{name:"Resultado"}).click();await p.getByLabel("Referência do evento fictício").fill("DEMO-CONF-"+suffix);await p.getByLabel("Resultado simulado").selectOption("confirmed");await submit();
 await row.getByRole("button",{name:"Conciliar"}).click();await p.getByLabel("Referência do comprovante fictício").fill("DEMO-REC-"+suffix);await submit();
 data=await api();const order=data.orders.find(o=>o.orderRef===orderRef);assert.equal(order.status,"confirmed");assert.equal(order.reconciliationStatus,"matched_fixture");assert.equal(order.events.length,2);
 assert(!(await api("Jardins")).accounts.some(a=>a.accountRef===ref1));
 const unknown=await p.request.post(base+"/api/merchant-payments-demo",{data:{unit:"Centro",action:"account",attempt:randomUUID(),provider:"stone",channel:"online",accountRef:"DEMO-REJECT",unexpected:true}});assert.equal(unknown.status(),400);
 await p.setViewportSize({width:390,height:844});await p.screenshot({path:dir+"/mobile-pagamentos-operacoes.png",fullPage:true});for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false)}
 assert.deepEqual(errors,[]);console.log("PASS local merchant payments UI: independent defaults, readiness, terminal, same-method/sample quote comparison, ambiguous→confirmed→exact matched fixture, isolated unit and strict BFF fields, responsive widths; no JS errors. Chromium",browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
