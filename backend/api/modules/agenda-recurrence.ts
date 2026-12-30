import {createHash,randomUUID} from 'node:crypto';
import {fail,uuid,string} from '../http.ts';
import type {Context,Tx} from '../domain.ts';
export const agendaRecurrenceResources=new Set(['agendarecurrence-preview','agendarecurrence-generate','agendarecurrence-batches']);
const fields=['classId','startDate','endDate','intervalWeeks','weekdays','startTime','endTime','exceptions'];
const DAY=86400000;
function calendarDay(v:unknown){const s=string(v,'date',10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)fail(400,'Invalid date');return s}
function clock(v:unknown){const s=string(v,'time',5);if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(s))fail(400,'Invalid time');return s}
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function parse(input:Record<string,unknown>){
 const classId=uuid(input.classId,'classId'),startDate=calendarDay(input.startDate),endDate=calendarDay(input.endDate),startTime=clock(input.startTime),endTime=clock(input.endTime);
 const days=(Date.parse(endDate)-Date.parse(startDate))/DAY;
 if(days<0||days>90||endTime<=startTime)fail(400,'Interval out of range');
 const intervalWeeks=Number(input.intervalWeeks);if(!Number.isInteger(input.intervalWeeks)||intervalWeeks<1||intervalWeeks>4)fail(400,'Invalid week interval');
 if(!Array.isArray(input.weekdays)||!input.weekdays.length||input.weekdays.length>7||input.weekdays.some(x=>!Number.isInteger(x)||x<0||x>6)||new Set(input.weekdays).size!==input.weekdays.length)fail(400,'Invalid weekdays');
 const weekdays=(input.weekdays as number[]).slice().sort((a,b)=>a-b);
 if(!Array.isArray(input.exceptions)||input.exceptions.length>91)fail(400,'Invalid exceptions');
 const exceptions=(input.exceptions as unknown[]).map(x=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>k!=='date'&&k!=='reason'))fail(400,'Invalid exception');const e=x as Record<string,unknown>;return {date:calendarDay(e.date),reason:string(e.reason,'reason',120)}}).sort((a,b)=>a.date.localeCompare(b.date));
 if(exceptions.some(x=>x.date<startDate||x.date>endDate)||new Set(exceptions.map(x=>x.date)).size!==exceptions.length)fail(400,'Invalid exception date');
 return {classId,startDate,endDate,intervalWeeks,weekdays,startTime,endTime,exceptions};
}
type Rule=ReturnType<typeof parse>;
async function review(tx:Tx,c:Context,rule:Rule){
 await tx.query('SELECT agenda_lock($1,$2)',[c.tenantId,c.unitId]);
 const cls=(await tx.query('SELECT id,room_id,capacity FROM agenda_class WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[c.tenantId,c.unitId,rule.classId])).rows[0];if(!cls)fail(404,'Class not found');
 const rows=await tx.query('SELECT id,class_id,starts_at,ends_at,status FROM agenda_session WHERE tenant_id=$1 AND unit_id=$2 AND room_id=$3 AND starts_at<$5 AND ends_at>$4 ORDER BY starts_at,id',[c.tenantId,c.unitId,cls.room_id,new Date(rule.startDate+'T00:00:00-03:00').toISOString(),new Date(Date.parse(rule.endDate+'T00:00:00-03:00')+DAY).toISOString()]);
 const occurrences=[];const first=Date.parse(rule.startDate);const mondayOffset=(new Date(first).getUTCDay()+6)%7;
 for(let time=first;time<=Date.parse(rule.endDate);time+=DAY){const d=new Date(time),date=d.toISOString().slice(0,10);if(Math.floor(((time-first)/DAY+mondayOffset)/7)%rule.intervalWeeks!==0||!rule.weekdays.includes(d.getUTCDay()))continue;
 const startsAt=new Date(date+'T'+rule.startTime+':00-03:00').toISOString(),endsAt=new Date(date+'T'+rule.endTime+':00-03:00').toISOString();const start=Date.parse(startsAt),end=Date.parse(endsAt);
 const exception=rule.exceptions.find(x=>x.date===date);const exact=rows.rows.find(r=>r.class_id===rule.classId&&Date.parse(String(r.starts_at))===start&&Date.parse(String(r.ends_at))===end);const clash=rows.rows.find(r=>r.status==='scheduled'&&Date.parse(String(r.starts_at))<end&&Date.parse(String(r.ends_at))>start);
 const state=exception?'exception':exact?'preserved':start<=Date.now()?'past':clash?'conflict':'ready';occurrences.push({date,startsAt,endsAt,state,reason:exception?.reason??null,sessionId:exact?.id??clash?.id??null});}
 if(!occurrences.length)fail(400,'No occurrences in range');
 const ruleHash=digest(rule);return {synthetic:true,ruleHash,previewHash:digest({ruleHash,room:cls.room_id,capacity:cls.capacity,occurrences}),occurrences,canGenerate:occurrences.some(x=>x.state==='ready')&&!occurrences.some(x=>x.state==='conflict'||x.state==='past')};
}
async function generate(tx:Tx,c:Context,input:Record<string,unknown>){const rule=parse(input),result=await review(tx,c,rule);if(input.previewHash!==result.previewHash||!result.canGenerate)fail(409,'Review current calendar before generation');
 const id=randomUUID();await tx.query('INSERT INTO agenda_recurrence_batch(tenant_id,unit_id,id,class_id,rule,rule_hash) VALUES($1,$2,$3,$4,$5,$6)',[c.tenantId,c.unitId,id,rule.classId,JSON.stringify(rule),result.ruleHash]);const ids=[];
 for(const o of result.occurrences){if(o.state!=='ready')continue;const sessionId=randomUUID();await tx.query('INSERT INTO agenda_session(tenant_id,unit_id,id,class_id,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6)',[c.tenantId,c.unitId,sessionId,rule.classId,o.startsAt,o.endsAt]);await tx.query('INSERT INTO agenda_recurrence_occurrence(tenant_id,unit_id,batch_id,session_id) VALUES($1,$2,$3,$4)',[c.tenantId,c.unitId,id,sessionId]);ids.push(sessionId)}
 return {synthetic:true,batchId:id,sessionIds:ids,generated:ids.length};}
export function agendaRecurrenceRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams){if(id||action||query.size)fail(400,'Unexpected path or query');
 if(method==='GET'&&resource==='agendarecurrence-batches')return {write:false,fields:[],status:200,run:async(tx:Tx,c:Context)=>({synthetic:true,items:(await tx.query('SELECT b.id,b.class_id,b.rule,b.created_at,count(o.session_id)::int AS generated FROM agenda_recurrence_batch b LEFT JOIN agenda_recurrence_occurrence o ON (o.tenant_id,o.unit_id,o.batch_id)=(b.tenant_id,b.unit_id,b.id) WHERE b.tenant_id=$1 AND b.unit_id=$2 GROUP BY b.id,b.tenant_id ORDER BY b.created_at DESC LIMIT 100',[c.tenantId,c.unitId])).rows})};
 if(method==='POST'&&resource==='agendarecurrence-preview')return {write:true,fields,status:200,run:(tx:Tx,c:Context,input:Record<string,unknown>)=>review(tx,c,parse(input))};
 if(method==='POST'&&resource==='agendarecurrence-generate')return {write:true,fields:[...fields,'previewHash'],status:201,run:generate};return null;}
