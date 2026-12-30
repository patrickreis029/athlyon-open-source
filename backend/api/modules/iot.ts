// Fixture readiness only. No hardware control, network endpoint, credential,
// biometric material or actual identification is read/written by this module.
import type {Tx,Context,Row} from '../domain.ts';
import type {ModuleCommand} from '../module-router.ts';
import {fail,string,uuid} from '../http.ts';
export const iotResources=new Set(['iot-nodes','iot-heartbeats','iot-preferences']);
const modality=new Set(['digital','facial','rfid','qr']),methods=new Set(['qr','rfid','manual']);
const params=(c:Context)=>[c.tenantId,c.unitId];
async function rows(tx:Tx,q:string,p:unknown[]){return (await tx.query(q,p)).rows}
const found=(r:Row[])=>r.length===1?r[0]:fail(404,'Registro local não encontrado');
const listResult=(items:Row[])=>({items,synthetic:true,page:{nextCursor:null}});
const bool=(v:unknown)=>typeof v==='boolean'?v:fail(400,'Flag de revisão inválida');
const nodeSql=`SELECT n.id,n.kind,n.alias,n.model_alias,n.gateway_id,n.modalities,n.documentation_reviewed,n.privacy_reviewed,n.contingency_reviewed,n.readiness,n.updated_at,
 iot_fixture_status(n.tenant_id,n.unit_id,n.id,statement_timestamp()) AS heartbeat_status,
 (SELECT max(h.recorded_at) FROM iot_fixture_heartbeat h WHERE (h.tenant_id,h.unit_id,h.node_id)=(n.tenant_id,n.unit_id,n.id)) AS last_fixture_heartbeat
 FROM iot_fixture_node n WHERE n.tenant_id=$1 AND n.unit_id=$2`;
async function getNode(tx:Tx,c:Context,id:string){return {...found(await rows(tx,nodeSql+' AND n.id=$3',[...params(c),id])),synthetic:true};}
function demoAlias(v:unknown,label:string,limit:number){const r=string(v,label,limit);if(!/^DEMO-[A-Z0-9_-]+$/.test(r))fail(400,'Use somente alias fictício DEMO-');return r}
function declaredModalities(v:unknown,kind:string){if(!Array.isArray(v)||v.length>4||v.some(x=>!modality.has(x))||new Set(v).size!==v.length||kind==='gateway'&&v.length!==0||kind==='device'&&!v.length)fail(400,'Modalidades declaradas inválidas');return v as string[]}
const prefSql='SELECT p.id,p.student_id,s.display_name,p.preferred_method,p.alternative_method,p.updated_at FROM student_identification_preference p JOIN student s ON (s.tenant_id,s.id)=(p.tenant_id,p.student_id) WHERE p.tenant_id=$1 AND p.unit_id=$2';
export function iotRoute(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):ModuleCommand|null{
 if(!iotResources.has(resource))return null;
 if(method==='GET'&&resource==='iot-heartbeats'&&!id&&!action){
  if([...query.keys()].some(k=>k!=='nodeId')||query.getAll('nodeId').length>1)fail(400,'Filtro inválido');
  const nodeId=query.has('nodeId')?uuid(query.get('nodeId'),'Registro local'):null;
  return {write:false,fields:[],status:200,run:async(tx,c)=>listResult(await rows(tx,'SELECT id,node_id,recorded_at FROM iot_fixture_heartbeat WHERE tenant_id=$1 AND unit_id=$2 AND ($3::uuid IS NULL OR node_id=$3) ORDER BY recorded_at DESC,id LIMIT 100',[...params(c),nodeId]))};
 }
 if(query.size)fail(400,'Filtro inesperado');
 if(method==='GET'&&resource==='iot-nodes'&&!action)return {write:false,fields:[],status:200,run:async(tx,c)=>id?getNode(tx,c,id):listResult(await rows(tx,nodeSql+' ORDER BY n.kind DESC,n.alias LIMIT 100',params(c)))};
 if(method==='GET'&&resource==='iot-preferences'&&!id&&!action)return {write:false,fields:[],status:200,run:async(tx,c)=>listResult(await rows(tx,prefSql+' ORDER BY s.display_name,p.id LIMIT 100',params(c)))};
 if(method==='POST'&&resource==='iot-nodes'&&!id&&!action)return {write:true,fields:['kind','alias','modelAlias','gatewayId','modalities'],status:201,run:async(tx,c,input)=>{
  const kind=input.kind==='gateway'||input.kind==='device'?input.kind:fail(400,'Tipo local inválido'),alias=demoAlias(input.alias,'Alias',35),model=demoAlias(input.modelAlias,'Modelo fictício',45);
  const gateway=kind==='device'?uuid(input.gatewayId,'Gateway fictício'):null;
  if(kind==='gateway'&&input.gatewayId!=null)fail(400,'Gateway não possui pai');
  const modes=declaredModalities(input.modalities,kind);
  const n=found(await rows(tx,'INSERT INTO iot_fixture_node(tenant_id,unit_id,kind,alias,model_alias,gateway_id,modalities) VALUES($1,$2,$3,$4,$5,$6,$7::text[]) RETURNING id',[...params(c),kind,alias,model,gateway,modes]));
  return getNode(tx,c,n.id);
 }};
 if(method==='POST'&&resource==='iot-nodes'&&id&&action==='checklist')return {write:true,fields:['documentationReviewed','privacyReviewed','contingencyReviewed'],status:200,run:async(tx,c,input)=>{
  found(await rows(tx,'UPDATE iot_fixture_node SET documentation_reviewed=$4,privacy_reviewed=$5,contingency_reviewed=$6 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3 RETURNING id',[...params(c),id,bool(input.documentationReviewed),bool(input.privacyReviewed),bool(input.contingencyReviewed)]));
  return getNode(tx,c,id);
 }};
 if(method==='POST'&&resource==='iot-nodes'&&id&&action==='heartbeat')return {write:true,fields:[],status:201,run:async(tx,c)=>{
  await getNode(tx,c,id);
  const receipt=found(await rows(tx,'INSERT INTO iot_fixture_heartbeat(tenant_id,unit_id,node_id) VALUES($1,$2,$3) RETURNING id,node_id,recorded_at',[...params(c),id]));
  return {...receipt,synthetic:true,kind:'local_fixture_receipt',node:await getNode(tx,c,id)};
 }};
 if(method==='POST'&&resource==='iot-preferences'&&!id&&!action)return {write:true,fields:['studentId','preferredMethod'],status:200,run:async(tx,c,input)=>{
  const student=uuid(input.studentId,'Aluno'),preferred=typeof input.preferredMethod==='string'&&methods.has(input.preferredMethod)?input.preferredMethod:fail(400,'Preferência não biométrica inválida');
  if(!(await rows(tx,'SELECT student_id FROM student_unit WHERE tenant_id=$1 AND unit_id=$2 AND student_id=$3',[...params(c),student])).length)fail(404,'Vínculo local não encontrado');
  await tx.query('INSERT INTO student_identification_preference(tenant_id,unit_id,student_id,preferred_method) VALUES($1,$2,$3,$4) ON CONFLICT(tenant_id,unit_id,student_id) DO UPDATE SET preferred_method=EXCLUDED.preferred_method',[...params(c),student,preferred]);
  return {...found(await rows(tx,prefSql+' AND p.student_id=$3',[...params(c),student])),synthetic:true};
 }};
 return null;
}
