import {createServer} from 'node:http';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {pathToFileURL} from 'node:url';
import {createDb,seedDemo} from '../db/index.mjs';
import {HttpError,fail,body,respond,failure,string,uuid} from './http.ts';
import {create,get,list,signed,updatePlan,fields,hasResource,hashInput} from './domain.ts';
import type {Tx,Context} from './domain.ts';
import {syntheticPayment} from './payment.ts';
import {teamKinds,teamFields,teamList,teamCreate,teamRevoke} from './team.ts';
import {planPolicyFields} from './plan-policy.ts';
import {studentActions,enrollmentActions,matchVersion,updateStudent,manageStudent,manageEnrollment,accessState,cardReadiness} from './lifecycle.ts';
import {integrationFlagFields,integrationList,integrationGet,integrationCreate,integrationUpdate,diagnosticList,diagnosticCreate} from './integrations.ts';

import {modulePrefix,resolveModuleCommand} from './module-router.ts';
import {idempotent} from './idempotency.ts';
import {networkSummary,networkDates} from './modules/network-summary.ts';

type Session={tenantId:string;actorId:string;units:string[];role:'owner'|'reception'|'finance'|'employee'};
type Db=Awaited<ReturnType<typeof createDb>>;
const protectedAction=(s:Session,_resource:string,_write:boolean,domain=false)=>{
  if(domain&&s.role!=='owner') fail(403,'Action unavailable for this fixture role');
  // Every ordinary action is checked against live membership in DB transaction.
};
async function checkEmployee(tx:Tx,c:Context,s:Session,resource:string,write:boolean) {
  if(s.role==='owner') return;
  const writeKeys:Record<string,string>={students:'student.write',plans:'plan.write',enrollments:'enrollment.write',invoices:'invoice.write'};
  const permission=write?writeKeys[resource]:resource==='invoices'?'invoice.read':'read';
  if(!permission||!(await tx.query('SELECT can_unit($1,$2,$3) AS allowed',[c.tenantId,c.unitId,permission])).rows[0]?.allowed)
    fail(403,'Action unavailable for this fixture employee');
}
const headerKey=(req:IncomingMessage)=>string(req.headers['idempotency-key'],'Idempotency-Key',120);

