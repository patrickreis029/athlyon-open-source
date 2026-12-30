// Verified, loopback-only operational API. No fixture header or key issuance.
// Auth verifier and DB adapter are provided by trusted server harness.
import {createServer} from 'node:http';
import {AuthBoundaryError,isUuid} from './session.mjs';
import {modulePrefix,resolveModuleCommand} from '../api/module-router.ts';
import {idempotent} from '../api/idempotency.ts';
import {body,respond,failure,string,fail} from '../api/http.ts';
import {list,get,hasResource,create,fields} from '../api/domain.ts';
import {matchVersion,updateStudent} from '../api/lifecycle.ts';
import {networkSummary,networkDates} from '../api/modules/network-summary.ts';
import {createVerifiedEnrollmentService,verifiedEnrollmentFields} from './verified-enrollment.mjs';
import {createVerifiedAgendaService,verifiedAgendaResources,verifiedAgendaFields} from './verified-agenda.mjs';

// This loopback server is strictly synthetic; avoid accidental real-looking
// student identity data even with a valid signed fixture session.
function requireSyntheticStudent(input,creating){
 if((creating||Object.hasOwn(input,'name'))&&(typeof input.name!=='string'||!/^Aluno Exemplo [\p{L}\p{N} ._-]{1,120}$/u.test(input.name)))fail(400,'Use synthetic student name');
 if((creating||Object.hasOwn(input,'memberRef'))&&(typeof input.memberRef!=='string'||!/^DEMO-[A-Z0-9_-]{1,100}$/.test(input.memberRef)))fail(400,'Use synthetic student reference');
}

