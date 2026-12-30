// PURE LOCAL FIXTURE HARNESS. No HTTP, SDK, credentials, cards, tokens, provider
// calls, callbacks, persistence, or connection to the ledger/entitlements.
// HMAC below authenticates OUR own test envelope, NOT Stone/Pagar.me.
import {createHmac,timingSafeEqual} from 'node:crypto';

export type Provider='pagarme'|'stone';
export type Fact='pending'|'failed'|'confirmed'|'refund'|'dispute_opened'|'amount_review';
export type Binding={provider:Provider;merchantRef:string;chargeRef:string;tenantId:string;unitId:string;invoiceRef:string;expectedGrossMinor:number};
export type LocalEnvelope={schema:'athlyon.psp.fixture.v1';keyId:string;sentAt:number;body:string;mac:string};
export type NormalizedEvent={synthetic:true;provider:Provider;tenantId:string;unitId:string;merchantRef:string;chargeRef:string;invoiceRef:string;eventRef:string;sourceKind:string;occurredAt:string;fact:Fact;grossMinor:number;adjustmentRef:string|null;adjustmentMinor:number|null;currency:'BRL'};
export type AuthorizedReadRequest={provider:Provider;tenantId:string;unitId:string;merchantRef:string;chargeRef:string};
export type VerifiedProviderRead={scope:AuthorizedReadRequest;status:string;amountMinor:number;verifiedAt:string;source:'authorized-provider-read'};
/** Future interface only: real client must implement provider-approved auth,
 * scoped merchant binding, transport and verification after homologation. */
export interface AuthorizedPspReadClient {
  readCharge(request:AuthorizedReadRequest):Promise<VerifiedProviderRead>;
  // No charge/refund/card creation method in this harness.
}

