// Local production build preview smoke. Never opens a remote service or uses
// real credentials; test password is generated at runtime and never printed.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {randomBytes,createHash,randomUUID} from "node:crypto";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url));
const password=randomBytes(18).toString("base64url"),saltHash=createHash("sha256").update(password).digest("hex");
const origin="http://127.0.0.1:10000",auth="Basic "+Buffer.from("local-owner:"+password).toString("base64");
const child=spawn(process.execPath,["preview/fixture-server.mjs"],{cwd:root,env:{...process.env,ATHLYON_PREVIEW_ORIGIN:origin,ATHLYON_PREVIEW_USERNAME:"local-owner",ATHLYON_PREVIEW_PASSWORD_HASH:saltHash,PORT:"10000"},stdio:"inherit"});
try{
 let ready=false;
 for(let i=0;i<70;i++){try{const r=await fetch(origin+"/healthz",{signal:AbortSignal.timeout(2000)});if(r.ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,800))}
 assert.ok(ready,"preview startup");
 const request=(p,opts={})=>fetch(origin+p,{...opts,headers:{authorization:auth,...opts.headers}});
 assert.equal((await fetch(origin+"/")).status,401);
 assert.equal((await fetch(origin+"/",{headers:{authorization:"Basic "+Buffer.from("wrong-owner:"+password).toString("base64")}})).status,401);
 assert.equal((await fetch(origin+"/landing")).status,401);
 assert.equal((await fetch(origin+"/?fluxo=contratacao")).status,401);
 const signup=await request("/?fluxo=contratacao");assert.equal(signup.status,200);assert.match(await signup.text(),/CONTRATO|Contrato/);assert.equal(signup.headers.get("cache-control"),"private, no-store");
 const landing=await request("/landing");assert.equal(landing.status,200);const landingHtml=await landing.text();assert.match(landingHtml,/Athlyon/);assert.doesNotMatch(landingHtml,/Alíquota sobre o líquido/);assert.equal(landing.headers.get("cache-control"),"private, no-store");
 assert.equal((await fetch(origin+"/api/student-demo?unit=Centro")).status,401);
 const homepage=await request("/");assert.equal(homepage.status,200);const homeHtml=await homepage.text();assert.match(homeHtml,/Homologação privada/);assert.doesNotMatch(homeHtml,/Contrato comercial SaaS/);
 assert.equal(homepage.headers.get("cache-control"),"private, no-store");
 assert.equal((await request("/dev/session")).status,404);
 assert.equal((await request("/api/platform-demo")).status,404);
 const localDirect=await fetch("http://127.0.0.1:3100/api/student-demo?unit=Centro");assert.equal(localDirect.status,404);
 const students=await request("/api/student-demo?unit=Centro");assert.equal(students.status,200);assert.equal((await students.json()).synthetic,true);
 const payload={unit:"Centro",action:"lead",name:"Lead Exemplo Preview",origin:"website",attempt:randomUUID()};
 const write=(source)=>request("/api/crm-demo",{method:"POST",headers:{"content-type":"application/json",origin:source},body:JSON.stringify(payload)});
 assert.equal((await write("https://invalid.example")).status,403);
 const created=await write(origin);assert.equal(created.status,200,await created.text());
 const crm=await request("/api/crm-demo?unit=Centro");assert.equal(crm.status,200);assert.ok((await crm.json()).leads.some(x=>x.name===payload.name));
 for(const path of ["/api/privacy-demo?unit=Centro","/api/privacy-incidents-demo?unit=Centro","/api/data-governance-demo?unit=Centro","/api/merchant-payments-demo?unit=Centro"]){
   assert.equal((await fetch(origin+path)).status,401);
   const got=await request(path);assert.equal(got.status,200,path+" "+got.status);
   assert.equal((await got.json()).synthetic,true,path);
   assert.equal(got.headers.get("cache-control"),"private, no-store");
 }
 const privacy=await request("/api/privacy-demo",{method:"POST",headers:{"content-type":"application/json",origin},body:JSON.stringify({unit:"Centro",action:"create",subjectRef:"DEMO-PRIVACY-PREVIEW",right:"access",representation:"self",targetDays:0,attempt:randomUUID()})});
 assert.equal(privacy.status,201,await privacy.clone().text());assert.equal((await privacy.json()).synthetic,true);
 const incident=await request("/api/privacy-incidents-demo",{method:"POST",headers:{"content-type":"application/json",origin},body:JSON.stringify({unit:"Centro",action:"create",caseRef:"DEMO-INCIDENT-PREVIEW",agentRole:"controller",incidentKind:"confidentiality",detectedAt:new Date().toISOString(),attempt:randomUUID()})});
 assert.equal(incident.status,200,await incident.clone().text());assert.equal((await incident.json()).synthetic,true);
 const merchant=await request("/api/merchant-payments-demo",{method:"POST",headers:{"content-type":"application/json",origin},body:JSON.stringify({unit:"Centro",action:"account",provider:"mercadopago",channel:"in_person",accountRef:"DEMO-PREVIEW-POINT",attempt:randomUUID()})});
 assert.equal(merchant.status,201,await merchant.clone().text());
 const merchantRead=await request("/api/merchant-payments-demo?unit=Centro");assert.equal(merchantRead.status,200);assert.ok((await merchantRead.json()).accounts.some(x=>x.accountRef==="DEMO-PREVIEW-POINT"));
 // End-to-end protected preview, independent synthetic student and commercial terms.
 const postP0=async(path,data,status=200)=>{const r=await request(path,{method:"POST",headers:{"content-type":"application/json",origin},body:JSON.stringify(data)});assert.equal(r.status,status,await r.clone().text());assert.equal(r.headers.get("cache-control"),"private, no-store");return r.json()};
 assert.equal((await fetch(origin+"/api/student-profile-demo?unit=Centro&list=1")).status,401);
 const p0student=await postP0("/api/student-profile-demo",{action:"register",unit:"Centro",name:"Aluno Exemplo Preview P0",memberRef:"DEMO-PREVIEW-P0",profile:{phone:"DEMO-21900000000",email:"demo-preview-p0@example.invalid",birthDate:"1990-01-01"},attempt:randomUUID()});
 const studentId=p0student.result.studentId;
 const p0read=await request("/api/student-profile-demo?unit=Centro&studentId="+studentId);
 assert.equal(p0read.status,200);assert.equal((await p0read.json()).profile.phone,"DEMO-21900000000");
 const p0plan=await postP0("/api/plans-demo",{unit:"Centro",action:"create",name:"Plano DEMO Preview P0",priceMinor:14990,period:"monthly",contractType:"fixed_term",maxEnrollments:1,entryLimit:null,entryPeriod:null,scheduleDays:[1,2,3,4,5,6,7],scheduleStart:null,scheduleEnd:null,attempt:randomUUID()});
 const plan=p0plan.plan;
 assert.equal((await fetch(origin+"/api/contract-terms-demo?unit=Centro&planId="+plan.id)).status,401);
 const term=await postP0("/api/contract-terms-demo",{unit:"Centro",planId:plan.id,title:"DEMO Termo Preview P0",rights:"DEMO direitos",duties:"DEMO deveres",conduct:"DEMO convivência",durationDays:null,modalities:["DEMO musculação"],unitScope:"home_unit",renewal:"manual",initialFeeMinor:0,discountMinor:0,loyaltyDays:0,noticeDays:0,freezeAllowed:false,freezeMaxDays:null,cancellationRule:"none",cancellationFixedMinor:0,cancellationBasisPoints:0,attempt:randomUUID()},201);
 const p0preview=await (await request("/api/demo?unit=Centro&planId="+plan.id)).json();
 const sys=p0preview.systemTerm.term??p0preview.systemTerm;
 const intent={action:"create",unit:"Centro",studentId,planId:plan.id,planVersion:plan.version,termsVersion:term.term.version,terms:true,systemTermsVersion:sys.version,systemTerms:true,academyRubric:"DEMO-RUBRICA-ACADEMIA",systemRubric:"DEMO-RUBRICA-ATHLYON",finalSignature:"DEMO-ASSINATURA",attempt:randomUUID()};
 const enrolled=await postP0("/api/demo",intent);assert.equal(enrolled.studentId,studentId);assert.equal(enrolled.effectiveAllowed,false);
 const replay=await postP0("/api/demo",intent);assert.equal(replay.enrollmentId,enrolled.enrollmentId);assert.equal(replay.invoiceId,enrolled.invoiceId);
 const recovered=await postP0("/api/demo",{action:"refresh",unit:"Centro",enrollmentId:enrolled.enrollmentId,invoiceId:enrolled.invoiceId});assert.equal(recovered.effectiveAllowed,false);
 // SaaS is a separate commercial fixture, not the student's payment.
 const saasPath="/api/saas-commercial-demo?unit=Centro";
 assert.equal((await fetch(origin+saasPath)).status,401);
 const saas=await (await request(saasPath)).json();assert.equal(saas.context.monthlyFeeMinor,10000);assert.equal(saas.context.setupFeeMinor,0);
 const pp=await postP0("/api/saas-commercial-demo",{unit:"Centro",action:"publish",effectiveFrom:"2026-12",attempt:randomUUID()},201);
 assert.equal(pp.monthlyFeeMinor,10000);assert.equal(pp.setupFeeMinor,0);assert.match(pp.clauseHash,/^[a-f0-9]{64}$/);
 const pa=await postP0("/api/saas-commercial-demo",{unit:"Centro",action:"accept",id:pp.id,acceptanceRef:"DEMO-PREVIEW-SAAS",clauseHash:pp.clauseHash,attempt:randomUUID()});
 assert.equal(pa.status,"accepted_fixture");assert.equal(pa.acceptedClauseHash,pp.clauseHash);
 const calc=await postP0("/api/saas-commercial-demo",{unit:"Centro",action:"calculate",policyId:pp.id,competence:"2026-12",grossMinor:2500000,taxMinor:100000,refundMinor:50000,discountMinor:50000,deductionsDisjoint:true,unitActiveCounts:saas.context.unitIds.map(unitId=>({unitId,activeStudents:100})),attempt:randomUUID()},201);
 assert.equal(calc.variableMinor,17250);assert.equal(calc.fixedMinor,10000*calc.unitCount);assert.equal(calc.totalMinor,calc.variableMinor+calc.fixedMinor);assert.equal(calc.charged,false);
 const quote=await postP0("/api/saas-commercial-demo",{unit:"Centro",action:"calculate",policyId:pp.id,competence:"2027-01",grossMinor:2500000,taxMinor:100000,refundMinor:50000,discountMinor:50000,deductionsDisjoint:true,unitActiveCounts:saas.context.unitIds.map((unitId,i)=>({unitId,activeStudents:i===0?101:100})),attempt:randomUUID()},201);
 assert.equal(quote.totalMinor,null);assert.equal(quote.fixedMinor,null);assert.equal(quote.quotePendingUnitCount,1);assert.equal(quote.variableMinor,17250);assert.equal(quote.knownFixedMinor,10000*(quote.unitCount-1));
 for(const path of ["/api/crm-contact-demo?unit=Centro","/api/enrollment-lifecycle-demo?unit=Centro","/api/inventory-cart-demo?unit=Centro","/api/inventory-purchase-demo?unit=Centro","/api/inventory-count-demo?unit=Centro","/api/saas-license-demo?unit=Centro"]){
  assert.equal((await fetch(origin+path)).status,401);const r=await request(path);assert.equal(r.status,200,path);assert.equal((await r.json()).synthetic,true);assert.equal(r.headers.get("cache-control"),"private, no-store");
 }
 const networkPath="/api/network-demo?start=2026-01-01&end=2027-12-31";
 assert.equal((await fetch(origin+networkPath)).status,401);
 assert.equal((await fetch("http://127.0.0.1:3100"+networkPath)).status,404);
 assert.equal((await request(networkPath,{method:"POST",headers:{origin}})).status,404);
 const network=await request(networkPath);assert.equal(network.status,200,await network.clone().text());
 assert.equal(network.headers.get("cache-control"),"private, no-store");
 const networkData=await network.json();assert.equal(networkData.synthetic,true);assert.equal(networkData.scope,"tenant_network");
 assert.equal(networkData.units.length,2);assert.deepEqual(networkData.units.map(u=>u.previewUnit).sort(),["Centro","Jardins"]);
 assert.ok(networkData.totals.students.registered>=1);assert.ok(networkData.totals.invoiceBilling.openMinor>=14990);
 assert.equal((await request("/api/network-demo?start=2026-02-30&end=2027-12-31")).status,400);
 console.log("PASS protected preview: authentication, direct access guard, origin, live synthetic CRM, LGPD, merchant, P0 student/contract/enrollment, SaaS and operational modules read/write, loopback data, private no-store policy.");
}finally{if(child.exitCode===null){child.kill("SIGTERM");await new Promise(r=>child.once("exit",r))}}
