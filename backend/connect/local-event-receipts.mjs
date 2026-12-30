// Athlyon Connect: pure in-process synthetic health/identification receipts.
// No transport, credentials, hardware, biometric material, identity lookup,
// decision granting admission, confirmed passage, or side effects. Not a device protocol.
import {createHash} from 'node:crypto';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const SUBJECT=/^DEMO-SUBJECT-[A-F0-9]{32}$/;
const healthStates=new Set(['observed','degraded','offline']);
const common=['kind','tenantId','unitId','nodeId','sequence','nonce','issuedAt','expiresAt'];
const timestamp=v=>Number.isSafeInteger(v)&&v>=0;
function fail(code){const error=new Error(code);error.code=code;throw error}
function exact(obj,keys){return obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.getPrototypeOf(obj)===Object.prototype&&Object.keys(obj).length===keys.length&&keys.every(key=>Object.hasOwn(obj,key))}
function ids(obj){return [obj.tenantId,obj.unitId,obj.nodeId].every(x=>typeof x==='string'&&UUID.test(x))}
function scope(obj){return [obj.tenantId,obj.unitId,obj.nodeId].join('/')}
function copy(v){return Object.freeze({...v})}
function validTime(now){if(!timestamp(now))fail('invalid_local_clock')}
function parse(input){
 const additional=input?.kind==='health_observation'?['health']:input?.kind==='identification_receipt'?['subjectRef']:null;
 if(!additional||!exact(input,[...common,...additional]))fail('invalid_receipt_fields');
 if(!ids(input)||!Number.isSafeInteger(input.sequence)||input.sequence<1||typeof input.nonce!=='string'||!UUID.test(input.nonce)||!timestamp(input.issuedAt)||!timestamp(input.expiresAt)||input.expiresAt<=input.issuedAt||input.expiresAt-input.issuedAt>60000)fail('invalid_receipt_envelope');
 if(input.kind==='health_observation'&&!healthStates.has(input.health))fail('invalid_health_observation');
 if(input.kind==='identification_receipt'&&(typeof input.subjectRef!=='string'||!SUBJECT.test(input.subjectRef)))fail('invalid_opaque_fixture_reference');
 // Stable key ordering for identical semantic retries.
 const normalized={};for(const k of [...common,...additional])normalized[k]=input[k];
 return normalized;
}
export function createLocalReceiptLedger({nodes,maxReceipts=1000}={}){
 if(process.env.NODE_ENV==='production')fail('fixture_only');
 if(!Array.isArray(nodes)||nodes.length===0||nodes.length>100||!Number.isSafeInteger(maxReceipts)||maxReceipts<1||maxReceipts>10000)fail('invalid_fixture_registry');
 const registry=new Map(),records=new Map();let stored=0;
 // A trusted test harness supplies pre-registered synthetic scopes, never
 // accepted from event sender data. This is not authentication.
 for(const n of nodes){if(!exact(n,['tenantId','unitId','nodeId'])||!ids(n)||registry.has(scope(n)))fail('invalid_fixture_registry');registry.set(scope(n),{sequence:0,latestHealth:null});records.set(scope(n),new Map())}
 const registered=(n)=>{if(!ids(n)||!registry.has(scope(n)))fail('unregistered_fixture_scope');return registry.get(scope(n))};
 function classify(node,now){
  if(!node.latestHealth)return 'not_observed';
  if(now>=node.latestHealth.expiresAt)return 'fixture_stale';
  return node.latestHealth.health==='offline'?'fixture_offline':node.latestHealth.health==='degraded'?'fixture_degraded':'fixture_observed';
 }
 function receive(input,now){
  validTime(now);const e=parse(input),state=registered(e),byNonce=records.get(scope(e));
  // No claimed emergency, admission, device action or physical entry is accepted.
  if(e.issuedAt>now+5000||now>=e.expiresAt)fail('expired_or_future_receipt');
  const hash=createHash('sha256').update(JSON.stringify(e)).digest('hex'),previous=byNonce.get(e.nonce);
  if(previous){if(previous.hash!==hash)fail('receipt_nonce_conflict');return copy({...previous.receipt,replayed:true})}
  if(e.sequence!==state.sequence+1)fail('receipt_sequence_out_of_order');
  if(stored>=maxReceipts)fail('fixture_capacity_reached');
  // Local timestamp only; claimed timestamp is retained for expiry, never
  // interpreted as proof of presence or a trusted time from physical equipment.
  const receipt=copy({synthetic:true,kind:e.kind,tenantId:e.tenantId,unitId:e.unitId,nodeId:e.nodeId,sequence:e.sequence,nonce:e.nonce,recordedAt:now,expiresAt:e.expiresAt,
   ...(e.kind==='health_observation'?{health:e.health}:{subjectRef:e.subjectRef}),physicalPresence:'not_established',replayed:false});
  byNonce.set(e.nonce,{hash,receipt});stored++;state.sequence=e.sequence;
  if(e.kind==='health_observation')state.latestHealth=receipt;
  return receipt;
 }
 function status(n,now){
  validTime(now);const state=registered(n);
  return copy({synthetic:true,tenantId:n.tenantId,unitId:n.unitId,nodeId:n.nodeId,lastSequence:state.sequence,healthStatus:classify(state,now),lastHealthAt:state.latestHealth?.recordedAt??null,physicalPresence:'not_established',admission:'not_evaluated',emergencyExit:'outside_scope_independent'});
 }
 return Object.freeze({receive,status});
}
