/* Run against root-provisioned EMPTY gateway only. No demo API or fixture seed. */
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
(async()=>{const base=process.env.ATHLYON_EMPTY_URL;if(!base||!["localhost","127.0.0.1"].includes(new URL(base).hostname))throw Error("Specify loopback ATHLYON_EMPTY_URL");
 const pkg=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null,browser=await chromium.launch(pkg?{executablePath:await pkg.executablePath(),args:pkg.args,headless:true}:{executablePath:process.env.ATHLYON_CHROMIUM_PATH||"/usr/bin/chromium",args:["--no-sandbox","--disable-dev-shm-usage"],headless:true});
 const username=process.env.ATHLYON_EMPTY_TEST_USER,password=process.env.ATHLYON_EMPTY_TEST_PASSWORD;
 const ctx=await browser.newContext({viewport:{width:1440,height:900},...(username&&password?{httpCredentials:{username,password}}:{})});
 try{const p=await ctx.newPage(),errors=[],apiRequests=[],overflow=[];p.on("pageerror",e=>errors.push(e.message));p.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))apiRequests.push(r.method()+" "+new URL(r.url()).pathname)});
 const response=await p.goto(base);assert.equal(response.status(),200);await p.locator('[data-workspace-mode="empty"]').waitFor();
 assert.equal(await p.getByLabel("Perfil",{exact:true}).count(),0);assert.equal(await p.getByLabel("Unidade",{exact:true}).count(),0);
 const checkNoFixture=async()=>{const t=await p.locator("body").innerText();assert.ok(!/Rede Aurora|Estúdio Horizonte|Aluno Exemplo|Aluno Demonstração|Jardins|DEMO-|Reiniciar demonstração|perfil fictício/i.test(t),"Fixture content must not appear")};
 await checkNoFixture();await p.getByRole("heading",{name:"Bem-vindo ao Athlyon."}).waitFor();
 const out=path.join(__dirname,"../evidence/screens-react");fs.mkdirSync(out,{recursive:true});await p.screenshot({path:path.join(out,"desktop-homologacao-vazia.png"),fullPage:true});
 await p.getByRole("button",{name:"Configuração empresarial",exact:true}).click();await p.getByRole("heading",{name:"Nenhuma academia cadastrada neste espaço"}).waitFor();assert.ok(await p.getByRole("button",{name:"Solicitar cadastro empresarial"}).isDisabled());
 await p.getByRole("link",{name:"Consultar solicitação e minuta"}).click();await p.getByRole("heading",{name:"Solicitação de cadastro empresarial"}).waitFor();assert.ok(await p.getByRole("button",{name:"Enviar cadastro para aprovação"}).isDisabled());await checkNoFixture();assert.equal(await p.locator("form input:not([disabled])").evaluateAll(xs=>xs.filter(x=>!x.matches(":disabled")).length),0);
 await p.goto(base);await p.locator('[data-workspace-mode="empty"]').waitFor();const nav=p.getByRole("navigation",{name:"Navegação principal"});
 const labels=["Alunos","Matrículas","Financeiro","Estoque e PDV","Equipe e permissões","Controle de acesso","Integrações","Privacidade e LGPD"];
 for(const label of labels){await nav.getByRole("button",{name:label,exact:true}).click();await p.getByRole("heading",{name:label,exact:true}).waitFor();await p.getByRole("heading",{name:"Sem dados disponíveis",exact:true}).waitFor();assert.equal(await p.locator("#zero-content button:disabled").count(),1);await checkNoFixture()}
 for(const theme of ["light","dark"]){await p.getByLabel("Tema",{exact:true}).selectOption(theme);for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:860});const w=await p.evaluate(()=>({inner:innerWidth,body:document.body.scrollWidth,html:document.documentElement.scrollWidth}));if(w.body>w.inner+1||w.html>w.inner+1)overflow.push({width,theme,w})}}
 await p.setViewportSize({width:390,height:844});await p.getByRole("button",{name:"Abrir menu"}).click();await p.getByLabel("Buscar módulos").fill("alunos");await nav.getByRole("button",{name:"Alunos",exact:true}).click();await p.getByRole("heading",{name:"Alunos",exact:true}).waitFor();await p.screenshot({path:path.join(out,"mobile-homologacao-vazia.png"),fullPage:true});
 assert.deepEqual(apiRequests,[],"No fixture or other API calls from empty workspace");assert.deepEqual(errors,[]);assert.deepEqual(overflow,[]);
 console.log("PASS empty homologation: no fixture data/profile/unit/API, read-only contract, disabled operations, 8 modules, light/dark 4 widths, no JS/overflow.");
 }finally{await ctx.close();await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
