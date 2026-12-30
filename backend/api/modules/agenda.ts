import {randomUUID} from 'node:crypto';
import {fail,string,uuid} from '../http.ts';
import type {Context,Tx,Row} from '../domain.ts';
const resources={'agenda-modalities':'agenda_modality','agenda-rooms':'agenda_room','agenda-classes':'agenda_class','agenda-sessions':'agenda_session','agenda-reservations':'agenda_reservation'} as const;
export const agendaKinds=new Set(Object.keys(resources));
export const agendaFields:Record<string,string[]>={'agenda-modalities':['name'],'agenda-rooms':['name','capacity'],'agenda-classes':['name','modalityId','roomId','capacity','coverageRequired','creditRequired'],'agenda-sessions':['classId','startsAt','endsAt'],'agenda-reservations':['sessionId','studentId']};
export const agendaActionFields:Record<string,string[]>={cancel:[],attendance:['state']};
const table=(r:string)=>resources[r as keyof typeof resources]??fail(404,'Unknown agenda resource');
const required=(rows:Row[])=>rows[0]??fail(404,'Agenda record not found');
const positive=(x:unknown)=>{if(!Number.isSafeInteger(x)||Number(x)<1||Number(x)>1000)fail(400,'Invalid capacity');return Number(x)};
const instant=(x:unknown)=>{const s=string(x,'timestamp',30);if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString()!==(s.includes('.')?s:s.replace('Z','.000Z')))fail(400,'UTC timestamp required');return s};
const date=(x:unknown)=>x instanceof Date?x.toISOString():String(x);
function serialize(r:Row){const x:Row={id:r.id,unitId:r.unit_id,tenantId:r.tenant_id,createdAt:date(r.created_at)};
 for(const [db,js] of Object.entries({name:'name',capacity:'capacity',modality_id:'modalityId',room_id:'roomId',class_id:'classId',session_id:'sessionId',student_id:'studentId',state:'state',status:'status',attendance:'attendance',coverage_required:'coverageRequired',credit_required:'creditRequired'})){if(r[db]!==undefined)x[js]=r[db]}
 for(const [db,js] of Object.entries({starts_at:'startsAt',ends_at:'endsAt',attendance_at:'attendanceAt'})){if(r[db]!==undefined)x[js]=r[db]===null?null:date(r[db])}
 return x;
}
async function authorize(tx:Tx,c:Context,key:string){if(!(await tx.query('SELECT can_unit($1,$2,$3) AS allowed',[c.tenantId,c.unitId,key])).rows[0]?.allowed)fail(403,'Agenda action unavailable for fixture role')}
// Call before idempotency lookup so stale permissions cannot replay a write.
export async function agendaAuthorize(tx:Tx,c:Context,r:string,write:boolean){
 if(!agendaKinds.has(r))fail(404,'Unknown agenda resource');
 await authorize(tx,c,write?(r==='agenda-reservations'?'enrollment.write':'identity.link'):'read');
}
async function lock(tx:Tx,c:Context){await tx.query('SELECT agenda_lock($1,$2)',[c.tenantId,c.unitId])}
async function getRaw(tx:Tx,c:Context,r:string,id:string){return required((await tx.query(`SELECT * FROM ${table(r)} WHERE tenant_id=$1 AND unit_id=$2 AND id=$3`,[c.tenantId,c.unitId,id])).rows)}
export async function agendaRead(tx:Tx,c:Context,r:string,id?:string){
 await authorize(tx,c,'read');
 if(id)return serialize(await getRaw(tx,c,r,uuid(id,'id')));
 const order=r==='agenda-sessions'?'starts_at,id':'created_at,id';
 const rows=(await tx.query(`SELECT * FROM ${table(r)} WHERE tenant_id=$1 AND unit_id=$2 ORDER BY ${order} LIMIT 1001`,[c.tenantId,c.unitId])).rows;
 if(rows.length>1000)fail(409,'Fixture list exceeds local maximum');
 return {items:rows.map(serialize),page:{nextCursor:null},synthetic:true};
}
export async function agendaCreate(tx:Tx,c:Context,r:string,input:Record<string,unknown>){
 await agendaAuthorize(tx,c,r,true);await lock(tx,c);
 const id=randomUUID(),base=[c.tenantId,c.unitId,id];let row:Row;
 switch(r){
 case 'agenda-modalities':row=required((await tx.query('INSERT INTO agenda_modality(tenant_id,unit_id,id,name) VALUES($1,$2,$3,$4) RETURNING *',[...base,string(input.name,'name',120)])).rows);break;
 case 'agenda-rooms':row=required((await tx.query('INSERT INTO agenda_room(tenant_id,unit_id,id,name,capacity) VALUES($1,$2,$3,$4,$5) RETURNING *',[...base,string(input.name,'name',120),positive(input.capacity)])).rows);break;
 case 'agenda-classes':{if(input.creditRequired!==undefined&&typeof input.creditRequired!=='boolean'||input.creditRequired===true&&input.coverageRequired!==true)fail(400,'Credit sessions require explicit coverage policy');if(input.coverageRequired!==undefined&&typeof input.coverageRequired!=='boolean')fail(400,'Explicit boolean coverage requirement expected');const modality=uuid(input.modalityId,'modalityId'),room=uuid(input.roomId,'roomId'),cap=positive(input.capacity);await getRaw(tx,c,'agenda-modalities',modality);const rr=await getRaw(tx,c,'agenda-rooms',room);if(cap>Number(rr.capacity))fail(409,'Class capacity exceeds room');row=required((await tx.query('INSERT INTO agenda_class(tenant_id,unit_id,id,name,modality_id,room_id,capacity,coverage_required,credit_required) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[...base,string(input.name,'name',120),modality,room,cap,input.coverageRequired===true,input.creditRequired===true])).rows);break;}
 case 'agenda-sessions':{const cls=uuid(input.classId,'classId'),start=instant(input.startsAt),end=instant(input.endsAt);await getRaw(tx,c,'agenda-classes',cls);if(Date.parse(start)<=Date.now()||Date.parse(end)<=Date.parse(start)||Date.parse(end)-Date.parse(start)>86400000)fail(400,'Invalid session interval');row=required((await tx.query('INSERT INTO agenda_session(tenant_id,unit_id,id,class_id,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[...base,cls,start,end])).rows);break;}
 case 'agenda-reservations':{const session=uuid(input.sessionId,'sessionId'),student=uuid(input.studentId,'studentId');const s=await getRaw(tx,c,'agenda-sessions',session);if(s.status!=='scheduled'||Date.parse(date(s.starts_at))<=Date.now())fail(409,'Session not bookable');if(!(await tx.query('SELECT 1 FROM student_unit WHERE tenant_id=$1 AND unit_id=$2 AND student_id=$3',[c.tenantId,c.unitId,student])).rows.length)fail(404,'Student not registered in unit');if(s.coverage_required&&!(await tx.query('SELECT agenda_contract_coverage($1,$2,$3,$4) AS eligible',[c.tenantId,c.unitId,student,session])).rows[0]?.eligible)fail(409,'Contract coverage required for reservation');if(s.credit_required&&!(await tx.query('SELECT agenda_credit_candidate($1,$2,$3,$4) IS NOT NULL AS eligible',[c.tenantId,c.unitId,student,session])).rows[0]?.eligible)fail(409,'Class credit required for reservation');row=required((await tx.query('INSERT INTO agenda_reservation(tenant_id,unit_id,id,session_id,student_id) VALUES($1,$2,$3,$4,$5) RETURNING *',[...base,session,student])).rows);break;}
 default:fail(404,'Unknown agenda resource');
 }
 return serialize(row!);
}
export async function agendaAction(tx:Tx,c:Context,r:string,id:string,action:string,input:Record<string,unknown>){
 await agendaAuthorize(tx,c,r,true);await lock(tx,c);id=uuid(id,'id');const old=await getRaw(tx,c,r,id);let row:Row;
 if(r==='agenda-sessions'&&action==='cancel'){
 if(old.status==='cancelled')return serialize(old);row=required((await tx.query("UPDATE agenda_session SET status='cancelled' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 RETURNING *",[c.tenantId,c.unitId,id])).rows);
 }else if(r==='agenda-reservations'&&action==='cancel'){
 if(old.state==='cancelled')return serialize(old);row=required((await tx.query("UPDATE agenda_reservation SET state='cancelled' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 RETURNING *",[c.tenantId,c.unitId,id])).rows);
 }else if(r==='agenda-reservations'&&action==='attendance'){
 if(!['present','absent'].includes(String(input.state)))fail(400,'Invalid synthetic attendance');
 if(old.attendance===input.state)return serialize(old);if(old.attendance!=='unrecorded'||old.state!=='booked')fail(409,'Attendance transition unavailable');
 row=required((await tx.query('UPDATE agenda_reservation SET attendance=$4 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 RETURNING *',[c.tenantId,c.unitId,id,input.state])).rows);
 }else fail(404,'Unsupported agenda action');return serialize(row!);
}
