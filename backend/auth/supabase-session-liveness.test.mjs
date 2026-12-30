import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {createSupabaseSessionLiveness} from './supabase-session-liveness.mjs';
const input={subject:randomUUID(),sessionId:randomUUID()};
const identity={role:'athlyon_session_liveness',login:'athlyon_session_liveness',read_only:'on',primary:true};
function mock({rows=[{active:true}],ident=[identity],failAt,connectDelay=0,queryDelay=0,releaseFailure=false}={}){
 const calls=[],releases=[];
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const client={query:async(sql,params)=>{
   calls.push([sql,params]);
   if(sql.includes(failAt??'never-matches'))throw new Error('private fixture detail');
   if(sql.includes('FROM pg_catalog.pg_roles'))return{rows:ident};
   if(sql.includes('session_is_active(')){if(queryDelay)await wait(queryDelay);return {rows};}
   return{rows:[]};
 },release:destroy=>{releases.push(destroy);if(releaseFailure)throw Error('private release detail')}};
 return {calls,releases,pool:{connect:async()=>{if(connectDelay)await wait(connectDelay);return client;}}};
}
const is503=e=>e?.status===503&&!String(e.message).includes('private fixture detail');
test('strict callback: exact verified pair, fixed read-only query, no raw/session data or arbitrary SQL',async()=>{
 const f=mock(),cb=createSupabaseSessionLiveness({readOnlyPool:f.pool});
 for(const bad of [undefined,{}, {subject:'bad',sessionId:input.sessionId},{...input,sql:'invalid'},{subject:input.subject,sessionId:null}])assert.equal(await cb(bad),false);
 assert.equal(f.calls.length,0);
 assert.equal(await cb(input),true);
 assert.equal(f.calls[0][0],'BEGIN READ ONLY');assert.equal(f.calls.at(-1)[0],'ROLLBACK');
 assert.deepEqual(f.calls.find(([sql])=>sql.includes('session_is_active('))[1],[input.subject,input.sessionId]);
 assert.deepEqual(f.releases,[false]);
 assert.equal(await createSupabaseSessionLiveness({readOnlyPool:mock({rows:[{active:false}]}).pool})(input),false);
});
test('failure/invalid shape/replica/excess role deny and destroy; no secrets propagated',async()=>{
 for(const options of [
 {ident:[]},{ident:[{...identity,primary:false}]},{ident:[{...identity,read_only:'off'}]},{ident:[{...identity,login:'postgres'}]},
 {rows:[]},{rows:[{active:'t'}]},{rows:[{active:null}]},{rows:[{active:true,rawSessionId:input.sessionId}]},{rows:[{active:true},{active:true}]},
 {failAt:'session_is_active('},{failAt:'ROLLBACK'},{releaseFailure:true},
 ]){
  const f=mock(options),cb=createSupabaseSessionLiveness({readOnlyPool:f.pool});await assert.rejects(()=>cb(input),is503);
  assert(f.releases.includes(true));
 }
 await assert.rejects(()=>createSupabaseSessionLiveness({readOnlyPool:{connect:async()=>{throw Error('private fixture detail')}}})(input),is503);
});
test('deadline destroys late checkout or active query and never accepts late success',async()=>{
 let f=mock({connectDelay:180}),cb=createSupabaseSessionLiveness({readOnlyPool:f.pool,timeoutMs:100});
 await assert.rejects(()=>cb(input),is503);await new Promise(r=>setTimeout(r,120));assert.deepEqual(f.releases,[true]);assert.equal(f.calls.length,0);
 f=mock({queryDelay:180});cb=createSupabaseSessionLiveness({readOnlyPool:f.pool,timeoutMs:100});
 await assert.rejects(()=>cb(input),is503);await new Promise(r=>setTimeout(r,120));assert.deepEqual(f.releases,[true]);assert(!f.calls.some(([sql])=>sql==='ROLLBACK'));
});

