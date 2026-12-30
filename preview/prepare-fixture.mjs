// Internal fixture test database only; never reads a remote DB or real data.
import {rm,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createDb,seedDemo} from '../backend/db/index.mjs';
const target=fileURLToPath(new URL('./.fixture-db/',import.meta.url));
process.env.NODE_ENV='development';
process.env.ATHLYON_LOW_MEMORY_PREVIEW='1';
await rm(target,{recursive:true,force:true});
await mkdir(target,{recursive:true,mode:0o700});
const db=await createDb({dataDir:target,allowDevDomain:true});
try{await seedDemo(db)}finally{await db.close()}
console.log('Prepared synthetic database for isolated internal tests');
