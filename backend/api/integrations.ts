// Local inventory of intended integrations. Nothing here communicates with a
// third party, stores secrets, checks real connectivity, or controls devices.
import {randomUUID} from 'node:crypto';
import {fail,string} from './http.ts';
import type {Context,Tx,Row} from './domain.ts';

const providers=[
  {provider:'pagarme',name:'Pagar.me',description:'Planejamento de pagamentos online e recorrência.'},
  {provider:'stone',name:'Stone',description:'Planejamento de pagamentos e conciliação presencial.'},
  {provider:'athlyon_api',name:'API Athlyon',description:'Planejamento de interface de integração própria.'},
  {provider:'athlyon_webhooks',name:'Webhooks Athlyon',description:'Planejamento de eventos documentados e entrega autorizada.'},
  {provider:'wellhub',name:'Wellhub',description:'Planejamento de validação oficial de benefícios.'},
  {provider:'totalpass',name:'TotalPass',description:'Planejamento de validação oficial de benefícios.'},
  {provider:'access_iot',name:'Acesso IoT',description:'Inventário de requisitos para avaliação futura de equipamentos.'},
  {provider:'controlid',name:'Control iD',description:'Inventário de requisitos de integração autorizada.'},
  {provider:'topdata',name:'Topdata',description:'Inventário de requisitos de integração autorizada.'},
  {provider:'henry',name:'Henry',description:'Inventário de requisitos de integração autorizada.'},
  {provider:'digicon',name:'Digicon',description:'Inventário de requisitos de integração autorizada.'},
];
const byProvider=new Map(providers.map(p=>[p.provider,p]));
const asDate=(value:unknown)=>value instanceof Date?value.toISOString():String(value);
const found=(rows:Row[])=>rows[0]??fail(404,'Integration registry not found');
export const integrationFlagFields=['requirementsReviewed','sandboxPlanReviewed','dataScopeReviewed'];
const flags=(r:Row)=>({requirementsReviewed:r.requirements_reviewed,sandboxPlanReviewed:r.sandbox_plan_reviewed,dataScopeReviewed:r.data_scope_reviewed});
const registry=(r:Row)=>({id:r.id,tenantId:r.tenant_id,unitId:r.unit_id,...byProvider.get(r.provider),status:r.status,
  ...flags(r),createdAt:asDate(r.created_at),updatedAt:asDate(r.updated_at)});
const diagnostic=(r:Row)=>({id:r.id,registryId:r.registry_id,tenantId:r.tenant_id,unitId:r.unit_id,...flags(r),result:r.result,createdAt:asDate(r.created_at)});
export async function integrationList(tx:Tx,c:Context) {
  const rows=(await tx.query('SELECT * FROM integration_registry WHERE tenant_id=$1 AND unit_id=$2',[c.tenantId,c.unitId])).rows;
  const records=new Map(rows.map(r=>[r.provider,r]));
  return {items:providers.map(p=>{
    const r=records.get(p.provider);
    return r?registry(r):{id:null,tenantId:c.tenantId,unitId:c.unitId,...p,status:'not_started',requirementsReviewed:false,sandboxPlanReviewed:false,dataScopeReviewed:false,createdAt:null,updatedAt:null};
  }),page:{nextCursor:null}};
}
export async function integrationGet(tx:Tx,c:Context,id:string) {
  return registry(found((await tx.query('SELECT * FROM integration_registry WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[c.tenantId,c.unitId,id])).rows));
}
export async function integrationCreate(tx:Tx,c:Context,input:Record<string,unknown>) {
  const provider=string(input.provider,'provider',40);
  if(!byProvider.has(provider)) fail(400,'Unknown catalog provider');
  return registry(found((await tx.query('INSERT INTO integration_registry (tenant_id,id,unit_id,provider) VALUES ($1,$2,$3,$4) RETURNING *',[c.tenantId,randomUUID(),c.unitId,provider])).rows));
}
export async function integrationUpdate(tx:Tx,c:Context,id:string,input:Record<string,unknown>) {
  if(integrationFlagFields.some(k=>typeof input[k]!=='boolean')) fail(400,'All three checklist flags must be boolean');
  return registry(found((await tx.query('UPDATE integration_registry SET requirements_reviewed=$4,sandbox_plan_reviewed=$5,data_scope_reviewed=$6 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 RETURNING *',
    [c.tenantId,c.unitId,id,...integrationFlagFields.map(k=>input[k])])).rows));
}
export async function diagnosticList(tx:Tx,c:Context,id:string) {
  await integrationGet(tx,c,id);
  const rows=(await tx.query('SELECT * FROM integration_diagnostic WHERE tenant_id=$1 AND unit_id=$2 AND registry_id=$3 ORDER BY created_at DESC,id DESC LIMIT 100',[c.tenantId,c.unitId,id])).rows;
  return {items:rows.map(diagnostic),page:{nextCursor:null}};
}
export async function diagnosticCreate(tx:Tx,c:Context,id:string) {
  await integrationGet(tx,c,id);
  return diagnostic(found((await tx.query('INSERT INTO integration_diagnostic (tenant_id,id,unit_id,registry_id) VALUES ($1,$2,$3,$4) RETURNING *',[c.tenantId,randomUUID(),c.unitId,id])).rows));
}
