// Local CRM only; does not send messages or create students/memberships/payments.
import {randomUUID} from "node:crypto";
import type {Context,Tx,Row} from "../domain.ts";
import {fail,string,uuid} from "../http.ts";
export const crmKinds=new Set(["crm-leads","crm-opportunities","crm-tasks","crm-activities","crm-metrics"]);
export const crmFields:Record<string,string[]>={"crm-leads":["name","origin"],"crm-opportunities":["leadId","title"],"crm-tasks":["opportunityId","title","dueAt"]};
export const crmActionFields:Record<string,string[]>={"crm-opportunities.stage":["stage"],"crm-opportunities.convert":["studentId"],"crm-tasks.complete":[]};
const origins=new Set(["walk_in","referral","website","social","other"]);
const taskKinds=new Set(["initial_contact","follow_up","visit","negotiation","retention"]);
const transitions:Record<string,string[]>={new:["contacted","lost"],contacted:["qualified","lost"],qualified:["proposal","lost"],proposal:["qualified","lost"],lost:[],won:[]};
const date=(v:unknown)=>v instanceof Date?v.toISOString():String(v);
const base=(r:Row)=>({id:r.id,tenantId:r.tenant_id,unitId:r.unit_id,createdAt:date(r.created_at)});
const lead=(r:Row)=>({...base(r),name:r.name,origin:r.origin,studentId:r.student_id});
const opportunity=(r:Row)=>({...base(r),leadId:r.lead_id,title:r.title,stage:r.stage,studentId:r.student_id,closedAt:r.closed_at?date(r.closed_at):null});
const task=(r:Row)=>({...base(r),opportunityId:r.opportunity_id,title:r.title,dueAt:date(r.due_at),status:r.status,completedAt:r.completed_at?date(r.completed_at):null});
const activity=(r:Row)=>({id:r.id,tenantId:r.tenant_id,unitId:r.unit_id,entityType:r.entity_type,entityId:r.entity_id,action:r.action,previousStage:r.previous_stage,currentStage:r.current_stage,actorId:r.actor_id,occurredAt:date(r.occurred_at)});
const tables:Record<string,string>={"crm-leads":"crm_lead","crm-opportunities":"crm_opportunity","crm-tasks":"crm_task","crm-activities":"crm_activity"};
const serial:Record<string,(r:Row)=>Row>={"crm-leads":lead,"crm-opportunities":opportunity,"crm-tasks":task,"crm-activities":activity};
const required=(rows:Row[])=>rows[0]??fail(404,"CRM record not found in scope");
const ids=(c:Context)=>[c.tenantId,c.unitId];
async function authorized(tx:Tx,c:Context){if(!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",ids(c))).rows[0]?.allowed)fail(403,"CRM local owner permission required")}
async function getRow(tx:Tx,c:Context,key:string,id:string){return required((await tx.query("SELECT * FROM "+tables[key]+" WHERE tenant_id=$1 AND unit_id=$2 AND id=$3",[...ids(c),id])).rows)}
export async function crmList(tx:Tx,c:Context,resource:string){
 await authorized(tx,c);
 if(resource==="crm-metrics"){
  const raw=required((await tx.query(`SELECT
   (SELECT count(*) FROM crm_lead WHERE tenant_id=$1 AND unit_id=$2) AS leads,
   (SELECT count(*) FROM crm_opportunity WHERE tenant_id=$1 AND unit_id=$2) AS opportunities,
   (SELECT count(*) FROM crm_opportunity WHERE tenant_id=$1 AND unit_id=$2 AND stage NOT IN('won','lost')) AS open,
   (SELECT count(*) FROM crm_opportunity WHERE tenant_id=$1 AND unit_id=$2 AND stage='won') AS won,
   (SELECT count(*) FROM crm_opportunity WHERE tenant_id=$1 AND unit_id=$2 AND stage='lost') AS lost,
   (SELECT count(*) FROM crm_task WHERE tenant_id=$1 AND unit_id=$2 AND status='planned') AS planned,
   (SELECT count(*) FROM crm_task WHERE tenant_id=$1 AND unit_id=$2 AND status='planned' AND due_at<now()) AS overdue,
   (SELECT count(*) FROM crm_task WHERE tenant_id=$1 AND unit_id=$2 AND status='completed') AS completed
  `,ids(c))).rows);
  const metrics=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,Number(v)]));
  const stageRows=(await tx.query("SELECT stage,count(*) AS count FROM crm_opportunity WHERE tenant_id=$1 AND unit_id=$2 GROUP BY stage",ids(c))).rows;
  const originRows=(await tx.query("SELECT origin,count(*) AS count FROM crm_lead WHERE tenant_id=$1 AND unit_id=$2 GROUP BY origin",ids(c))).rows;
  const byStage=Object.fromEntries(stageRows.map(r=>[r.stage,Number(r.count)])),byOrigin=Object.fromEntries(originRows.map(r=>[r.origin,Number(r.count)]));
  return {...metrics,byStage,byOrigin,conversion:metrics.won+metrics.lost?metrics.won/(metrics.won+metrics.lost):null,definition:"won / (won + lost); all recorded opportunities; unit scope",synthetic:true};
 }
 if(!Object.hasOwn(tables,resource))fail(404,"CRM route not available");
 const order=resource==="crm-activities"?"occurred_at DESC,id DESC":"created_at DESC,id DESC";
 const rows=(await tx.query("SELECT * FROM "+tables[resource]+" WHERE tenant_id=$1 AND unit_id=$2 ORDER BY "+order+" LIMIT 101",ids(c))).rows;
 return {items:rows.slice(0,100).map(serial[resource]),page:{nextCursor:null,truncated:rows.length>100}};
}
export async function crmCreate(tx:Tx,c:Context,resource:string,input:Record<string,unknown>){
 await authorized(tx,c);
 const id=randomUUID();
 if(resource==="crm-leads"){
  const name=string(input.name,"name",120),origin=string(input.origin,"origin",20);
  if(!/^Lead (Exemplo|Demo|Demonstração)( [\p{L}\p{N} .-]{1,90})?$/u.test(name)||!origins.has(origin))fail(400,"Use a synthetic lead name and valid origin");
  return lead(required((await tx.query("INSERT INTO crm_lead(tenant_id,unit_id,id,name,origin) VALUES($1,$2,$3,$4,$5) RETURNING *",[...ids(c),id,name,origin])).rows));
 }
 if(resource==="crm-opportunities"){
  const leadId=uuid(input.leadId,"leadId"),title=string(input.title,"title",100);
  if(!/^Oportunidade (Exemplo|Demo|Demonstração)( [\p{L}\p{N} .-]{1,70})?$/u.test(title))fail(400,"Use a synthetic opportunity title");
  await getRow(tx,c,"crm-leads",leadId);
  return opportunity(required((await tx.query("INSERT INTO crm_opportunity(tenant_id,unit_id,id,lead_id,title) VALUES($1,$2,$3,$4,$5) RETURNING *",[...ids(c),id,leadId,title])).rows));
 }
 if(resource==="crm-tasks"){
  const opportunityId=uuid(input.opportunityId,"opportunityId"),title=string(input.title,"title",30),dueAt=string(input.dueAt,"dueAt",30);
  if(!taskKinds.has(title)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(dueAt)||!Number.isFinite(Date.parse(dueAt)))fail(400,"Invalid planned task kind or UTC date");
  const due=new Date(dueAt),now=Date.now();if(due.toISOString()!==(dueAt.includes(".")?dueAt:dueAt.replace("Z",".000Z")))fail(400,"Invalid task calendar date");if(due.getTime()<now-60000||due.getTime()>now+366*86400000)fail(400,"Task date outside local planning interval");
  const opp=await getRow(tx,c,"crm-opportunities",opportunityId);if(["won","lost"].includes(opp.stage))fail(409,"Opportunity closed");
  return task(required((await tx.query("INSERT INTO crm_task(tenant_id,unit_id,id,opportunity_id,title,due_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",[...ids(c),id,opportunityId,title,due.toISOString()])).rows));
 }
 fail(404,"CRM command not available");
}
export async function crmAction(tx:Tx,c:Context,resource:string,id:string,action:string,input:Record<string,unknown>){
 await authorized(tx,c);
 if(!Object.hasOwn(crmActionFields,resource+"."+action))fail(404,"CRM action unavailable");
 const old=await getRow(tx,c,resource,id);
 if(resource==="crm-opportunities"&&action==="stage"){
  const stage=string(input.stage,"stage",20);if(!transitions[old.stage]?.includes(stage))fail(409,"Invalid stage transition");
  return opportunity(required((await tx.query("UPDATE crm_opportunity SET stage=$4 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND stage=$5 RETURNING *",[...ids(c),id,stage,old.stage])).rows));
 }
 if(resource==="crm-opportunities"&&action==="convert"){
  if(!["qualified","proposal"].includes(old.stage))fail(409,"Qualify opportunity before converting");
  const studentId=uuid(input.studentId,"studentId");
  const student=required((await tx.query("SELECT id FROM student WHERE tenant_id=$1 AND home_unit_id=$2 AND id=$3 AND status='registered'",[...ids(c),studentId])).rows);
  const linked=await getRow(tx,c,"crm-leads",old.lead_id);
  if(linked.student_id&&linked.student_id!==student.id)fail(409,"Lead already linked to a different student");
  if(!linked.student_id)required((await tx.query("UPDATE crm_lead SET student_id=$4 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND student_id IS NULL RETURNING *",[...ids(c),linked.id,studentId])).rows);
  return opportunity(required((await tx.query("UPDATE crm_opportunity SET stage='won',student_id=$4 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND stage=$5 RETURNING *",[...ids(c),id,studentId,old.stage])).rows));
 }
 if(resource==="crm-tasks"&&action==="complete"){
  if(old.status!=="planned")fail(409,"Task already completed");
  return task(required((await tx.query("UPDATE crm_task SET status='completed' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND status='planned' RETURNING *",[...ids(c),id])).rows));
 }
 fail(404,"CRM action unavailable");
}