export async function startLocalApi({port=8790,dataDir}: {port?:number;dataDir?:string}={}) {
  if(process.env.NODE_ENV==='production') throw new Error('Local fixture API forbidden in production');
  if(!Number.isSafeInteger(port)||port<0||port>65535) throw new Error('Invalid port');
  const db:Db=await createDb({allowDevDomain:true,...(dataDir?{dataDir}:{})});
  const ids=await seedDemo(db);
  // Public labels, not authentication tokens. Local fixture only; a production
  // adapter MUST verify real sessions and derive memberships server-side.
  const sessions:Record<string,Session>={
    'demo-a-owner':{tenantId:ids.tenantId,actorId:ids.actorId,units:[ids.unitId,ids.secondUnitId],role:'owner'},
    'demo-b-owner':{tenantId:ids.otherTenantId,actorId:ids.otherActorId,units:[ids.otherUnitId,ids.otherSecondUnitId],role:'owner'},
    'demo-a-reception':{tenantId:ids.tenantId,actorId:ids.receptionActorId,units:[ids.unitId],role:'reception'},
    'demo-a-finance':{tenantId:ids.tenantId,actorId:ids.financeActorId,units:[ids.unitId],role:'finance'},
    'demo-a-employee':{tenantId:ids.tenantId,actorId:ids.employeeActorId,units:[ids.unitId,ids.secondUnitId],role:'employee'},
    'demo-b-employee':{tenantId:ids.otherTenantId,actorId:ids.otherEmployeeActorId,units:[ids.otherUnitId,ids.otherSecondUnitId],role:'employee'},
  };
  async function handle(req:IncomingMessage,res:ServerResponse) {
    if(!req.url||!req.method) fail(400,'Invalid request');
    const url=new URL(req.url,'http://127.0.0.1');
    if(req.method==='GET'&&url.pathname==='/api/v1/health') return respond(res,200,{status:'available'});
    const label=req.headers['x-demo-session'];
    if(typeof label!=='string'||!Object.hasOwn(sessions,label)) fail(401,'A local fixture session is required');
    const session=sessions[label as string];
    if(req.method==='GET'&&url.pathname==='/dev/session'&&!url.search) return respond(res,200,{tenantId:session.tenantId,unitIds:session.units,role:session.role,synthetic:true});
    const route=url.pathname.match(/^\/api\/v1\/tenants\/([^/]+)\/units\/([^/]+)\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?$/);
    const devRoute=url.pathname.match(/^\/dev\/tenants\/([^/]+)\/units\/([^/]+)\/payment-events$/);
    if(!route&&!devRoute) fail(404,'Route not implemented');
    const [,tenantId,unitId,resource,id,action]=route??[...devRoute!,'payment',undefined,undefined];
    uuid(tenantId,'tenantId'); uuid(unitId,'unitId');
    if(session.tenantId!==tenantId||!session.units.includes(unitId)) fail(404,'Record not found');
    const context={tenantId,unitId,actorId:session.actorId};
    if(devRoute) {
      if(req.method!=='POST'||url.search) fail(404,'Route not implemented');
      protectedAction(session,'payment',true,true);
      const input=await body(req,fields.payment);
      const result=await db.withDomainContext(context,async(tx:Tx)=>syntheticPayment(tx,context,input));
      return respond(res,200,result);
    }
    if(resource==='network-summary') {
      if(req.method!=='GET'||id||action) fail(404,'Network summary is read-only');
      if(session.role!=='owner') fail(403,'Network summary requires a tenant-wide owner');
      const {start,end}=networkDates(url.searchParams);
      const value=await db.withContext({tenantId,actorId:session.actorId},(tx:Tx)=>networkSummary(tx,context,start,end));
      return respond(res,200,value);
    }
    if(modulePrefix(resource)) {
      // New operational modules are owner-only during the local fixture increment;
      // each module's database policies additionally restrict the authorized unit.
      const delegated=modulePrefix(resource)==='agenda'||modulePrefix(resource)==='student';
      if(session.role!=='owner'&&!(delegated&&session.role==='reception')) fail(403,'Module unavailable for this fixture role');
      if(id)uuid(id,'id');
      const command=await resolveModuleCommand(req.method??'',resource,id,action,url.searchParams);
      if(!command)fail(404,'Module route unavailable');
      const authorize=async(tx:Tx)=>{
        if(delegated){if(!command.authorize)fail(403,'Missing live module authorization');await command.authorize(tx,context)}
        else if(!(await tx.query("SELECT can_unit($1,$2,'identity.link') AS allowed",[tenantId,unitId])).rows[0]?.allowed)fail(403,'Owner authorization unavailable');
      };
      if(!command.write){
        const value=await db.withContext(context,async(tx:Tx)=>{await authorize(tx);return command.run(tx,context,{})});
        return respond(res,command.status,value);
      }
      const input=await body(req,command.fields);const key=headerKey(req);
      const operation=[resource,req.method,id??'',action??''].join(':');
      const result=await db.withContext(context,async(tx:Tx)=>{await authorize(tx);return idempotent(tx,context,operation,key,input,()=>command.run(tx,context,input,key),command.status)});
      return respond(res,result.status,result.value);
    }
    if(resource==='plans'&&id&&!action&&req.method==='PATCH'&&!url.search) {
      if(session.role!=='owner') fail(403,'Only fixture owner may configure plan policy');
      uuid(id,'id');
      const version=matchVersion(req.headers['if-match']);
      const input=await body(req,fields.plans);
      const key=headerKey(req);
      const result=await db.withContext(context,async(tx:Tx)=>idempotent(tx,context,'plans.update:'+id,key,{...input,expectedVersion:version},()=>updatePlan(tx,context,id,input,version),200));
      res.setHeader('ETag','"'+(result.value as {version:number}).version+'"');
      return respond(res,result.status,result.value);
    }
    if(resource==='payment-method-readiness'&&!id&&!action&&req.method==='GET'&&!url.search) {
      if(session.role!=='owner') fail(403,'Only fixture owner may review payment readiness');
      await db.withContext(context,async()=>null);
      return respond(res,200,cardReadiness());
    }
    if(resource==='students'&&id&&action==='access-state'&&req.method==='GET'&&!url.search) {
      uuid(id,'id');
      if(session.role!=='owner') fail(403,'Only fixture owner may review effective access');
      const result=await db.withContext(context,async(tx:Tx)=>accessState(tx,context,id));
      return respond(res,200,result);
    }
    if(id&&!url.search&&((resource==='students'&&req.method==='PATCH'&&!action)||(req.method==='POST'&&action&&((resource==='students'&&studentActions.has(action))||(resource==='enrollments'&&enrollmentActions.has(action)))))) {
      if(session.role!=='owner') fail(403,'Only fixture owner may manage lifecycle');
      uuid(id,'id');
      const version=matchVersion(req.headers['if-match']);
      const input=await body(req,req.method==='PATCH'?['name','memberRef']:[]);
      const key=headerKey(req);
      const operation=resource+'.'+(action??'update')+':'+id;
      const result=await db.withContext(context,async(tx:Tx)=>idempotent(tx,context,operation,key,{...input,expectedVersion:version},
        async()=>{
          if(resource==='enrollments'&&(action==='freeze'||action==='cancel')) {
            const existing=await get(tx,context,'enrollments',id);
            if(existing.version!==version) fail(412,'Record changed; reload before retry');
            const snapshot=(await tx.query('SELECT EXISTS(SELECT 1 FROM enrollment_contract_term WHERE tenant_id=$1 AND unit_id=$2 AND enrollment_id=$3) AS present',[context.tenantId,context.unitId,id])).rows[0]?.present;
            if(snapshot) fail(409,'Modeled contract requires lifecycle request');
          }
          return req.method==='PATCH'?updateStudent(tx,context,id,input,version):resource==='students'?manageStudent(tx,context,id,action!,input,version):manageEnrollment(tx,context,id,action!,input,version);
        },200));
      res.setHeader('ETag','"'+(result.value as {version:number}).version+'"');
      return respond(res,result.status,result.value);
    }
    if(resource==='integrations') {
      if(session.role!=='owner') fail(403,'Only a fixture owner may review integrations');
      if(url.search) fail(400,'Unexpected query');
      if(id) uuid(id,'id');
      if(req.method==='GET'&&(!action||action==='diagnostics'&&id)) {
        const value=await db.withContext(context,async(tx:Tx)=>!id?integrationList(tx,context):
          action==='diagnostics'?diagnosticList(tx,context,id):integrationGet(tx,context,id));
        return respond(res,200,value);
      }
      const isCreate=req.method==='POST'&&!id&&!action;
      const isUpdate=req.method==='PATCH'&&id&&!action;
      const isCheck=req.method==='POST'&&id&&action==='diagnostics';
      if(!isCreate&&!isUpdate&&!isCheck) fail(404,'Integration route unavailable');
      const input=await body(req,isCreate?['provider']:isUpdate?integrationFlagFields:[]);
      const key=headerKey(req);
      const operation=isCreate?'integrations.create':isUpdate?'integrations.update:'+id:'integrations.check:'+id;
      const result=await db.withContext(context,async(tx:Tx)=>idempotent(tx,context,operation,key,input,
        ()=>isCreate?integrationCreate(tx,context,input):isUpdate?integrationUpdate(tx,context,id!,input):diagnosticCreate(tx,context,id!),isUpdate?200:201));
      return respond(res,result.status,result.value);
    }
    if(teamKinds.has(resource)) {
      // Team management is owner-only, no custom profile may delegate it.
      if(session.role!=='owner') fail(403,'Only a fixture owner may manage team permissions');
      if(url.search) fail(400,'Unexpected query');
      const candidates=(tenantId===ids.tenantId?[ids.employeeActorId,ids.receptionActorId,ids.financeActorId,ids.auditorActorId]:[ids.otherEmployeeActorId]).map(principalId=>({principalId,displayName:'Fixture'}));
      const ownerContext={tenantId,actorId:session.actorId};
      if(req.method==='GET'&&!id&&!action) {
        const value=await db.withContext(ownerContext,async(tx:Tx)=>teamList(tx,context,resource,candidates));
        return respond(res,200,value);
      }
      if(req.method==='POST'&&teamFields[resource]&&((!id&&!action)||(id&&action==='revoke'))) {
        const revoke=Boolean(id);
        const input=await body(req,revoke?[]:teamFields[resource]);
        const key=headerKey(req);
        if(revoke) uuid(id,'id');
        const operation=revoke?resource+'.revoke:'+id:resource+'.create';
        const result=await db.withContext(ownerContext,async(tx:Tx)=>idempotent(tx,context,operation,key,input,
          ()=>revoke?teamRevoke(tx,context,resource,id!):teamCreate(tx,context,resource,input,candidates),revoke?200:201));
        return respond(res,result.status,result.value);
      }
      fail(404,'Team route unavailable');
    }
    if(!hasResource(resource)) fail(404,'Route not implemented');
    const domain=resource==='contracts'&&action==='sign';
    if(req.method==='GET'&&!action) {
      protectedAction(session,resource,false);
      if(id) {
        if(url.search) fail(400,'Unexpected query');
        uuid(id,'id');
        const value=await db.withContext(context,async(tx:Tx)=>{await checkEmployee(tx,context,session,resource,false);return get(tx,context,resource,id);});
        res.setHeader('ETag','"'+value.version+'"');
        return respond(res,200,value);
      }
      if([...url.searchParams.keys()].some(k=>!['cursor','limit'].includes(k))||new Set(url.searchParams.keys()).size!==[...url.searchParams.keys()].length) fail(400,'Unexpected query');
      const cursor=url.searchParams.get('cursor'),limit=Number(url.searchParams.get('limit')??25);
      if(cursor) uuid(cursor,'cursor');
      if(!Number.isInteger(limit)||limit<1||limit>100) fail(400,'Invalid limit');
      const value=await db.withContext(context,async(tx:Tx)=>{await checkEmployee(tx,context,session,resource,false);return list(tx,context,resource,cursor,limit);});
      return respond(res,200,value);
    }
    if(req.method==='POST'&&!url.search&&((!id&&!action&&['students','plans','enrollments','invoices'].includes(resource))||domain&&id)) {
      protectedAction(session,resource,true,domain);
      const input=await body(req,fields[resource]);
      if(resource==='plans'&&session.role!=='owner'&&planPolicyFields.some(field=>Object.hasOwn(input,field))) fail(403,'Only fixture owner may configure plan policy');
      const key=headerKey(req);
      if(domain) uuid(id,'id');
      const operation=domain?'contracts.sign:'+id:resource+'.create';
      const run=async(tx:Tx)=>{await checkEmployee(tx,context,session,resource,true);return idempotent(tx,context,operation,key,input,()=>domain?signed(tx,context,id!,input):create(tx,context,resource,input),domain?200:201);};
      const result=domain?await db.withDomainContext(context,run):await db.withContext(context,run);
      return respond(res,result.status,result.value);
    }
    fail(404,'Route not implemented');
  }
  const server=createServer((req,res)=>handle(req,res).catch((error:unknown)=>failure(res,error)));
  server.headersTimeout=5000; server.requestTimeout=10000;
  try {
    await new Promise<void>((resolve,reject)=>{
      server.once('error',reject);
      server.listen(port,'127.0.0.1',()=>{
        server.off('error',reject);resolve();
      });
    });
  } catch(error) {await db.close();throw error;}
  return {server,ids,close:async()=>{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));await db.close();}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const app=await startLocalApi({port:Number(process.env.ATHLYON_API_PORT??8790),dataDir:process.env.ATHLYON_LOCAL_DB_DIR});
  const address=app.server.address();
  if(address&&typeof address!=='string') console.log('Athlyon local fixture API http://127.0.0.1:'+address.port+'/api/v1/health');
  for(const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,()=>app.close().then(()=>process.exit(0)));
}
