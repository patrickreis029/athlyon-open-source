// Physical count fixture. Absolute quantity; ledger version rejects stale previews.
import {randomUUID} from 'node:crypto';
import type {Context,Tx,Row} from '../domain.ts';
import type {ModuleCommand} from '../module-router.ts';
import {fail,uuid,string} from '../http.ts';
export const inventoryCountResources=new Set(['inventorycount-counts','inventorycount-preview']);
const scope=(c:Context)=>[c.tenantId,c.unitId];
const one=(rows:Row[])=>rows[0]??fail(404,'Count fixture unavailable');
const reasons=['periodic','discrepancy','damage','other'];
async function auth(tx:Tx,c:Context){if(process.env.NODE_ENV==='production'||!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",scope(c))).rows[0]?.allowed)fail(403,'Count fixture authorization required')}
function integer(v:unknown,max=100000){if(!Number.isSafeInteger(v)||Number(v)<0||Number(v)>max)fail(400,'Invalid count quantity');return Number(v)}
async function snapshot(tx:Tx,c:Context,productId:string){const r=one((await tx.query(`SELECT p.id,p.name,p.sku,coalesce(sum(CASE WHEN m.kind IN('entry','cancel_sale') THEN m.quantity ELSE -m.quantity END),0) AS balance,count(m.id) AS version FROM inventory_product p LEFT JOIN inventory_movement m ON (p.tenant_id,p.unit_id,p.id)=(m.tenant_id,m.unit_id,m.product_id) WHERE p.tenant_id=$1 AND p.unit_id=$2 AND p.id=$3 GROUP BY p.id,p.name,p.sku`,[...scope(c),productId])).rows);return {productId:r.id,name:r.name,sku:r.sku,expected:Number(r.balance),ledgerVersion:String(r.version),synthetic:true}}
const dto=(r:Row)=>({id:r.id,productId:r.product_id,name:r.name,sku:r.sku,countRef:r.count_ref,reason:r.reason,expected:Number(r.expected),counted:Number(r.counted),delta:Number(r.counted)-Number(r.expected),ledgerVersion:String(r.ledger_version),movementId:r.movement_id,actorId:r.actor_id,createdAt:r.created_at,synthetic:true});
const sql='SELECT c.*,p.name,p.sku FROM inventory_physical_count c JOIN inventory_product p ON (p.tenant_id,p.unit_id,p.id)=(c.tenant_id,c.unit_id,c.product_id) WHERE c.tenant_id=$1 AND c.unit_id=$2';
async function submit(tx:Tx,c:Context,x:Record<string,unknown>){await auth(tx,c);const productId=uuid(x.productId,'productId'),ref=string(x.countRef,'countRef',75),reason=string(x.reason,'reason',20),expected=integer(x.expected,Number.MAX_SAFE_INTEGER),counted=integer(x.counted),version=string(x.ledgerVersion,'ledgerVersion',20);if(!/^DEMO-[A-Z0-9_-]{1,70}$/.test(ref)||!reasons.includes(reason)||!/^\d{1,19}$/.test(version)||x.confirmed!==true)fail(400,'Synthetic confirmed count required');
 await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('inventory:'||$1::uuid::text||':'||$2::uuid::text,0))",[c.tenantId,productId]);
 const current=await snapshot(tx,c,productId);if(expected!==current.expected||version!==current.ledgerVersion)fail(409,'Count preview is stale');
 const delta=counted-expected;if(Math.abs(delta)>100000)fail(400,'Count adjustment exceeds fixture range');
 const id=randomUUID();let movementId=null;
 if(delta!==0)movementId=one((await tx.query("INSERT INTO inventory_movement(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,cost_minor,price_minor) VALUES($1,$2,$3,$4,$5,$6,$7,0,0) RETURNING id",[...scope(c),productId,'stock-count:'+id,delta>0?'entry':'exit',Math.abs(delta),'DEMO-CONTAGEM '+ref])).rows).id;
 await tx.query('INSERT INTO inventory_physical_count(tenant_id,unit_id,id,product_id,movement_id,count_ref,reason,expected,ledger_version,counted) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[...scope(c),id,productId,movementId,ref,reason,expected,version,counted]);
 return dto(one((await tx.query(sql+' AND c.id=$3',[...scope(c),id])).rows))
}
export function inventoryCountRoute(method:string,resource:string,id:string|undefined,action:string|undefined,q:URLSearchParams):ModuleCommand|null{
 if(!inventoryCountResources.has(resource)||id||action)return null;
 if(resource==='inventorycount-preview'){if(method!=='GET'||q.size!==1||!q.has('productId'))fail(400,'Invalid preview query');const productId=uuid(q.get('productId'),'productId');return{write:false,fields:[],status:200,authorize:auth,run:async(tx,c)=>{await auth(tx,c);return snapshot(tx,c,productId)}}}
 if(method==='POST'&&!q.size)return{write:true,fields:['productId','countRef','reason','expected','counted','ledgerVersion','confirmed'],status:201,authorize:auth,run:submit};
 if(method==='GET'&&q.size<=2&&new Set(q.keys()).size===q.size&&[...q.keys()].every(k=>['cursor','productId'].includes(k))){const cursor=q.has('cursor')?uuid(q.get('cursor'),'cursor'):null,productId=q.has('productId')?uuid(q.get('productId'),'productId'):null;return{write:false,fields:[],status:200,authorize:auth,run:async(tx,c)=>{await auth(tx,c);const rows=(await tx.query(sql+' AND ($3::uuid IS NULL OR c.product_id=$3) AND ($4::uuid IS NULL OR (c.created_at,c.id)<(SELECT created_at,id FROM inventory_physical_count WHERE tenant_id=$1 AND unit_id=$2 AND id=$4 AND ($3::uuid IS NULL OR product_id=$3))) ORDER BY c.created_at DESC,c.id DESC LIMIT 101',[...scope(c),productId,cursor])).rows,first=rows.slice(0,100);return{items:first.map(dto),page:{nextCursor:rows.length>100?first.at(-1)?.id:null},synthetic:true}}}
 }
 return null
}
