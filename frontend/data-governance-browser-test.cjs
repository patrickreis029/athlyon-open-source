const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{chromium}=require("playwright");
(async()=>{const base=process.env.ATHLYON_TEST_UI_URL||"http://127.0.0.1:3100";assert(["localhost","127.0.0.1"].includes(new URL(base).hostname));const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true,...(process.env.ATHLYON_CHROMIUM_PATH?{executablePath:process.env.ATHLYON_CHROMIUM_PATH,args:["--no-sandbox"]}:{})});
 try{const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];p.on("pageerror",e=>errors.push(e.message));await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");await p.locator("nav").getByRole("button",{name:"Inventário de dados",exact:true}).click();
 const ref="DEMO-ROPA-UI-"+Date.now();await p.getByLabel("Referência fictícia",{exact:true}).fill(ref);await p.getByRole("button",{name:"Registrar operação",exact:true}).click();
 await p.getByRole("heading",{name:"Revisão humana simulada"}).waitFor();
 await p.getByLabel("Evidência fictícia",{exact:true}).fill("DEMO-REVISAO");await p.getByRole("button",{name:"Registrar revisão",exact:true}).click();await p.getByText("Versão atual já revisada.",{exact:false}).waitFor();
 await p.getByLabel("Marco inicial",{exact:true}).selectOption("contract_end");await p.getByLabel("Dias propostos",{exact:true}).fill("300");await p.getByRole("button",{name:"Salvar nova versão"}).click();await p.getByText("Versão 2 · Cadastro",{exact:true}).waitFor();
 assert(await p.getByText("Versão 1 · Cadastro",{exact:true}).isVisible());assert(await p.getByText("Aguardando revisão",{exact:true}).isVisible());
 const out=path.join(__dirname,"../evidence/screens-react");await fs.mkdir(out,{recursive:true});await p.screenshot({path:out+"/desktop-inventario-lgpd.png",fullPage:true});
 for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false)}
 await p.setViewportSize({width:390,height:844});await p.screenshot({path:out+"/mobile-inventario-lgpd.png",fullPage:true});
 await p.getByLabel("Unidade inventário").selectOption("Jardins");await p.getByText("Nenhuma operação nesta unidade.",{exact:true}).waitFor();assert.equal(await p.getByText(ref,{exact:true}).count(),0);
 assert.deepEqual(errors,[]);console.log("PASS local ROPA UI create/review/revise/history/scope, four widths");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
