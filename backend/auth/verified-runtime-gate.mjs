// Explicit composition root for the future authenticated operational runtime.
// Local only: no remote DB, session issuance, provider or publication. Existing
// fixture APIs remain for historical tests; this factory never falls back to
// them or accepts an already-widened/unverified adapter.
import {createAuthAdapter} from './adapter.mjs';
import {createEntitlementGate} from './entitlement-gate.mjs';
import {startVerifiedOperationalApi} from './verified-operations.mjs';
import {AuthBoundaryError,extractBearer,isUuid} from './session.mjs';
const local=()=>{if(process.env.NODE_ENV==='production')throw new Error('Verified runtime composition is unavailable in production pending real identity and entitlement review');};
const denied=()=>{throw new AuthBoundaryError(403)};
function scopeTarget(route){
 if(!route||typeof route!=='object'||Array.isArray(route)||Object.getPrototypeOf(route)!==Object.prototype||
    Object.keys(route).some(k=>k!=='tenantId'&&k!=='unitId')||!isUuid(route.tenantId)||(route.unitId!==undefined&&!isUuid(route.unitId)))denied();
 return Object.freeze({tenantId:route.tenantId,...(route.unitId?{unitId:route.unitId}:{})});
}
const prohibitedHeaders=['authorization','x-demo-session','x-actor-id','x-role','x-tenant-id','x-unit-id','x-entitlement','x-entitlement-state','x-license-status'];
function localOrigin(value){
 if(typeof value!=='string')throw new Error('Explicit trusted local BFF origin required');
 let url;try{url=new URL(value)}catch{throw new Error('Explicit trusted local BFF origin required')}
 if(url.origin!==value||url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.username||url.password)throw new Error('Explicit trusted local BFF origin required');
 return url.origin;
}
/**
 * Build both local HTTP runtime and a trusted server-side BFF context wrapper
 * from one mandatory authentication + entitlement gate. The BFF session
 * resolver is injected server-side (future cookie/SSR verifier), never from
 * browser role selection or header authority; the actual bearer is verified
 * again by the same session adapter. Nothing returns tokens or entitlement
 * details. Callers must not accept arbitrary callbacks from untrusted users.
 */
export function createVerifiedRuntimeGate({db,verifySession,loadEntitlement,resolveServerAuthorization,bffOrigin,clock}={}){
 local();
 if(!db?.transaction||!db?.withContext||typeof verifySession!=='function'||typeof loadEntitlement!=='function'||typeof resolveServerAuthorization!=='function')throw new Error('Trusted identity, authoritative entitlement loader and BFF session resolver required');
 const origin=localOrigin(bffOrigin);
 const identity=createAuthAdapter({db,verifySession});
 const entitlement=createEntitlementGate({adapter:identity,loadEntitlement,...(clock?{clock}:{})});
 // Every supported route (including specialized services constructed in
 // startVerifiedOperationalApi) receives only this guarded adapter, never
 // identity. Tenant-scope is only the existing read-only network path.
 const guarded=Object.freeze({
  async withVerifiedContext(authorization,route,callback,options={}){
   local();const scope=scopeTarget(route);
   if(scope.unitId===undefined){
    if(options.allowTenantScope!==true||options.requireAal2===true)denied();
    return entitlement.withVerifiedContext(authorization,scope,callback,{...options,networkReadOnly:true});
   }
   if(options.allowTenantScope===true)denied();
   return entitlement.withVerifiedContext(authorization,scope,callback,options);
  }
 });
 return Object.freeze({
  async start({port=0}={}){
   local();return startVerifiedOperationalApi({adapter:guarded,port});
  },
  async withBffRequest(request,route,callback){
   local();
   if(!(request instanceof Request)||typeof callback!=='function')throw new Error('Trusted BFF request and operation required');
   const scope=scopeTarget(route),url=new URL(request.url),method=request.method;
   if(url.origin!==origin||!['GET','POST','PATCH'].includes(method)||prohibitedHeaders.some(k=>request.headers.has(k)))denied();
   const sourceOrigin=request.headers.get('origin'),write=method!=='GET';
   // Mutations require explicit same-origin; any supplied cross-origin
   // header is rejected on reads too. Production needs full CSRF session
   // binding and secure cookies; absence of Origin never authorizes writes.
   if((write&&sourceOrigin!==origin)||(sourceOrigin!==null&&sourceOrigin!==origin)||scope.unitId===undefined&&write)denied();
   let authorization;
   try{authorization=await resolveServerAuthorization(request);extractBearer(authorization)}
   catch(e){if(e instanceof AuthBoundaryError)throw e;throw new AuthBoundaryError(503)}
   return guarded.withVerifiedContext(authorization,scope,callback,{requireAal2:write,allowTenantScope:scope.unitId===undefined});
  }
 });
}