const ref=(value:unknown,label:string):string=>{
 if(typeof value!=='string'||!/^DEMO-[A-Z0-9_-]{1,80}$/.test(value))throw new TypeError('Invalid fixture '+label);
 return value;
};
const amount=(v:unknown,label:string,zero=false):number=>{
 if(!Number.isSafeInteger(v)||Number(v)<(zero?0:1)||Number(v)>100_000_000)throw new RangeError('Invalid '+label);
 return Number(v);
};
const obj=(value:unknown,fields:string[]):Record<string,unknown>=>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new TypeError('Expected strict fixture object');
 const o=value as Record<string,unknown>;
 if(Object.keys(o).length!==fields.length||fields.some(k=>!Object.hasOwn(o,k)))throw new TypeError('Unexpected fixture field');
 return o;
};
const instant=(v:unknown):string=>{
 if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v)throw new TypeError('Invalid UTC instant');
 return v;
};
const civil=(v:unknown):string=>{
 if(typeof v!=='string'||!/^\d{4}-\d\d-\d\d$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw new TypeError('Invalid date');
 return v;
};
const provider=(v:unknown):Provider=>{
 if(v!=='pagarme'&&v!=='stone')throw new TypeError('Unsupported fixture provider');
 return v;
};
const key=(...parts:unknown[])=>JSON.stringify(parts);
const maxBody=8192;
const windowMs=5*60*1000;
function signatureBytes(v:Omit<LocalEnvelope,'mac'>):Buffer {
 // Fixed array framing avoids ambiguous delimiter concatenation. Exact raw
 // body string verified before parsing. Do not reuse for official PSP signing.
 return Buffer.from(JSON.stringify([v.schema,v.keyId,v.sentAt,v.body]),'utf8');
}
function fixtureKey(secret:Buffer) {if(!Buffer.isBuffer(secret)||secret.length<32)throw new TypeError('Fixture key must be at least 32 bytes');return secret;}
export function signFixtureEnvelope(body:string,keyId:string,sentAt:number,keyBytes:Buffer):LocalEnvelope {
 if(typeof body!=='string'||Buffer.byteLength(body)>maxBody||!Number.isSafeInteger(sentAt)||sentAt<0)throw new TypeError('Invalid fixture envelope');
 ref(keyId,'key id');
 const envelope={schema:'athlyon.psp.fixture.v1' as const,keyId,sentAt,body};
 return {...envelope,mac:createHmac('sha256',fixtureKey(keyBytes)).update(signatureBytes(envelope)).digest('hex')};
}
function verifyEnvelope(raw:unknown,keys:ReadonlyMap<string,Buffer>,now:number):LocalEnvelope {
 const o=obj(raw,['schema','keyId','sentAt','body','mac']);
 if(o.schema!=='athlyon.psp.fixture.v1'||typeof o.body!=='string'||Buffer.byteLength(o.body)>maxBody||!Number.isSafeInteger(o.sentAt)||Number(o.sentAt)<0||!Number.isSafeInteger(now)||Math.abs(now-Number(o.sentAt))>windowMs||typeof o.mac!=='string'||!/^[0-9a-f]{64}$/.test(o.mac))
   throw new TypeError('Invalid or stale fixture envelope');
 const keyId=ref(o.keyId,'key id'),secret=keys.get(keyId);
 if(!secret)throw new Error('Unknown fixture signing key');
 const envelope={schema:o.schema,keyId,sentAt:Number(o.sentAt),body:o.body,mac:o.mac} as LocalEnvelope;
 const expected=createHmac('sha256',fixtureKey(secret)).update(signatureBytes(envelope)).digest();
 if(!timingSafeEqual(expected,Buffer.from(envelope.mac,'hex')))throw new Error('Fixture signature mismatch');
 return envelope;
}
// Pagar.me source event LABELS are documented in the v5 event catalog; all
// envelope/field names and payload shape below are ATHLYON FIXTURE ONLY.
const pagarme:Readonly<Record<string,Fact>>=Object.freeze({
 'charge.pending':'pending','charge.processing':'pending','charge.payment_failed':'failed',
 'charge.paid':'confirmed','charge.refunded':'refund','chargeback.received':'dispute_opened',
 'charge.underpaid':'amount_review','charge.overpaid':'amount_review','charge.partial_canceled':'amount_review'
});
// Stone acquisition event labels deliberately not claimed. Invented fixture
// names here cannot be confused with actual Stone APIs or callbacks.
const stone:Readonly<Record<string,Fact>>=Object.freeze({
 'fixture.capture.pending':'pending','fixture.capture.confirmed':'confirmed','fixture.capture.failed':'failed',
 'fixture.refund':'refund','fixture.dispute.opened':'dispute_opened','fixture.amount.review':'amount_review'
});
const normalizedFields=['provider','merchantRef','chargeRef','eventRef','sourceKind','occurredAt','grossMinor','adjustmentRef','adjustmentMinor','currency'];
function normalize(raw:unknown,bindings:ReadonlyMap<string,Binding>):NormalizedEvent {
 const o=obj(raw,normalizedFields),p=provider(o.provider);
 const merchantRef=ref(o.merchantRef,'merchant'),chargeRef=ref(o.chargeRef,'charge'),eventRef=ref(o.eventRef,'event');
 const found=bindings.get(key(p,merchantRef,chargeRef));
 if(!found)throw new Error('No authorized fixture binding');
 const grossMinor=amount(o.grossMinor,'gross amount');
 if(grossMinor!==found.expectedGrossMinor||o.currency!=='BRL')throw new Error('Fixture amount/currency mismatch');
 const kinds=p==='pagarme'?pagarme:stone,sourceKind=String(o.sourceKind);
 if(typeof o.sourceKind!=='string'||!Object.hasOwn(kinds,sourceKind))throw new TypeError('Unsupported event kind; review required');
 const fact=kinds[sourceKind];
 const adjustmentRef=(fact==='refund'||fact==='dispute_opened')?ref(o.adjustmentRef,'adjustment'):null;
 const adjustmentMinor=fact==='refund'||fact==='dispute_opened'?amount(o.adjustmentMinor,'adjustment'):null;
 if(adjustmentMinor!==null&&adjustmentMinor>grossMinor)throw new RangeError('Adjustment exceeds gross');
 if(adjustmentRef===null&&(o.adjustmentRef!==null||o.adjustmentMinor!==null))throw new TypeError('Unexpected adjustment fields');
 return {synthetic:true,provider:p,tenantId:found.tenantId,unitId:found.unitId,merchantRef,chargeRef,invoiceRef:found.invoiceRef,eventRef,sourceKind,occurredAt:instant(o.occurredAt),fact,grossMinor,adjustmentRef,adjustmentMinor,currency:'BRL'};
}
type Projection={synthetic:true;state:'pending'|'failed'|'confirmed'|'partial_refund'|'refunded'|'awaiting_confirmation'|'review';confirmedGrossMinor:number;refundMinor:number;deferredRefundMinor:number;netConfirmedMinor:number;disputeOpen:boolean;requiresReview:boolean};
function project(events:NormalizedEvent[]):Projection {
 const confirmed=events.some(e=>e.fact==='confirmed'),failed=events.some(e=>e.fact==='failed');
 const reviews=events.some(e=>e.fact==='amount_review');
 const refunds=new Map<string,number>(),disputes=new Map<string,number>();
 for(const e of events){
  if(e.fact!=='refund'&&e.fact!=='dispute_opened')continue;
  const m=e.fact==='refund'?refunds:disputes,prior=m.get(e.adjustmentRef!);
  if(prior!==undefined&&prior!==e.adjustmentMinor)throw new Error('Adjustment reference conflict');
  m.set(e.adjustmentRef!,e.adjustmentMinor!);
 }
 const refundMinor=[...refunds.values()].reduce((a,b)=>a+b,0),gross=events[0]?.grossMinor??0;
 if(!Number.isSafeInteger(refundMinor)||refundMinor>gross)throw new RangeError('Cumulative fixture refunds exceed gross');
 const state=reviews?'review':confirmed?(refundMinor===gross?'refunded':refundMinor>0?'partial_refund':'confirmed'):refundMinor>0?'awaiting_confirmation':failed?'failed':'pending';
 return {synthetic:true,state,confirmedGrossMinor:confirmed?gross:0,refundMinor:confirmed?refundMinor:0,deferredRefundMinor:confirmed?0:refundMinor,
  netConfirmedMinor:confirmed?gross-refundMinor:0,disputeOpen:disputes.size>0,requiresReview:reviews||disputes.size>0};
}
export class FixtureInbox {
 #bindings=new Map<string,Binding>();
 #keys=new Map<string,Buffer>();
 #events=new Map<string,NormalizedEvent>();
 constructor({bindings,keys}:{bindings:Binding[];keys:ReadonlyMap<string,Buffer>}){
  for(const b of bindings){
   const p=provider(b.provider),merchant=ref(b.merchantRef,'merchant'),charge=ref(b.chargeRef,'charge');
   ref(b.tenantId,'tenant');ref(b.unitId,'unit');ref(b.invoiceRef,'invoice');amount(b.expectedGrossMinor,'expected gross');
   const k=key(p,merchant,charge);if(this.#bindings.has(k))throw new Error('Duplicate binding');
   this.#bindings.set(k,{...b});
  }
  for(const [id,secret] of keys){ref(id,'key id');this.#keys.set(id,Buffer.from(fixtureKey(secret)));}
 }
 accept(envelope:unknown,now:number) {
  const e=verifyEnvelope(envelope,this.#keys,now);
  let raw:unknown;try{raw=JSON.parse(e.body);}catch{throw new TypeError('Malformed fixture JSON');}
  const event=normalize(raw,this.#bindings);
  const eventId=key(event.provider,event.merchantRef,event.eventRef);
  const old=this.#events.get(eventId);
  if(old){
   if(JSON.stringify(old)!==JSON.stringify(event))throw new Error('Fixture event identity conflict');
   return {duplicate:true,event:{...old},projection:this.projection(event.provider,event.merchantRef,event.chargeRef)};
  }
  // Projection validates entire history before commit, including out-of-order
  // full/partial refunds and distinct events with the same adjustment ID.
  const history=this.history(event.provider,event.merchantRef,event.chargeRef);
  const projection=project([...history,event]);
  this.#events.set(eventId,{...event});
  return {duplicate:false,event:{...event},projection};
 }
 history(p:Provider,merchantRef:string,chargeRef:string):NormalizedEvent[]{
  if(!this.#bindings.has(key(p,merchantRef,chargeRef)))throw new Error('Unknown fixture binding');
  return [...this.#events.values()].filter(e=>e.provider===p&&e.merchantRef===merchantRef&&e.chargeRef===chargeRef).map(e=>({...e}));
 }
 projection(p:Provider,merchantRef:string,chargeRef:string){return project(this.history(p,merchantRef,chargeRef));}
}

// Stone's official reconciliation file format is NOT parsed here. The test
// payload is a compact fixture summary of a settlement with aggregate
// adjustments; the source identifier route may differ without changing key.
export type SettlementFixture={schema:'athlyon.stone.settlement.fixture.v1';merchantRef:string;sourcePath:'legacy-stonecode'|'payment-profile';settlementRef:string;settledOn:string;grossMinor:number;feeMinor:number;adjustmentMinor:number;netMinor:number};
export type ExpectedSettlement={merchantRef:string;settlementRef:string;tenantId:string;unitId:string;settledOn:string;grossMinor:number;feeMinor:number;adjustmentMinor:number;netMinor:number};
function netCheck(o:{grossMinor:number;feeMinor:number;adjustmentMinor:number;netMinor:number}){
 amount(o.grossMinor,'gross',true);amount(o.feeMinor,'fee',true);amount(o.netMinor,'net',true);
 if(!Number.isSafeInteger(o.adjustmentMinor)||Math.abs(o.adjustmentMinor)>100_000_000||o.grossMinor-o.feeMinor+o.adjustmentMinor!==o.netMinor)throw new RangeError('Unbalanced fixture settlement');
}
export class FixtureReconciliation {
 #expected=new Map<string,ExpectedSettlement>();#seen=new Map<string,Omit<SettlementFixture,'sourcePath'>>();
 constructor(expected:ExpectedSettlement[]){
  for(const e of expected){ref(e.merchantRef,'merchant');ref(e.settlementRef,'settlement');ref(e.tenantId,'tenant');ref(e.unitId,'unit');civil(e.settledOn);netCheck(e);
   const k=key(e.merchantRef,e.settlementRef);if(this.#expected.has(k))throw new Error('Duplicate expected settlement');this.#expected.set(k,{...e});
  }
 }
 compare(raw:unknown){
  const o=obj(raw,['schema','merchantRef','sourcePath','settlementRef','settledOn','grossMinor','feeMinor','adjustmentMinor','netMinor']);
  if(o.schema!=='athlyon.stone.settlement.fixture.v1'||(o.sourcePath!=='legacy-stonecode'&&o.sourcePath!=='payment-profile'))throw new TypeError('Unsupported fixture settlement format');
  const k=key(ref(o.merchantRef,'merchant'),ref(o.settlementRef,'settlement')),expected=this.#expected.get(k);
  if(!expected)throw new Error('Unknown scoped settlement reference');
  const normalized:Omit<SettlementFixture,'sourcePath'>={schema:'athlyon.stone.settlement.fixture.v1',merchantRef:o.merchantRef as string,settlementRef:o.settlementRef as string,settledOn:civil(o.settledOn),grossMinor:amount(o.grossMinor,'gross',true),feeMinor:amount(o.feeMinor,'fee',true),adjustmentMinor:o.adjustmentMinor as number,netMinor:amount(o.netMinor,'net',true)};
  netCheck(normalized);
  const prior=this.#seen.get(k);
  if(prior&&JSON.stringify(prior)!==JSON.stringify(normalized))throw new Error('Settlement identity conflict; reconcile explicitly');
  const fields=['settledOn','grossMinor','feeMinor','adjustmentMinor','netMinor'] as const;
  const differences=fields.filter(f=>normalized[f]!==expected[f]);
  if(!prior)this.#seen.set(k,{...normalized});
  return {synthetic:true,tenantId:expected.tenantId,unitId:expected.unitId,duplicate:Boolean(prior),status:differences.length?'difference':'matched_fixture',differences};
 }
}
export const fixtureReadiness=Object.freeze({synthetic:true,externalProvider:'not_homologated',providerSignature:'not_implemented',localEnvelope:'athlyon.psp.fixture.v1',ledgerIntegration:'not_implemented',networkCalls:0});
