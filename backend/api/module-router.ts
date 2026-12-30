// Fixed routing table for business modules in the localhost fixture server.
// No provider/device operation, external dispatch, or trust in browser role.
import type {Tx,Context} from './domain.ts';
import {fail} from './http.ts';
type Input=Record<string,unknown>;
export type ModuleCommand={write:boolean;fields:string[];status:number;run:(tx:Tx,c:Context,input:Input,key?:string)=>Promise<unknown>;authorize?:(tx:Tx,c:Context)=>Promise<void>};
const names:Record<string,string>={finance:'finance',agenda:'agenda',crm:'crm',inventory:'inventory',training:'training',operations:'operations',billing:'billing',portability:'portability',benefits:'benefits',iot:'iot',privacy:'privacy',incidents:'privacy-incident',governance:'data-governance',merchantpay:'merchant-payments',student:'student-profile',contractterms:'contract-terms',systemterms:'system-terms',enrollmentflow:'enrollment-workflow',saascommercial:'saas-commercial',saaslicense:'saas-license',enrollmentlifecycle:'enrollment-lifecycle-request',agendarecurrence:'agenda-recurrence',agendacoverage:'agenda-coverage',agendacredits:'agenda-credits',crmcontact:'crm-contact',inventorycart:'inventory-cart',emailqueue:'email-queue',inventorypurchase:'inventory-purchase',inventorycount:'inventory-count'};
async function load(name:string):Promise<any>{return import('./modules/'+names[name]+'.ts')}
export function modulePrefix(resource:string){const name=resource.split('-')[0];return Object.hasOwn(names,name)?name:null;}
export async function resolveModuleCommand(method:string,resource:string,id:string|undefined,action:string|undefined,query:URLSearchParams):Promise<ModuleCommand|null>{
 const name=modulePrefix(resource);if(!name)return null;
 const m=await load(name);
 if(name==='finance'){
   if(!m.financeResources.has(resource))return null;
   return m.financeRoute(method,resource,id,action,query);
 }
 if(name==='billing'){if(!m.billingResources.has(resource))return null;return m.billingRoute(method,resource,id,action,query)}
 if(name==='portability'){if(!m.portabilityResources.has(resource))return null;return m.portabilityRoute(method,resource,id,action,query)}
 if(name==='benefits'){if(!m.benefitsResources.has(resource))return null;return m.benefitsRoute(method,resource,id,action,query)}
 if(name==='privacy'){if(!m.privacyResources.has(resource))return null;return m.privacyRoute(method,resource,id,action,query)}
 if(name==='student'){if(!m.studentProfileResources.has(resource))return null;return m.studentProfileRoute(method,resource,id,action,query)}
 if(name==='contractterms'){if(!m.contractTermsResources.has(resource))return null;return m.contractTermsRoute(method,resource,id,action,query)}
 if(name==='saaslicense'){if(!m.saasLicenseResources.has(resource))return null;return m.saasLicenseRoute(method,resource,id,action,query)}
 if(name==='saascommercial'){if(!m.saasCommercialResources.has(resource))return null;return m.saasCommercialRoute(method,resource,id,action,query)}
 if(name==='enrollmentlifecycle'){if(!m.enrollmentLifecycleResources.has(resource))return null;return m.enrollmentLifecycleRoute(method,resource,id,action,query)}
 if(name==='agendacredits'){if(!m.agendaCreditsResources.has(resource))return null;return m.agendaCreditsRoute(method,resource,id,action,query)}
 if(name==='agendacoverage'){if(!m.agendaCoverageResources.has(resource))return null;return m.agendaCoverageRoute(method,resource,id,action,query)}
 if(name==='agendarecurrence'){if(!m.agendaRecurrenceResources.has(resource))return null;return m.agendaRecurrenceRoute(method,resource,id,action,query)}
 if(name==='crmcontact'){if(!m.crmContactResources.has(resource))return null;return m.crmContactRoute(method,resource,id,action,query)}
 if(name==='inventorycount'){if(!m.inventoryCountResources.has(resource))return null;return m.inventoryCountRoute(method,resource,id,action,query)}
 if(name==='inventorypurchase'){if(!m.inventoryPurchaseResources.has(resource))return null;return m.inventoryPurchaseRoute(method,resource,id,action,query)}
 if(name==='emailqueue'){if(!m.emailQueueResources.has(resource))return null;return m.emailQueueRoute(method,resource,id,action,query)}
 if(name==='inventorycart'){if(!m.inventoryCartResources.has(resource))return null;return m.inventoryCartRoute(method,resource,id,action,query)}
 if(name==='systemterms'){if(!m.systemTermsResources.has(resource))return null;return m.systemTermsRoute(method,resource,id,action,query)}
 if(name==='enrollmentflow'){if(!m.enrollmentFlowResources.has(resource))return null;return m.enrollmentFlowRoute(method,resource,id,action,query)}
 if(name==='merchantpay'){if(!m.merchantPaymentResources.has(resource))return null;return m.merchantPaymentRoute(method,resource,id,action,query)}
 if(name==='governance'){if(!m.governanceResources.has(resource))return null;return m.governanceRoute(method,resource,id,action,query)}
 if(name==='incidents'){if(!m.incidentResources.has(resource))return null;return m.incidentRoute(method,resource,id,action,query)}
 if(name==='iot'){if(!m.iotResources.has(resource))return null;return m.iotRoute(method,resource,id,action,query)}
 if(name==='operations'){
   if(!m.operationsResources.has(resource))return null;
   return m.operationsRoute(method,resource,id,action,query);
 }
 if(query.size)fail(400,'Unexpected query');
 const read=method==='GET';
 if(name==='agenda'){
  if(!m.agendaKinds.has(resource))return null;
  if(read&&!action)return {write:false,fields:[],status:200,authorize:(tx,c)=>m.agendaAuthorize(tx,c,resource,false),run:(tx,c)=>m.agendaRead(tx,c,resource,id)};
  if(method==='POST'&&!id&&!action&&m.agendaFields[resource])return{write:true,fields:m.agendaFields[resource],status:201,authorize:(tx,c)=>m.agendaAuthorize(tx,c,resource,true),run:(tx,c,input)=>m.agendaCreate(tx,c,resource,input)};
  const valid=resource==='agenda-reservations'&&(action==='cancel'||action==='attendance')||resource==='agenda-sessions'&&action==='cancel';
  if(method==='POST'&&id&&action&&valid)return{write:true,fields:action==='attendance'?['state']:[],status:200,authorize:(tx,c)=>m.agendaAuthorize(tx,c,resource,true),run:(tx,c,input)=>m.agendaAction(tx,c,resource,id,action,input)};
  return null;
 }
 if(name==='crm'){
  if(!m.crmKinds.has(resource))return null;
  if(read&&!id&&!action)return{write:false,fields:[],status:200,run:(tx,c)=>m.crmList(tx,c,resource)};
  if(method==='POST'&&!id&&!action&&m.crmFields[resource])return{write:true,fields:m.crmFields[resource],status:201,run:(tx,c,input)=>m.crmCreate(tx,c,resource,input)};
  const key=resource+':'+action;
  const valid=resource==='crm-opportunities'&&(action==='stage'||action==='convert')||resource==='crm-tasks'&&action==='complete';
  if(method==='POST'&&id&&action&&valid)return{write:true,fields:action==='stage'?['stage']:action==='convert'?['studentId']:[],status:200,run:(tx,c,input)=>m.crmAction(tx,c,resource,id,action,input)};
  return null;
 }
 if(name==='inventory'){
  if(!m.inventoryResources.has(resource))return null;
  if(read&&!action)return{write:false,fields:[],status:200,run:(tx,c)=>m.inventoryRead(tx,c,resource,id)};
  if(method==='POST'&&(!id&&!action||id&&action)||method==='PATCH'&&id&&!action){
    return{write:true,fields:m.inventoryFields(resource,id,action),status:id?200:201,run:(tx,c,input,key)=>m.inventoryWrite(tx,c,resource,id,action,input,key)};
  }
  return null;
 }
 if(name==='training'){
  if(!m.trainingKinds.has(resource))return null;
  if(read&&!action)return{write:false,fields:[],status:200,run:(tx,c)=>id?m.trainingGet(tx,c,resource,id):m.trainingList(tx,c,resource)};
  if(method==='POST'&&(!id&&!action||id&&action)){
    const fields=m.trainingFields(resource,action);
    if(!fields)return null;
    return{write:true,fields,status:id?200:201,run:(tx,c,input)=>m.trainingCommand(tx,c,resource,id,action,input)};
  }
  return null;
 }
 return null;
}
