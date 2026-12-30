import test from 'node:test';import assert from 'node:assert/strict';import {createDb,seedDemo} from '../../db/index.mjs';import {crmCreate} from './crm.ts';import {crmContactRoute} from './crm-contact.ts';
test('contact preferences and history, scoped profile/custodian, opt-out and contact change deny synthetic outbound',async()=>{
 const db=await createDb();try{const ids=await seedDemo(db),c={tenantId:ids.tenantId,unitId:ids.unitId,actorId:ids.actorId},second={...c,unitId:ids.secondUnitId},other={tenantId:ids.otherTenantId,unitId:ids.otherUnitId,actorId:ids.otherActorId};const lead=await db.withContext(c,tx=>crmCreate(tx,c,'crm-leads',{name:'Lead Exemplo Contato',origin:'website'}));const route=async(resource:string,method:string,input:Record<string,unknown>={},id?:string,ctx=c,q='')=>db.withContext(ctx,async tx=>{const r=crmContactRoute(method,resource,id,undefined,new URLSearchParams(q))!;await r.authorize!(tx,ctx);return r.run(tx,ctx,input)});
 const profiles='crmcontact-profiles',events='crmcontact-events';let state:any=await route(profiles,'GET');assert.ok(state.owners.length>0);
 await assert.rejects(()=>route(profiles,'POST',{leadId:lead.id,email:'unsafe@example.com'}));
 let p:any=await route(profiles,'POST',{leadId:lead.id,email:'demo-crm@example.invalid',phone:'DEMO-PHONE',ownerMembershipId:state.owners[0].id});
 assert.equal(p.emailPreference,'unknown');assert.equal(p.version,1);assert.equal(p.ownerActive,true);
 const evt=(kind:string,data:Record<string,unknown>={})=>route(events,'POST',{leadId:lead.id,channel:'email',kind,...data});
 await assert.rejects(()=>evt('attempt',{outcome:'no_answer'}));
 await evt('opt_in');await evt('attempt',{outcome:'no_answer'});await evt('follow_up',{dueAt:new Date(Date.now()+86400000).toISOString()});
 await evt('opt_out');await assert.rejects(()=>evt('attempt',{outcome:'answered'}));await assert.rejects(()=>evt('follow_up',{dueAt:new Date(Date.now()+86400000).toISOString()}));await evt('inbound_return',{outcome:'requested_contact'});
 p=await route(profiles,'GET',{},lead.id);assert.equal(p.emailPreference,'opt_out');assert.equal(p.phonePreference,'unknown');assert.equal((await route(events,'GET',{},undefined,c,'leadId='+lead.id) as any).items.length,5);
 await evt('opt_in');p=await route(profiles,'PATCH',{expectedVersion:p.version,email:'demo-changed@example.invalid'},lead.id);assert.equal(p.emailPreference,'unknown');assert.equal(p.generation,2);await assert.rejects(()=>evt('attempt',{outcome:'answered'}));await assert.rejects(()=>route(profiles,'PATCH',{expectedVersion:1,phone:'DEMO-UPDATE'},lead.id));
 assert.equal((await route(profiles,'GET',{},undefined,second) as any).items.length,0);assert.equal((await route(profiles,'GET',{},undefined,other) as any).items.length,0);await assert.rejects(()=>route(profiles,'GET',{},lead.id,other));await assert.rejects(()=>route(profiles,'GET',{},undefined,{...c,actorId:ids.receptionActorId}));
 assert.ok((await db.withContext(c,tx=>tx.query("SELECT entity FROM audit_event WHERE tenant_id=$1 AND unit_id=$2 AND entity IN('crm_contact_profile','crm_contact_event')",[c.tenantId,c.unitId]))).rows.length>=8);
 assert.equal((await db.query('SELECT count(*) AS n FROM crm_contact_event')).rows[0].n,6);
 }finally{await db.close()}
});
