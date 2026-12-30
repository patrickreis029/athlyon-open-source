import type {Tx,Context,Row} from '../domain.ts';
import {fail,string,uuid,money} from '../http.ts';
export const inventoryResources=new Set(['inventory-products','inventory-movements','inventory-sales','inventory-report']);
export function inventoryFields(resource:string,id?:string,action?:string) {
 if(!id&&!action&&resource==='inventory-products')return ['sku','name','costMinor','priceMinor'];
 if(!id&&!action&&resource==='inventory-movements')return ['productId','kind','quantity','reason'];
 if(!id&&!action&&resource==='inventory-sales')return ['productId','quantity','reason'];
 if(id&&action==='cancel'&&resource==='inventory-sales')return ['reason'];
 return fail(404,'Inventory route unavailable');
}
const scoped=(c:Context)=>[c.tenantId,c.unitId];
async function authorize(tx:Tx,c:Context){
 if(!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",scoped(c))).rows[0]?.allowed)fail(403,'Inventory available only to owner in local fixture');
}
const product=(r:Row)=>({id:r.id,sku:r.sku,name:r.name,costMinor:Number(r.cost_minor),priceMinor:Number(r.price_minor),balance:Number(r.balance??0),unitId:r.unit_id});
const movement=(r:Row)=>({id:r.id,productId:r.product_id,kind:r.kind,quantity:Number(r.quantity),costMinor:Number(r.cost_minor),priceMinor:Number(r.price_minor),totalMinor:Number(r.quantity)*Number(r.price_minor),reason:r.reason,reversesId:r.reverses_id??null,actorId:r.actor_id,createdAt:r.created_at,unitId:r.unit_id,status:r.kind==='sale'?(r.cancelled?'cancelled':'recorded'):null,paymentStatus:null});
const PRODUCT_SQL="SELECT p.*,coalesce((SELECT sum(CASE WHEN kind IN('entry','cancel_sale') THEN quantity ELSE -quantity END) FROM inventory_movement m WHERE (m.tenant_id,m.unit_id,m.product_id)=(p.tenant_id,p.unit_id,p.id)),0) AS balance FROM inventory_product p WHERE p.tenant_id=$1 AND p.unit_id=$2";
const MOVEMENT_SQL="SELECT m.*,EXISTS(SELECT 1 FROM inventory_movement r WHERE r.tenant_id=m.tenant_id AND r.unit_id=m.unit_id AND r.reverses_id=m.id) AS cancelled FROM inventory_movement m WHERE m.tenant_id=$1 AND m.unit_id=$2";
const existing=(rows:Row[])=>rows[0]??fail(404,'Inventory record not found');
function quantity(v:unknown){if(!Number.isSafeInteger(v)||Number(v)<1||Number(v)>100000)fail(400,'Invalid quantity');return Number(v);}
export async function inventoryRead(tx:Tx,c:Context,resource:string,id?:string){
 await authorize(tx,c); const params=scoped(c);
 if(resource==='inventory-products'){
  if(id)return product(existing((await tx.query(PRODUCT_SQL+' AND p.id=$3',[...params,uuid(id,'product')])).rows));
  return {items:(await tx.query(PRODUCT_SQL+' ORDER BY p.sku LIMIT 500',params)).rows.map(product),limit:500,synthetic:true};
 }
 if(resource==='inventory-sales'||resource==='inventory-movements'){
  const sql=MOVEMENT_SQL+(resource==='inventory-sales'?" AND m.kind='sale'":"");
  if(id)return movement(existing((await tx.query(sql+' AND m.id=$3',[...params,uuid(id,'movement')])).rows));
  return {items:(await tx.query(sql+' ORDER BY m.created_at DESC,m.id LIMIT 500',params)).rows.map(movement),limit:500,synthetic:true};
 }
 if(resource==='inventory-report'&&!id){
  const r=existing((await tx.query("SELECT count(*) FILTER(WHERE kind='sale') AS sales_count,count(*) FILTER(WHERE kind='cancel_sale') AS cancelled_count,coalesce(sum(quantity::bigint*price_minor) FILTER(WHERE kind='sale'),0) AS gross_minor,coalesce(sum(quantity::bigint*price_minor) FILTER(WHERE kind='cancel_sale'),0) AS cancelled_minor,coalesce(sum(quantity::bigint*cost_minor) FILTER(WHERE kind='sale'),0)-coalesce(sum(quantity::bigint*cost_minor) FILTER(WHERE kind='cancel_sale'),0) AS cost_minor FROM inventory_movement WHERE tenant_id=$1 AND unit_id=$2",params)).rows);
  const inv=existing((await tx.query("SELECT count(*) AS products,coalesce(sum(balance),0) AS units,coalesce(sum(balance*cost_minor),0) AS inventory_cost_minor FROM ("+PRODUCT_SQL+") p",params)).rows);
  return {productCount:Number(inv.products),stockUnits:Number(inv.units),inventoryCostMinor:Number(inv.inventory_cost_minor),salesCount:Number(r.sales_count),cancelledCount:Number(r.cancelled_count),grossSoldMinor:Number(r.gross_minor),cancelledMinor:Number(r.cancelled_minor),netSoldMinor:Number(r.gross_minor)-Number(r.cancelled_minor),netSoldCostMinor:Number(r.cost_minor),period:'all_time',paymentsRecorded:false,synthetic:true};
 }
 return fail(404,'Inventory route unavailable');
}
export async function inventoryWrite(tx:Tx,c:Context,resource:string,id:string|undefined,action:string|undefined,input:Record<string,unknown>,attempt:string){
 await authorize(tx,c);inventoryFields(resource,id,action);
 const params=scoped(c);
 if(resource==='inventory-products'){
  const sku=string(input.sku,'sku',60).toUpperCase(),name=string(input.name,'name'),cost=money(input.costMinor),price=money(input.priceMinor);
  return product(existing((await tx.query('INSERT INTO inventory_product(tenant_id,unit_id,sku,name,cost_minor,price_minor) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[...params,sku,name,cost,price])).rows));
 }
 const reason=string(input.reason,'reason',200);
 let productId:string,kind:string,n:number,reverseId:string|null=null;
 if(action==='cancel'){
  reverseId=uuid(id,'sale');
  const sale=existing((await tx.query(MOVEMENT_SQL+" AND m.id=$3 AND m.kind='sale'",[...params,reverseId])).rows);
  if(sale.cancelled)fail(409,'Sale already cancelled');
  productId=sale.product_id;n=Number(sale.quantity);kind='cancel_sale';
 } else {
  productId=uuid(input.productId,'product');n=quantity(input.quantity);
  kind=resource==='inventory-sales'?'sale':string(input.kind,'kind',10);
  if(resource==='inventory-movements'&&!['entry','exit'].includes(kind))fail(400,'Invalid inventory movement');
 }
 const p=existing((await tx.query(PRODUCT_SQL+' AND p.id=$3',[...params,productId])).rows);
 if(['sale','exit'].includes(kind)&&Number(p.balance)<n)fail(409,'Insufficient inventory');
 const ref=string(attempt,'Idempotency-Key',120);
 const row=existing((await tx.query("INSERT INTO inventory_movement(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,reverses_id,cost_minor,price_minor) VALUES($1,$2,$3,$4,$5,$6,$7,$8,0,0) RETURNING *",[...params,productId,ref,kind,n,reason,reverseId])).rows);
 return movement(row);
}