test('reviewed SQL candidate in isolated PGlite synthetic auth schema: pair, expiry, revocation and ACL',async t=>{
 const db=new PGlite();await db.waitReady;t.after(()=>db.close());
 // Not the project database. Create stand-in auth objects and test roles.
 await db.exec(`CREATE SCHEMA auth; REVOKE ALL ON SCHEMA auth FROM PUBLIC;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,created_at timestamptz NOT NULL,not_after timestamptz,refreshed_at timestamp without time zone);
 CREATE ROLE fake_frontend NOLOGIN; `);
 const doc=await readFile(new URL('./supabase-session-liveness.md',import.meta.url),'utf8');
 const sql=doc.match(/```sql\n([\s\S]*?)\n```/)[1];
 await db.exec(sql); // exact reviewed candidate block on stand-in, never on Supabase
 const lookup=async(subject,session)=>(await db.query('SELECT athlyon_auth_private.session_is_active($1::uuid,$2::uuid) AS active',[subject,session])).rows[0].active;
 const scope=async(role,fn)=>{await db.exec('SET SESSION AUTHORIZATION '+role);try{return await fn()}finally{await db.exec('SET SESSION AUTHORIZATION postgres')}};
 const other=randomUUID(),expired=randomUUID(),idle=randomUUID(),future=randomUUID(),notAfter=randomUUID(),freshNoRefresh=randomUUID();
 const insert=async(id,owner,created,notAfter,refreshed)=>db.query('INSERT INTO auth.sessions VALUES($1,$2,$3,$4,$5)',[id,owner,created,notAfter,refreshed]);
 const now=Date.now(),stamp=ms=>new Date(ms).toISOString();
 await insert(input.sessionId,input.subject,stamp(now-60000),null,stamp(now-10000));
 await insert(expired,input.subject,stamp(now-3*86400000),null,stamp(now-10000));
 await insert(idle,input.subject,stamp(now-3600000),null,stamp(now-3500000));
 await insert(future,input.subject,stamp(now-60000),null,stamp(now+3600000));
 await insert(notAfter,input.subject,stamp(now-60000),stamp(now-1000),stamp(now-10000));
 await insert(freshNoRefresh,input.subject,stamp(now-10000),null,null);
 assert.equal(await scope('athlyon_session_liveness',()=>lookup(input.subject,input.sessionId)),false); // default disabled
 await db.query("UPDATE athlyon_auth_private.session_liveness_policy SET enabled=true,provider_policy_reviewed=true,timebox_seconds=86400,inactivity_seconds=1800,review_valid_until=now()+interval '1 day' WHERE singleton");
 await scope('athlyon_session_liveness',async()=>{
   // The adapter's actual fixed ACL/identity/read-only query also runs on
   // this local stand-in, not only mock result rows.
   const released=[];
   const localCallback=createSupabaseSessionLiveness({readOnlyPool:{connect:async()=>({query:(q,p)=>q.startsWith('SET LOCAL')?db.exec(q):db.query(q,p),release:destroy=>released.push(destroy)})}});
   assert.equal(await localCallback(input),true);
   assert.deepEqual(released,[false]);
   assert.equal(await lookup(input.subject,input.sessionId),true);
   assert.equal(await lookup(other,input.sessionId),false);
   assert.equal(await lookup(input.subject,randomUUID()),false);
   for(const id of [expired,idle,future,notAfter])assert.equal(await lookup(input.subject,id),false);
   assert.equal(await lookup(input.subject,freshNoRefresh),true);
   await assert.rejects(()=>db.query('SELECT id FROM auth.sessions'));
   await assert.rejects(()=>db.query('SELECT * FROM athlyon_auth_private.session_liveness_policy'));
   await assert.rejects(()=>db.query('UPDATE athlyon_auth_private.session_liveness_policy SET enabled=false'));
   await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[input.subject]);
   assert.equal(await lookup(input.subject,input.sessionId),false); // JWT context forbidden
   await db.query("SELECT set_config('request.jwt.claim.sub','',false)");
 });
 await scope('fake_frontend',async()=>{await assert.rejects(()=>lookup(input.subject,input.sessionId))});
 await db.query("UPDATE athlyon_auth_private.session_liveness_policy SET review_valid_until=now()-interval '1 second' WHERE singleton");
 assert.equal(await scope('athlyon_session_liveness',()=>lookup(input.subject,input.sessionId)),false);
 await db.query("UPDATE athlyon_auth_private.session_liveness_policy SET review_valid_until=now()+interval '1 day' WHERE singleton");
 await db.query('DELETE FROM auth.sessions WHERE id=$1',[input.sessionId]);
 assert.equal(await scope('athlyon_session_liveness',()=>lookup(input.subject,input.sessionId)),false);
});
