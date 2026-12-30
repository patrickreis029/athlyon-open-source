// Mercado Pago Point Orders only. Synthetic isolated transport; no network or real payment.
import {createHash,createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
type Scope={tenantId:string;companyId:string;unitId:string;sellerId:string;applicationId:string;storeId:string;posId:number;terminalId:string};
type Config=Scope&{mode:'fixture';clientSecret:string;webhookSecret:string};
type Operation='oauth_exchange'|'oauth_refresh'|'list_terminals'|'create_order'|'get_order';
type Request={operation:Operation;scope:Scope;bearer?:string;body?:Record<string,unknown>;idempotencyKey?:string;orderId?:string;filters?:{store_id:string;pos_id:number}};
type Response={status:number;body:unknown};
type Transport=(request:Request)=>Promise<Response>;
type State='creating_fixture'|'created'|'at_terminal'|'action_required'|'processed'|'failed'|'canceled'|'expired'|'refunded'|'needs_reconciliation'|'rejected';
type RecordState={reference:string;amountMinor:number;orderId:string|null;paymentId:string|null;state:State;providerStatus:string|null;providerUpdatedAt:number|null;synthetic:true;scope:Scope;paymentRecorded:false;settlementRecorded:false;accessGranted:false};
type Item={record:RecordState;key:string;fingerprint:string;inFlight?:Promise<RecordState>;providerTime:number;providerStatus?:string;providerFingerprint?:string};
const demo=/^DEMO-[A-Z0-9_-]{1,56}$/;
const numeric=/^900000000\d{3}$/; // artificial IDs only; not provider-assigned reserved range
const order=/^ORDDEMO[A-Z0-9]{5,30}$/;
const pay=/^PAYDEMO[A-Z0-9]{5,30}$/;
const term=/^MODEL_DEMO__DEMO[A-Z0-9]{2,30}$/;
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const fail=(s:string):never=>{throw Error(s)};
const obj=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))return fail('Invalid fixture object');return v as Record<string,unknown>};
const bounded=(v:unknown,pattern:RegExp)=>typeof v==='string'&&pattern.test(v)?v:fail('Invalid fixture field');
const seller=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)?String(v):v;
const scope=(c:Config):Scope=>({tenantId:c.tenantId,companyId:c.companyId,unitId:c.unitId,sellerId:c.sellerId,applicationId:c.applicationId,storeId:c.storeId,posId:c.posId,terminalId:c.terminalId});
const cents=(v:unknown):number=>{if(typeof v!=='string'||!/^\d{1,7}(?:\.\d{2})?$/.test(v))return fail('Invalid provider fixture amount');const [a,b='00']=v.split('.');return Number(a)*100+Number(b)};
const decimal=(v:number)=>((v-v%100)/100)+'.'+String(v%100).padStart(2,'0');
const terminalState=new Set(['processed','failed','canceled','expired','refunded','action_required','rejected']);
const eventTypes=new Set(['order.processed','order.canceled','order.refunded','order.action_required','order.failed','order.expired']);
const statuses=new Set(['created','at_terminal','action_required','processed','failed','canceled','expired','refunded']);
const transitions:Record<string,string[]>={created:['created','at_terminal','processed','failed','canceled','expired','action_required','refunded'],at_terminal:['at_terminal','processed','failed','canceled','expired','action_required','refunded'],processed:['processed','refunded'],refunded:['refunded'],failed:['failed'],canceled:['canceled'],expired:['expired'],action_required:['action_required']};
export const pointOrdersCatalog=Object.freeze({oauth:'POST /oauth/token',terminals:'GET /terminals/v1/list',create:'POST /v1/orders',get:'GET /v1/orders/{id}',cancel:'POST /v1/orders/{id}/cancel',simulation:'POST /v1/orders/{id}/events'});
export class MercadoPagoPointFixture{
 readonly #c:Config;readonly #transport:Transport;readonly #clock:()=>number;
 #oauth?:{access:string;refresh:string;expires:number};#state?:{state:string;expires:number};#oauthFlight?:Promise<void>;#orders=new Map<string,Item>();#keys=new Map<string,string>();#notifications=new Set<string>();
 constructor(c:Config,transport:Transport,clock=Date.now){
 if(c.mode!=='fixture'||![c.tenantId,c.companyId,c.unitId,c.clientSecret,c.webhookSecret].every(v=>demo.test(v))||c.clientSecret===c.webhookSecret||![c.sellerId,c.applicationId,c.storeId,String(c.posId)].every(v=>numeric.test(v))||!term.test(c.terminalId))fail('Fixture configuration required');
 this.#c=Object.freeze({...c});this.#transport=transport;this.#clock=clock;}
 private async call(request:Omit<Request,'scope'>):Promise<Response>{let timer:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([this.#transport({...request,scope:scope(this.#c)}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Fixture timeout')),1000)})])}finally{if(timer)clearTimeout(timer)}}
 private copy(r:RecordState):RecordState{return {...r,scope:{...r.scope}}}
 list(){return [...this.#orders.values()].map(x=>this.copy(x.record))}
 beginOAuthFixture(){if(this.#oauthFlight)fail('OAuth operation in progress');const state=randomUUID();this.#state={state,expires:this.#clock()+600000};return {state,synthetic:true,scope:scope(this.#c)}}
 private async tokenExchange(kind:'oauth_exchange'|'oauth_refresh',code:string){
 const body:Record<string,unknown>={client_id:this.#c.applicationId,client_secret:this.#c.clientSecret,grant_type:kind==='oauth_exchange'?'authorization_code':'refresh_token',...(kind==='oauth_exchange'?{code,redirect_uri:'https://athlyon.invalid/oauth/fixture'}:{refresh_token:code})};
 const reply=await this.call({operation:kind,body});
 const p=obj(reply.body);
 if(reply.status!==200||seller(p.user_id)!==this.#c.sellerId||p.live_mode!==false||p.token_type!=='bearer'||!demo.test(String(p.access_token))||!demo.test(String(p.refresh_token))||p.access_token===p.refresh_token||!Number.isSafeInteger(p.expires_in)||Number(p.expires_in)<60||Number(p.expires_in)>15552000||typeof p.scope!=='string'||!['read','write','offline_access'].every(s=>(p.scope as string).split(' ').includes(s)))fail('OAuth fixture rejected');
 this.#oauth={access:String(p.access_token),refresh:String(p.refresh_token),expires:this.#clock()+1000*Number(p.expires_in)};
 }
 async completeOAuthFixture(state:string,code:string){
 if(this.#oauthFlight||!this.#state||state!==this.#state.state||this.#state.expires<=this.#clock()||!demo.test(code))fail('Invalid or consumed OAuth state');
 this.#state=undefined;this.#oauth=undefined;
 const p=this.tokenExchange('oauth_exchange',code);this.#oauthFlight=p;try{await p;return{synthetic:true,authorized:true}}catch{return fail('OAuth fixture authorization failed')}finally{this.#oauthFlight=undefined}
 }
 private async bearer():Promise<string>{
 if(this.#oauthFlight){await this.#oauthFlight;}const token=this.#oauth;if(!token)return fail('Seller OAuth fixture required');
 if(token.expires>this.#clock()+30000)return token.access;
 const p=this.tokenExchange('oauth_refresh',token.refresh);this.#oauth=undefined;this.#oauthFlight=p;
 try{await p;return this.#oauth!.access}catch{return fail('OAuth fixture refresh uncertain; reauthorization required')}finally{this.#oauthFlight=undefined}
 }
 private async verifyTerminal(bearer:string){const r=await this.call({operation:'list_terminals',bearer,filters:{store_id:this.#c.storeId,pos_id:this.#c.posId}});if(r.status!==200)fail('Terminal lookup failed');const rows=obj(obj(r.body).data).terminals;if(!Array.isArray(rows)||rows.length>100||!rows.some(raw=>{const x=obj(raw);return x.id===this.#c.terminalId&&String(x.store_id)===this.#c.storeId&&x.pos_id===this.#c.posId&&x.operating_mode==='PDV'}))fail('No matching seller/unit terminal in PDV mode')}
 private apply(item:Item,r:unknown){
 const v=obj(r),p=obj(obj(v.transactions).payments?.[0]),payments=obj(v.transactions).payments,info=obj(v.integration_data),point=obj(obj(v.config).point);
 if(!Array.isArray(payments)||payments.length!==1||v.type!=='point'||seller(v.user_id)!==this.#c.sellerId||String(info.application_id)!==this.#c.applicationId||v.currency!=='BRL'||v.country_code!=='BR'||v.external_reference!==item.record.reference||point.terminal_id!==this.#c.terminalId||cents(p.amount)!==item.record.amountMinor||!statuses.has(String(v.status)))fail('Uncorrelated Point fixture response');
 const oid=bounded(v.id,order),pid=bounded(p.id,pay),status=String(v.status);
 if(item.record.orderId&&oid!==item.record.orderId||item.record.paymentId&&pid!==item.record.paymentId)fail('Conflicting provider IDs');
 if([...this.#orders.values()].some(x=>x!==item&&x.record.orderId===oid))fail('Order already mapped');
 const update=typeof v.last_updated_date==='string'?Date.parse(v.last_updated_date):NaN;
 if(!Number.isFinite(update))fail('Invalid provider update timestamp');
 const fp=hash(JSON.stringify([status,v.status_detail,p.status,p.status_detail,p.amount,p.paid_amount??null,p.refunded_amount??null]));
 if(update<item.providerTime)return;
 if(update===item.providerTime&&item.providerFingerprint&&item.providerFingerprint!==fp)fail('Conflicting provider timestamp');
 if(item.providerStatus&&!transitions[item.providerStatus]?.includes(status))fail('Unsupported provider transition');
 if(status==='processed'&&(p.status!=='processed'||p.status_detail!=='accredited'||cents(p.paid_amount)!==item.record.amountMinor))fail('Payment accreditation not confirmed');
 if(status==='refunded'&&(p.status!=='refunded'||p.status_detail!=='refunded'||cents(p.refunded_amount)!==item.record.amountMinor))fail('Full refund not confirmed');
 if(status!=='processed'&&status!=='refunded'&&p.status!==status)fail('Inconsistent order and payment state');
 item.providerTime=update;item.providerStatus=status;item.providerFingerprint=fp;Object.assign(item.record,{orderId:oid,paymentId:pid,state:status,providerStatus:status,providerUpdatedAt:update});
 }
 async createFixture(reference:string,amountMinor:number,key:string):Promise<RecordState>{
 bounded(reference,demo);if(!Number.isSafeInteger(amountMinor)||amountMinor<1||amountMinor>100000000||!/^[-a-f0-9]{36}$/.test(key))fail('Invalid local order request');
 const existing=this.#orders.get(reference),fp=hash(JSON.stringify([reference,amountMinor,key]));
 if(existing){if(existing.fingerprint!==fp)fail('Conflicting idempotency or reference');return existing.inFlight??this.copy(existing.record)}
 if(this.#keys.has(key))fail('Idempotency key already used');
 if(this.#orders.size>=500)fail('Fixture order capacity reached');
 // Never issue another order at this terminal while an unresolved order remains.
 if([...this.#orders.values()].some(x=>!terminalState.has(x.record.state)||x.record.state==='action_required'))fail('Prior terminal order unresolved');
 const item:Item={record:{reference,amountMinor,orderId:null,paymentId:null,state:'creating_fixture',providerStatus:null,providerUpdatedAt:null,synthetic:true,scope:scope(this.#c),paymentRecorded:false,settlementRecorded:false,accessGranted:false},key,fingerprint:fp,providerTime:-Infinity};
 this.#orders.set(reference,item);this.#keys.set(key,reference);
 const flight=(async()=>{let bearer:string;try{bearer=await this.bearer();await this.verifyTerminal(bearer)}catch{item.record.state='rejected';return this.copy(item.record)}
 try{const r=await this.call({operation:'create_order',bearer,idempotencyKey:key,body:{type:'point',external_reference:reference,transactions:{payments:[{amount:decimal(amountMinor)}]},config:{point:{terminal_id:this.#c.terminalId,print_on_terminal:'no_ticket'}}}});
 if(r.status!==201){item.record.state=[400,401,403,404].includes(r.status)?'rejected':'needs_reconciliation';if(r.status===401)this.#oauth=undefined;return this.copy(item.record)}
 this.apply(item,r.body);
 }catch{item.record.state='needs_reconciliation'}
 return this.copy(item.record)})();item.inFlight=flight;try{return await flight}finally{item.inFlight=undefined}
 }
 async reconcileFixture(reference:string):Promise<RecordState>{
 const item=this.#orders.get(reference);if(!item||!item.record.orderId)return fail('No known scoped provider order ID');
 if(item.inFlight)return item.inFlight;
 const p=(async()=>{try{const bearer=await this.bearer(),r=await this.call({operation:'get_order',bearer,orderId:item.record.orderId!});if(r.status!==200){if(r.status===401)this.#oauth=undefined;fail('Order lookup inconclusive')}this.apply(item,r.body)}catch{item.record.state='needs_reconciliation'}return this.copy(item.record)})();item.inFlight=p;try{return await p}finally{item.inFlight=undefined}
 }
 // Public callback is NOT mounted. This verifier accepts only fixture keys/IDs.
 // Manifest authenticates data.id, x-request-id and timestamp, not body fields.
 async receiveWebhookFixture(input:{query:URLSearchParams;xSignature:string;xRequestId:string;rawBody:string}):Promise<RecordState>{
 if(input.query.getAll('data.id').length!==1||input.query.getAll('type').length!==1||input.query.get('type')!=='order'||typeof input.rawBody!=='string'||Buffer.byteLength(input.rawBody)>16384)fail('Invalid fixture notification');
 const id=bounded(input.query.get('data.id'),order),request=bounded(input.xRequestId,/^[A-Za-z0-9_-]{1,100}$/);
 const m=/^ts=(\d{10}|\d{13}),\s*v1=([A-Fa-f0-9]{64})$/.exec(input.xSignature);if(!m) return fail('Invalid notification signature');
 const time=Number(m[1])*(m[1].length===10?1000:1);if(Math.abs(this.#clock()-time)>300000)fail('Stale fixture notification');
 const expected=createHmac('sha256',this.#c.webhookSecret).update('id:'+id+';request-id:'+request+';ts:'+m[1]+';').digest();
 if(!timingSafeEqual(expected,Buffer.from(m[2],'hex')))fail('Invalid notification signature');
 let body:Record<string,unknown>;try{body=obj(JSON.parse(input.rawBody))}catch{return fail('Invalid notification JSON')}
 if(body.live_mode!==false||body.type!=='order'||!eventTypes.has(String(body.action))||seller(body.user_id)!==this.#c.sellerId||String(body.application_id)!==this.#c.applicationId||obj(body.data).id!==id)fail('Notification scope mismatch');
 const item=[...this.#orders.values()].find(x=>x.record.orderId===id);if(!item)return fail('Unmapped fixture order');
 const fingerprint=hash(JSON.stringify([id,request,m[1],m[2].toLowerCase()]));
 if(this.#notifications.has(fingerprint)&&item.record.state!=='needs_reconciliation')return this.copy(item.record);
 if(this.#notifications.size>=1000&&!this.#notifications.has(fingerprint))fail('Fixture inbox capacity');
 // Notification is only a change signal; authenticated GET is source of truth.
 const result=await this.reconcileFixture(item.record.reference);this.#notifications.add(fingerprint);return result;
 }
}