export async function startVerifiedOperationalApi({adapter,port=0}={}){
 if(process.env.NODE_ENV==='production')throw new Error('A real server configuration and review are required before production; local verified API disabled.');
 if(!adapter?.withVerifiedContext||!Number.isSafeInteger(port)||port<0||port>65535)throw new Error('Trusted auth adapter required.');
 const verifiedEnrollment=createVerifiedEnrollmentService({adapter});
 const verifiedAgenda=createVerifiedAgendaService({adapter});
 async function handle(req,res){
  if(req.headers['x-demo-session']!==undefined)throw new AuthBoundaryError();
  const method=req.method??'';
  if(!['GET','POST','PATCH'].includes(method)||typeof req.url!=='string')return respond(res,404,{error:'Route unavailable'});
  const url=new URL(req.url,'http://127.0.0.1');
  const match=url.pathname.match(/^\/api\/v1\/tenants\/([^/]+)\/units\/([^/]+)\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?$/);
  if(!match)return respond(res,404,{error:'Route unavailable'});
  const [,tenantId,unitId,resource,id,action]=match;
  if(!isUuid(tenantId)||!isUuid(unitId)||id&&!isUuid(id))return respond(res,400,{error:'Invalid route target'});
  const write=method!=='GET';
  // Narrow signed enrollment entry points; their service owns the single
  // verified transaction. Never nest a verified-context transaction or use
  // the legacy header authentication path for these routes.
  if(resource==='verified-enrollments'){
   const scope={tenantId,unitId};
   const exactQuery=keys=>url.searchParams.size===keys.length&&keys.every(k=>url.searchParams.getAll(k).length===1);
   if(method==='GET'&&!id&&!action&&exactQuery(['studentId','planId'])){
    return respond(res,200,await verifiedEnrollment.quote(req.headers.authorization,scope,{studentId:url.searchParams.get('studentId'),planId:url.searchParams.get('planId')}));
   }
   if(method==='POST'&&!id&&!action&&!url.search){
    const created=await verifiedEnrollment.create(req.headers.authorization,scope,()=>body(req,verifiedEnrollmentFields),req.headers['idempotency-key']);
    return respond(res,created.status,created.value);
   }
   if(method==='GET'&&id&&!action&&exactQuery(['invoiceId'])){
    return respond(res,200,await verifiedEnrollment.get(req.headers.authorization,scope,{enrollmentId:id,invoiceId:url.searchParams.get('invoiceId')}));
   }
   return respond(res,404,{error:'Route unavailable'});
  }
  // Explicit signed agenda with existing live RLS permissions. Non-owner
  // reception may reserve/cancel a reservation, never configure sessions.
  if(verifiedAgendaResources.includes(resource)){
   const scope={tenantId,unitId},authorization=req.headers.authorization,key=req.headers['idempotency-key'];
   if(url.search)return respond(res,404,{error:'Route unavailable'});
   if(method==='GET'&&!action)return respond(res,200,await verifiedAgenda.read(authorization,scope,resource,id));
   if(method==='POST'&&!id&&!action){
    const created=await verifiedAgenda.create(authorization,scope,resource,()=>body(req,verifiedAgendaFields(resource)),key);
    return respond(res,created.status,created.value);
   }
   if(method==='POST'&&id&&action==='cancel'&&['verified-agenda-sessions','verified-agenda-reservations'].includes(resource)){
    const cancelled=await verifiedAgenda.cancel(authorization,scope,resource,id,()=>body(req,[]),key);
    return respond(res,cancelled.status,cancelled.value);
   }
   return respond(res,404,{error:'Route unavailable'});
  }
  // Network is intentionally a separate tenant-wide read transaction, never
  // widening an ordinary unit-scoped context. The requested unit remains an
  // anchor validated by networkSummary's single authorized SQL statement.
  if(resource==='network-summary'){
   const result=await adapter.withVerifiedContext(req.headers.authorization,{tenantId},async(tx,context,auth)=>{
    if(!auth.owner)throw new AuthBoundaryError(403);
    if(write||id||action)return {status:404,value:{error:'Route unavailable'}};
    const {start,end}=networkDates(url.searchParams);
    return {status:200,value:await networkSummary(tx,{...context,unitId},start,end)};
   },{allowTenantScope:true,requireAal2:write});
   return respond(res,result.status,result.value);
  }
  const result=await adapter.withVerifiedContext(req.headers.authorization,{tenantId,unitId},async(tx,context,auth)=>{
   if(modulePrefix(resource)){
    if(!auth.owner)throw new AuthBoundaryError(403);
    if(!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",[tenantId,unitId])).rows[0]?.allowed)throw new AuthBoundaryError(403);
    const command=await resolveModuleCommand(method,resource,id,action,url.searchParams);
    if(!command)return {status:404,value:{error:'Route unavailable'}};
    if(command.write!==write)throw new AuthBoundaryError(403);
    if(command.authorize)await command.authorize(tx,context);
    if(!write)return {status:command.status,value:await command.run(tx,context,{})};
    const input=await body(req,command.fields),key=string(req.headers['idempotency-key'],'Idempotency-Key',120);
    const op=[resource,method,id??'',action??''].join(':');
    return idempotent(tx,context,op,key,input,()=>command.run(tx,context,input,key),command.status);
   }
   // Explicit student registration/correction slice. Verify live membership
   // before looking up idempotency receipts or accepting a body. Creation is
   // granted to student.write; correction retains the owner-only policy of
   // the existing lifecycle. These commands cannot activate enrollment/access.
   if(resource==='students'&&write&&!action&&!url.search&&((method==='POST'&&!id)||(method==='PATCH'&&id))){
    if(method==='PATCH'&&!auth.owner)throw new AuthBoundaryError(403);
    if(!(await tx.query("SELECT can_unit($1,$2,'student.write') AS allowed",[tenantId,unitId])).rows[0]?.allowed)throw new AuthBoundaryError(403);
    const key=string(req.headers['idempotency-key'],'Idempotency-Key',120);
    const input=await body(req,fields.students);
    requireSyntheticStudent(input,method==='POST');
    if(method==='POST')return idempotent(tx,context,'verified.students.create',key,input,()=>create(tx,context,'students',input),201);
    const version=matchVersion(req.headers['if-match']);
    return idempotent(tx,context,'verified.students.update:'+id,key,{...input,expectedVersion:version},()=>updateStudent(tx,context,id,input,version),200);
   }
   // Remaining core resources are read-only and live-scoped by database
   // grants; invoice reads have a dedicated permission. No synthetic payment
   // confirmation, contract signature or access transition is enabled here.
   if(write||action||!hasResource(resource))return {status:404,value:{error:'Route unavailable'}};
   const queryKeys=[...url.searchParams.keys()];if(id&&queryKeys.length||queryKeys.some(k=>!['cursor','limit'].includes(k))||new Set(queryKeys).size!==queryKeys.length)return {status:400,value:{error:'Unexpected query'}};
   const cursor=url.searchParams.get('cursor'),limit=Number(url.searchParams.get('limit')??25);
   if(cursor!==null&&!isUuid(cursor)||!Number.isInteger(limit)||limit<1||limit>100)return {status:400,value:{error:'Invalid pagination'}};
   const permission=resource==='invoices'?'invoice.read':'read';
   if(!(await tx.query('SELECT can_unit($1,$2,$3) AS allowed',[tenantId,unitId,permission])).rows[0]?.allowed)throw new AuthBoundaryError(403);
   return {status:200,value:id?await get(tx,context,resource,id):await list(tx,context,resource,cursor,limit)};
  },{requireAal2:write});
  if(resource==='students'&&(id||write)&&result.status<300&&Number.isInteger(result.value?.version))res.setHeader('ETag','"'+result.value.version+'"');
  respond(res,result.status,result.value);
 }
 const server=createServer((req,res)=>handle(req,res).catch(e=>{
   if(e instanceof AuthBoundaryError||e?.code==='DB_SCOPE_DENIED'){const status=e?.code==='DB_SCOPE_DENIED'?403:e.status;if(status===401)res.setHeader('WWW-Authenticate','Bearer');return respond(res,status,{title:status===403?'Access denied':'Authentication required',status})}
   return failure(res,e)
 }));
 server.headersTimeout=5000;server.requestTimeout=10000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.off('error',reject);resolve()})});
 return {server,close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}
