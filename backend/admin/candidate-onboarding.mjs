// Platform-admin fixture triage, without identity, tenant, license or financial effects.
import {isUuid} from '../auth/session.mjs';
const REF=/^DEMO-[A-Z0-9_-]{1,60}$/;
const NAME=/^Academia Exemplo( [A-Za-z0-9_-]{1,30}){0,3}$/;
const header='SELECT * FROM candidate_onboarding';
const hist='SELECT id,version,state,reason_code,admin_id,occurred_at FROM candidate_onboarding_history WHERE candidate_id=$1 ORDER BY version';
const stamp=x=>x instanceof Date?x.toISOString():String(x);
export function createCandidateOnboardingActions(scoped,RequestError){
 const error=(status,message)=>{throw new RequestError(status,message);};
 const validateId=id=>{if(!isUuid(id))error(400,'Invalid candidate');};
 const exact=(input,keys)=>!!input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===keys.length&&Object.keys(input).every(x=>keys.includes(x));
 function validate(input){
  if(!exact(input,['candidateRef','academyName','declaredUnits','declaredStudents','maxStudentsPerUnit']))error(400,'Only synthetic candidate fields allowed');
  if(typeof input.candidateRef!=='string'||!REF.test(input.candidateRef)||/[\p{Cc}\p{Cf}]/u.test(input.candidateRef)||typeof input.academyName!=='string'||input.academyName.length>95||!NAME.test(input.academyName)||/[\p{Cc}\p{Cf}]/u.test(input.academyName)||
    !Number.isSafeInteger(input.declaredUnits)||input.declaredUnits<1||input.declaredUnits>1000||!Number.isSafeInteger(input.declaredStudents)||input.declaredStudents<0||input.declaredStudents>1000000||!Number.isSafeInteger(input.maxStudentsPerUnit)||input.maxStudentsPerUnit<0||input.maxStudentsPerUnit>input.declaredStudents||input.declaredStudents>input.declaredUnits*input.maxStudentsPerUnit)error(400,'Invalid synthetic candidate scope');
 }
 async function rows(tx,id){return (await tx.query(hist,[id])).rows;}
 function dto(r,h){
  const last=h.at(-1);if(!last)error(409,'Candidate history unavailable');
  return {synthetic:true,id:r.id,candidateRef:r.candidate_ref,academyName:r.academy_name,declaredUnits:Number(r.declared_units),declaredStudents:Number(r.declared_students),maxStudentsPerUnit:Number(r.max_students_per_unit),
   documentPlaceholder:'DEMO-CNPJ-NOT-COLLECTED',proposalStatus:Number(r.max_students_per_unit)>500?'proposal_pending':'not_calculated',status:last.state,version:Number(last.version),registeredAt:stamp(r.registered_at),
   tenantCreated:false,identityCreated:false,licenseEnabled:false,billingCreated:false,
   history:h.map(x=>({id:x.id,version:Number(x.version),status:x.state,reasonCode:x.reason_code,adminId:x.admin_id,occurredAt:stamp(x.occurred_at)}))};
 }
 async function detail(tx,id){const r=(await tx.query(header+' WHERE id=$1',[id])).rows[0];if(!r)error(404,'Candidate not found');return dto(r,await rows(tx,id));}
 function version(v){if(!Number.isSafeInteger(v)||v<1)error(428,'Expected version required');}
 async function transition(tx,id,expected,action,input){
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('platform-candidate:'||$1::uuid::text,0))",[id]);const r=await detail(tx,id);
  if(r.version!==expected)error(412,'Version conflict');
  let state,reason;
  if(action==='submit'){if(r.status!=='draft')error(409,'Candidate is not a draft');state='pending_review';reason='submitted';}
  else{
   if(r.status!=='pending_review')error(409,'Candidate is not pending review');
   state=input.decision;reason=input.reasonCode;
   if(state==='approved_fixture'&&reason!==(r.proposalStatus==='proposal_pending'?'scope_review_required':'criteria_reviewed'))error(400,'Review reason must reflect proposal threshold');
  }
  await tx.query('INSERT INTO candidate_onboarding_history(candidate_id,version,state,reason_code) VALUES($1,$2,$3,$4)',[id,expected+1,state,reason]);return detail(tx,id);
 }
 return {
  listCandidates:authorization=>scoped(authorization,async tx=>{const candidates=(await tx.query(header+' ORDER BY registered_at DESC,id LIMIT 100')).rows;const items=[];for(const r of candidates)items.push(dto(r,await rows(tx,r.id)));return {synthetic:true,items};}),
  getCandidate:(authorization,id)=>{validateId(id);return scoped(authorization,tx=>detail(tx,id));},
  createCandidate:(authorization,input)=>{
   validate(input);return scoped(authorization,async tx=>{
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('platform-candidate-ref:'||$1::text,0))",[input.candidateRef]);
    const existing=(await tx.query(header+' WHERE candidate_ref=$1',[input.candidateRef])).rows[0];
    if(existing){
     if(existing.academy_name!==input.academyName||Number(existing.declared_units)!==input.declaredUnits||Number(existing.declared_students)!==input.declaredStudents||Number(existing.max_students_per_unit)!==input.maxStudentsPerUnit)error(409,'Candidate reference conflict');
     return dto(existing,await rows(tx,existing.id));
    }
    const r=(await tx.query('INSERT INTO candidate_onboarding(candidate_ref,academy_name,declared_units,declared_students,max_students_per_unit) VALUES($1,$2,$3,$4,$5) RETURNING *',[input.candidateRef,input.academyName,input.declaredUnits,input.declaredStudents,input.maxStudentsPerUnit])).rows[0];
    return dto(r,await rows(tx,r.id));
   });
  },
  submitCandidate:(authorization,id,expected,input)=>{validateId(id);version(expected);if(!exact(input,[]))error(400,'Unexpected submission fields');return scoped(authorization,tx=>transition(tx,id,expected,'submit',input));},
  decideCandidate:(authorization,id,expected,input)=>{
   validateId(id);version(expected);if(!exact(input,['decision','reasonCode'])||!['approved_fixture','rejected_fixture'].includes(input.decision)||
    !(input.decision==='approved_fixture'?['criteria_reviewed','scope_review_required']:['declined_fixture','incomplete_scope']).includes(input.reasonCode))error(400,'Invalid fixture decision');
   return scoped(authorization,tx=>transition(tx,id,expected,'decision',input));
  },
 };
}
