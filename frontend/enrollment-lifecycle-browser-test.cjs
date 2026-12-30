// Local synthetic fixture: actual UI/BFF/DB workflow, no financial change.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{chromium}=require("playwright"),{randomUUID}=require("node:crypto");
(async()=>{
 const base=process.env.ATHLYON_TEST_UI_URL||"http://127.0.0.1:3100",backend="http://127.0.0.1:8790";assert(["localhost","127.0.0.1"].includes(new URL(base).hostname));
 const ch=process.env.ATHLYON_CHROMIUM_PACKAGE?(await import(process.env.ATHLYON_CHROMIUM_PACKAGE)).default:null;
 const browser=await chromium.launch(ch?{executablePath:await ch.executablePath(),args:ch.args,headless:true}:{headless:true});
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];p.on("pageerror",e=>errors.push(e.message));
 const auth={"x-demo-session":"demo-a-owner"};
 const session=await p.request.get(backend+"/dev/session",{headers:auth}).then(r=>r.json());const api=backend+"/api/v1/tenants/"+session.tenantId+"/units/"+session.unitIds[0]+"/";
 async function get(route){const r=await p.request.get(api+route,{headers:auth});assert.equal(r.status(),200);return r.json();}
 async function post(route,data,status=201){const r=await p.request.post(api+route,{headers:{...auth,"Idempotency-Key":randomUUID()},data});assert.equal(r.status(),status,await r.text());return r.json();}
 const name="Aluno Exemplo Ciclo UI "+Date.now(),plan=await post("plans",{name:"Plano Exemplo Ciclo UI",priceMinor:10000,currency:"BRL",period:"monthly"});
 const student=await post("students",{name,memberRef:"DEMO-LIFE-UI-"+randomUUID()}),term=await post("contractterms-plans/"+plan.id+"/publish",{title:"Modelo fictício",rights:"Direitos exemplo",duties:"Deveres exemplo",conduct:"Conduta exemplo",durationDays:null,modalities:["Exemplo"],unitScope:"home_unit",renewal:"manual",initialFeeMinor:0,discountMinor:0,loyaltyDays:0,noticeDays:0,freezeAllowed:true,freezeMaxDays:7,cancellationRule:"none",cancellationFixedMinor:0,cancellationBasisPoints:0});
 const system=await get("systemterms-current"),ref=()=>("DEMO-"+randomUUID()).toUpperCase();
 const e=await post("enrollmentflow-journey",{studentId:student.id,planId:plan.id,planVersion:plan.version,termsVersion:term.term.version,terms:true,systemTerms:true,systemTermsVersion:system.term.version,acceptanceRef:ref(),systemAcceptanceRef:ref(),academyRubricRef:ref(),systemRubricRef:ref(),signatureRef:ref()});
 const payment=await p.request.post(backend+"/dev/tenants/"+session.tenantId+"/units/"+session.unitIds[0]+"/payment-events",{headers:auth,data:{invoiceId:e.invoiceId,eventId:ref(),type:"confirmed"}});assert.equal(payment.status(),200);
 await p.goto(base);await p.getByLabel("Perfil",{exact:true}).selectOption("gestor");await p.locator("nav").getByRole("button",{name:"Alunos",exact:true}).click();
 await p.getByText(name,{exact:true}).locator("../../..").getByRole("button",{name:"Abrir ficha"}).click();await p.getByRole("button",{name:"Solicitações de matrícula",exact:true}).click();await p.getByRole("heading",{name:"Solicitações contratuais"}).waitFor();
 const now=new Date(),today=now.toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"}),review=new Date(Date.parse(today)+5*86400000).toISOString().slice(0,10);
 await p.getByRole("button",{name:"Nova solicitação",exact:true}).click();await p.getByLabel("Tipo de solicitação").selectOption("freeze");await p.getByLabel("Data efetiva pretendida").fill(today);await p.getByLabel("Data de revisão manual").fill(review);
 await p.getByRole("button",{name:"Visualizar prévia",exact:true}).click();await p.getByText("Elegível para execução local mediante decisão e confirmação",{exact:true}).waitFor();
 const dir=path.join(__dirname,"../evidence/screens-react");await fs.mkdir(dir,{recursive:true});await p.screenshot({path:dir+"/desktop-solicitacao-previa.png",fullPage:true});
 await p.getByRole("button",{name:"Registrar solicitação",exact:true}).click();await p.getByRole("button",{name:"Aprovar para execução/revisão",exact:true}).click();await p.getByRole("button",{name:"Reavaliar e executar localmente",exact:true}).waitFor();
 p.once("dialog",d=>d.accept());const executed=p.waitForResponse(r=>r.url().includes("/api/enrollment-lifecycle-demo")&&r.request().method()==="POST");await p.getByRole("button",{name:"Reavaliar e executar localmente",exact:true}).click();assert.equal((await executed).status(),200);
 await p.getByText("Executada localmente",{exact:true}).first().waitFor();assert.equal((await get("enrollments/"+e.enrollmentId)).status,"frozen");assert.equal((await get("invoices/"+e.invoiceId)).status,"paid");
 await p.setViewportSize({width:390,height:844});await p.screenshot({path:dir+"/mobile-solicitacao-executada.png",fullPage:true});
 for(const width of [320,390,768,1440]){await p.setViewportSize({width,height:900});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false)}
 assert.deepEqual(errors,[]);console.log("PASS local lifecycle ficha UI: preview, request, approve, explicit safe freeze, receipt, unchanged paid invoice, four responsive widths, zero JS errors",browser.version());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
