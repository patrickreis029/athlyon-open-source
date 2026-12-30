import {hashInput} from './domain.ts';
import type {Tx,Context} from './domain.ts';
import {fail} from './http.ts';
// Call only after live authorization inside the same transaction.
export async function idempotent(tx:Tx,c:Context,operation:string,k:string,input:Record<string,unknown>,action:()=>Promise<unknown>,status:number) {
 const hash=hashInput(input);
 const params=[c.tenantId,c.unitId,c.actorId,operation,k];
 const prev=(await tx.query('SELECT request_hash,response_status,response_body FROM api_idempotency WHERE tenant_id=$1 AND unit_id=$2 AND principal_id=$3 AND operation=$4 AND idempotency_key=$5',params)).rows[0];
 if(prev){if(prev.request_hash!==hash)fail(409,'Idempotency key conflict');return {status:Number(prev.response_status),value:typeof prev.response_body==='string'?JSON.parse(prev.response_body):prev.response_body}}
 const value=await action();
 await tx.query('INSERT INTO api_idempotency (tenant_id,unit_id,principal_id,operation,idempotency_key,request_hash,response_status,response_body) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)',[...params,hash,status,JSON.stringify(value)]);
 return {status,value};
}
