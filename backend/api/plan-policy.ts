import {fail,string} from './http.ts';
import type {Row} from './domain.ts';
export const planPolicyFields=['contractType','maxEnrollments','entryLimit','entryPeriod','scheduleDays','scheduleStart','scheduleEnd'];
export const planFields=['name','priceMinor','currency','period',...planPolicyFields];
const contractTypes=new Set(['fixed_term','recurring','package','day_pass']);
const entryPeriods=new Set(['day','week','month']);
const optionalInt=(v:unknown,name:string)=>{
  if(v===null||v===undefined) return null;
  if(!Number.isSafeInteger(v)||Number(v)<1||Number(v)>100000) fail(400,'Invalid '+name);
  return Number(v);
};
const optionalTime=(v:unknown,name:string)=>{
  if(v===null||v===undefined) return null;
  const x=string(v,name,5);
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x)) fail(400,'Invalid '+name);
  return x;
};
export function policyInput(input:Record<string,unknown>) {
  const contractType=string(input.contractType??'fixed_term','contractType',20);
  if(!contractTypes.has(contractType)) fail(400,'Invalid contractType');
  const maxEnrollments=optionalInt(input.maxEnrollments,'maxEnrollments');
  const entryLimit=optionalInt(input.entryLimit,'entryLimit');
  const entryPeriod=input.entryPeriod===undefined||input.entryPeriod===null?null:string(input.entryPeriod,'entryPeriod',10);
  if((entryLimit===null)!==(entryPeriod===null)||entryPeriod&&!entryPeriods.has(entryPeriod)) fail(400,'Entry limit and period must be paired');
  const rawDays=input.scheduleDays??[1,2,3,4,5,6,7];
  if(!Array.isArray(rawDays)||rawDays.length<1||rawDays.length>7||rawDays.some(d=>!Number.isInteger(d)||d<1||d>7)||new Set(rawDays).size!==rawDays.length) fail(400,'Invalid ISO weekdays');
  const scheduleDays=[...(rawDays as number[])].sort((a,b)=>a-b);
  const scheduleStart=optionalTime(input.scheduleStart,'scheduleStart'),scheduleEnd=optionalTime(input.scheduleEnd,'scheduleEnd');
  if((scheduleStart===null)!==(scheduleEnd===null)||scheduleStart&&scheduleEnd&&scheduleStart>=scheduleEnd)
    fail(400,'Schedule must have a same-day start before end, or both empty');
  return {contractType,maxEnrollments,entryLimit,entryPeriod,scheduleDays,scheduleStart,scheduleEnd};
}
const time=(v:unknown)=>v===null||v===undefined?null:String(v).slice(0,5);
export function policyOutput(r:Row,snapshot=false) {
  return {contractType:snapshot?r.contract_type_snapshot:r.contract_type,
    maxEnrollments:snapshot?r.capacity_snapshot:r.max_enrollments,
    entryLimit:snapshot?r.entry_limit_snapshot:r.entry_limit,
    entryPeriod:snapshot?r.entry_period_snapshot:r.entry_period,
    scheduleDays:snapshot?r.schedule_days_snapshot:r.schedule_days,
    scheduleStart:time(snapshot?r.schedule_start_snapshot:r.schedule_start),
    scheduleEnd:time(snapshot?r.schedule_end_snapshot:r.schedule_end)};
}
