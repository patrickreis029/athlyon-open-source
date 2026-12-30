// Local application staging boundary, no public endpoint, real applicant,
// actual consent, external registry lookup, tenant, trial or payment.
import {randomUUID} from 'node:crypto';
import {AuthBoundaryError,isUuid} from '../auth/session.mjs';
import {applicationReviewChecklist,evaluateApplicationReview} from './company-review-policy.mjs';
export const APPLICATION_NOTICE_VERSION='application-fixture-v1';
export const APPLICATION_NOTICE_TEXT='Demonstração interna: dados fictícios serão usados exclusivamente para avaliar o fluxo de candidatura e revisão manual. Nenhum cadastro real, consulta externa, contratação ou cobrança será efetuado. Não informe dados pessoais ou empresariais reais.';
const local=()=>{if(process.env.NODE_ENV==='production')throw new Error('Company application fixture disabled in production');};
class ApplicationError extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new ApplicationError(status,message)};
const invalid=()=>fail(400,'Invalid application fixture fields');
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const control=x=>/[\p{Cc}\p{Cf}]/u.test(x);
const has=(x,re)=>typeof x==='string'&&!control(x)&&re.test(x);
const digit=(base,weights)=>{
 const remainder=[...base].reduce((sum,ch,i)=>sum+(ch.charCodeAt(0)-48)*weights[i],0)%11;
 return remainder<2?'0':String(11-remainder);
};
// General pure check-digit validator. Not a registry, legal status or owner check.
export function canonicalCnpj(value){
 if(typeof value!=='string'||control(value)||!/^ *[A-Za-z0-9./-]+ *$/.test(value))return null;
 const s=value.trim().toUpperCase();
 if(!/^(?:[A-Z0-9]{14}|[A-Z0-9]{2}\.[A-Z0-9]{3}\.[A-Z0-9]{3}\/[A-Z0-9]{4}-[0-9]{2})$/.test(s))return null;
 const c=s.replace(/[./-]/g,'');
 if(!/^[A-Z0-9]{12}[0-9]{2}$/.test(c)||/^([0-9])\1{13}$/.test(c))return null;
 const b=c.slice(0,12),d1=digit(b,[5,4,3,2,9,8,7,6,5,4,3,2]);
 return c===b+d1+digit(b+d1,[6,5,4,3,2,9,8,7,6,5,4,3,2])?c:null;
}
const fields=['requestKey','cnpj','legalName','tradeName','addressLine','city','region','postalCode','contactEmail','representativeName','representativeRole','declaredUnits','noticeVersion','consentAcknowledged'];
const columns=['request_key','cnpj','legal_name','trade_name','address_line','city','region','postal_code','contact_email','representative_name','representative_role','declared_units','notice_version','consent_acknowledged'];
const regions=new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
export function validateApplicationFixture(input){
 if(!exact(input,fields))invalid();
 const cnpj=canonicalCnpj(input.cnpj);
 if(!cnpj||!cnpj.startsWith('DEMO')||!isUuid(input.requestKey)||
 !has(input.legalName,/^Empresa Exemplo [A-Za-z0-9_-]{1,50}$/)||!has(input.tradeName,/^Academia Exemplo [A-Za-z0-9_-]{1,50}$/)||
 !has(input.addressLine,/^Endereco Exemplo [A-Za-z0-9_-]{1,70}$/)||!has(input.city,/^Cidade Exemplo [A-Za-z0-9_-]{1,40}$/)||
 !regions.has(input.region)||input.postalCode!=='00000000'||!has(input.contactEmail,/^demo-[a-z0-9_-]{1,50}@example\.invalid$/)||
 !has(input.representativeName,/^Representante Exemplo [A-Za-z0-9_-]{1,50}$/)||!['owner','legal_representative','authorized_manager'].includes(input.representativeRole)||
 !Number.isSafeInteger(input.declaredUnits)||input.declaredUnits<1||input.declaredUnits>1000||input.noticeVersion!==APPLICATION_NOTICE_VERSION||input.consentAcknowledged!==true)invalid();
 return {...input,cnpj,requestKey:input.requestKey.toLowerCase()};
}
// Test/bootstrap only. Never called by applicant service or a public route.
export async function seedApplicationApplicantFixture(db,subject){
 local();if(!isUuid(subject))invalid();
 return db.transaction(async tx=>{
  if((await tx.query('SELECT id FROM athlyon.principal WHERE auth_subject=$1 UNION ALL SELECT id FROM athlyon_platform.admin_principal WHERE auth_subject=$1',[subject])).rows.length)fail(409,'Separate fixture subject required');
  const id=randomUUID();
  await tx.query('INSERT INTO athlyon_platform.application_applicant_fixture(id,auth_subject) VALUES($1,$2)',[id,subject]);return id;
 });
}
const stamp=x=>new Date(x).toISOString();
function output(row,review,admin,evidencePersisted=false){
 const data=Object.fromEntries(fields.map((f,i)=>[f,row[columns[i]]]));
 const history=[{version:1,status:'pending_review',occurredAt:stamp(row.submitted_at)}];
 if(review)history.push({version:2,status:review.decision,reasonCode:review.reason_code,occurredAt:stamp(review.reviewed_at),...(admin?{reviewerId:review.reviewer_id}:{}),companyChecksFixtureComplete:review.company_checks_fixture_complete});
 return {synthetic:true,id:row.id,...data,status:history.at(-1).status,version:history.length,submittedAt:stamp(row.submitted_at),history,
 reviewEvidencePersisted:admin&&evidencePersisted,externalCompanyVerified:false,tenantCreated:false,identityCreated:false,trialStarted:false,billingCreated:false,realAccessEnabled:false};
}
export function createCompanyApplicationService({db,verifySession}={}){
 local();if(!db?.transaction||typeof verifySession!=='function')throw new Error('Trusted DB and signed local fixture verifier required');
 const scoped=async(authorization,admin,run)=>{
  local();const identity=await verifySession(authorization);
  if(!isUuid(identity?.subject)||!isUuid(identity?.sessionId)||!['aal1','aal2'].includes(identity.assurance)||admin&&identity.assurance!=='aal2'||!Number.isSafeInteger(identity.expiresAt)||identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError(403);
  return db.transaction(async tx=>{
   await tx.exec(admin?'SET LOCAL ROLE athlyon_platform_admin; SET LOCAL search_path=athlyon_platform,pg_catalog':'SET LOCAL ROLE athlyon_application_applicant; SET LOCAL search_path=athlyon_platform,pg_catalog');
   await tx.query("SELECT set_config('athlyon.platform_subject',$1,true)",[identity.subject]);
   const r=await tx.query(admin?'SELECT id FROM admin_principal WHERE auth_subject=$1 AND enabled':'SELECT id FROM application_applicant_fixture WHERE auth_subject=$1 AND enabled',[identity.subject]);
   if(r.rows.length!==1)throw new AuthBoundaryError(403);
   if(identity.expiresAt<=Math.floor(Date.now()/1000))throw new AuthBoundaryError();
   return run(tx,r.rows[0].id);
  });
 };
 const detail=async(tx,id,admin)=>{
  const row=(await tx.query('SELECT * FROM company_application_fixture WHERE id=$1',[id])).rows[0];
  if(!row)fail(404,'Application not found');
  const review=(await tx.query(admin?'SELECT * FROM company_application_review_fixture WHERE application_id=$1':'SELECT application_id,decision,reason_code,company_checks_fixture_complete,reviewed_at FROM company_application_review_fixture WHERE application_id=$1',[id])).rows[0];
  const evidencePersisted=admin&&review?!!(await tx.query("SELECT 1 FROM company_application_assessment_fixture WHERE application_id=$1 AND outcome=$2",[id,review.decision])).rows[0]:false;
  return output(row,review,admin,evidencePersisted);
 };
 const validId=id=>{if(!isUuid(id))invalid()};
 const assessmentReceipt=r=>({synthetic:true,id:r.id,applicationId:r.application_id,reviewerId:r.reviewer_id,requestKey:r.request_key,sequence:r.sequence,policyVersion:r.policy_version,applicationFingerprint:r.application_fingerprint,serviceEvidenceDigest:r.service_evidence_digest,applicationDbHash:r.application_db_hash,evidenceDbHash:r.evidence_db_hash,checks:r.checks,outcome:r.outcome,reasonCode:r.reason_code,complete:r.complete,createdAt:stamp(r.created_at),evidencePersisted:true,externalCompanyVerified:false,realAccessEnabled:false});
 const lockReview=(tx,id)=>tx.query("SELECT pg_advisory_xact_lock(hashtextextended('company-application-review:'||$1::uuid::text,0))",[id]);
 const existingAssessment=async(tx,id,key)=> (await tx.query('SELECT * FROM company_application_assessment_fixture WHERE application_id=$1 AND request_key=$2',[id,key])).rows[0];
 const sameAssessment=(r,reviewer,assessment,outcome,reason)=>r.reviewer_id===reviewer&&r.application_fingerprint===assessment.applicationFingerprint&&r.service_evidence_digest===assessment.evidenceDigest&&r.outcome===outcome&&r.reason_code===reason;
 const storeAssessment=async(tx,id,reviewer,key,evidence,assessment,outcome,reason)=>{
  const r=await tx.query('INSERT INTO company_application_assessment_fixture(application_id,reviewer_id,request_key,policy_version,application_fingerprint,service_evidence_digest,checks,outcome,reason_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[id,reviewer,key,assessment.policyVersion,assessment.applicationFingerprint,assessment.evidenceDigest,JSON.stringify(evidence.checks),outcome,reason]);
  return assessmentReceipt(r.rows[0]);
 };
 const list=async(tx,admin)=>{
  const rows=(await tx.query('SELECT id FROM company_application_fixture ORDER BY submitted_at DESC,id LIMIT 101')).rows;
  if(rows.length>100)fail(409,'Fixture list limit exceeded');
  const items=[];for(const r of rows)items.push(await detail(tx,r.id,admin));return {synthetic:true,items};
 };
 return Object.freeze({
  submit:async(authorization,raw)=>{
   const input=validateApplicationFixture(raw);
   try{return await scoped(authorization,false,async(tx,applicant)=>{
    // Serialize replay by applicant/idempotency key. The unique CNPJ covers
    // cross-key or cross-applicant duplicates without exposing other records.
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('company-application-key:'||$1::uuid::text||':'||$2::uuid::text,0))",[applicant,input.requestKey]);
    const prior=(await tx.query('SELECT * FROM company_application_fixture WHERE applicant_id=$1 AND request_key=$2',[applicant,input.requestKey])).rows[0];
    if(prior){
     if(fields.some((f,i)=>prior[columns[i]]!==input[f]))fail(409,'Application request conflict');
     return detail(tx,prior.id,false);
    }
    const r=await tx.query('INSERT INTO company_application_fixture(applicant_id,'+columns.join(',')+') VALUES('+Array.from({length:fields.length+1},(_,i)=>'$'+(i+1)).join(',')+') RETURNING id',[applicant,...fields.map(f=>input[f])]);
    return detail(tx,r.rows[0].id,false);
   });}catch(e){if(e?.code==='23505')fail(409,'Application request conflict');throw e;}
  },
  listOwn:authorization=>scoped(authorization,false,tx=>list(tx,false)),
  getOwn:(authorization,id)=>{validId(id);return scoped(authorization,false,tx=>detail(tx,id,false))},
  listReview:authorization=>scoped(authorization,true,tx=>list(tx,true)),
  getReview:(authorization,id)=>{validId(id);return scoped(authorization,true,tx=>detail(tx,id,true))},
  reviewChecklist:(authorization,id)=>{validId(id);return scoped(authorization,true,async tx=>{const application=await detail(tx,id,true);if(application.status!=='pending_review')fail(409,'Application already reviewed');return applicationReviewChecklist(application)})},
  assessReview:(authorization,id,expected,evidence)=>{validId(id);if(!Number.isSafeInteger(expected)||expected<1)fail(428,'Expected version required');return scoped(authorization,true,async tx=>{const application=await detail(tx,id,true);if(application.version!==expected)fail(412,'Version conflict');if(application.status!=='pending_review')fail(409,'Application already reviewed');return evaluateApplicationReview(application,evidence)})},
  listReviewHistory:(authorization,id)=>{validId(id);return scoped(authorization,true,async tx=>{await detail(tx,id,true);return {synthetic:true,items:(await tx.query('SELECT * FROM company_application_assessment_fixture WHERE application_id=$1 ORDER BY sequence',[id])).rows.map(assessmentReceipt)}})},
  recordAssessment:(authorization,id,expected,input)=>{
   validId(id);if(!Number.isSafeInteger(expected)||expected<1)fail(428,'Expected version required');if(!exact(input,['requestKey','evidence'])||!isUuid(input.requestKey))invalid();
   return scoped(authorization,true,async(tx,reviewer)=>{
    await lockReview(tx,id);const application=await detail(tx,id,true),assessment=evaluateApplicationReview(application,input.evidence),existing=await existingAssessment(tx,id,input.requestKey);
    if(existing){if(expected!==1||!sameAssessment(existing,reviewer,assessment,'assessment',null))fail(409,'Assessment request conflict');return assessmentReceipt(existing)}
    if(application.version!==expected)fail(412,'Version conflict');if(application.status!=='pending_review')fail(409,'Application already reviewed');
    return storeAssessment(tx,id,reviewer,input.requestKey,input.evidence,assessment,'assessment',null);
   });
  },
  decide:async(authorization,id,expected,input)=>{
   validId(id);
   if(!Number.isSafeInteger(expected)||expected<1)fail(428,'Expected version required');
   if(!exact(input,['decision','reasonCode','companyChecksFixtureComplete','evidence','requestKey'])||!isUuid(input.requestKey)||
    !(input.decision==='approved_fixture'&&input.reasonCode==='company_checks_fixture_complete'&&input.companyChecksFixtureComplete===true||
      input.decision==='rejected_fixture'&&['incomplete_fixture','not_eligible_fixture','unable_to_verify_fixture'].includes(input.reasonCode)&&input.companyChecksFixtureComplete===false))invalid();
   return scoped(authorization,true,async(tx,reviewer)=>{
    await lockReview(tx,id);
    const prior=await detail(tx,id,true),assessment=evaluateApplicationReview(prior,input.evidence),existing=await existingAssessment(tx,id,input.requestKey);
    if(existing){if(expected!==1||!sameAssessment(existing,reviewer,assessment,input.decision,input.reasonCode))fail(409,'Review request conflict');return prior}
    if(prior.version!==expected)fail(412,'Version conflict');
    if(prior.status!=='pending_review')fail(409,'Application already reviewed');
    if(input.decision==='approved_fixture'&&!assessment.approvalAllowed)fail(409,'Required fixture review evidence incomplete or divergent');
    if(input.decision==='rejected_fixture'&&!assessment.reasonCodes.includes(input.reasonCode))fail(400,'Review reason must match fixture divergence');
    await storeAssessment(tx,id,reviewer,input.requestKey,input.evidence,assessment,input.decision,input.reasonCode);
    await tx.query('INSERT INTO company_application_review_fixture(application_id,reviewer_id,decision,reason_code,company_checks_fixture_complete) VALUES($1,$2,$3,$4,$5)',[id,reviewer,input.decision,input.reasonCode,input.companyChecksFixtureComplete]);
    return detail(tx,id,true);
   });
  }
 });
}
