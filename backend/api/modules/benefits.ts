// Only synthetic fact lifecycle; no provider, access, entry, or financial operations.
import {randomUUID} from 'node:crypto';
import type {Context,Tx,Row} from '../domain.ts';
import type {FinanceRoute} from './finance.ts';
import {fail,string,uuid} from '../http.ts';
export const benefitsResources=new Set(['benefits-checkins']);
const scope=(c:Context)=>[c.tenantId,c.unitId];
const dto=(r:Row)=>({id:r.id,source:r.source,reference:r.reference,status:r.status,requestedAt:r.requested_at,resolvedAt:r.resolved_at,resolution:r.resolution,cancelledAt:r.cancelled_at,synthetic:true,providerConnection:'not_homologated',access:'not_evaluated',physicalEntry:'not_recorded',settlement:'not_recorded',privateContract:'not_created'});
async function detail(tx:Tx,c:Context,id:string){const r=(await tx.query('SELECT * FROM benefit_checkin WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),id])).rows[0];if(!r)fail(404,'Synthetic check-in not found');return dto(r)}
async function list(tx:Tx,c:Context){const rows=(await tx.query('SELECT * FROM benefit_checkin WHERE tenant_id=$1 AND unit_id=$2 ORDER BY requested_at DESC,id LIMIT 101',scope(c))).rows;return{items:rows.slice(0,100).map(dto),page:{nextCursor:null,truncated:rows.length>100},synthetic:true}}
async function create(tx:Tx,c:Context,x:Record<string,unknown>){
 const source=string(x.source,'source'),reference=string(x.reference,'reference',65);
 if(!['wellhub','totalpass'].includes(source)||!/^DEMO-[A-Z0-9_-]{1,60}$/.test(reference))fail(400,'Use local synthetic reference');
 await tx.query('INSERT INTO benefit_checkin(tenant_id,unit_id,id,source,reference) VALUES($1,$2,$3,$4,$5) ON CONFLICT(tenant_id,unit_id,source,reference) DO NOTHING',[...scope(c),randomUUID(),source,reference]);
 const r=(await tx.query('SELECT * FROM benefit_checkin WHERE tenant_id=$1 AND unit_id=$2 AND source=$3 AND reference=$4',[...scope(c),source,reference])).rows[0];if(!r)fail(409,'Check-in unavailable');return dto(r)
}
const transitions:Record<string,string>={validate:'validated_fixture',deny:'denied_fixture',cancel:'cancelled'};
async function command(tx:Tx,c:Context,id:string,action:string){
 const existing=await detail(tx,c,id),status=transitions[action];
 if(existing.status===status)return existing;
 if(!(existing.status==='requested'||existing.status==='validated_fixture'&&status==='cancelled'))fail(409,'Invalid check-in transition');
 const r=(await tx.query('UPDATE benefit_checkin SET status=$4 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 AND status=$5 RETURNING *',[...scope(c),id,status,existing.status])).rows[0];
 if(!r)fail(409,'Check-in state changed');return dto(r)
}
export function benefitsRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):FinanceRoute|null{
 if(!benefitsResources.has(resource))return null;if(query.size)fail(400,'Unexpected query');if(id)uuid(id,'id');
 if(method==='GET'&&!action)return{write:false,fields:[],status:200,run:(tx,c)=>id?detail(tx,c,id):list(tx,c)};
 if(method==='POST'&&!id&&!action)return{write:true,fields:['source','reference'],status:201,run:create};
 if(method==='POST'&&id&&action&&Object.hasOwn(transitions,action))return{write:true,fields:[],status:200,run:(tx,c)=>command(tx,c,id,action)};
 return null;
}
