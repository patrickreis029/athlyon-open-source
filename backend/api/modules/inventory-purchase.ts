// Synthetic scoped suppliers and received purchases. No fiscal/financial operation.
import {randomUUID} from 'node:crypto';
import type {Context,Tx,Row} from '../domain.ts';
import type {ModuleCommand} from '../module-router.ts';
import {fail,string,uuid,money} from '../http.ts';
export const inventoryPurchaseResources=new Set(['inventorypurchase-suppliers','inventorypurchase-receipts','inventorypurchase-returns']);
const scope=(c:Context)=>[c.tenantId,c.unitId];const one=(rows:Row[])=>rows[0]??fail(404,'Purchase fixture unavailable');
const supplier=(r:Row)=>({id:r.id,name:r.name,supplierRef:r.supplier_ref,createdAt:r.created_at,synthetic:true});
const receipt=(r:Row)=>({id:r.id,companyId:r.company_id,supplierId:r.supplier_id,supplierName:r.supplier_name,supplierRef:r.supplier_ref,productId:r.product_id,productName:r.product_name,sku:r.sku,movementId:r.movement_id,receiptRef:r.receipt_ref,quantity:Number(r.quantity),acquisitionUnitMinor:Number(r.acquisition_unit_minor),acquisitionTotalMinor:Number(r.quantity)*Number(r.acquisition_unit_minor),catalogUnitMinor:Number(r.catalog_unit_minor),returnedQty:Number(r.returned_qty??0),remainingQty:Number(r.quantity)-Number(r.returned_qty??0),acquisitionReturnedMinor:Number(r.returned_qty??0)*Number(r.acquisition_unit_minor),returnCount:Number(r.return_count??0),returnHistory:r.return_history??[],returnHistoryTruncated:Number(r.return_count??0)>20,createdAt:r.created_at,paymentStatus:null,synthetic:true});
const receiptSql=`SELECT r.*,s.name AS supplier_name,s.supplier_ref,p.name AS product_name,p.sku,m.cost_minor AS catalog_unit_minor,
 (SELECT coalesce(sum(t.quantity),0) FROM inventory_purchase_return t WHERE (t.tenant_id,t.unit_id,t.receipt_id)=(r.tenant_id,r.unit_id,r.id)) AS returned_qty,
 (SELECT count(*) FROM inventory_purchase_return t WHERE (t.tenant_id,t.unit_id,t.receipt_id)=(r.tenant_id,r.unit_id,r.id)) AS return_count,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('id',t.id,'receiptId',t.receipt_id,'returnRef',t.return_ref,'quantity',t.quantity,'movementId',t.movement_id,'createdAt',t.created_at,'acquisitionReturnedMinor',t.quantity::bigint*r.acquisition_unit_minor) ORDER BY t.created_at DESC,t.id DESC),'[]'::jsonb) FROM (SELECT * FROM inventory_purchase_return t0 WHERE (t0.tenant_id,t0.unit_id,t0.receipt_id)=(r.tenant_id,r.unit_id,r.id) ORDER BY t0.created_at DESC,t0.id DESC LIMIT 20) t) AS return_history
 FROM inventory_purchase_receipt r JOIN inventory_supplier s ON (s.tenant_id,s.unit_id,s.id)=(r.tenant_id,r.unit_id,r.supplier_id) JOIN inventory_product p ON (p.tenant_id,p.unit_id,p.id)=(r.tenant_id,r.unit_id,r.product_id) JOIN inventory_movement m ON (m.tenant_id,m.unit_id,m.id)=(r.tenant_id,r.unit_id,r.movement_id) WHERE r.tenant_id=$1 AND r.unit_id=$2`;
