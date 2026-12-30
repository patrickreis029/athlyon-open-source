// Local cart orchestration using the same immutable stock journal as legacy sales.
import {randomUUID} from 'node:crypto';
import type {Context,Tx,Row} from '../domain.ts';
import type {ModuleCommand} from '../module-router.ts';
import {fail,string,uuid} from '../http.ts';
export const inventoryCartResources=new Set(['inventorycart-carts']);
const scoped=(c:Context)=>[c.tenantId,c.unitId];
const one=(rows:Row[])=>rows[0]??fail(404,'Cart fixture not found');
const ref=(v:unknown,n:string,max:number,pattern:RegExp)=>{const s=string(v,n,max);if(!pattern.test(s))fail(400,'Synthetic DEMO- '+n+' required');return s};
const reason=(v:unknown)=>ref(v,'reason',125,/^DEMO-[A-Z0-9_ -]{1,120}$/);
const q=(v:unknown)=>{if(!Number.isSafeInteger(v)||Number(v)<1||Number(v)>100000)fail(400,'Invalid item quantity');return Number(v)};
const HEADER='SELECT * FROM inventory_cart WHERE tenant_id=$1 AND unit_id=$2';
const LINE="SELECT l.line_no,l.movement_id,l.product_id,p.name,p.sku,m.quantity,m.price_minor,m.cost_minor,m.created_at,r.id AS return_id,r.created_at AS returned_at,r.reason AS return_reason,r.actor_id AS return_actor_id FROM inventory_cart_line l JOIN inventory_product p ON (p.tenant_id,p.unit_id,p.id)=(l.tenant_id,l.unit_id,l.product_id) JOIN inventory_movement m ON (m.tenant_id,m.unit_id,m.id)=(l.tenant_id,l.unit_id,l.movement_id) LEFT JOIN inventory_movement r ON (r.tenant_id,r.unit_id,r.reverses_id)=(m.tenant_id,m.unit_id,m.id) AND r.kind='cancel_sale' WHERE l.tenant_id=$1 AND l.unit_id=$2 AND l.cart_id=$3 ORDER BY l.line_no";
const stamp=(v:unknown)=>v instanceof Date?v.toISOString():String(v);
async function authorize(tx:Tx,c:Context){if(process.env.NODE_ENV==='production'||!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",scoped(c))).rows[0]?.allowed)fail(403,'Cart fixture authorization required');}
async function lines(tx:Tx,c:Context,id:string){return (await tx.query(LINE,[...scoped(c),id])).rows;}
async function dto(tx:Tx,c:Context,h:Row){
 const rows=await lines(tx,c,h.id);
 if(rows.length!==Number(h.expected_lines))fail(409,'Incomplete cart journal');
 const items=rows.map(r=>({lineNo:Number(r.line_no),movementId:r.movement_id,productId:r.product_id,name:r.name,sku:r.sku,quantity:Number(r.quantity),priceMinor:Number(r.price_minor),costMinor:Number(r.cost_minor),totalMinor:Number(r.quantity)*Number(r.price_minor),returned:!!r.return_id,returnMovementId:r.return_id??null,returnedAt:r.returned_at?stamp(r.returned_at):null,returnReason:r.return_reason??null,returnActorId:r.return_actor_id??null}));
 const grossMinor=items.reduce((s,l)=>s+l.totalMinor,0),returnedMinor=items.filter(l=>l.returned).reduce((s,l)=>s+l.totalMinor,0),returnedCount=items.filter(l=>l.returned).length;
 return {id:h.id,cartRef:h.cart_ref,unitId:h.unit_id,companyId:h.company_id,reason:h.reason,actorId:h.actor_id,createdAt:stamp(h.created_at),items,grossMinor,returnedMinor,netMinor:grossMinor-returnedMinor,status:returnedCount===items.length?'returned':returnedCount?'partially_returned':'recorded',paymentStatus:null,synthetic:true};
}
async function find(tx:Tx,c:Context,id:string){return one((await tx.query(HEADER+' AND id=$3',[...scoped(c),id])).rows);}
async function read(tx:Tx,c:Context,id?:string,cursor?:string){await authorize(tx,c);if(id)return dto(tx,c,await find(tx,c,id));
 const headers=(await tx.query(HEADER+' AND ($3::uuid IS NULL OR id>$3) ORDER BY id LIMIT 101',[...scoped(c),cursor??null])).rows;
 const batch=headers.slice(0,100),items=[];for(const h of batch)items.push(await dto(tx,c,h));
 return {synthetic:true,items,page:{nextCursor:headers.length>100?batch.at(-1)?.id:null}};
}
async function locks(tx:Tx,c:Context,products:string[]){for(const product of [...new Set(products)].sort())await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('inventory:'||$1::uuid::text||':'||$2::uuid::text,0))",[c.tenantId,product]);}
async function create(tx:Tx,c:Context,x:Record<string,unknown>){
 await authorize(tx,c);
 const cartRef=ref(x.cartRef,'cartRef',75,/^DEMO-[A-Z0-9_-]{1,70}$/),why=reason(x.reason);
 if(!Array.isArray(x.items)||x.items.length<1||x.items.length>20)fail(400,'Cart requires 1 to 20 distinct items');
 const entries=(x.items as unknown[]).map(v=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==2||!Object.hasOwn(v,'productId')||!Object.hasOwn(v,'quantity'))fail(400,'Invalid cart item');const r=v as Record<string,unknown>;return {productId:uuid(r.productId,'product').toLowerCase(),quantity:q(r.quantity)}});
 if(new Set(entries.map(x=>x.productId)).size!==entries.length)fail(400,'Duplicate product; aggregate quantity into one line');
 await locks(tx,c,entries.map(x=>x.productId));
 for(const l of entries){
  const p=one((await tx.query("SELECT p.id,coalesce((SELECT sum(CASE WHEN kind IN('entry','cancel_sale') THEN quantity ELSE -quantity END) FROM inventory_movement WHERE tenant_id=p.tenant_id AND unit_id=p.unit_id AND product_id=p.id),0) AS balance FROM inventory_product p WHERE p.tenant_id=$1 AND p.unit_id=$2 AND p.id=$3",[...scoped(c),l.productId])).rows);
  if(Number(p.balance)<l.quantity)fail(409,'Insufficient stock for cart item');
 }
 const company=one((await tx.query('SELECT company_id FROM unit WHERE tenant_id=$1 AND id=$2',scoped(c))).rows);
 const id=randomUUID();
 await tx.query('INSERT INTO inventory_cart(tenant_id,unit_id,id,company_id,cart_ref,reason,expected_lines) VALUES($1,$2,$3,$4,$5,$6,$7)',[...scoped(c),id,company.company_id,cartRef,why,entries.length]);
 for(const [i,l] of entries.entries()){
  const n=i+1;
  const m=one((await tx.query("INSERT INTO inventory_movement(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,cost_minor,price_minor) VALUES($1,$2,$3,$4,'sale',$5,$6,0,0) RETURNING id",[...scoped(c),l.productId,'cart:'+id+':'+n,l.quantity,why])).rows);
  await tx.query('INSERT INTO inventory_cart_line(tenant_id,unit_id,cart_id,line_no,product_id,movement_id) VALUES($1,$2,$3,$4,$5,$6)',[...scoped(c),id,n,l.productId,m.id]);
 }
 return dto(tx,c,await find(tx,c,id));
}
async function returnItems(tx:Tx,c:Context,id:string,x:Record<string,unknown>){
 await authorize(tx,c);const why=reason(x.reason),h=await find(tx,c,id);
 if(!Array.isArray(x.movementIds)||x.movementIds.length<1||x.movementIds.length>20)fail(400,'Select 1 to 20 complete cart lines');
 const wanted=(x.movementIds as unknown[]).map(v=>uuid(v,'movement').toLowerCase());
 if(new Set(wanted).size!==wanted.length)fail(400,'Duplicate return line');
 let selected=(await lines(tx,c,id)).filter(r=>wanted.includes(r.movement_id));
 if(selected.length!==wanted.length)fail(404,'Sale line not found in this cart');
 await locks(tx,c,selected.map(r=>r.product_id));
 selected=(await lines(tx,c,id)).filter(r=>wanted.includes(r.movement_id));
 if(selected.some(r=>r.return_id))fail(409,'Cart line already compensated');
 for(const l of selected){
  await tx.query("INSERT INTO inventory_movement(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,reverses_id,cost_minor,price_minor) VALUES($1,$2,$3,$4,'cancel_sale',$5,$6,$7,0,0)",[...scoped(c),l.product_id,'cart-return:'+id+':'+l.line_no,l.quantity,why,l.movement_id]);
 }
 return dto(tx,c,h);
}
export function inventoryCartRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):ModuleCommand|null{
 if(!inventoryCartResources.has(resource))return null;if(id)uuid(id,'cart');
 if(method==='GET'&&!action&&(!query.size||!id&&query.size===1&&query.has('cursor')))return {write:false,fields:[],status:200,run:(tx,c)=>read(tx,c,id,query.has('cursor')?uuid(query.get('cursor'),'cursor'):undefined)};
 if(query.size)fail(400,'Unexpected query');
 if(method==='POST'&&!id&&!action)return{write:true,fields:['cartRef','reason','items'],status:201,run:create};
 if(method==='POST'&&id&&action==='return')return{write:true,fields:['movementIds','reason'],status:200,run:(tx,c,x)=>returnItems(tx,c,id,x)};
 return null;
}
