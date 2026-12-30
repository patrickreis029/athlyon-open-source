// Local development portal and production-mode guard. No writes.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100",production=process.env.ATHLYON_PORTAL_PRODUCTION==="1";
 assert.ok(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],overflow=[];
  page.on("pageerror",err=>errors.push(err.message));
  const out=path.join(__dirname,"../evidence/screens-react");fs.mkdirSync(out,{recursive:true});
  const manifest=await page.request.get(base+"/manifest.webmanifest");assert.equal(manifest.status(),200);const m=await manifest.json();
  assert.equal(m.start_url,"/app");assert.equal(m.display,"standalone");assert.equal(m.lang,"pt-BR");assert.equal(m.scope,"/app");
  for(const icon of m.icons){const r=await page.request.get(base+icon.src);assert.equal(r.status(),200);const b=await r.body();assert.equal(b.readUInt32BE(16),Number(icon.sizes.split("x")[0]));assert.equal(b.readUInt32BE(20),Number(icon.sizes.split("x")[1]));}
  for(const id of ["","/aluno","/professor","/gestor"]){
   const res=await page.goto(base+"/app"+id);assert.equal(res.status(),200);
   assert.equal(await page.locator('link[rel="manifest"]').getAttribute('href'),"/manifest.webmanifest");
   if(production){await page.getByText("Autenticação necessária",{exact:true}).waitFor();assert.equal(await page.getByRole("link",{name:/Aluno e responsável|Professor e personal|Gestor/}).count(),0);assert.equal(await page.locator("nav[aria-label='Navegação principal']").count(),0);}
   else if(id===""){await page.getByRole("heading",{name:"Sua área Athlyon"}).waitFor();assert.equal(await page.getByRole("link",{name:/Aluno e responsável|Professor e personal|Gestor/}).count(),3);}
   else{await page.getByText("Ambiente de demonstração",{exact:true}).waitFor();assert.equal(await page.getByLabel("Perfil",{exact:true}).count(),0);if(id==="/gestor")await page.locator(".metric").filter({hasText:"Cadastros registrados"}).locator("strong").filter({hasText:/^[0-9]+$/}).waitFor({timeout:15000});const text=await page.locator("main").innerText();assert.match(text,id==="/aluno"?/Aluno Exemplo A/:id==="/professor"?/Professor/ : /Visão geral/);}
   for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});const s=await page.evaluate(()=>({w:innerWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth}));if(s.doc>s.w+1||s.body>s.w+1)overflow.push({id,width,...s});}
   await page.setViewportSize({width:390,height:844});await page.evaluate(()=>scrollTo(0,0));
   if(!production)await page.screenshot({path:out+"/mobile-portal-"+(id.slice(1)||"inicio")+".png",fullPage:false});
   assert.equal(await page.evaluate(async()=>navigator.serviceWorker?(await navigator.serviceWorker.getRegistrations()).length:0),0);
  }
  if(!production){await page.goto(base+"/app");await page.getByRole("link",{name:/Aluno e responsável/}).click();await page.waitForURL("**/app/aluno");await page.getByRole("button",{name:"Abrir menu"}).click();await page.getByRole("link",{name:"Voltar aos perfis"}).click();await page.waitForURL("**/app");}
  if(production){await page.goto(base+"/");await page.getByText("Autenticação necessária",{exact:true}).waitFor();assert.equal(await page.locator("nav[aria-label='Navegação principal']").count(),0);}
  let invalid=await page.goto(base+"/app/admin");assert.equal(invalid.status(),404);
  assert.deepEqual(overflow,[]);assert.deepEqual(errors,[]);
  console.log("PASS Chromium",browser.version(),production?"production guard":"dev portal","4 routes x 4 widths, manifest/icons, invalid role, no SW registrations, 0 JS errors/overflow.");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
