import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {isAbsolute} from 'node:path';

const MIGRATIONS=new URL('./migrations/',import.meta.url);
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export class DbScopeError extends Error {
  constructor(message='Database context denied') { super(message);this.name='DbScopeError';this.code='DB_SCOPE_DENIED';this.status=403; }
}
const checkUuid=(s)=>typeof s==='string'&&uuidPattern.test(s);

/**
 * Ordered, checksummed migrations for the local development-only database.
 * No remote URI or credentials accepted. Each migration runs atomically.
 * No production migration is executed by this module.
 */
export async function migrate(db) {
  await db.exec(`CREATE SCHEMA IF NOT EXISTS athlyon_meta;
    REVOKE ALL ON SCHEMA athlyon_meta FROM PUBLIC;
    CREATE TABLE IF NOT EXISTS athlyon_meta.migration(
      name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now()
    );
    REVOKE ALL ON athlyon_meta.migration FROM PUBLIC;`);
  const names=(await readdir(MIGRATIONS)).filter(n=>/^\d{4}_[a-z0-9_]+\.sql$/.test(n)).sort();
  const applied=new Map((await db.query('SELECT name,checksum FROM athlyon_meta.migration')).rows.map(r=>[r.name,r.checksum]));
  for(const key of applied.keys()) if(!names.includes(key)) throw new Error('Unknown migration in local database: '+key);
  for(const name of names){
    const sql=await readFile(new URL(name,MIGRATIONS),'utf8');
    const checksum=createHash('sha256').update(sql).digest('hex');
    if(applied.has(name)){if(applied.get(name)!==checksum)throw new Error('Migration checksum mismatch: '+name);continue}
    await db.transaction(async tx=>{
      await tx.exec(sql);
      await tx.query('INSERT INTO athlyon_meta.migration(name,checksum) VALUES($1,$2)',[name,checksum]);
    });
  }
}

/**
 * Local adapter. API handlers use withContext and withDomainContext, never
 * privileged query()/transaction(), provided for migration/fixtures/testing.
 * Replace this adapter with a reviewed PostgreSQL connection adapter before
 * deployment. Auth credentials are not accessed by this module.
 */
export async function createDb({dataDir,allowDevDomain=false}={}) {
  if(process.env.NODE_ENV==='production')throw new Error('Local PGlite foundation disabled in production');
  if(dataDir!==undefined&&(typeof dataDir!=='string'||(!isAbsolute(dataDir)&&dataDir!=='memory://')||dataDir.includes('://')&&dataDir!=='memory://')) {
    throw new Error('Only explicit local absolute data directory or memory:// allowed');
  }
  const preview=process.env.ATHLYON_LOW_MEMORY_PREVIEW==="1";
  const pg=preview?new PGlite({...(dataDir?{dataDir}:{}),postgresqlconf:["shared_buffers = 12MB","work_mem = 1MB","maintenance_work_mem = 8MB","max_connections = 10"]}):new PGlite(dataDir);
  try{
    await pg.waitReady;
    await migrate(pg);
    // Migrations may deliberately select another private schema. Do not
    // inherit the last migration's path (or the default path on a reopen).
    // Scoped requests still set their own fixed LOCAL ROLE and search_path.
    await pg.exec('SET search_path = athlyon,pg_catalog');
  }catch(error){await pg.close();throw error}
  const scope=async({tenantId,actorId,unitId},callback,domain=false)=>{
    if(!checkUuid(tenantId)||!checkUuid(actorId)||(unitId!==undefined&&!checkUuid(unitId))||typeof callback!=='function')throw new DbScopeError();
    if(domain&&(!allowDevDomain||process.env.NODE_ENV==='production'||!unitId))throw new DbScopeError('Synthetic domain operation unavailable');
    return pg.transaction(async tx=>{
      // Role is a constant, never concatenated from request values. Context is
      // transaction-local so commit/rollback clears it. A verified session
      // adapter must provide actor/tenant; do not accept untrusted context.
      await tx.exec(domain?'SET LOCAL ROLE athlyon_domain; SET LOCAL search_path = athlyon,pg_catalog':'SET LOCAL ROLE athlyon_app; SET LOCAL search_path = athlyon,pg_catalog');
      await tx.query("SELECT set_config('athlyon.actor',$1,true),set_config('athlyon.tenant',$2,true),set_config('athlyon.unit',$3,true)",[actorId,tenantId,unitId??'']);
      if((await tx.query('SELECT id FROM tenant WHERE id=$1',[tenantId])).rows.length!==1)throw new DbScopeError();
      if(unitId&&(await tx.query('SELECT id FROM unit WHERE tenant_id=$1 AND id=$2',[tenantId,unitId])).rows.length!==1)throw new DbScopeError();
      if(domain&&!(await tx.query("SELECT can_unit($1,$2,'domain.simulate') AS allowed",[tenantId,unitId])).rows[0]?.allowed)throw new DbScopeError();
      return callback(tx);
    });
  };
  return {
    // privileged fixture and maintenance entry points; not exposed to clients
    query:(sql,params=[])=>pg.query(sql,params),
    transaction:(callback)=>pg.transaction(callback),
    withContext:(context,callback)=>scope(context,callback,false),
    withDomainContext:(context,callback)=>scope(context,callback,true),
    close:()=>pg.close()
  };
}

export {seedDemo,demoIds} from './seed.mjs';
