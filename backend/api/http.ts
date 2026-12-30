import {randomUUID} from 'node:crypto';
import type {IncomingMessage, ServerResponse} from 'node:http';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const fail = (status: number, message: string): never => { throw new HttpError(status,message); };
export function object(value: unknown, permitted: string[]): Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400,'Expected JSON object');
  const result = value as Record<string,unknown>;
  if (Object.keys(result).some(k=>!permitted.includes(k))) fail(400,'Unknown field');
  return result;
}
export function string(value: unknown, label: string, max = 150): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length>max) fail(400,'Invalid '+label);
  return (value as string).trim();
}
export function uuid(value:unknown,label:string):string {
  const id=string(value,label,36);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) fail(400,'Invalid '+label);
  return id;
}
export function money(value:unknown):number {
  if(!Number.isSafeInteger(value) || Number(value)<0 || Number(value)>100_000_000) fail(400,'Invalid amount_minor');
  return Number(value);
}
export async function body(req:IncomingMessage, keys:string[]):Promise<Record<string,unknown>> {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') fail(415,'Expected application/json');
  const chunks:Buffer[]=[];
  let count=0;
  for await(const chunk of req) {
    const value=Buffer.from(chunk);
    count+=value.length;
    if(count<=8192) chunks.push(value);
  }
  if(count>8192) fail(413,'Body too large');
  let parsed:unknown;
  try { parsed=JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail(400,'Invalid JSON'); }
  return object(parsed,keys);
}
export function respond(res:ServerResponse,status:number,payload:unknown) {
  res.statusCode=status;
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.end(JSON.stringify(payload));
}
export function failure(res:ServerResponse,error:unknown) {
  let status=500,title='Unexpected local API failure',code='internal_error';
  if(error instanceof HttpError) {
    status=error.status;title=error.message;
    code=({400:'invalid_request',401:'fixture_session_required',403:'forbidden',404:'not_found',409:'conflict',412:'version_conflict',428:'version_required',413:'payload_too_large',415:'unsupported_media_type'} as Record<number,string>)[status]??'request_failed';
  } else {
    // Constraint conflicts are disclosed generically; never echo DB errors,
    // SQL, stack traces, or private fields into an API response.
    const dbCode=(error as {code?:string})?.code;
    if(dbCode==='23505') {status=409;title='Conflicting record';code='conflict';}
    if(dbCode==='23503'||dbCode==='23514'||dbCode==='42501'||dbCode==='DB_SCOPE_DENIED') {
      status=403;title='Operation not allowed';code='forbidden';
    }
  }
  res.statusCode=status;
  res.setHeader('Content-Type','application/problem+json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.end(JSON.stringify({type:'about:blank',title,status,code,traceId:randomUUID()}));
}
