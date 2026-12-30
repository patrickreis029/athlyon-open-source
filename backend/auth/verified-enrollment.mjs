// Signed, local, synthetic enrollment service. No HTTP endpoint on its own,
// no real signing/payment or production identity. Reuses the existing journey
// transaction and its RLS/contract/invoice invariants.
import {AuthBoundaryError,isUuid} from './session.mjs';
import {get} from '../api/domain.ts';
import {fail,string,uuid,object} from '../api/http.ts';
import {idempotent} from '../api/idempotency.ts';
import {enrollmentFlowRoute} from '../api/modules/enrollment-workflow.ts';
import {currentContractTerms} from '../api/modules/contract-terms.ts';
import {currentSystemTerms} from '../api/modules/system-terms.ts';

const local=()=>{if(process.env.NODE_ENV==='production')throw new Error('Verified enrollment fixture service disabled in production')};
const resource='enrollmentflow-journey';
const command=enrollmentFlowRoute('POST',resource,undefined,undefined,new URLSearchParams());
export const verifiedEnrollmentFields=Object.freeze([...command.fields,'academyDocumentHash','systemDocumentHash']);
const fields=verifiedEnrollmentFields;
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(value,keys)=>{const input=object(value,keys);if(Object.keys(input).length!==keys.length||keys.some(k=>!Object.hasOwn(input,k)))fail(400,'Complete enrollment input required');return input};
const syntheticStudent=s=>{
 if(!/^Aluno Exemplo(?: [\p{L}\p{N} ._-]{1,120})?$/u.test(s.name)||!/^DEMO-[A-Z0-9_-]{1,100}$/.test(s.memberRef))fail(409,'Synthetic student required');
};
const permissions=['read','enrollment.write','identity.link','invoice.write','invoice.read'];
async function owner(tx,c,auth,write){
 if(!auth.owner)throw new AuthBoundaryError(403);
 for(const permission of write?permissions:['read','identity.link','invoice.read']){
  if(!(await tx.query('SELECT can_unit($1,$2,$3) AS allowed',[c.tenantId,c.unitId,permission])).rows[0]?.allowed)throw new AuthBoundaryError(403);
 }
}
async function quote(tx,c,studentId,planId){
 const student=await get(tx,c,'students',studentId);syntheticStudent(student);
 const plan=await get(tx,c,'plans',planId);
 const academy=await currentContractTerms(tx,c,planId),system=await currentSystemTerms(tx,c);
 if(student.status!=='registered'||plan.status!=='active'||plan.seatsAvailable===0||!academy||!['monthly','quarterly','semiannual','annual','daily'].includes(plan.period))fail(409,'Student, plan or documents unavailable');
 return {synthetic:true,legalSignature:false,student:{id:student.id,name:student.name},plan:{id:plan.id,version:plan.version,priceMinor:plan.priceMinor,currency:plan.currency,period:plan.period},academy,system};
}
export function createVerifiedEnrollmentService({adapter}={}){
 local();if(!adapter?.withVerifiedContext)throw new Error('Trusted signed-session adapter required');
 const scoped=(authorization,route,write,run)=>{
  local();if(!isUuid(route?.tenantId)||!isUuid(route?.unitId))throw new AuthBoundaryError(403);
  return adapter.withVerifiedContext(authorization,{tenantId:route.tenantId,unitId:route.unitId},async(tx,c,auth)=>{
   await owner(tx,c,auth,write);return run(tx,c,auth);
  },{requireAal2:write});
 };
 return Object.freeze({
  quote:(authorization,route,raw)=>scoped(authorization,route,false,async(tx,c)=>{
   const input=exact(raw,['studentId','planId']);
   return quote(tx,c,uuid(input.studentId,'studentId'),uuid(input.planId,'planId'));
  }),
  create:(authorization,route,raw,requestKey)=>scoped(authorization,route,true,async(tx,c,auth)=>{
   const input=exact(typeof raw==='function'?await raw():raw,fields),key=string(requestKey,'Idempotency-Key',120);
   if(!isUuid(key)&&!/^DEMO-[A-Z0-9_-]{1,100}$/.test(key))fail(400,'Synthetic idempotency key required');
   if(!hash(input.academyDocumentHash)||!hash(input.systemDocumentHash))fail(400,'Both presented document hashes required');
   const op='verified.enrollment.journey';
   // Serialize identical intents before reading their idempotency receipt.
   await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([op,c.tenantId,c.unitId,c.actorId,key])]);
   await owner(tx,c,auth,true);
   return idempotent(tx,c,op,key,input,async()=>{
    const presented=await quote(tx,c,uuid(input.studentId,'studentId'),uuid(input.planId,'planId'));
    if(presented.academy.documentHash!==input.academyDocumentHash||presented.system.documentHash!==input.systemDocumentHash)fail(409,'Presented document changed');
    const journey=Object.fromEntries(command.fields.map(name=>[name,input[name]]));
    const value=await command.run(tx,c,journey);
    if(value.enrollmentStatus!=='pending_payment'||value.invoice.status!=='open'||value.effectiveAllowed||!value.academyAcceptance||!value.systemAcceptance)fail(409,'Expected pending synthetic enrollment');
    return JSON.parse(JSON.stringify({...value,legalSignature:false,paymentActivated:false}));
   },command.status);
  }),
  get:(authorization,route,raw)=>scoped(authorization,route,false,async(tx,c)=>{
   const input=exact(raw,['enrollmentId','invoiceId']),id=uuid(input.enrollmentId,'enrollmentId'),invoice=uuid(input.invoiceId,'invoiceId');
   const enrollment=await get(tx,c,'enrollments',id);
   syntheticStudent(await get(tx,c,'students',enrollment.studentId));
   const read=enrollmentFlowRoute('GET',resource,id,undefined,new URLSearchParams({invoiceId:invoice}));
   return {...await read.run(tx,c,{}),legalSignature:false};
  })
 });
}
