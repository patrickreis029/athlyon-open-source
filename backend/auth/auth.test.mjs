import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createDb,seedDemo} from '../db/index.mjs';
import {createSyntheticAuth,createSupabaseSessionVerifier,AuthBoundaryError} from './session.mjs';
import {createAuthAdapter} from './adapter.mjs';
import {createLocalPgDb} from './pg-local.mjs';

test('Sessão criptograficamente assinada, principal e vínculos vivos por empresa/unidade',async()=>{
 const db=await createDb();
 try{
 const d=await seedDemo(db);
 // Read only synthetic fixture identity mapping, not personal data/credentials.
 const subject=async actor=>(await db.query('SELECT auth_subject FROM athlyon.principal WHERE id=$1',[actor])).rows[0].auth_subject;
 const ownerSubject=await subject(d.actorId),recepSubject=await subject(d.receptionActorId),otherSubject=await subject(d.otherActorId),disabledSubject=await subject(d.disabledActorId),unassignedSubject=await subject(d.employeeActorId),unknown=randomUUID();
 const fixture=await createSyntheticAuth({subjects:[ownerSubject,recepSubject,otherSubject,disabledSubject,unassignedSubject,unknown]});
 const adapter=createAuthAdapter({db,verifySession:fixture.verifySession});
 const owner=await fixture.issueFixtureSession(ownerSubject,{assurance:'aal2'}),reception=await fixture.issueFixtureSession(recepSubject),
 other=await fixture.issueFixtureSession(otherSubject),disabled=await fixture.issueFixtureSession(disabledSubject),unassigned=await fixture.issueFixtureSession(unassignedSubject),missing=await fixture.issueFixtureSession(unknown);
 const route={tenantId:d.tenantId,unitId:d.unitId};
 const denied=e=>e?.status===401||e?.status===403;
 const inspect=async(tx,ctx,auth)=>({actor:ctx.actorId,owner:auth.owner,aal:auth.assurance,students:(await tx.query('SELECT id FROM student')).rows.length});
 const o=await adapter.withVerifiedContext(owner.authorization,route,inspect,{requireAal2:true});
 assert.deepEqual(o,{actor:d.actorId,owner:true,aal:'aal2',students:1});
 // Owner role is DB-derived; no role or actor in request scope is used.
 const r=await adapter.withVerifiedContext(reception.authorization,{...route,actorId:d.actorId,role:'owner'},inspect);
 assert.deepEqual(r,{actor:d.receptionActorId,owner:false,aal:'aal1',students:1});
 await assert.rejects(adapter.withVerifiedContext(reception.authorization,route,inspect,{requireAal2:true}),denied);
 await assert.rejects(adapter.withVerifiedContext(reception.authorization,{tenantId:d.tenantId,unitId:d.secondUnitId},inspect),denied);
 await assert.rejects(adapter.withVerifiedContext(other.authorization,route,inspect),denied);
 await assert.rejects(adapter.withVerifiedContext(disabled.authorization,route,inspect),denied);
 await assert.rejects(adapter.withVerifiedContext(unassigned.authorization,route,inspect),denied);
 await assert.rejects(adapter.withVerifiedContext(missing.authorization,route,inspect),denied);
 await assert.rejects(adapter.withVerifiedContext(undefined,route,inspect),denied);
 await assert.rejects(adapter.withVerifiedContext('demo-a-owner',route,inspect),denied);
 const isolated=await createSyntheticAuth({subjects:[ownerSubject]});
 const differentIssuer=await isolated.issueFixtureSession(ownerSubject);
 await assert.rejects(adapter.withVerifiedContext(differentIssuer.authorization,route,inspect),denied);
 // Verify scope and live membership revocation after token issuance.
 const ownOther=await adapter.withVerifiedContext(owner.authorization,{tenantId:d.tenantId,unitId:d.secondUnitId},inspect);
 assert.equal(ownOther.students,0);
 await db.query('UPDATE athlyon.membership SET enabled=false WHERE principal_id=$1',[d.receptionActorId]);
 await assert.rejects(adapter.withVerifiedContext(reception.authorization,route,inspect),denied);
 const expiring=await fixture.issueFixtureSession(ownerSubject,{ttlSeconds:1});
 await new Promise(resolve=>setTimeout(resolve,1100));
 await assert.rejects(adapter.withVerifiedContext(expiring.authorization,route,inspect),denied);
 fixture.revokeFixtureSession(owner.sessionId);
 await assert.rejects(adapter.withVerifiedContext(owner.authorization,route,inspect),denied);
 // Auth lookup role has no operational writes or broad data grants.
 const acl=await db.query("SELECT rolsuper,rolbypassrls,rolcanlogin,rolcreaterole FROM pg_roles WHERE rolname='athlyon_auth_lookup'");
 assert.deepEqual(acl.rows[0],{rolsuper:false,rolbypassrls:false,rolcanlogin:false,rolcreaterole:false});
 assert.equal((await db.query("SELECT has_table_privilege('athlyon_auth_lookup','athlyon.student','SELECT') AS allowed")).rows[0].allowed,false);
 }finally{await db.close()}
});

test('Adaptadores rejeitam configuração inadequada sem conexão remota ou nativa',async()=>{
 assert.throws(()=>createSupabaseSessionVerifier({projectUrl:'https://example.invalid',publishableKey:'sb_publishable_fixture',isSessionActive:async()=>true}),/Expected/);
 assert.throws(()=>createSupabaseSessionVerifier({projectUrl:'https://fixture.supabase.co',publishableKey:'sb_secret_fixture',isSessionActive:async()=>true}),/Publishable/);
 assert.throws(()=>createSupabaseSessionVerifier({projectUrl:'https://fixture.supabase.co',publishableKey:'sb_publishable_fixture'}),/Publishable/);
 assert.throws(()=>createLocalPgDb({port:5432,database:'postgres',user:'postgres',password:'not-a-real-password'}),/fixture DB/);
 const before=process.env.NODE_ENV;
 process.env.NODE_ENV='production';
 try{await assert.rejects(createSyntheticAuth({subjects:[randomUUID()]}),/production/);assert.throws(()=>createLocalPgDb({}),/production/);}
 finally{if(before===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=before;}
});