async function auth(tx:Tx,c:Context){if(process.env.NODE_ENV==='production'||!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",scope(c))).rows[0]?.allowed)fail(403,'Purchase fixture authorization required')}
function ref(v:unknown,name:string,max:number){const s=string(v,name,max+5);if(!/^DEMO-[A-Z0-9_-]+$/.test(s))fail(400,'Synthetic DEMO reference required');return s}
function quantity(v:unknown){if(!Number.isSafeInteger(v)||Number(v)<1||Number(v)>100000)fail(400,'Invalid quantity');return Number(v)}
async function read(tx:Tx,c:Context,resource:string,id?:string,cursor?:string){await auth(tx,c);const suppliers=resource==='inventorypurchase-suppliers';const q=suppliers?'SELECT * FROM inventory_supplier s WHERE s.tenant_id=$1 AND s.unit_id=$2':receiptSql;const alias=suppliers?'s':'r';const f=suppliers?supplier:receipt;if(id)return f(one((await tx.query(q+' AND '+alias+'.id=$3',[...scope(c),id])).rows));const table=suppliers?'inventory_supplier':'inventory_purchase_receipt';const rows=(await tx.query(q+' AND ($3::uuid IS NULL OR ('+alias+'.created_at,'+alias+'.id)<(SELECT created_at,id FROM '+table+' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3)) ORDER BY '+alias+'.created_at DESC,'+alias+'.id DESC LIMIT 101',[...scope(c),cursor??null])).rows;const first=rows.slice(0,100);return {items:first.map(r=>f(r)),page:{nextCursor:rows.length>100?first.at(-1)?.id:null},synthetic:true}}
async function createSupplier(tx:Tx,c:Context,x:Record<string,unknown>){await auth(tx,c);const supplierRef=ref(x.supplierRef,'supplierRef',50),name=string(x.name,'name',100);if(!/^Fornecedor Exemplo [\p{L}\p{N} ._-]{1,80}$/u.test(name)||name.length<18)fail(400,'Use Fornecedor Exemplo ...');return supplier(one((await tx.query('INSERT INTO inventory_supplier(tenant_id,unit_id,supplier_ref,name) VALUES($1,$2,$3,$4) RETURNING *',[...scope(c),supplierRef,name])).rows))}
async function createReceipt(tx:Tx,c:Context,x:Record<string,unknown>){await auth(tx,c);
 const supplierId=uuid(x.supplierId,'supplierId'),productId=uuid(x.productId,'productId'),receiptRef=ref(x.receiptRef,'receiptRef',70),n=quantity(x.quantity),cost=money(x.acquisitionUnitMinor);
 if(cost>100000000)fail(400,'Cost outside fixture range');
 // Scope checks before ledger mutation; unique receipt ref and deferred link enforce atomicity.
 one((await tx.query('SELECT id FROM inventory_supplier WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),supplierId])).rows);
 one((await tx.query('SELECT id FROM inventory_product WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),productId])).rows);
 const company=one((await tx.query('SELECT company_id FROM unit WHERE tenant_id=$1 AND id=$2',scope(c))).rows),id=randomUUID();
 const movement=one((await tx.query("INSERT INTO inventory_movement(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,cost_minor,price_minor) VALUES($1,$2,$3,$4,'entry',$5,$6,0,0) RETURNING id",[...scope(c),productId,'purchase:'+id,n,'DEMO-ENTRADA COMPRA '+receiptRef])).rows);
 await tx.query('INSERT INTO inventory_purchase_receipt(tenant_id,unit_id,id,company_id,supplier_id,product_id,movement_id,receipt_ref,quantity,acquisition_unit_minor) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[...scope(c),id,company.company_id,supplierId,productId,movement.id,receiptRef,n,cost]);
 return receipt(one((await tx.query(receiptSql+' AND r.id=$3',[...scope(c),id])).rows))
}
async function returnReceipt(tx:Tx,c:Context,id:string,x:Record<string,unknown>){await auth(tx,c);
 const returnRef=ref(x.returnRef,'returnRef',70),n=quantity(x.quantity);
 const p=one((await tx.query('SELECT * FROM inventory_purchase_receipt WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),id])).rows);
 // Same advisory lock as manual inventory moves and carts; receipt never changes.
 await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('inventory:'||$1::uuid::text||':'||$2::uuid::text,0))",[c.tenantId,p.product_id]);
 const returned=one((await tx.query('SELECT coalesce(sum(quantity),0) AS n FROM inventory_purchase_return WHERE tenant_id=$1 AND unit_id=$2 AND receipt_id=$3',[...scope(c),id])).rows);
 if(n>Number(p.quantity)-Number(returned.n))fail(409,'Return exceeds outstanding receipt');
 const balance=one((await tx.query("SELECT coalesce(sum(CASE WHEN kind IN('entry','cancel_sale') THEN quantity ELSE -quantity END),0) AS n FROM inventory_movement WHERE tenant_id=$1 AND unit_id=$2 AND product_id=$3",[...scope(c),p.product_id])).rows);
 if(n>Number(balance.n))fail(409,'Insufficient available stock for return');
 const rid=randomUUID(),m=one((await tx.query("INSERT INTO inventory_movement(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,cost_minor,price_minor) VALUES($1,$2,$3,$4,'exit',$5,$6,0,0) RETURNING id",[...scope(c),p.product_id,'purchase-return:'+rid,n,'DEMO-DEVOLUCAO COMPRA '+returnRef])).rows);
 await tx.query('INSERT INTO inventory_purchase_return(tenant_id,unit_id,id,receipt_id,supplier_id,product_id,movement_id,return_ref,quantity) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[...scope(c),rid,id,p.supplier_id,p.product_id,m.id,returnRef,n]);
 return receipt(one((await tx.query(receiptSql+' AND r.id=$3',[...scope(c),id])).rows));
}
async function listReturns(tx:Tx,c:Context,receiptId:string,cursor?:string){await auth(tx,c);
 const p=one((await tx.query('SELECT acquisition_unit_minor FROM inventory_purchase_receipt WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[...scope(c),receiptId])).rows);
 const rows=(await tx.query('SELECT t.* FROM inventory_purchase_return t WHERE t.tenant_id=$1 AND t.unit_id=$2 AND t.receipt_id=$3 AND ($4::uuid IS NULL OR (t.created_at,t.id)<(SELECT created_at,id FROM inventory_purchase_return WHERE tenant_id=$1 AND unit_id=$2 AND receipt_id=$3 AND id=$4)) ORDER BY created_at DESC,id DESC LIMIT 101',[...scope(c),receiptId,cursor??null])).rows;const first=rows.slice(0,100);
 return {synthetic:true,items:first.map(r=>({id:r.id,receiptId:r.receipt_id,returnRef:r.return_ref,quantity:Number(r.quantity),movementId:r.movement_id,createdAt:r.created_at,acquisitionReturnedMinor:Number(r.quantity)*Number(p.acquisition_unit_minor)})),page:{nextCursor:rows.length>100?first.at(-1)?.id:null}}
}
export function inventoryPurchaseRoute(method:string,resource:string,id:string|undefined,action:string|undefined,q:URLSearchParams):ModuleCommand|null{
 if(!inventoryPurchaseResources.has(resource))return null;if(id)uuid(id,'id');
 if(resource==='inventorypurchase-returns'){if(method!=='GET'||id||action||!q.has('receiptId')||q.size>2||new Set(q.keys()).size!==q.size||[...q.keys()].some(k=>!['receiptId','cursor'].includes(k)))fail(400,'Invalid return query');const receiptId=uuid(q.get('receiptId'),'receiptId'),cursor=q.has('cursor')?uuid(q.get('cursor'),'cursor'):undefined;return{write:false,fields:[],status:200,authorize:auth,run:(tx,c)=>listReturns(tx,c,receiptId,cursor)}}
 if(resource==='inventorypurchase-receipts'&&method==='POST'&&id&&action==='return'&&!q.size)return{write:true,fields:['returnRef','quantity'],status:200,authorize:auth,run:(tx,c,x)=>returnReceipt(tx,c,id,x)};
 if(action)return null;const suppliers=resource==='inventorypurchase-suppliers';let cursor:string|undefined;if(q.size){if(method!=='GET'||id||q.size!==1||!q.has('cursor'))fail(400,'Unexpected query');cursor=uuid(q.get('cursor'),'cursor')}
 if(method==='GET')return{write:false,fields:[],status:200,authorize:auth,run:(tx,c)=>read(tx,c,resource,id,cursor)};
 if(method==='POST'&&!id)return{write:true,fields:suppliers?['supplierRef','name']:['supplierId','productId','receiptRef','quantity','acquisitionUnitMinor'],status:201,authorize:auth,run:(tx,c,x)=>suppliers?createSupplier(tx,c,x):createReceipt(tx,c,x)};
 return null
}
