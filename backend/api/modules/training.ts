import {randomUUID} from 'node:crypto';
import type {Tx,Context} from '../domain.ts';
import {fail,object,string,uuid} from '../http.ts';
type Row=Record<string,any>;
export const trainingKinds=new Set(['training-exercises','training-workouts','training-sessions','training-assessments','training-assignments']);
export function trainingFields(resource:string,action?:string){
 if(resource==='training-workouts'&&!action)return ['studentId','name','items','instructorId'];
 if(resource==='training-sessions'&&!action)return ['workoutId'];
 if(resource==='training-sessions'&&action==='sets')return ['itemId','setIndex','reps','loadGrams','outcome'];
 if(resource==='training-sessions'&&action==='finish')return [];
 if(resource==='training-assessments'&&!action)return ['studentId','metric','value'];
 fail(404,'Training command unavailable');
}
const names:Record<string,string>={'training-workouts':'training_workout','training-sessions':'training_session','training-assessments':'training_assessment','training-assignments':'training_assignment'};
const found=(r:Row[])=>r[0]??fail(404,'Training record not found');
const date=(v:unknown)=>v instanceof Date?v.toISOString():String(v);
const base=(r:Row)=>({id:r.id,unitId:r.unit_id,tenantId:r.tenant_id,synthetic:true});
const item=(r:Row)=>({...base(r),workoutId:r.workout_id,exerciseCode:r.exercise_code,position:r.position,sets:r.target_sets,reps:r.target_reps,restSeconds:r.rest_seconds});
const set=(r:Row)=>({...base(r),sessionId:r.session_id,itemId:r.item_id,setIndex:r.set_index,reps:r.reps,loadGrams:r.load_grams,outcome:r.outcome,createdAt:date(r.created_at)});
function view(resource:string,r:Row){
 if(resource==='training-workouts')return {...base(r),studentId:r.student_id,name:r.name,authoredBy:r.authored_by,createdAt:date(r.created_at)};
 if(resource==='training-sessions')return {...base(r),studentId:r.student_id,workoutId:r.workout_id,status:r.status,startedAt:date(r.started_at),finishedAt:r.finished_at?date(r.finished_at):null};
 if(resource==='training-assessments')return {...base(r),studentId:r.student_id,metric:r.metric,value:r.value,recordedAt:date(r.created_at)};
 if(resource==='training-assignments')return {...base(r),studentId:r.student_id,workoutId:r.workout_id,instructorId:r.instructor_id,createdAt:date(r.created_at)};
 fail(404,'Training resource unavailable');
}
async function owner(tx:Tx,c:Context){if(!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",[c.tenantId,c.unitId])).rows[0]?.allowed)fail(403,'Only fixture owner may manage training');}
async function rows(tx:Tx,c:Context,table:string,id?:string){
 return (await tx.query('SELECT * FROM '+table+' WHERE tenant_id=$1 AND unit_id=$2'+(id?' AND id=$3':'')+' ORDER BY id LIMIT 100',id?[c.tenantId,c.unitId,id]:[c.tenantId,c.unitId])).rows;
}
export async function trainingList(tx:Tx,c:Context,resource:string){
 await owner(tx,c);
 if(resource==='training-exercises')return {items:(await tx.query('SELECT code,name,category,description FROM training_exercise_catalog ORDER BY name')).rows,synthetic:true};
 const table=names[resource];if(!table)fail(404,'Training resource unavailable');
 return {items:(await rows(tx,c,table)).map(r=>view(resource,r)),synthetic:true};
}
export async function trainingGet(tx:Tx,c:Context,resource:string,id:string){
 await owner(tx,c);uuid(id,'id');
 const table=names[resource];if(!table)fail(404,'Training resource unavailable');
 const r=found(await rows(tx,c,table,id)),v=view(resource,r);
 if(resource==='training-workouts')return {...v,items:(await tx.query('SELECT * FROM training_workout_item WHERE tenant_id=$1 AND unit_id=$2 AND workout_id=$3 ORDER BY position',[c.tenantId,c.unitId,id])).rows.map(item)};
 if(resource==='training-sessions'){
 const sets=(await tx.query('SELECT * FROM training_set WHERE tenant_id=$1 AND unit_id=$2 AND session_id=$3 ORDER BY item_id,set_index',[c.tenantId,c.unitId,id])).rows.map(set);
 const target=(await tx.query('SELECT coalesce(sum(target_sets),0)::integer AS total FROM training_workout_item WHERE tenant_id=$1 AND unit_id=$2 AND workout_id=$3',[c.tenantId,c.unitId,r.workout_id])).rows[0]?.total??0;
 return {...v,sets,summary:{prescribedSets:target,completedSets:sets.filter(x=>x.outcome==='completed').length,skippedSets:sets.filter(x=>x.outcome==='skipped').length,unrecordedSets:target-sets.length}};
 }
 return v;
}
const int=(v:unknown,label:string,min:number,max:number)=>{if(!Number.isInteger(v)||Number(v)<min||Number(v)>max)fail(400,'Invalid '+label);return Number(v)};
async function activeStudent(tx:Tx,c:Context,id:string){const r=(await tx.query('SELECT s.id,s.status FROM student s JOIN student_unit u ON u.tenant_id=s.tenant_id AND u.student_id=s.id WHERE s.tenant_id=$1 AND u.unit_id=$2 AND s.id=$3',[c.tenantId,c.unitId,id])).rows[0];if(!r||r.status!=='registered')fail(404,'Student not available in unit')}
const metricLimits:Record<string,[number,number]>={body_mass_grams:[1000,500000],height_mm:[200,2600],duration_seconds:[1,86400]};
export async function trainingCommand(tx:Tx,c:Context,resource:string,id:string|undefined,action:string|undefined,input:Record<string,unknown>){
 await owner(tx,c);object(input,trainingFields(resource,action));
 const created=randomUUID(),scope=[c.tenantId,c.unitId];
 if(resource==='training-workouts'&&!action&&!id){
  const studentId=uuid(input.studentId,'studentId');await activeStudent(tx,c,studentId);const name=string(input.name,'name',120);
  if(!/^Treino (Demo|Exemplo|Demonstração)(?:\s|$)/iu.test(name))fail(400,'Use a synthetic workout name');
  if(!Array.isArray(input.items)||input.items.length<1||input.items.length>30)fail(400,'Include between 1 and 30 exercise items');
  const items=(input.items as unknown[]).map(v=>{const x=object(v,['exerciseCode','sets','reps','restSeconds']);return {exerciseCode:string(x.exerciseCode,'exerciseCode',40),sets:int(x.sets,'sets',1,20),reps:int(x.reps,'reps',1,100),rest:int(x.restSeconds,'restSeconds',0,3600)}});
  const codes=new Set((await tx.query('SELECT code FROM training_exercise_catalog')).rows.map(r=>r.code));if(items.some(x=>!codes.has(x.exerciseCode)))fail(400,'Unknown exercise code');
  const instructor=input.instructorId==null?null:uuid(input.instructorId,'instructorId');
  if(instructor&&!(await tx.query('SELECT principal_id FROM team_principal WHERE tenant_id=$1 AND principal_id=$2',[c.tenantId,instructor])).rows.length)fail(404,'Instructor reference not found');
  await tx.query('INSERT INTO training_workout(tenant_id,id,unit_id,student_id,name,authored_by) VALUES($1,$2,$3,$4,$5,$6)',[c.tenantId,created,c.unitId,studentId,name,c.actorId]);
  for(let i=0;i<items.length;i++){const x=items[i];await tx.query('INSERT INTO training_workout_item(tenant_id,id,unit_id,workout_id,exercise_code,position,target_sets,target_reps,rest_seconds) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[c.tenantId,randomUUID(),c.unitId,created,x.exerciseCode,i+1,x.sets,x.reps,x.rest]);}
  await tx.query('INSERT INTO training_assignment(tenant_id,id,unit_id,student_id,workout_id,instructor_id) VALUES($1,$2,$3,$4,$5,$6)',[c.tenantId,randomUUID(),c.unitId,studentId,created,instructor]);
  return trainingGet(tx,c,resource,created);
 }
 if(resource==='training-sessions'&&!id&&!action){
  const workoutId=uuid(input.workoutId,'workoutId'),w=found(await rows(tx,c,'training_workout',workoutId));await activeStudent(tx,c,w.student_id);
  await tx.query('INSERT INTO training_session(tenant_id,id,unit_id,student_id,workout_id) VALUES($1,$2,$3,$4,$5)',[c.tenantId,created,c.unitId,w.student_id,workoutId]);return trainingGet(tx,c,resource,created);
 }
 if(resource==='training-sessions'&&id&&action==='sets'){
  uuid(id,'id');const s=found(await rows(tx,c,'training_session',id));await activeStudent(tx,c,s.student_id);
  if(s.status!=='open')fail(409,'Session already finished');
  const itemId=uuid(input.itemId,'itemId'),it=found((await tx.query('SELECT * FROM training_workout_item WHERE tenant_id=$1 AND unit_id=$2 AND workout_id=$3 AND id=$4',[...scope,s.workout_id,itemId])).rows);
  const setIndex=int(input.setIndex,'setIndex',1,it.target_sets),reps=int(input.reps,'reps',0,200),loadGrams=int(input.loadGrams,'loadGrams',0,500000),outcome=input.outcome;
  if(outcome!=='completed'&&outcome!=='skipped'||outcome==='completed'&&reps===0||outcome==='skipped'&&(reps!==0||loadGrams!==0))fail(400,'Invalid set outcome');
  await tx.query('INSERT INTO training_set(tenant_id,id,unit_id,workout_id,session_id,item_id,set_index,reps,load_grams,outcome) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[c.tenantId,created,c.unitId,s.workout_id,id,itemId,setIndex,reps,loadGrams,outcome]);return trainingGet(tx,c,resource,id);
 }
 if(resource==='training-sessions'&&id&&action==='finish'){
  uuid(id,'id');const s=found(await rows(tx,c,'training_session',id));if(s.status!=='open')fail(409,'Session already finished');await tx.query("UPDATE training_session SET status='finished',finished_at=clock_timestamp() WHERE tenant_id=$1 AND unit_id=$2 AND id=$3",[...scope,id]);return trainingGet(tx,c,resource,id);
 }
 if(resource==='training-assessments'&&!id&&!action){
  const studentId=uuid(input.studentId,'studentId');await activeStudent(tx,c,studentId);const metric=string(input.metric,'metric',40),limits=metricLimits[metric];if(!limits)fail(400,'Unknown synthetic metric');const value=int(input.value,'value',limits[0],limits[1]);
  await tx.query('INSERT INTO training_assessment(tenant_id,id,unit_id,student_id,metric,value,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[c.tenantId,created,c.unitId,studentId,metric,value,c.actorId]);return trainingGet(tx,c,resource,created);
 }
 fail(404,'Training command unavailable');
}
