// Local fixture UI + BFF + HTTP + actual database export, no external requests.
const assert=require("node:assert/strict"),{chromium}=require("playwright"),fs=require("node:fs/promises"),path=require("node:path"),{createHash,randomUUID}=require("node:crypto");
(async()=>{
 const base=process.env.ATHLYON_FRONTEND_URL||"http://127.0.0.1:3100";
 assert(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});const errors=[];p.on("pageerror",e=>errors.push(e.message));
 await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");
 const nav=p.locator("nav").getByRole("button",{name:"Portabilidade",exact:true});
 if(await nav.count())await nav.click();else{await p.getByRole("button",{name:"Indicadores e dados",exact:true}).click();await p.getByRole("button",{name:"Portabilidade",exact:true}).click();}
 await p.getByRole("heading",{name:"Migração e portabilidade"}).waitFor();
 await p.getByLabel("Formato",{exact:true}).selectOption("csv");
 await p.getByRole("button",{name:"Gerar pacote"}).click();
 await p.getByText("Pacote gerado e registrado.",{exact:false}).waitFor({timeout:20000});
 const downloadEvent=p.waitForEvent("download");await p.getByRole("button",{name:"Baixar pacote completo"}).click();const download=await downloadEvent;
 const file=await download.path();const raw=await fs.readFile(file,"utf8");const parsed=JSON.parse(raw);
 assert.equal(parsed.manifest.synthetic,true);assert.equal(parsed.manifest.format,"csv");assert(parsed.files["students.csv"]);
 const hash=createHash("sha256").update(raw).digest("hex");await p.getByText(hash,{exact:true}).waitFor();
 const history=await p.request.get(base+"/api/portability-demo?unit=Centro");assert.equal(history.status(),200);assert((await history.json()).exports.some(r=>r.package_sha256===hash));
 const secondDownload=p.waitForEvent("download");await p.getByRole("row").filter({has:p.getByRole("cell",{name:"Alunos",exact:true})}).getByRole("button",{name:"Baixar CSV"}).click();const individual=await secondDownload;
 assert.equal(individual.suggestedFilename(),"students.csv");assert.equal(await fs.readFile(await individual.path(),"utf8"),parsed.files["students.csv"]);
 const out=path.join(__dirname,"../evidence/screens-react");await fs.mkdir(out,{recursive:true});await p.screenshot({path:out+"/desktop-portabilidade.png",fullPage:true});
 await p.setViewportSize({width:390,height:844});await p.screenshot({path:out+"/mobile-portabilidade.png",fullPage:true});const overflow=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
 assert.equal(overflow,false);assert.deepEqual(errors,[]);
 console.log("PASS UI export CSV package and entity actual downloaded contents + checksum in audited history + no mobile overflow/JS errors");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
