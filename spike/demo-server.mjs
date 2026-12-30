// Local-only, synthetic HTTP demonstration; NOT the Athlyon public API.
// No persistence, real credentials, payment processor, networked hardware,
// production authentication, authorization, webhooks, or transactional outbox.
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {FinanceSpike} from './finance.mjs';
import {createAccessModel} from './access.mjs';

const DATE = '2027-01-15', NOW = Date.parse(DATE);
const START = '2027-01-01', END = '2027-02-01';
const UNIT = 'fixture-unit', PERSON = 'fixture-person', SUB = 'fixture-subscription';
const INVOICE = 'fixture-invoice', PAYMENT = 'fixture-payment', AMOUNT = 12000;
const CREDENTIAL = 'fixture-identity';
const TENANTS = new Set(['demo-a', 'demo-b']);
const ID = /^[a-zA-Z0-9_-]{1,64}$/;
const only = (body, fields) => body && typeof body === 'object' && !Array.isArray(body) &&
  Object.keys(body).length === fields.length && fields.every(field => Object.hasOwn(body, field));
const statusError = (status, message) => Object.assign(new Error(message), {status});

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
    throw statusError(415,'expected application/json');
  const chunks = [];
  let bytes = 0, tooLarge = false;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 4096) tooLarge = true;
    if (!tooLarge) chunks.push(chunk);
  }
  if (tooLarge) throw statusError(413,'fixture payload too large');
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw statusError(400,'invalid JSON'); }
}

function makeFixture() {
  const finance = new FinanceSpike(), access = createAccessModel(), rights = new Map();
  const decisions = new Map();
  const key = (tenantId,requestId) => JSON.stringify([tenantId,requestId]);
  for (const tenantId of TENANTS) {
    finance.createSubscription({tenantId,id:SUB,kind:'student',subjectId:PERSON,start:START,end:END});
    finance.createInvoice({tenantId,id:INVOICE,subscriptionId:SUB,amount:AMOUNT,due:'2027-01-10',start:START,end:END});
    access.registerIdentity({tenantId,unitId:UNIT,credential:CREDENTIAL,personId:PERSON});
    project(tenantId);
  }
  function project(tenantId) {
    const paid = finance.studentAccess({tenantId,subscriptionId:SUB,date:DATE}).allowed;
    const old = rights.get(tenantId);
    const state = paid ? 'active' : old && ['active','revoked'].includes(old.state) ? 'revoked' : 'pending';
    if (old?.state === state) return old;
    const right = {tenantId,unitId:UNIT,personId:PERSON,state,version:(old?.version ?? 0)+1,expiresAt:Date.parse(END)};
    access.putRight(right);
    rights.set(tenantId,right);
    return right;
  }
  function state(tenantId) {
    return {tenantId,synthetic:true,invoice:finance.invoice({tenantId,invoiceId:INVOICE,date:DATE}),
      entitlement:project(tenantId),presences:access.listPresences({tenantId,unitId:UNIT})};
  }
  async function handle(req, url, tenantId) {
    if (req.method === 'GET' && url.pathname === '/demo/enrollment' && !url.search)
      return state(tenantId);
    if (req.method === 'POST' && url.pathname === '/demo/payment-events' && !url.search) {
      const body = await readBody(req);
      if (!only(body,['eventId','type']) || typeof body.eventId !== 'string' ||
          !ID.test(body.eventId) || !['pending','confirmed','refund'].includes(body.type))
        throw statusError(400,'expected eventId and pending|confirmed|refund');
      const result = finance.applyEvent({tenantId,provider:'synthetic',eventId:body.eventId,
        paymentId:PAYMENT,invoiceId:INVOICE,type:body.type==='refund'?'payment.refund':'payment.'+body.type,
        amount:AMOUNT,...(body.type==='refund' ? {refundId:'fixture-full-refund',refundAmount:AMOUNT}: {})});
      return {event:result,...state(tenantId)};
    }
    if (req.method === 'POST' && url.pathname === '/demo/decisions' && !url.search) {
      const body = await readBody(req);
      if (!only(body,['requestId']) || typeof body.requestId !== 'string' || !ID.test(body.requestId))
        throw statusError(400,'expected requestId');
      const id = key(tenantId,body.requestId);
      const previous = decisions.get(id);
      if (previous) return previous;
      project(tenantId);
      const result = access.decide({tenantId,unitId:UNIT,requestId:body.requestId,credential:CREDENTIAL,now:NOW});
      decisions.set(id,result);
      return result;
    }
    if (req.method === 'GET' && url.pathname === '/demo/decisions') {
      const requestId = url.searchParams.get('requestId');
      if (typeof requestId !== 'string' || !ID.test(requestId) || [...url.searchParams].length !== 1)
        throw statusError(400,'expected requestId query');
      const result = decisions.get(key(tenantId,requestId));
      if (!result) throw statusError(404,'fixture decision not found');
      return result;
    }
    if (req.method === 'POST' && url.pathname === '/demo/passages' && !url.search) {
      const body = await readBody(req);
      if (!only(body,['requestId','eventId']) ||
          ![body.requestId,body.eventId].every(v=>typeof v==='string' && ID.test(v)))
        throw statusError(400,'expected requestId and eventId');
      const decision = decisions.get(key(tenantId,body.requestId));
      // Local simulation of fresh passage evidence. Historical decisions may
      // be replayed for audit, but never used here as a new authorization.
      if (!decision || decision.state !== 'authorized' || decision.rightVersion !== project(tenantId).version)
        throw statusError(409,'no current authorized synthetic decision');
      return access.recordPassage({tenantId,unitId:UNIT,sourceId:'synthetic-sensor',
        eventId:body.eventId,requestId:body.requestId,state:'confirmed',direction:'entry',at:NOW+1});
    }
    throw statusError(404,'unknown demo route');
  }
  return handle;
}

export async function startDemoServer({port=0}={}) {
  if (process.env.NODE_ENV === 'production') throw new Error('demo forbidden in production');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new TypeError('invalid port');
  const handle = makeFixture();
  const server = createServer(async (req,res) => {
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    try {
      // Fixture labels are deliberately public, not credentials.
      const tenantId = req.headers['x-demo-tenant'];
      if (!TENANTS.has(tenantId)) throw statusError(401,'select a demo tenant');
      if (!req.url.startsWith('/demo/')) throw statusError(404,'unknown demo route');
      const url = new URL(req.url,'http://127.0.0.1');
      const result = await handle(req,url,tenantId);
      res.end(JSON.stringify(result));
    } catch (err) {
      res.statusCode = err.status ?? 409;
      res.end(JSON.stringify({error:err.status ? err.message : 'fixture state conflict'}));
    }
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(port,'127.0.0.1',()=>{
      server.off('error',reject);
      resolve();
    });
  });
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.DEMO_PORT ?? 8787);
  const server = await startDemoServer({port});
  console.log('Synthetic demo only: http://127.0.0.1:'+server.address().port+'/demo/enrollment');
}
