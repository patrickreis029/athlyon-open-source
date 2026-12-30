// Signed local scheduling. Existing agenda domain/RLS owns booking,
// capacity, waitlist, coverage and cancellation. No physical attendance.
import {AuthBoundaryError,isUuid} from './session.mjs';
import {fail,object,string,uuid} from '../api/http.ts';
import {get} from '../api/domain.ts';
import {idempotent} from '../api/idempotency.ts';
import {agendaKinds,agendaFields,agendaAuthorize,agendaRead,agendaCreate,agendaAction} from '../api/modules/agenda.ts';
const local=()=>{if(process.env.NODE_ENV==='production')throw new Error('Local verified agenda disabled in production')};
export const verifiedAgendaResources=Object.freeze([...agendaKinds].map(r=>'verified-'+r));
const known=(r)=>{if(!verifiedAgendaResources.includes(r))fail(404,'Unknown verified agenda resource');return r.slice('verified-'.length)};
const configKinds=new Set(['agenda-modalities','agenda-rooms','agenda-classes','agenda-sessions']);
const validCancel=r=>r==='agenda-sessions'||r==='agenda-reservations';
const demoName=x=>typeof x==='string'&&/^DEMO [\p{L}\p{N} ._-]{1,110}$/u.test(x);
const demoStudent=s=>{if(!/^Aluno Exemplo(?: [\p{L}\p{N} ._-]{1,120})?$/u.test(s.name)||!/^DEMO-[A-Z0-9_-]{1,100}$/.test(s.memberRef))fail(409,'Synthetic student required')};
export function verifiedAgendaFields(resource,action){
 const r=known(resource);
 if(action==='cancel'&&validCancel(r))return [];
 if(action!==undefined)fail(404,'Action unavailable');
 return agendaFields[r];
}
export function createVerifiedAgendaService({adapter}={}){
 local();if(!adapter?.withVerifiedContext)throw new Error('Trusted signed-session adapter required');
 const scope=(authorization,target,resource,write,run)=>{
  local();const r=known(resource);
  if(!isUuid(target?.tenantId)||!isUuid(target?.unitId))throw new AuthBoundaryError(403);
  return adapter.withVerifiedContext(authorization,{tenantId:target.tenantId,unitId:target.unitId},async(tx,c,auth)=>{
   const live=async()=>{
    // Owner-only configuration; booking/cancellation follows the existing
    // enrollment.write live policy (including scoped reception/manager).
    if(write&&configKinds.has(r)&&!auth.owner)throw new AuthBoundaryError(403);
    await agendaAuthorize(tx,c,r,write);
   };
   await live();return run(tx,c,r,live);
  },{requireAal2:write});
 };
 const mutate=(authorization,target,resource,raw,key,id,action)=>scope(authorization,target,resource,true,async(tx,c,r,live)=>{
  const fields=verifiedAgendaFields(resource,action);
  const input=object(typeof raw==='function'?await raw():raw,fields);
  const requestKey=string(key,'Idempotency-Key',120);
  if(!isUuid(requestKey)&&!/^DEMO-[A-Z0-9_-]{1,100}$/.test(requestKey))fail(400,'Synthetic idempotency key required');
  if(action==='cancel'&&!isUuid(id))fail(400,'Invalid cancellation target');
  const op=['verified.agenda',r,action??'create',id??''].join(':');
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([op,c.tenantId,c.unitId,c.actorId,requestKey])]);
  await live();
  return idempotent(tx,c,op,requestKey,input,async()=>{
   let value;
   if(action==='cancel'){
    if(r==='agenda-reservations'){
     const prior=await agendaRead(tx,c,r,id);
     demoStudent(await get(tx,c,'students',prior.studentId));
    }
    value=await agendaAction(tx,c,r,id,'cancel',input);
   }else{
    if(['agenda-modalities','agenda-rooms','agenda-classes'].includes(r)&&!demoName(input.name))fail(400,'Synthetic DEMO agenda name required');
    if(r==='agenda-reservations')demoStudent(await get(tx,c,'students',uuid(input.studentId,'studentId')));
    value=await agendaCreate(tx,c,r,input);
   }
   return {...value,synthetic:true,physicalAttendanceRecorded:false};
  },action==='cancel'?200:201);
 });
 return Object.freeze({
  read:(authorization,target,resource,id)=>scope(authorization,target,resource,false,async(tx,c,r)=>{
   const result=await agendaRead(tx,c,r,id);
   return id?{...result,synthetic:true}:result;
  }),
  create:(authorization,target,resource,raw,key)=>mutate(authorization,target,resource,raw,key,undefined,undefined),
  cancel:(authorization,target,resource,id,raw,key)=>mutate(authorization,target,resource,raw,key,id,'cancel')
 });
}
