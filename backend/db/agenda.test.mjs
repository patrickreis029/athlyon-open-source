import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDb,seedDemo} from './index.mjs';
import {agendaCreate,agendaRead,agendaAction} from '../api/modules/agenda.ts';
test('persistent local agenda: capacity, overlap, FIFO, cancellation, scope and synthetic attendance',async()=>{
 const db=await createDb();
 try{
  const d=await seedDemo(db);
  const c={tenantId:d.tenantId,unitId:d.unitId,actorId:d.actorId},reception={...c,actorId:d.receptionActorId},other={tenantId:d.otherTenantId,unitId:d.otherUnitId,actorId:d.otherActorId},finance={...c,actorId:d.financeActorId};
  const run=(ctx,fn)=>db.withContext(ctx,tx=>fn(tx,ctx));
  const create=(r,x,ctx=c)=>run(ctx,(tx,k)=>agendaCreate(tx,k,r,x));
  const read=(r,ctx=c)=>run(ctx,(tx,k)=>agendaRead(tx,k,r));
  const action=(r,id,a,input={},ctx=c)=>run(ctx,(tx,k)=>agendaAction(tx,k,r,id,a,input));
  const modality=await create('agenda-modalities',{name:'Pilates fixture'});
  const room=await create('agenda-rooms',{name:'Sala fixture',capacity:1});
  const cl=await create('agenda-classes',{name:'Turma fixture',modalityId:modality.id,roomId:room.id,capacity:1});
  await assert.rejects(create('agenda-classes',{name:'Cap excesso',modalityId:modality.id,roomId:room.id,capacity:2}),/capacity/);
  await assert.rejects(create('agenda-rooms',{name:'Não autorizado',capacity:1},reception),/unavailable/);
  assert.equal((await read('agenda-rooms',other)).items.length,0);
  const start=new Date(Date.now()+5000),end=new Date(+start+3600000);
  const session=await create('agenda-sessions',{classId:cl.id,startsAt:start.toISOString(),endsAt:end.toISOString()});
  await assert.rejects(create('agenda-sessions',{classId:cl.id,startsAt:start.toISOString(),endsAt:end.toISOString()}),/overlap/);
  const students=[d.studentId];
  for(let i=1;i<3;i++){const id=randomUUID(); await run(c,tx=>tx.query('INSERT INTO student(tenant_id,id,home_unit_id,display_name) VALUES($1,$2,$3,$4)',[c.tenantId,id,c.unitId,'Aluno fixture '+i]));students.push(id);}
  const booking=s=>create('agenda-reservations',{sessionId:session.id,studentId:s},reception);
  const a=await booking(students[0]);assert.equal(a.state,'booked');
  const b=await booking(students[1]);assert.equal(b.state,'waiting');
  const c3=await booking(students[2]);assert.equal(c3.state,'waiting');
  await assert.rejects(booking(students[1]),/unique|duplicate/i);
  await assert.rejects(booking(d.otherStudentId),/not registered/);
  await assert.rejects(create('agenda-reservations',{sessionId:session.id,studentId:students[0]},finance),/unavailable/);
  await action('agenda-reservations',a.id,'cancel',{},reception);
  const list=(await read('agenda-reservations')).items;
  assert.equal(list.find(x=>x.id===b.id).state,'booked');
  assert.equal(list.find(x=>x.id===c3.id).state,'waiting');
  await assert.rejects(action('agenda-reservations',c3.id,'attendance',{state:'present'},reception),/unavailable/);
  await assert.rejects(action('agenda-reservations',b.id,'attendance',{state:'present'},reception),/unavailable/);
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,+start-Date.now()+50)));
  const present=await action('agenda-reservations',b.id,'attendance',{state:'present'},reception);
  assert.equal(present.attendance,'present');
  await assert.rejects(action('agenda-reservations',b.id,'attendance',{state:'absent'},reception),/transition/);
  await assert.rejects(action('agenda-reservations',b.id,'cancel',{},reception),/unavailable/);
  const future=new Date(Date.now()+3600000*3),futureEnd=new Date(+future+3600000);
  const later=await create('agenda-sessions',{classId:cl.id,startsAt:future.toISOString(),endsAt:futureEnd.toISOString()});
  const res=await create('agenda-reservations',{sessionId:later.id,studentId:students[0]});
  await action('agenda-sessions',later.id,'cancel');
  assert.equal((await read('agenda-reservations')).items.find(x=>x.id===res.id).state,'cancelled');
 }finally{await db.close()}
});

test('agenda record remains in independent synthetic DB after restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'athlyon-agenda-fixture-'));let db;
 try{
  db=await createDb({dataDir:dir});const d=await seedDemo(db);
  const c={tenantId:d.tenantId,unitId:d.unitId,actorId:d.actorId};
  const room=await db.withContext(c,tx=>agendaCreate(tx,c,'agenda-rooms',{name:'Sala persistente',capacity:10}));
  await db.close();db=undefined;db=await createDb({dataDir:dir});
  assert.equal((await db.withContext(c,tx=>agendaRead(tx,c,'agenda-rooms',room.id))).name,'Sala persistente');
 }finally{await db?.close();await rm(dir,{recursive:true,force:true})}
});
