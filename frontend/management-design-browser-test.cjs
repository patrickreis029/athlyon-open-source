// Local read-only design sweep: no real records or services.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";assert(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 const out=path.join(__dirname,"../evidence/management-design");fs.mkdirSync(out,{recursive:true});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],checks=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base);await page.getByLabel("Perfil",{exact:true}).selectOption("gestor");
 const pages=[["equipe","Equipe e permissões"],["integracoes","Central de integrações"],["beneficios","Benefícios corporativos"],["iot","Dispositivos e identificação"],["operacoes","Indicadores e dados"],["portabilidade","Migração e portabilidade"],["privacidade","Privacidade e LGPD"],["incidentes","Incidentes de segurança"],["governanca","Inventário LGPD"]];
 async function capture(id,theme,width){
  const header=page.locator("#content h1");await header.first().waitFor();
  await page.waitForTimeout(350);
  const size=await page.evaluate(()=>({viewport:innerWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
  assert(size.doc<=size.viewport+1&&size.body<=size.viewport+1,id+" "+theme+" "+width+" "+JSON.stringify(size));
  await page.screenshot({path:path.join(out,id+"-"+theme+"-"+width+".png")});
  checks.push(id+" "+theme+" "+width);
 }
 for(const theme of ["dark","light"]){
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:900});await page.getByLabel("Tema",{exact:true}).selectOption(theme);
   for(const [id,title] of pages){
    const menu=page.getByRole("button",{name:"Abrir menu",exact:true});if(await menu.isVisible()&&await menu.getAttribute("aria-expanded")!=="true")await menu.click();
    const nav=page.locator('nav[aria-label="Navegação principal"]');const target=nav.locator('[data-module="'+id+'"]');
    await target.click();await page.getByRole("heading",{level:1,name:title,exact:true}).waitFor();await capture(id,theme,width);
    if(id==="iot"){await page.getByRole("button",{name:"Identificação",exact:true}).click();await page.getByRole("heading",{name:"Preferência de identificação"}).waitFor();await capture("iot-identificacao",theme,width);await page.getByRole("button",{name:"Recibos",exact:true}).click();await page.getByRole("heading",{name:"Histórico de recibos sintéticos"}).waitFor();await capture("iot-recibos",theme,width);}
   }
   await page.getByLabel("Perfil",{exact:true}).selectOption("admin");await page.getByRole("heading",{name:"Admin SaaS",exact:true}).waitFor();await capture("admin-saas",theme,width);await page.getByLabel("Perfil",{exact:true}).selectOption("gestor");
  }
 }
 assert.deepEqual(errors,[]);console.log("PASS",checks.length,"checks, zero document overflow and JS errors,",browser.version());console.log(checks.join("\n"));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
