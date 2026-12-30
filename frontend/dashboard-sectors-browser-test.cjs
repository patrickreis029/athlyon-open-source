const assert=require("node:assert/strict"),{chromium}=require("playwright");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";
 assert.ok(["127.0.0.1","localhost"].includes(new URL(base).hostname));
 const pkg=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const b=await chromium.launch(pkg?{executablePath:await pkg.executablePath(),args:pkg.args,headless:true}:{headless:true});
 try{
  const p=await b.newPage({locale:"pt-BR",viewport:{width:1440,height:900}}),errors=[];p.on("pageerror",e=>errors.push(e.message));
  await p.goto(base);await p.getByRole("heading",{name:"Visão geral",exact:true}).waitFor();
  await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");
  for(const width of [320,390,768,1440]){
   await p.setViewportSize({width,height:900});
   for(const theme of ["light","dark"]){
    await p.getByLabel("Tema",{exact:true}).selectOption(theme);
    await p.getByRole("heading",{name:"Comercial",exact:true}).waitFor();
    await p.getByRole("heading",{name:"Estoque e produtos",exact:true}).waitFor();
    await p.getByText("Interessados em matrícula",{exact:true}).waitFor();
    await p.getByText("Negociações em andamento",{exact:true}).waitFor();
    await p.getByText("Produtos cadastrados",{exact:true}).waitFor();
    const size=await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth,document.body.scrollWidth]);assert.ok(size[1]<=size[0]+1&&size[2]<=size[0]+1);
   }
  }
  await p.getByRole("button",{name:"Ver comercial",exact:true}).click();await p.getByRole("tab",{name:"Leads",exact:true}).waitFor();
  await p.locator("nav").getByRole("button",{name:"Visão geral",exact:true}).click();await p.getByRole("button",{name:"Ver estoque",exact:true}).click();await p.getByRole("heading",{name:/Estoque/}).first().waitFor();
  assert.deepEqual(errors,[]);console.log("PASS dashboard commercial/stock separate panels, 4 widths × 2 themes, both destination actions, no overflow/JS errors.");
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)});
