// Real loopback UI/API verification with synthetic fixtures only.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";
 const api="http://127.0.0.1:8790";assert.ok(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const launch=ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:process.env.ATHLYON_CHROMIUM_PATH?{executablePath:process.env.ATHLYON_CHROMIUM_PATH,args:["--no-sandbox","--disable-dev-shm-usage"],headless:true}:{headless:true};
 const browser=await chromium.launch(launch);
 try{
 const session=await fetch(api+"/dev/session",{headers:{"x-demo-session":"demo-a-owner"}}).then(r=>{assert.ok(r.ok);return r.json()});
 const scope=api+"/api/v1/tenants/"+session.tenantId+"/units/"+session.unitIds[0];
 async function command(url,body){const r=await fetch(url,{method:"POST",headers:{"x-demo-session":"demo-a-owner","content-type":"application/json","idempotency-key":crypto.randomUUID()},body:JSON.stringify(body)});if(!r.ok)throw Error("fixture setup rejected "+r.status);return r.json()}
 const sample=["Aline","Bruno","Camila","Diego","Ester","Felipe","Gabriela","Henrique","Isabela","João","Karen","Lucas"];
 for (let i=0;i<sample.length;i++)await command(scope+"/students",{name:"Aluno Exemplo "+sample[i],memberRef:"DEMO-DESIGN-"+String(i+1).padStart(3,"0")});
 for (let i=0;i<6;i++){
  const lead=await command(scope+"/crm-leads",{name:"Lead Exemplo "+sample[i],origin:["website","referral","walk_in","social"][i%4]});
  const opp=await command(scope+"/crm-opportunities",{leadId:lead.id,title:"Oportunidade Exemplo "+["Plano mensal","Visita agendada","Pilates","Plano anual","Treino funcional","Renovação"][i]});
  for (const stage of ["contacted","qualified","proposal"].slice(0,i%4))await command(scope+"/crm-opportunities/"+opp.id+"/stage",{stage});
 }
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errs=[];page.on("pageerror",e=>errs.push(e.message));
 await page.goto(base);await page.getByLabel("Perfil",{exact:true}).selectOption("gestor");
 const nav=page.locator('nav[aria-label="Navegação principal"]');
 const go=async name=>{if(await page.getByRole("button",{name:"Abrir menu"}).isVisible()&&!await nav.isVisible())await page.getByRole("button",{name:"Abrir menu"}).click();await nav.getByRole("button",{name,exact:true}).click()};
 const out=process.env.ATHLYON_DESIGN_SCREEN_OUTPUT||path.join(__dirname,"../evidence/workspace-design");fs.mkdirSync(out,{recursive:true});
 async function capture(name){await page.screenshot({path:path.join(out,name+".png")})}
 async function validateWidth(what){const d=await page.evaluate(()=>({w:innerWidth,doc:document.documentElement.scrollWidth}));assert.ok(d.doc<=d.w+1,what+" "+JSON.stringify(d))}
 assert.equal(await page.getByLabel("Tema",{exact:true}).inputValue(),"dark");
 await page.locator(".metric").filter({hasText:"Cadastros registrados"}).locator("strong").filter({hasText:/^[1-9][0-9]*$/}).waitFor();
 const iconColors=await nav.locator(".module-icon").evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).color));assert.ok(new Set(iconColors).size>=6,"module palette must visibly differ");
 const metricColors=await page.locator(".metric strong").evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).color));assert.equal(new Set(metricColors).size,4,"dashboard tones");
 await capture("gestor-escuro");
 const search=page.getByLabel("Buscar módulos");
 await search.fill("financeiro");assert.equal(await nav.getByRole("button").count(),1);await nav.getByRole("button",{name:"Financeiro",exact:true}).click();assert.equal(await search.inputValue(),"");await page.getByRole("heading",{name:"Financeiro",exact:true}).waitFor();
 await go("Alunos");await page.getByText("Aluno Exemplo Aline",{exact:true}).waitFor();
 assert.ok(new Set(await page.locator("[data-avatar-tone]").evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).color))).size>=4,"decorative avatar tones");
 await capture("alunos-escuro");
 await page.getByRole("searchbox").fill("Aline");await page.getByText("Aluno Exemplo Aline",{exact:true}).waitFor();assert.equal(await page.getByText("Aluno Exemplo Bruno",{exact:true}).count(),0);
 await page.getByRole("button",{name:"Abrir ficha",exact:true}).click();await page.getByRole("heading",{name:"Ficha do aluno",exact:true}).waitFor();await page.getByText("Aluno Exemplo Aline",{exact:true}).first().waitFor();
 await page.getByRole("button",{name:"Voltar à lista"}).click();await page.getByRole("searchbox").fill("");
 await go("Comercial");await page.getByText("Oportunidade Exemplo Plano mensal",{exact:true}).waitFor();await capture("crm-funil-escuro");
 await page.getByLabel("Tema",{exact:true}).selectOption("light");assert.equal(await page.locator("html").getAttribute("data-theme"),"light");
 await go("Alunos");await page.getByText("Aluno Exemplo Aline",{exact:true}).waitFor();await capture("alunos-claro");
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});await validateWidth("alunos");await go("Comercial");await page.getByText("Oportunidade Exemplo Plano mensal",{exact:true}).waitFor();await validateWidth("crm");await go("Visão geral");await validateWidth("dashboard");await go("Alunos");}
 await page.setViewportSize({width:390,height:844});await page.getByLabel("Tema",{exact:true}).selectOption("dark");await page.getByText("Aluno Exemplo Aline",{exact:true}).waitFor();await capture("alunos-mobile-escuro");
 await page.getByLabel("Tema",{exact:true}).selectOption("light");await capture("alunos-mobile-claro");
 await page.reload();await page.waitForFunction(()=>document.querySelector('select[aria-label="Tema"]')?.value==="light");assert.equal(await page.getByLabel("Tema",{exact:true}).inputValue(),"light");
 await page.getByLabel("Tema",{exact:true}).selectOption("system");await page.emulateMedia({colorScheme:"dark"});assert.equal(await page.locator(".erp-shell").evaluate(e=>getComputedStyle(e).getPropertyValue("--bg").trim()),"#18181a");
 await page.emulateMedia({colorScheme:"light"});assert.equal(await page.locator(".erp-shell").evaluate(e=>getComputedStyle(e).getPropertyValue("--bg").trim()),"#fafafa");
 assert.deepEqual(errs,[]);console.log("PASS Workspace Chromium",browser.version(),"real fixture data, module palette, dashboard tones, module search, student detail, CRM, dark/light/system, four viewport widths, 0 JS errors/overflow.");
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)})
