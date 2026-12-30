import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {applicationReviewChecklist} from './company-review-policy.mjs';
import {createDb,seedDemo} from '../db/index.mjs';
import {seedPlatformFixture} from './platform.mjs';
import {createSyntheticAuth} from '../auth/session.mjs';
import {canonicalCnpj,validateApplicationFixture,createCompanyApplicationService,seedApplicationApplicantFixture,APPLICATION_NOTICE_VERSION} from './company-application.mjs';

const payload=(cnpj='DEMO0000000162')=>({requestKey:randomUUID(),cnpj,legalName:'Empresa Exemplo Teste',tradeName:'Academia Exemplo Teste',addressLine:'Endereco Exemplo Demo',city:'Cidade Exemplo Demo',region:'RJ',postalCode:'00000000',contactEmail:'demo-teste@example.invalid',representativeName:'Representante Exemplo Demo',representativeRole:'owner',declaredUnits:2,noticeVersion:APPLICATION_NOTICE_VERSION,consentAcknowledged:true});
const status=n=>e=>e?.status===n;
const proof=app=>{const c=applicationReviewChecklist(app);return {policyVersion:c.policyVersion,applicationFingerprint:c.applicationFingerprint,checks:c.required.map((r,i)=>({checkId:r.checkId,source:r.source,result:'confirmed_fixture',evidenceRef:'DEMO-APPLICATION-'+i,evidenceSha256:createHash('sha256').update(app.id+':'+i).digest('hex')}))}};
test('canonical CNPJ validates known numeric and synthetic alphanumeric check digits; fixture constraints',()=>{
 assert.equal(canonicalCnpj('11.222.333/0001-81'),'11222333000181');
 assert.equal(canonicalCnpj('11.222.333/0001-80'),null);
 assert.equal(canonicalCnpj('00.000.000/0000-00'),null);
 assert.equal(canonicalCnpj('DE.MO0.000/0001-62'),'DEMO0000000162');
 assert.equal(canonicalCnpj('DEMO0000000163'),null);
 assert.equal(canonicalCnpj('DEMO0000000162\n'),null);
 assert.equal(canonicalCnpj('ＤＥＭＯ0000000162'),null);
 assert.equal(canonicalCnpj('de.mo0.000/0001-62'),'DEMO0000000162');
 assert.equal(canonicalCnpj('11.222333/0001-81'),null);
 const p=payload();assert.equal(validateApplicationFixture(p).cnpj,p.cnpj);
 for(const override of [{cnpj:'11222333000181'},{cnpj:'DEMO0000000163'},{legalName:'Real Entity'},{contactEmail:'demo@example.com'},{consentAcknowledged:false},{noticeVersion:'unknown'},{representativeName:'Representante Exemplo Demo\n'},{declaredUnits:0},{password:'forbidden'}])assert.throws(()=>validateApplicationFixture({...p,...override}),status(400));
});
test('private signed application service, own scope, explicit review and no downstream effects',async t=>{
 const db=await createDb();t.after(()=>db.close());const ids=await seedDemo(db);
 const [a,b,reviewer,unregistered]=Array.from({length:4},()=>randomUUID());
 const owner=(await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[ids.actorId])).rows[0].auth_subject;
 await seedApplicationApplicantFixture(db,a);await seedApplicationApplicantFixture(db,b);
 const reviewerId=await seedPlatformFixture(db,reviewer);
 await assert.rejects(()=>seedApplicationApplicantFixture(db,owner),status(409));
 await assert.rejects(()=>seedApplicationApplicantFixture(db,reviewer),status(409));
 const fixture=await createSyntheticAuth({subjects:[a,b,reviewer,owner,unregistered]});
 const auth=async(subject,assurance='aal1')=>(await fixture.issueFixtureSession(subject,{assurance})).authorization;
 const [aToken,bToken,rToken,rLow,oToken,unknown]=await Promise.all([auth(a),auth(b),auth(reviewer,'aal2'),auth(reviewer),auth(owner,'aal2'),auth(unregistered)]);
 const svc=createCompanyApplicationService({db,verifySession:fixture.verifySession});
 const counts=async()=> (await db.query(`SELECT (SELECT count(*) FROM athlyon.tenant) tenants,
 (SELECT count(*) FROM athlyon.company) companies,(SELECT count(*) FROM athlyon.unit) units,
 (SELECT count(*) FROM athlyon.principal) principals,(SELECT count(*) FROM athlyon.membership) memberships,
 (SELECT count(*) FROM athlyon.invoice) invoices,(SELECT count(*) FROM athlyon.saas_license_obligation) licenses,
 (SELECT count(*) FROM athlyon_platform.organization_control) organizations`)).rows[0];
 const before=await counts(),p=payload();
 await assert.rejects(()=>svc.submit(oToken,p),status(403));
 await assert.rejects(()=>svc.submit(rToken,p),status(403));
 await assert.rejects(()=>svc.submit(unknown,p),status(403));
 const submitted=await svc.submit(aToken,p);assert.equal(submitted.status,'pending_review');assert.equal(submitted.history.length,1);
 assert.equal(submitted.version,1);assert.equal(submitted.externalCompanyVerified,false);assert.equal(submitted.trialStarted,false);
 assert.deepEqual(await svc.submit(aToken,{...p,cnpj:'DE.MO0.000/0001-62'}),submitted);
 await assert.rejects(()=>svc.submit(aToken,{...p,declaredUnits:3}),status(409));
 await assert.rejects(()=>svc.submit(bToken,{...p,requestKey:randomUUID()}),status(409));
 await assert.rejects(()=>svc.getOwn(bToken,submitted.id),status(404));
 assert.equal((await svc.listOwn(bToken)).items.length,0);
 assert.deepEqual((await svc.listOwn(aToken)).items,[submitted]);
 await assert.rejects(()=>svc.listReview(aToken),status(403));
 await assert.rejects(()=>svc.listReview(rLow),status(403));
 await assert.rejects(()=>svc.listReview(oToken),status(403));
 assert.equal((await svc.listReview(rToken)).items.length,1);
 const evidence=proof(submitted),decision={decision:'approved_fixture',reasonCode:'company_checks_fixture_complete',companyChecksFixtureComplete:true,evidence,requestKey:randomUUID()};
 await assert.rejects(()=>svc.reviewChecklist(aToken,submitted.id),status(403));await assert.rejects(()=>svc.reviewChecklist(rLow,submitted.id),status(403));assert.equal((await svc.reviewChecklist(rToken,submitted.id)).required.length,7);
 await assert.rejects(()=>svc.decide(rToken,submitted.id,1,{decision:'approved_fixture',reasonCode:'company_checks_fixture_complete',companyChecksFixtureComplete:true}),status(400));
 const partial={...evidence,checks:evidence.checks.slice(0,2)},assessment=await svc.assessReview(rToken,submitted.id,1,partial);assert.equal(assessment.approvalAllowed,false);assert.equal(assessment.divergences.length,5);assert.equal(assessment.evidencePersisted,false);await assert.rejects(()=>svc.decide(rToken,submitted.id,1,{...decision,evidence:partial}),status(409));assert.equal((await svc.getReview(rToken,submitted.id)).status,'pending_review');
 const divergent={...evidence,checks:evidence.checks.map((x,i)=>i===0?{...x,result:'divergent_fixture'}:x)};await assert.rejects(()=>svc.decide(rToken,submitted.id,1,{...decision,evidence:divergent}),status(409));await assert.rejects(()=>svc.assessReview(rToken,submitted.id,1,{...evidence,applicationFingerprint:'0'.repeat(64)}),status(400));assert.equal((await svc.assessReview(rToken,submitted.id,1,evidence)).approvalAllowed,true);
 const request={requestKey:randomUUID(),evidence:partial};await assert.rejects(()=>svc.recordAssessment(aToken,submitted.id,1,request),status(403));await assert.rejects(()=>svc.recordAssessment(rLow,submitted.id,1,request),status(403));const saved=await svc.recordAssessment(rToken,submitted.id,1,request);assert.equal(saved.sequence,1);assert.equal(saved.outcome,'assessment');assert.equal(saved.complete,false);assert.equal(saved.evidencePersisted,true);assert.deepEqual(await svc.recordAssessment(rToken,submitted.id,1,request),saved);await assert.rejects(()=>svc.recordAssessment(rToken,submitted.id,1,{...request,evidence}),status(409));await assert.rejects(()=>svc.listReviewHistory(aToken,submitted.id),status(403));assert.equal((await svc.listReviewHistory(rToken,submitted.id)).items.length,1);
 // DB-level guard refuses old boolean-only final review. An inserted final
 // assessment without its matching review also rolls back at commit.
 const adminTx=fn=>db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE athlyon_platform_admin; SET LOCAL search_path=athlyon_platform,pg_catalog');await tx.query("SELECT set_config('athlyon.platform_subject',$1,true)",[reviewer]);return fn(tx)});
 await assert.rejects(()=>adminTx(tx=>tx.query("INSERT INTO company_application_review_fixture(application_id,reviewer_id,decision,reason_code,company_checks_fixture_complete) VALUES($1,$2,'approved_fixture','company_checks_fixture_complete',true)",[submitted.id,reviewerId])),e=>e.code==='23514');
 const fullAssessment=await svc.assessReview(rToken,submitted.id,1,evidence);
 await assert.rejects(()=>adminTx(tx=>tx.query("INSERT INTO company_application_assessment_fixture(application_id,reviewer_id,request_key,policy_version,application_fingerprint,service_evidence_digest,checks,outcome,reason_code) VALUES($1,$2,$3,$4,$5,$6,$7,'approved_fixture','company_checks_fixture_complete')",[submitted.id,reviewerId,randomUUID(),fullAssessment.policyVersion,fullAssessment.applicationFingerprint,fullAssessment.evidenceDigest,JSON.stringify(evidence.checks)])),e=>e.code==='23514');
 assert.equal((await svc.listReviewHistory(rToken,submitted.id)).items.length,1);

 await assert.rejects(()=>svc.decide(aToken,submitted.id,1,decision),status(403));
 await assert.rejects(()=>svc.decide(rToken,submitted.id,1,{...decision,companyChecksFixtureComplete:false}),status(400));
 await assert.rejects(()=>svc.decide(rToken,submitted.id,2,decision),status(412));
 const approved=await svc.decide(rToken,submitted.id,1,decision);
 assert.equal(approved.status,'approved_fixture');assert.equal(approved.history[1].reviewerId,reviewerId);assert.equal(approved.version,2);assert.equal(approved.reviewEvidencePersisted,true);assert.equal(approved.history[1].companyChecksFixtureComplete,true);const durable=(await svc.listReviewHistory(rToken,submitted.id)).items;assert.equal(durable.length,2);assert.equal(durable[1].outcome,'approved_fixture');assert.equal(durable[1].sequence,2);assert.equal(durable[1].complete,true);assert.match(durable[1].applicationDbHash,/^[a-f0-9]{64}$/);assert.match(durable[1].evidenceDbHash,/^[a-f0-9]{64}$/);assert.equal(durable[0].applicationDbHash,durable[1].applicationDbHash);assert.notEqual(durable[0].evidenceDbHash,durable[1].evidenceDbHash);
 for(const key of ['externalCompanyVerified','tenantCreated','identityCreated','trialStarted','billingCreated','realAccessEnabled'])assert.equal(approved[key],false);
 const own=await svc.getOwn(aToken,submitted.id);assert.equal(own.status,'approved_fixture');assert.equal(Object.hasOwn(own.history[1],'reviewerId'),false);assert.equal(own.reviewEvidencePersisted,false);
 assert.deepEqual(await svc.decide(rToken,submitted.id,1,decision),approved);
 await assert.rejects(()=>svc.decide(rToken,submitted.id,1,{...decision,requestKey:randomUUID()}),status(412));
 await assert.rejects(()=>svc.decide(rToken,submitted.id,2,{...decision,requestKey:randomUUID()}),status(409));
 const rejected=await svc.submit(bToken,payload('DEMO0000000243'));
 const rejectProof=proof(rejected);rejectProof.checks[0].result='unavailable_fixture';await assert.rejects(()=>svc.decide(rToken,rejected.id,1,{...decision,evidence:rejectProof}),status(409));await assert.rejects(()=>svc.decide(rToken,rejected.id,1,{decision:'rejected_fixture',reasonCode:'not_eligible_fixture',companyChecksFixtureComplete:false,evidence:rejectProof,requestKey:randomUUID()}),status(400));const denied=await svc.decide(rToken,rejected.id,1,{decision:'rejected_fixture',reasonCode:'unable_to_verify_fixture',companyChecksFixtureComplete:false,evidence:rejectProof,requestKey:randomUUID()});
 assert.equal(denied.status,'rejected_fixture');
 assert.equal((await svc.listOwn(aToken)).items.length,1);
 const acl=(await db.query(`SELECT
 has_table_privilege('athlyon_app','athlyon_platform.company_application_fixture','SELECT') operational_read,
 has_table_privilege('athlyon_platform_admin','athlyon_platform.company_application_fixture','INSERT') admin_submit,
 has_table_privilege('athlyon_application_applicant','athlyon_platform.company_application_review_fixture','INSERT') applicant_review,
 has_table_privilege('athlyon_platform_admin','athlyon_platform.company_application_review_fixture','DELETE') admin_delete,
 has_table_privilege('athlyon_application_applicant','athlyon_platform.company_application_fixture','UPDATE') applicant_update,
 has_column_privilege('athlyon_application_applicant','athlyon_platform.company_application_review_fixture','reviewer_id','SELECT') applicant_reviewer`)).rows[0];
 assert.deepEqual(acl,{operational_read:false,admin_submit:false,applicant_review:false,admin_delete:false,applicant_update:false,applicant_reviewer:false});const evidenceAcl=(await db.query("SELECT has_table_privilege('athlyon_application_applicant','athlyon_platform.company_application_assessment_fixture','SELECT') applicant_read,has_table_privilege('athlyon_app','athlyon_platform.company_application_assessment_fixture','SELECT') operational_read,has_table_privilege('athlyon_platform_admin','athlyon_platform.company_application_assessment_fixture','UPDATE') admin_update,has_table_privilege('athlyon_platform_admin','athlyon_platform.company_application_assessment_fixture','DELETE') admin_delete")).rows[0];assert.deepEqual(evidenceAcl,{applicant_read:false,operational_read:false,admin_update:false,admin_delete:false});
 assert.deepEqual(await counts(),before);
 await db.query('UPDATE athlyon_platform.application_applicant_fixture SET enabled=false WHERE auth_subject=$1',[a]);
 await assert.rejects(()=>svc.getOwn(aToken,submitted.id),status(403));
 await db.query('UPDATE athlyon_platform.admin_principal SET enabled=false WHERE auth_subject=$1',[reviewer]);
 await assert.rejects(()=>svc.listReview(rToken),status(403));
});
