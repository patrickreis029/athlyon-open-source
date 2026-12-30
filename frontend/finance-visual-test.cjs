// Screenshot and layout smoke for three local financial modules, both themes.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";assert(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],overflows=[];p.on("pageerror",e=>errors.push(e.message));await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");
 const output=path.join(__dirname,"../evidence/finance-visual");fs.mkdirSync(output,{recursive:true});
 for(const [name,key,ready] of [["Financeiro","finance","Entradas registradas"],["Central de pagamentos","payments","Online padrão"],["Contrato comercial SaaS","commercial","CNPJ fictício:"]]){
  await p.setViewportSize({width:1440,height:900});await p.locator("nav").getByRole("button",{name,exact:true}).click();await p.getByText(ready,{exact:false}).first().waitFor({timeout:15000});await p.waitForTimeout(500);
  for(const theme of ["light","dark"]){
   await p.setViewportSize({width:1440,height:900});await p.getByLabel("Tema",{exact:true}).selectOption(theme);await p.waitForTimeout(250);
   for(const width of [1440,390]){
    await p.setViewportSize({width,height:900});await p.waitForTimeout(200);const size=await p.evaluate(()=>({w:innerWidth,d:document.documentElement.scrollWidth,b:document.body.scrollWidth,theme:document.documentElement.dataset.theme}));
    if(size.d>size.w+1||size.b>size.w+1)overflows.push({name,theme,width,...size});assert.equal(size.theme,theme);
    await p.screenshot({path:output+"/"+key+"-"+theme+"-"+width+".png",fullPage:true});
   }
  }
 }
 assert.deepEqual(errors,[]);assert.deepEqual(overflows,[]);console.log("PASS finance visual smoke: 3 modules × 2 themes × 2 viewports; 12 screenshots; no page overflow/JS errors; Chromium",browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
