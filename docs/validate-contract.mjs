import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const spec=JSON.parse(readFileSync(new URL('./openapi.json',import.meta.url),'utf8'));
assert.ok(spec.openapi.startsWith('3.1'));
const resolve=ref=>{assert.ok(ref.startsWith('#/'),'external ref unexpected');let x=spec;for(const part of ref.slice(2).split('/')){x=x[part.replaceAll('~1','/').replaceAll('~0','~')];assert.ok(x,'unresolved '+ref)}return x};
let refs=0;function visit(x){if(x&&typeof x==='object'){if(typeof x.$ref==='string'){resolve(x.$ref);refs++}for(const v of Object.values(x))visit(v)}}visit(spec);
const ids=new Set();let ops=0;
for(const [path,def] of Object.entries(spec.paths)){
 const params=[...path.matchAll(/\{([^}]+)\}/g)].map(m=>m[1]);
 for(const [method,op] of Object.entries(def)){
  if(!['get','post','patch','put','delete'].includes(method))continue;
  ops++;assert.ok(op.operationId&&!ids.has(op.operationId),'operationId');ids.add(op.operationId);
  const declared=[...(def.parameters||[]),...(op.parameters||[])].map(p=>p.$ref?resolve(p.$ref):p).filter(p=>p.in==='path'&&p.required===true).map(p=>p.name);
  for(const p of params)assert.ok(declared.includes(p),path+' missing '+p);
  assert.ok(op.responses&&Object.keys(op.responses).length);
  assert.ok(op['x-required-scopes'],'missing authorization intent '+op.operationId);
 }
}
console.log('PASS structural OpenAPI checks:',Object.keys(spec.paths).length,'paths,',ops,'operations,',Object.keys(spec.components.schemas).length,'schemas,',refs,'local refs. Not a full OpenAPI linter.');
