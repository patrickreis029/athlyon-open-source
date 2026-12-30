// Local fixture only. API 8790 and Next dev 3100 must be accessible in same isolated shell.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),{randomUUID}=require("node:crypto");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";assert(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],overflow=[];p.on("pageerror",e=>errors.push(e.message));
 await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");await p.locator("nav").getByRole("button",{name:"Contrato comercial SaaS",exact:true}).click();
 const workspace=p.getByRole("region",{name:"Contrato comercial SaaS"});await workspace.getByText("CNPJ fictício:",{exact:false}).waitFor();
 const now=new Date(),competence=now.toISOString().slice(0,7);
 await workspace.getByLabel("Vigência proposta a partir de (opcional)").fill(competence);
 await workspace.getByRole("button",{name:"Registrar versão local",exact:true}).click();await workspace.getByText("Versão comercial demonstrativa registrada.",{exact:true}).waitFor();
 await workspace.getByLabel("Versão comercial",{exact:true}).locator("option").nth(1).waitFor({state:"attached"});
 let r=await p.request.get(base+"/api/saas-commercial-demo?unit=Centro");assert.equal(r.status(),200);let data=await r.json();assert(data.synthetic&&data.policies.length);assert.equal(await workspace.getByLabel("Mensalidade fictícia por unidade (R$)").count(),1);
 const policy=data.policies.find(x=>x.monthlyFeeMinor===10000&&x.effectiveFrom===competence)??data.policies[0];assert.equal(policy.monthlyFeeMinor,10000);assert.equal(policy.setupFeeMinor,0);assert.match(policy.clauseHash,/^[a-f0-9]{64}$/i);assert.equal(typeof policy.clauseText,"string");const bad=await p.request.post(base+"/api/saas-commercial-demo",{data:{action:"publish",unit:"Centro",attempt:randomUUID(),monthlyFeeMinor:-1,activeStudentLimitPerUnit:100}});assert.equal(bad.status(),400);
 await workspace.getByLabel("Versão comercial",{exact:true}).selectOption(policy.id);const clause=workspace.getByRole("article",{name:"Cláusula comercial da versão selecionada"});await clause.getByText(policy.clauseHash,{exact:true}).waitFor();assert.equal(await clause.locator("p").textContent(),policy.clauseText);
 const wrongHash=await p.request.post(base+"/api/saas-commercial-demo",{data:{action:"accept",unit:"Centro",attempt:randomUUID(),id:policy.id,acceptanceRef:"DEMO-HASH",clauseHash:"0".repeat(64)}});assert.equal(wrongHash.status(),409);const accept=workspace.getByRole("button",{name:"Registrar aceite comercial fictício",exact:true});assert(await accept.isDisabled());
 await workspace.getByLabel("Confirmo somente o aceite demonstrativo da versão selecionada.").check();await accept.click();await workspace.getByText("Aceite comercial fictício registrado. Não representa assinatura jurídica.",{exact:true}).waitFor();
 for(let i=0;i<data.context.unitCount;i++)await workspace.getByLabel("Alunos ativos · Unidade "+(i+1),{exact:false}).fill("100");await workspace.getByLabel("Competência",{exact:true}).fill(competence);await workspace.getByLabel("Faturamento bruto (R$)").fill("25000");await workspace.getByLabel("Impostos (R$)").fill("1000");await workspace.getByLabel("Estornos (R$)").fill("500");await workspace.getByLabel("Descontos (R$)").fill("500");
 const calculate=workspace.getByRole("button",{name:"Registrar simulação",exact:true});assert(await calculate.isDisabled());
 await workspace.getByLabel("Confirmo que as categorias de dedução não se sobrepõem.").check();
 for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});const d=await p.evaluate(()=>({w:innerWidth,body:document.body.scrollWidth,doc:document.documentElement.scrollWidth}));if(d.doc>d.w+1||d.body>d.w+1)overflow.push({width,...d})}
 await calculate.click();await workspace.getByText("Simulação registrada, sem lançamento, fatura ou cobrança.",{exact:true}).waitFor({timeout:10000});
 r=await p.request.get(base+"/api/saas-commercial-demo?unit=Centro");assert.equal(r.status(),200);data=await r.json();const calc=data.calculations.find(c=>c.competence===competence);assert(calc);assert.equal(calc.netMinor,2300000);assert.equal(calc.rateBps,75);assert.equal(calc.variableMinor,17250);assert.equal(calc.knownFixedMinor,10000*calc.unitCount);assert.equal(calc.quotePendingUnitCount,0);assert.equal(calc.fixedMinor,10000*calc.unitCount);assert.equal(calc.setupFeeMinor,0);assert.equal(calc.totalMinor,17250+10000*calc.unitCount);
 const next=new Date(now.getTime());next.setUTCDate(1);next.setUTCMonth(next.getUTCMonth()+1);const nextCompetence=next.toISOString().slice(0,7);
 await workspace.getByLabel("Competência",{exact:true}).fill(nextCompetence);
 await workspace.getByLabel("Alunos ativos · Unidade 1",{exact:false}).fill("101");
 await calculate.click();await workspace.getByText("Proposta comercial necessária", {exact:false}).waitFor({timeout:10000});
 r=await p.request.get(base+"/api/saas-commercial-demo?unit=Centro");assert.equal(r.status(),200);data=await r.json();const pending=data.calculations.find(c=>c.competence===nextCompetence);assert(pending);assert.equal(pending.quotePendingUnitCount,1);assert(pending.quoteUnits.includes(data.context.unitIds[0]));assert.equal(pending.knownFixedMinor,10000*(pending.unitCount-1));assert.equal(pending.fixedMinor,null);assert.equal(pending.totalMinor,null);assert.equal(pending.variableMinor,17250);assert.equal(data.policies.find(p=>p.id===policy.id).acceptedClauseHash,policy.clauseHash);
 const lic=workspace.getByRole("region",{name:"Licença SaaS de demonstração"});
 assert.equal(await lic.getByRole("button",{name:"Gerar obrigação fictícia · "+nextCompetence,exact:true}).count(),0);
 await lic.getByRole("button",{name:"Gerar obrigação fictícia · "+competence,exact:true}).click();
 await lic.getByText("Obrigação SaaS fictícia registrada.",{exact:true}).waitFor();
 const confirmBtn=lic.getByRole("button",{name:"Registrar confirmação simulada",exact:true});
 assert(await confirmBtn.isDisabled());
 await lic.getByLabel(/Confirmo somente o registro manual fictício de pagamento/).check();await confirmBtn.click();
 await lic.getByText("Confirmação manual fictícia registrada.",{exact:true}).waitFor();
 let lr=await p.request.get(base+"/api/saas-license-demo?unit=Centro");assert.equal(lr.status(),200);let lb=await lr.json();let ob=lb.items.find(o=>o.calculationId===calc.id);assert(ob);assert.equal(ob.amountMinor,calc.totalMinor);assert.equal(ob.status,"confirmed_fixture");assert.equal(ob.licenseState,"active_fixture");assert.equal(ob.grantsRealAccess,false);assert.equal(ob.charged,false);
 await lic.getByLabel(/Confirmo somente o registro manual fictício de estorno/).check();await lic.getByRole("button",{name:"Registrar estorno simulado",exact:true}).click();
 await lic.getByText("Estorno manual fictício registrado.",{exact:true}).waitFor();
 lr=await p.request.get(base+"/api/saas-license-demo?unit=Centro");lb=await lr.json();ob=lb.items.find(o=>o.calculationId===calc.id);assert.equal(ob.licenseState,"revoked_fixture");assert.equal(ob.events.length,2);

 await p.reload();await p.locator("nav").getByRole("button",{name:"Contrato comercial SaaS",exact:true}).click();const hist=workspace.getByRole("heading",{name:"Histórico de competências"}).locator("..");await hist.getByRole("button",{name:new RegExp(competence)}).waitFor();await hist.getByRole("button",{name:new RegExp(competence)}).click();await lic.getByText(/Revogada \(demonstração\)/).first().waitFor();await workspace.getByText("Valor total calculado, sem cobrança.",{exact:false}).waitFor();
 assert.deepEqual(errors,[]);assert.deepEqual(overflow,[]);
 console.log("PASS commercial SaaS UI+BFF+API: configurable synthetic pricing, explicit acceptance, distinct deductions, illustrative tiers, total including fixed, quote beyond fixture limit, persisted clause/hash, license confirmation/refund, reload history, 4 viewports. Chromium",browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
