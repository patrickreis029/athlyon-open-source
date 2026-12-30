const assert=require("node:assert/strict"),{chromium}=require("playwright");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";
 assert.ok(["127.0.0.1","localhost"].includes(new URL(base).hostname));
 const pkg=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(pkg?{executablePath:await pkg.executablePath(),args:pkg.args,headless:true}:{headless:true});
 try{
  const page=await browser.newPage({locale:"pt-BR"}),errors=[];page.on("pageerror",e=>errors.push(e.message));
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:900});
   const response=await page.goto(base+"/landing");assert.equal(response.status(),200);
   await page.getByRole("link",{name:"Simular contratação",exact:true}).waitFor();
   const sizes=await page.evaluate(()=>({w:innerWidth,b:document.body.scrollWidth,d:document.documentElement.scrollWidth}));assert.ok(sizes.b<=width+1&&sizes.d<=width+1);
   assert.ok(await page.getByText("Não solicitamos seus dados nem realizamos cobranças nesta página.",{exact:true}).isVisible());
   await page.getByRole("link",{name:"Simular contratação",exact:true}).click();
   await page.getByRole("heading",{name:"Contrato comercial SaaS",exact:true}).first().waitFor();
   await page.getByText("CNPJ fictício:",{exact:false}).first().waitFor();
   assert.equal((new URL(page.url())).searchParams.get("fluxo"),"contratacao");
   assert.equal(await page.getByLabel("Perfil",{exact:true}).inputValue(),"gestor");
   const dimensions=await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth,document.body.scrollWidth]);assert.ok(dimensions[1]<=dimensions[0]+1&&dimensions[2]<=dimensions[0]+1);
  }
  // Unknown/repeated values cannot open arbitrary profile or module.
  for(const url of ["/?fluxo=admin","/?fluxo=contratacao&fluxo=admin","/?fluxo=contratacao&role=admin"]){
   await page.goto(base+url);await page.getByRole("heading",{name:"Visão geral",exact:true}).waitFor();assert.equal(await page.getByLabel("Perfil",{exact:true}).inputValue(),"gestor");
  }
  assert.deepEqual(errors,[]);console.log("PASS landing → commercial fixture walkthrough, four viewports, no arbitrary module/profile; no actual account or payment.");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
