import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {hasResource,fields} from '../api/domain.ts';
import {resolveModuleCommand} from '../api/module-router.ts';
import {verifiedAgendaResources,verifiedAgendaFields} from './verified-agenda.mjs';
import {verifiedEnrollmentFields} from './verified-enrollment.mjs';
import {createDb,seedDemo} from '../db/index.mjs';
import {createAuthAdapter} from './adapter.mjs';
import {createSyntheticAuth} from './session.mjs';
import {startVerifiedOperationalApi} from './verified-operations.mjs';
import {publishContractTerms} from '../api/modules/contract-terms.ts';
const doc=JSON.parse(await readFile(new URL('../../docs/openapi-verified-local.json',import.meta.url),'utf8'));
const prefix='/tenants/{tenantId}/units/{unitId}/',methods=['get','post','patch'];
const deref=ref=>{assert.ok(ref.startsWith('#/'), 'Only local references are allowed');let v=doc;for(const k of ref.slice(2).split('/')){assert.ok(Object.hasOwn(v,k),'Unresolved '+ref);v=v[k]}return v};
const resolve=s=>s.$ref?deref(s.$ref):s;
function walk(x,visit){if(x&&typeof x==='object'){visit(x);for(const v of Object.values(x))walk(v,visit)}}
// Deliberately small local assertion helper for the schema keywords used in
// this contract. Full OpenAPI/JSON Schema structural validation is separate.
function matches(input,raw,path='$'){
 const s=resolve(raw);
 if(s.anyOf){assert.ok(s.anyOf.some(v=>{try{matches(input,v,path);return true}catch{return false}}),path+' anyOf mismatch');return}
 if(s.oneOf){assert.equal(s.oneOf.filter(v=>{try{matches(input,v,path);return true}catch{return false}}).length,1,path+' oneOf mismatch');return}
 if(Object.hasOwn(s,'const'))assert.deepEqual(input,s.const,path);
 if(s.enum)assert.ok(s.enum.includes(input),path+' enum mismatch');
 if(s.type==='object'){
  assert.ok(input&&typeof input==='object'&&!Array.isArray(input),path);
  for(const k of s.required??[])assert.ok(Object.hasOwn(input,k),path+'.'+k+' missing');
  for(const [k,v] of Object.entries(input)){
   if(s.properties?.[k])matches(v,s.properties[k],path+'.'+k);else assert.notEqual(s.additionalProperties,false,path+'.'+k+' unexpected');
  }
  if(s.minProperties!==undefined)assert.ok(Object.keys(input).length>=s.minProperties,path);
 }else if(s.type==='array'){
  assert.ok(Array.isArray(input),path);
  if(s.minItems!==undefined)assert.ok(input.length>=s.minItems,path);
  if(s.maxItems!==undefined)assert.ok(input.length<=s.maxItems,path);
  if(s.uniqueItems)assert.equal(new Set(input.map(x=>JSON.stringify(x))).size,input.length,path);
  for(const [i,v] of input.entries())matches(v,s.items,path+'['+i+']');
 }else if(s.type==='null')assert.equal(input,null,path);
 else if(s.type==='integer'){assert.ok(Number.isSafeInteger(input),path);if(s.minimum!==undefined)assert.ok(input>=s.minimum,path);if(s.maximum!==undefined)assert.ok(input<=s.maximum,path)}
 else if(s.type==='boolean')assert.equal(typeof input,'boolean',path);
 else if(s.type==='string'){
  assert.equal(typeof input,'string',path);
  if(s.pattern)assert.match(input,new RegExp(s.pattern),path);
  if(s.minLength!==undefined)assert.ok([...input].length>=s.minLength,path);
  if(s.maxLength!==undefined)assert.ok([...input].length<=s.maxLength,path);
  if(s.format==='uuid')assert.match(input,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,path);
  if(s.format==='date-time')assert.ok(Number.isFinite(Date.parse(input))&&input.includes('T'),path);
  if(s.format==='date')assert.match(input,/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,path);
 }
}
test('OpenAPI local references, operation allowlist, permission metadata and router request fields match',async()=>{
 assert.equal(doc.openapi,'3.1.0');assert.equal(doc.security[0].FixtureBearer.length,0);
 assert.equal(doc.servers[0].url,'http://127.0.0.1:{port}/api/v1');
 walk(doc,x=>{if(x.$ref)deref(x.$ref)});
 const ids=new Set();let count=0;
 for(const [path,entry] of Object.entries(doc.paths)){
  assert.ok(path.startsWith(prefix));const placeholders=[...path.matchAll(/\{([^}]+)\}/g)].map(m=>m[1]);
  const params=entry.parameters.map(resolve);assert.deepEqual(params.map(p=>p.name).sort(),placeholders.sort());assert.ok(params.every(p=>p.in==='path'&&p.required));
  for(const method of methods){
   const operation=entry[method];if(!operation)continue;count++;
   assert.ok(!ids.has(operation.operationId));ids.add(operation.operationId);
   const [resource,id,action]=path.slice(prefix.length).split('/');
   const body=operation.requestBody?resolve(operation.requestBody.content['application/json'].schema):null;
   if(hasResource(resource)){
    assert.ok(method==='get'||resource==='students'&&['post','patch'].includes(method));
    if(body)assert.deepEqual(Object.keys(body.properties).sort(),[...fields.students].sort());
   }else if(resource==='verified-enrollments'){
    if(body)assert.deepEqual(Object.keys(body.properties).sort(),[...verifiedEnrollmentFields].sort());
   }else if(verifiedAgendaResources.includes(resource)){
    if(body)assert.deepEqual(Object.keys(body.properties).sort(),[...verifiedAgendaFields(resource,action)].sort());
   }else if(resource==='network-summary'){assert.equal(method,'get')}
   else{
    const command=await resolveModuleCommand(method.toUpperCase(),resource,id?'10000000-0000-4000-8000-000000000001':undefined,action,new URLSearchParams());
    assert.ok(command);assert.equal(command.write,method!=='get');assert.ok(operation.responses[command.status]);
    if(body)assert.deepEqual(Object.keys(body.properties).sort(),[...command.fields].sort());
   }
   if(method!=='get'){
    assert.equal(operation['x-required-assurance'],'aal2');
    assert.ok(operation.parameters.map(resolve).some(p=>p.name==='Idempotency-Key'&&p.required));
   }
  }
 }
 assert.equal(count,doc['x-coverage'].verifiedOperations);
 assert.equal(count,39);
});
test('documented OpenAPI operations validate actual HTTP request/response shapes for all 39 signed operations',async t=>{
 const db=await createDb();t.after(()=>db.close());const d=await seedDemo(db);
 const subject=async id=>(await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[id])).rows[0].auth_subject;
 const subs=await Promise.all([d.actorId,d.receptionActorId].map(subject));const auth=await createSyntheticAuth({subjects:subs});
 const [owner,reception]=await Promise.all(subs.map(s=>auth.issueFixtureSession(s,{assurance:'aal2'})));
 const api=await startVerifiedOperationalApi({adapter:createAuthAdapter({db,verifySession:auth.verifySession})});t.after(()=>api.close());
 const root='http://127.0.0.1:'+api.server.address().port+'/api/v1/tenants/'+d.tenantId+'/units/'+d.unitId+'/';
 const visited=new Set();
 async function call(path,method='get',{id,query='',body,session=owner,etag,key=randomUUID()}={}){
  const op=doc.paths[prefix+path]?.[method];assert.ok(op,'Undocumented '+method+' '+path);
  if(body!==undefined)matches(body,op.requestBody.content['application/json'].schema);
  const url=root+path.replace('{id}',id)+query;
  const res=await fetch(url,{method:method.toUpperCase(),headers:{authorization:session.authorization,...(body===undefined?{}:{'content-type':'application/json','idempotency-key':key}),...(etag?{'if-match':etag}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const value=await res.json();assert.ok(res.status<300,op.operationId+' '+res.status+' '+JSON.stringify(value));assert.ok(op.responses[res.status],op.operationId+' response status');
  const response=resolve(op.responses[res.status]);matches(value,response.content['application/json'].schema,op.operationId);assert.equal(res.headers.get('cache-control'),'no-store');
  if(response.headers.ETag)assert.match(res.headers.get('etag'),/^"[1-9][0-9]*"$/);
  visited.add(op.operationId);return {value,etag:res.headers.get('etag')};
 }
 const created=await call('students','post',{body:{name:'Aluno Exemplo OpenAPI',memberRef:'DEMO-OPENAPI'},session:reception});
 const sid=created.value.id;
 await call('students/{id}','patch',{id:sid,etag:created.etag,body:{name:'Aluno Exemplo OpenAPI Corrigido'}});
 await call('students');await call('students/{id}','get',{id:sid});
 await call('plans');await call('plans/{id}','get',{id:d.planId});
 const context={tenantId:d.tenantId,unitId:d.unitId,actorId:d.actorId};
 const policy={title:'DEMO Termo',rights:'DEMO direitos',duties:'DEMO deveres',conduct:'DEMO conduta',durationDays:null,modalities:['DEMO treino'],unitScope:'home_unit',renewal:'manual',initialFeeMinor:0,discountMinor:0,loyaltyDays:0,noticeDays:0,freezeAllowed:false,freezeMaxDays:null,cancellationRule:'none',cancellationFixedMinor:0,cancellationBasisPoints:0};
 await db.withContext(context,tx=>publishContractTerms(tx,context,d.planId,policy));
 const args={studentId:sid,planId:d.planId},q=(await call('verified-enrollments','get',{query:'?'+new URLSearchParams(args)})).value;
 const input={...args,planVersion:q.plan.version,termsVersion:q.academy.version,academyDocumentHash:q.academy.documentHash,systemTermsVersion:q.system.version,systemDocumentHash:q.system.documentHash,terms:true,systemTerms:true,acceptanceRef:'DEMO-OAS-ACADEMY',systemAcceptanceRef:'DEMO-OAS-SYSTEM',academyRubricRef:'DEMO-OAS-RUBRIC-A',systemRubricRef:'DEMO-OAS-RUBRIC-S',signatureRef:'DEMO-OAS-SIGN'};
 const e=(await call('verified-enrollments','post',{body:input})).value;
 await call('verified-enrollments/{id}','get',{id:e.enrollmentId,query:'?invoiceId='+e.invoiceId});
 for(const resource of ['enrollments','contracts','invoices','entitlements']){
  const list=(await call(resource)).value;assert.equal(list.items.length,1);await call(resource+'/{id}','get',{id:list.items[0].id});
 }
 const modality=(await call('verified-agenda-modalities','post',{body:{name:'DEMO Yoga'}})).value,room=(await call('verified-agenda-rooms','post',{body:{name:'DEMO Sala',capacity:1}})).value;
 const cls=(await call('verified-agenda-classes','post',{body:{name:'DEMO Turma',modalityId:modality.id,roomId:room.id,capacity:1}})).value;
 const session=(await call('verified-agenda-sessions','post',{body:{classId:cls.id,startsAt:new Date(Date.now()+3600000).toISOString(),endsAt:new Date(Date.now()+7200000).toISOString()}})).value;
 const reservation=(await call('verified-agenda-reservations','post',{body:{sessionId:session.id,studentId:sid},session:reception})).value;
 for(const [kind,record] of Object.entries({modalities:modality,rooms:room,classes:cls,sessions:session,reservations:reservation})){
  const r='verified-agenda-'+kind;await call(r,'get',{session:reception});await call(r+'/{id}','get',{id:record.id,session:reception});
 }
 await call('verified-agenda-reservations/{id}/cancel','post',{id:reservation.id,body:{},session:reception});
 await call('verified-agenda-sessions/{id}/cancel','post',{id:session.id,body:{}});
 await call('network-summary','get',{query:'?start=2026-01-01&end=2026-12-31'});await call('operations-overview');
 const imported=(await call('operations-imports','post',{body:{rows:[{name:'Aluno Exemplo Importado',memberRef:'DEMO-OPENAPI-IMPORT'}]}})).value;
 await call('operations-imports/{id}','get',{id:imported.id});
 await call('operations-imports/{id}/commit','post',{id:imported.id,body:{}});
 assert.equal(visited.size,doc['x-coverage'].verifiedOperations);
});
