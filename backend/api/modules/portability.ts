// Export of local synthetic fixture state. No external data sources, personal
// names/contact fields, health values, secrets, auth subjects or deletion.
import {createHash} from 'node:crypto';
import type {Tx,Context,Row} from '../domain.ts';
import type {ModuleCommand} from '../module-router.ts';
import {fail} from '../http.ts';
export const portabilityResources=new Set(['portability-exports','portability-import-report']);
const spec={
 // Only unit-specific student membership and identity, never other-unit profile.
 students:{table:'student_unit su JOIN student s ON (s.tenant_id,s.id)=(su.tenant_id,su.student_id)',scope:'su',fields:'s.id, s.status, s.version, s.access_blocked, (s.home_unit_id=su.unit_id) AS home_here',order:'s.id'},
 plans:{table:'plan p',scope:'p',fields:'p.id,p.amount_minor,p.currency,p.period,p.status,p.version,p.contract_type,p.max_enrollments,p.entry_limit,p.entry_period,p.schedule_days,p.schedule_start,p.schedule_end,p.created_at,p.updated_at',order:'p.id'},
 enrollments:{table:'enrollment e',scope:'e',fields:'e.id,e.student_id,e.plan_id,e.status,e.plan_version,e.amount_minor_snapshot,e.period_snapshot,e.contract_type_snapshot,e.capacity_snapshot,e.entry_limit_snapshot,e.entry_period_snapshot,e.schedule_days_snapshot,e.schedule_start_snapshot,e.schedule_end_snapshot,e.starts_on,e.ends_on,e.version,e.created_at,e.updated_at',order:'e.id'},
 contracts:{table:'contract c',scope:'c',fields:'c.id,c.enrollment_id,c.template_version,c.version,c.status,c.signed_at,c.created_at,c.updated_at',order:'c.id'},
 invoices:{table:'invoice i',scope:'i',fields:'i.id,i.enrollment_id,i.amount_minor,i.currency,i.due_on,i.status,i.version,i.created_at,i.updated_at',order:'i.id'},
 entitlements:{table:'entitlement e',scope:'e',fields:'e.id,e.enrollment_id,e.invoice_id,e.valid_from,e.valid_until,e.status,e.version',order:'e.id'},
 payments:{table:'payment p',scope:'p',fields:'p.id,p.invoice_id,p.amount_minor,p.currency,p.status,p.version,p.created_at,p.updated_at',order:'p.id'},
 crm_leads:{table:'crm_lead l',scope:'l',fields:'l.id,l.origin,l.student_id,l.created_at',order:'l.id'},
 crm_opportunities:{table:'crm_opportunity o',scope:'o',fields:'o.id,o.lead_id,o.stage,o.student_id,o.closed_at,o.created_at',order:'o.id'},
 crm_tasks:{table:'crm_task t',scope:'t',fields:'t.id,t.opportunity_id,t.title,t.due_at,t.status,t.completed_at,t.created_at',order:'t.id'},
 crm_activities:{table:'crm_activity a',scope:'a',fields:'a.id,a.entity_type,a.entity_id,a.action,a.previous_stage,a.current_stage,a.occurred_at',order:'a.id'},
 agenda_modalities:{table:'agenda_modality m',scope:'m',fields:'m.id,m.created_at',order:'m.id'},
 agenda_rooms:{table:'agenda_room r',scope:'r',fields:'r.id,r.capacity,r.created_at',order:'r.id'},
 agenda_classes:{table:'agenda_class c',scope:'c',fields:'c.id,c.modality_id,c.room_id,c.capacity,c.created_at',order:'c.id'},
 agenda_sessions:{table:'agenda_session s',scope:'s',fields:'s.id,s.class_id,s.room_id,s.capacity,s.starts_at,s.ends_at,s.status,s.created_at',order:'s.id'},
 agenda_reservations:{table:'agenda_reservation r',scope:'r',fields:'r.id,r.session_id,r.student_id,r.state,r.attendance,r.created_at,r.attendance_at',order:'r.id'},
 training_workouts:{table:'training_workout w',scope:'w',fields:'w.id,w.student_id,w.created_at',order:'w.id'},
 training_items:{table:'training_workout_item i',scope:'i',fields:'i.id,i.workout_id,i.exercise_code,i.position,i.target_sets,i.target_reps,i.rest_seconds,i.created_at',order:'i.id'},
 training_assignments:{table:'training_assignment a',scope:'a',fields:'a.id,a.student_id,a.workout_id,a.created_at',order:'a.id'},
 training_sessions:{table:'training_session s',scope:'s',fields:'s.id,s.student_id,s.workout_id,s.status,s.started_at,s.finished_at',order:'s.id'},
 training_sets:{table:'training_set s',scope:'s',fields:'s.id,s.workout_id,s.session_id,s.item_id,s.set_index,s.reps,s.outcome,s.created_at',order:'s.id'},
 inventory_products:{table:'inventory_product p',scope:'p',fields:'p.id,p.cost_minor,p.price_minor,p.created_at',order:'p.id'},
 inventory_movements:{table:'inventory_movement m',scope:'m',fields:'m.id,m.product_id,m.kind,m.quantity,m.cost_minor,m.price_minor,m.reverses_id,m.created_at',order:'m.id'},
 import_batches:{table:'import_batch_local b',scope:'b',fields:'b.id,b.status,b.created_at,b.committed_at,jsonb_array_length(b.rows_data) AS input_count',order:'b.id'},
 import_items:{table:'import_item_local i',scope:'i',fields:'i.id,i.batch_id,i.student_id,i.line_index',order:'i.id'}
} as const;
const ROW_LIMIT=200, PACKAGE_LIMIT=1_500_000;
const sha=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const fieldsFor=(fields:string)=>fields.split(',').map(field=>field.trim().split(/\s+AS\s+/i).at(-1)!.split('.').at(-1)!);
const columnsFor=(entity:keyof typeof spec)=>fieldsFor(spec[entity].fields);
// Conservative spreadsheet safety: protect formula metacharacters, leading
// control characters, or whitespace followed by a metacharacter. Quote all
// cells; double embedded quotes, never evaluate the value.
export function csvCell(value:unknown):string {
 let text=value==null?'':typeof value==='object'?JSON.stringify(value):String(value);
 if(typeof value==='string'&&(/^[\s\u0000-\u001f\u007f]*[=+\-@]/u.test(text)||/^[\t\r\n\u0000-\u001f\u007f]/u.test(text)))text="'"+text;
 return '"'+text.replace(/"/g,'""')+'"';
}
export function makeCsv(columns:string[],rows:Row[]):string {
 return [columns.map(csvCell).join(','),...rows.map(r=>columns.map(c=>csvCell(r[c])).join(','))].join('\r\n')+'\r\n';
}
async function authorize(tx:Tx,c:Context) {
 if(process.env.NODE_ENV==='production')fail(403,'Local synthetic export only');
 if(!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",[c.tenantId,c.unitId])).rows[0]?.allowed)fail(403,'Only fixture owner may export');
}
// A single SELECT statement gives a coherent READ COMMITTED snapshot across
// entities; never assemble separate SELECT results from different snapshots.
// Limit+1 proves overflow; no "successful" silently truncated export.
const snapshotSql='SELECT clock_timestamp() AS snapshot_at,'+Object.entries(spec).map(([entity,d])=>
 '(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id),\'[]\'::jsonb) FROM (SELECT '+d.fields+' FROM '+d.table+
 ' WHERE '+d.scope+'.tenant_id=$1 AND '+d.scope+'.unit_id=$2 ORDER BY '+d.order+' LIMIT '+(ROW_LIMIT+1)+') q) AS '+entity).join(',');
export async function exportLocal(tx:Tx,c:Context,input:Record<string,unknown>){
 await authorize(tx,c);
 if(input.format!=='json'&&input.format!=='csv')fail(400,'Choose json or csv');
 const format=input.format as 'json'|'csv';
 const snapshot=(await tx.query(snapshotSql,[c.tenantId,c.unitId])).rows[0];
 const files:Record<string,string>={};const entities:Record<string,{count:number;filename:string;sha256:string;columns:string[]}>={};
 for(const entity of Object.keys(spec) as (keyof typeof spec)[]){
  const raw=snapshot[entity];const incoming=typeof raw==='string'?JSON.parse(raw):raw;
  if(!Array.isArray(incoming))fail(409,'Snapshot data unavailable');
  if(incoming.length>ROW_LIMIT)fail(409,'Local export exceeds entity limit; no partial package generated');
  const columns=columnsFor(entity);
  const records=incoming.map((r:Row)=>Object.fromEntries(columns.map(k=>[k,r[k]??null])));
  const filename=entity+'.'+format,content=format==='json'?JSON.stringify(records):makeCsv(columns,records);
  files[filename]=content;entities[entity]={count:records.length,filename,sha256:sha(content),columns};
 }
 const manifest={schemaVersion:1,synthetic:true,scope:'unit',unitId:c.unitId,snapshotAt:snapshot.snapshot_at instanceof Date?snapshot.snapshot_at.toISOString():String(snapshot.snapshot_at),format,entities,
  exclusions:['free-text and names, raw member references, credentials/auth subjects, health assessments and load values, provider identifiers, raw payment events, contract acceptance references, actor identifiers and private audit detail','Production, external sources and destructive deletion are not supported.'],
  limitations:['Synthetic structural fixture only; not a full production portability artifact.','Unit membership snapshots omit names and other-unit private attributes.']};
 const packageContent=JSON.stringify({manifest,files});
 if(Buffer.byteLength(packageContent,'utf8')>PACKAGE_LIMIT)fail(409,'Local export file size exceeded; no partial package generated');
 const checksum=sha(packageContent);
 const receipt=(await tx.query('INSERT INTO portability_receipt(tenant_id,unit_id,format,package_sha256,manifest) VALUES($1,$2,$3,$4,$5::jsonb) RETURNING id,created_at',[c.tenantId,c.unitId,format,checksum,JSON.stringify(manifest)])).rows[0];
 return {receiptId:receipt.id,createdAt:receipt.created_at,checksum,packageContent,manifest,synthetic:true};
}
export async function importReport(tx:Tx,c:Context){
 await authorize(tx,c);
 const rows=(await tx.query("SELECT b.id,b.status,b.created_at,b.committed_at,jsonb_array_length(b.rows_data) AS input_count,(SELECT count(*) FROM import_item_local i WHERE i.tenant_id=b.tenant_id AND i.unit_id=b.unit_id AND i.batch_id=b.id) AS committed_count FROM import_batch_local b WHERE b.tenant_id=$1 AND b.unit_id=$2 ORDER BY b.created_at DESC,b.id LIMIT 201",[c.tenantId,c.unitId])).rows;
 if(rows.length>200)fail(409,'Local report exceeds limit');
 return {synthetic:true,scope:'unit',items:rows.map(r=>({id:r.id,status:r.status,createdAt:r.created_at,committedAt:r.committed_at,inputCount:Number(r.input_count),committedCount:Number(r.committed_count)}))};
}
async function receipts(tx:Tx,c:Context){
 await authorize(tx,c);
 const rows=(await tx.query('SELECT id,format,package_sha256,manifest,created_at FROM portability_receipt WHERE tenant_id=$1 AND unit_id=$2 ORDER BY created_at DESC,id LIMIT 100',[c.tenantId,c.unitId])).rows;
 return {synthetic:true,items:rows,limit:100};
}
export function portabilityRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):ModuleCommand|null{
 if(query.size)fail(400,'Unexpected query');if(id||action||!portabilityResources.has(resource))return null;
 if(method==='GET'&&resource==='portability-exports')return {write:false,fields:[],status:200,run:receipts};
 if(method==='GET'&&resource==='portability-import-report')return {write:false,fields:[],status:200,run:importReport};
 if(method==='POST'&&resource==='portability-exports')return {write:true,fields:['format'],status:201,run:exportLocal};
 return null;
}
