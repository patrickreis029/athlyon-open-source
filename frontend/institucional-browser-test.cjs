// Institutional/doc portal - local navigation only, no data entry or third-party network.
const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
(async()=>{const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;const b=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
try{
 const p=await b.newPage({viewport:{width:1440,height:900}}),errors=[],external=[];p.on("pageerror",e=>errors.push(e.message));
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3101",origin=new URL(base).origin;
 await p.route("**/*",route=>{if(!route.request().url().startsWith(origin)){external.push(route.request().url());return route.abort()}return route.continue()});
 const out=path.join(__dirname,"../evidence/screens-react");fs.mkdirSync(out,{recursive:true});
 async function layout(){assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.equal(await p.locator("form").count(),0);}
 await p.goto(base+"/institucional");await p.getByRole("heading",{name:"Mais controle para quem move pessoas."}).waitFor();await layout();await p.screenshot({path:out+"/institucional-desktop.png",fullPage:true});
 await p.getByRole("link",{name:"Conhecer a API local"}).click();await p.getByRole("heading",{name:"Uma API, operações rastreáveis."}).waitFor();await p.getByText("OpenAPI proposta:",{exact:true}).waitFor();
 await p.locator("details summary").first().click();await p.getByText("GET students | plans | enrollments | contracts | invoices | entitlements [/{id}]",{exact:true}).waitFor();await layout();await p.screenshot({path:out+"/desenvolvedores-desktop.png",fullPage:true});
 for(const width of [320,390,768]){
  await p.setViewportSize({width,height:844});await p.goto(base+"/desenvolvedores");await p.getByRole("heading",{name:"Uma API, operações rastreáveis."}).waitFor();await layout();
  if(width===390)await p.screenshot({path:out+"/desenvolvedores-mobile.png",fullPage:true});
  await p.getByRole("link",{name:"Voltar à apresentação"}).click();await p.getByRole("heading",{name:"Mais controle para quem move pessoas."}).waitFor();await layout();if(width===390)await p.screenshot({path:out+"/institucional-mobile.png",fullPage:true});
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log("PASS portal institucional/desenvolvedores, links internos, sem formulário ou request externo, 4 viewports sem overflow");
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
