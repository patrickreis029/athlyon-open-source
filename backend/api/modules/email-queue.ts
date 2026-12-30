// Owner-scoped offline queue fed only by immutable local payment.confirmed events.
import type {Context,Tx,Row} from '../domain.ts';
import type {ModuleCommand} from '../module-router.ts';
import {uuid,fail} from '../http.ts';
import {ResendFixtureAdapter,TransactionalEmailFixture,sampleFixture} from '../../integrations/transactional-email-fixture.ts';
import type {FixtureOutcome} from '../../integrations/transactional-email-fixture.ts';
export const emailQueueResources=new Set(['emailqueue-events','emailqueue-records']);
const outcomes=['accepted','rate_limited','server_error','unknown_outcome','permanent_error'] as const;
const params=(c:Context)=>[c.tenantId,c.unitId];
const first=(rows:Row[])=>rows[0]??fail(404,'Email queue fixture not found');
const stamp=(x:unknown)=>x instanceof Date?x.toISOString():x==null?null:String(x);
async function auth(tx:Tx,c:Context){if(process.env.NODE_ENV==='production'||!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",params(c))).rows[0]?.allowed)fail(403,'Owner fixture authorization required');}
const SOURCE="SELECT e.id AS event_id,e.occurred_at,p.id AS payment_id,p.amount_minor FROM operational_event e JOIN payment p ON (p.tenant_id,p.unit_id,p.id)=(e.tenant_id,e.unit_id,e.entity_id) WHERE e.tenant_id=$1 AND e.unit_id=$2 AND e.event_type='payment.confirmed' AND e.entity_state='confirmed' AND p.status='confirmed' AND p.merchant_account_ref='fixture-no-real-merchant' AND p.amount_minor<=100000000";
const QUEUE='SELECT * FROM email_queue_local WHERE tenant_id=$1 AND unit_id=$2';
const ATTEMPTS='SELECT id,attempt_no,outcome,attempted_at,next_attempt_at,actor_id FROM email_queue_attempt_local WHERE tenant_id=$1 AND unit_id=$2 AND queue_id=$3 ORDER BY attempt_no';
async function readSourceEvents(tx:Tx,c:Context){await auth(tx,c);const rows=(await tx.query(SOURCE+' AND NOT EXISTS(SELECT 1 FROM email_queue_local q WHERE (q.tenant_id,q.unit_id,q.event_id)=(e.tenant_id,e.unit_id,e.id)) ORDER BY e.occurred_at DESC,e.id LIMIT 100',params(c))).rows;return {synthetic:true,items:rows.map(r=>({eventId:r.event_id,occurredAt:stamp(r.occurred_at),kind:'payment_receipt'}))};}
async function header(tx:Tx,c:Context,id:string){return first((await tx.query(QUEUE+' AND id=$3',[...params(c),id])).rows);}
async function history(tx:Tx,c:Context,id:string){return (await tx.query(ATTEMPTS,[...params(c),id])).rows;}
function dto(q:Row,h:Row[]){
 const last=h.at(-1),state=!last?'pending':last.outcome==='accepted'?'accepted_simulated':last.outcome==='permanent_error'?'failed_permanent':last.next_attempt_at?'retry_pending':'manual_review';
 return {id:q.id,eventId:q.event_id,eventKey:'payment_receipt:'+q.event_id,kind:'payment_receipt',templateVersion:Number(q.template_version),createdAt:stamp(q.created_at),status:state,attempts:h.length,nextAttemptAt:stamp(last?.next_attempt_at),history:h.map(a=>({id:a.id,attemptNo:Number(a.attempt_no),outcome:a.outcome,attemptedAt:stamp(a.attempted_at),nextAttemptAt:stamp(a.next_attempt_at),actorId:a.actor_id})),synthetic:true,externalDelivery:false};
}
async function read(tx:Tx,c:Context,id?:string){await auth(tx,c);if(id)return dto(await header(tx,c,id),await history(tx,c,id));const rows=(await tx.query(QUEUE+' ORDER BY created_at DESC,id LIMIT 100',params(c))).rows;const items=[];for(const q of rows)items.push(dto(q,await history(tx,c,q.id)));return {synthetic:true,externalDelivery:false,items};}
async function enqueue(tx:Tx,c:Context,input:Record<string,unknown>){
 await auth(tx,c);const eventId=uuid(input.eventId,'eventId');
 await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('mail-event:'||$1::uuid::text||':'||$2::uuid::text||':'||$3::uuid::text,0))",[...params(c),eventId]);
 let old=(await tx.query(QUEUE+' AND event_id=$3',[...params(c),eventId])).rows[0];
 if(!old){const p=first((await tx.query(SOURCE+' AND e.id=$3',[...params(c),eventId])).rows);
 old=(await tx.query('INSERT INTO email_queue_local(tenant_id,unit_id,event_id,payment_id,amount_minor) VALUES($1,$2,$3,$4,$5) RETURNING *',[...params(c),eventId,p.payment_id,p.amount_minor])).rows[0];}
 return dto(old,await history(tx,c,old.id));
}
async function processRecord(tx:Tx,c:Context,id:string,input:Record<string,unknown>){
 await auth(tx,c);if(typeof input.outcome!=='string'||!outcomes.includes(input.outcome as typeof outcomes[number]))fail(400,'Invalid offline outcome');
 await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('mail-queue:'||$1::uuid::text||':'||$2::uuid::text||':'||$3::uuid::text,0))",[...params(c),id]);
 const q=await header(tx,c,id),h=await history(tx,c,id),last=h.at(-1),current=dto(q,h);
 if(!['pending','retry_pending'].includes(current.status))return current;
 const now=(await tx.query("SELECT clock_timestamp() AS now,clock_timestamp()>=$1::timestamptz+interval '12 hours' AS expired",[q.created_at])).rows[0];
 if(last?.next_attempt_at&&Date.parse(stamp(now.now)!)<Date.parse(stamp(last.next_attempt_at)!))fail(409,'Retry not yet eligible');
 const valid=(await tx.query(SOURCE+' AND e.id=$3 AND p.id=$4 AND p.amount_minor=$5',[...params(c),q.event_id,q.payment_id,q.amount_minor])).rows.length===1;
 let outcome:string;
 if(!valid)outcome='blocked_source';
 else if(now.expired)outcome='expired';
 else {
  const event=sampleFixture('payment_receipt');
  if(event.kind!=='payment_receipt')throw Error('Fixture template mismatch');
  const fixture=new TransactionalEmailFixture(new ResendFixtureAdapter([input.outcome as FixtureOutcome]));
  const staged=fixture.enqueue({...event,tenantRef:'DEMO-'+String(c.tenantId).toUpperCase(),unitRef:'DEMO-'+String(c.unitId).toUpperCase(),eventRef:'DEMO-'+String(q.event_id).toUpperCase(),receiptRef:'DEMO-'+String(q.payment_id).toUpperCase(),amountMinor:Number(q.amount_minor)});
  outcome=fixture.process(staged.idempotencyKey).lastOutcome??'permanent_error';
 }
 await tx.query('INSERT INTO email_queue_attempt_local(tenant_id,unit_id,queue_id,attempt_no,outcome) VALUES($1,$2,$3,$4,$5)',[...params(c),id,h.length+1,outcome]);
 return dto(q,await history(tx,c,id));
}
export function emailQueueRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):ModuleCommand|null{
 if(!emailQueueResources.has(resource))return null;if(query.size)fail(400,'Unexpected query');
 if(resource==='emailqueue-events'&&method==='GET'&&!id&&!action)return {write:false,fields:[],status:200,run:readSourceEvents};
 if(resource==='emailqueue-records'&&method==='GET'&&!action)return {write:false,fields:[],status:200,run:(tx,c)=>read(tx,c,id)};
 if(resource==='emailqueue-records'&&method==='POST'&&!id&&!action)return {write:true,fields:['eventId'],status:201,run:enqueue};
 if(resource==='emailqueue-records'&&method==='POST'&&id&&action==='process')return {write:true,fields:['outcome'],status:200,run:(tx,c,x)=>processRecord(tx,c,id,x)};
 return null;
}
