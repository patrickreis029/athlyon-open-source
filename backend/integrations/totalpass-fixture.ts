// TotalPass adapter contract proof ONLY. No HTTP client, real credentials, provider
// mutation or inbound authentication claim. All transport calls are injected fixtures.
import {createHash} from 'node:crypto';
type Service='checkin'|'booking';
type Scope={tenantId:string;unitId:string;placeId:string};
type Config=Scope&{partnerKey:string;placeKey:string;mode:'fixture'};
type TransportRequest={operation:'authenticate'|'confirm_checkin'|'confirm_booking';service:Service;scope:Scope;credentials?:{partner_api_key:string;place_api_key:string};token?:string;confirmationRef?:string;state?:'confirmed'|'denied';reason?:string};
type TransportResponse={status:number;fixtureToken?:string;fixtureSlotState?:string};
type Transport=(request:TransportRequest)=>Promise<TransportResponse>;
type State='received_fixture'|'confirmed_fixture'|'denied_fixture'|'unavailable_or_expired'|'needs_reconciliation'|'expired'|'rejected';
type RecordState={id:string;service:Service;state:State;synthetic:true;scope:Scope;physicalEntry:'not_recorded';access:'not_evaluated';settlement:'not_recorded';privateContract:'not_created'};
type Event={key:string;service:Service;confirmationRef:string;expiresAt:number;fingerprint:string;receivedAt:number};
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const demo=/^DEMO-[A-Z0-9_-]{1,52}$/;
const slotPattern=/^[a-fA-F0-9]{24}$/;
const reasonSet=new Set(['reason not provided','class overbooked','api error','denied by gym','user not elegible','monthly limit exceeded','unavailable spot','user already in class','canceled event']);
const fail=(message:string):never=>{throw new Error(message)};
const obj=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))return fail('Invalid fixture object');return v as Record<string,unknown>};
const bounded=(v:unknown,max=128):string=>{if(typeof v!=='string'||!v.length||v.length>max||/[\u0000-\u001f]/.test(v))return fail('Invalid fixture value');return v};
const date=(v:unknown):number=>{const s=bounded(v,48);if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(s)||!Number.isFinite(Date.parse(s)))return fail('Invalid fixture timestamp');return Date.parse(s)};
const scopeOf=(c:Config):Scope=>({tenantId:c.tenantId,unitId:c.unitId,placeId:c.placeId});
function config(c:Config):Config{
 if(c.mode!=='fixture'||!demo.test(c.tenantId)||!demo.test(c.unitId)||!idPattern.test(c.placeId)||!demo.test(c.partnerKey)||!demo.test(c.placeKey)||c.partnerKey===c.placeKey)fail('Fixture-only configuration required');
 return Object.freeze({...c});
}
function boundedJson(raw:string):Record<string,unknown>{if(typeof raw!=='string'||Buffer.byteLength(raw,'utf8')>16_384)fail('Fixture payload exceeds limit');try{return obj(JSON.parse(raw))}catch{return fail('Invalid fixture JSON')}}
function eventOf(raw:string,service:Service,c:Config,now:number,fixtureCreatedAt?:string):Event{
 const data=boundedJson(raw),place=obj(data.place),user=obj(data.user);
 if(place.place!==c.placeId)fail('Place does not match scoped configuration');
 // Synthetic identifiers only. No name/document/email/phone retained.
 if(!demo.test(bounded(user.code)))fail('Synthetic user code required');
 let confirmationRef:string,expiresAt:number,fingerprint:string;
 if(service==='checkin'){
  if(data.type!=='CHECK_IN_CREATED')fail('Unsupported check-in event');
  const checkin=obj(data.check_in),started=date(checkin.started_at);
  expiresAt=date(checkin.expires_at);
  if(expiresAt<=started||expiresAt-started>90*60_000||started>now)fail('Invalid check-in interval');
  // Exact LOCAL fixture convention. Never follow a provider URL from a payload.
  const endpoint=bounded(data.endpoint,200);
  const match=/^https:\/\/totalpass\.invalid\/api\/v1\/webhook_confirmations\/(DEMO-[A-Z0-9_-]{1,52})$/.exec(endpoint);
  if(!match) return fail('Only local fixture confirmation reference permitted');
  confirmationRef=match[1];
  fingerprint=hash(JSON.stringify([place.place,user.code,started,expiresAt,bounded(checkin.plan_code)]));
 } else {
  const slot=obj(data.slot),event=obj(data.event);
  if(slot.status!=='active'||!slotPattern.test(bounded(slot.id)))fail('Unsupported booking fixture');
  confirmationRef=String(slot.id).toLowerCase();
  if(slot.confirmation_url!=='https://booking.totalpass.invalid/partner/slot/confirmSlot/'+slot.id)fail('Invalid fixture booking confirmation reference');
  // Official webhook example lacks creation timestamp. Require trusted synthetic metadata;
  // never infer from class date or local receipt in a real integration.
  if(!fixtureCreatedAt)fail('Booking creation time unverified');
  const created=date(fixtureCreatedAt);
  if(created>now)fail('Invalid booking creation time');
  expiresAt=created+5*60_000;
  fingerprint=hash(JSON.stringify([place.place,user.code,bounded(event.id),bounded(event.plan_code),confirmationRef,date(slot.date),created]));
 }
 const key=hash(JSON.stringify([c.tenantId,c.unitId,c.placeId,service,confirmationRef]));
 return {key,service,confirmationRef,expiresAt,fingerprint,receivedAt:now};
}
export class TotalPassFixtureAdapter{
 readonly #c:Config;
 readonly #transport:Transport;
 readonly #clock:()=>number;
 #events=new Map<string,{event:Event;record:RecordState;attempt?:string;inFlight?:Promise<RecordState>}>();
 #tokens=new Map<Service,{token:string;expiresAt:number}>();
 #authInFlight=new Map<Service,Promise<string>>();
 readonly #timeoutMs:number;
 constructor(c:Config,transport:Transport,clock=Date.now,timeoutMs=1000){this.#c=config(c);this.#transport=transport;this.#clock=clock;if(!Number.isInteger(timeoutMs)||timeoutMs<10||timeoutMs>5000)fail("Invalid fixture transport timeout");this.#timeoutMs=timeoutMs}
 private async request(request:TransportRequest):Promise<TransportResponse>{let timer:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([this.#transport(request),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("Fixture transport timeout")),this.#timeoutMs)})])}finally{if(timer)clearTimeout(timer)}}
 // Real inbound cannot yet be authenticated; no parser inspection is acceptance.
 receiveProviderWebhook(_service:Service,_raw:unknown):never{return fail('Provider inbound authentication not verified; webhook disabled')}
 receiveFixture(service:Service,raw:string,fixtureCreatedAt?:string):RecordState{
  if(service!=='checkin'&&service!=='booking')return fail('Invalid service');
  const event=eventOf(raw,service,this.#c,this.#clock(),fixtureCreatedAt),old=this.#events.get(event.key);
  if(old){if(old.event.fingerprint!==event.fingerprint)fail('Conflicting duplicate fixture');return this.copy(old.record)}
  if(this.#events.size>=500)fail('Local fixture capacity reached');
  const record:RecordState={id:event.key,service,state:event.expiresAt<=this.#clock()?'expired':'received_fixture',synthetic:true,scope:scopeOf(this.#c),physicalEntry:'not_recorded',access:'not_evaluated',settlement:'not_recorded',privateContract:'not_created'};
  this.#events.set(event.key,{event,record});return this.copy(record);
 }
 private copy(record:RecordState):RecordState{return {...record,scope:{...record.scope}}}
 list():RecordState[]{return [...this.#events.values()].map(x=>this.copy(x.record))}
 private async auth(service:Service):Promise<string>{
  const cached=this.#tokens.get(service);if(cached&&cached.expiresAt>this.#clock())return cached.token;
  const flight=this.#authInFlight.get(service);if(flight)return flight;
  const p=(async()=>{
   let result:TransportResponse;
   try{result=await this.request({operation:'authenticate',service,scope:scopeOf(this.#c),credentials:{partner_api_key:this.#c.partnerKey,place_api_key:this.#c.placeKey}})}catch{return fail('Fixture authentication unavailable')}
   // Normalized injected test response. The provider's raw token field is not confirmed.
   if(result.status!==201||typeof result.fixtureToken!=='string'||!demo.test(result.fixtureToken))return fail('Fixture authentication rejected');
   this.#tokens.set(service,{token:result.fixtureToken,expiresAt:this.#clock()+23*60*60_000});return result.fixtureToken;
  })();this.#authInFlight.set(service,p);try{return await p}finally{this.#authInFlight.delete(service)}
 }
 async verifyFixtureAuthentication(service:Service):Promise<{synthetic:true;service:Service;status:"authenticated_fixture"}>{if(service!=="checkin"&&service!=="booking")fail("Invalid service");await this.auth(service);return {synthetic:true,service,status:"authenticated_fixture"}}
 async resolveFixture(id:string,decision:'confirmed'|'denied',reason?:string):Promise<RecordState>{
  const item=this.#events.get(id);if(!item)return fail('Unknown scoped fixture');
  if(decision!=='confirmed'&&decision!=='denied')return fail('Unknown decision');
  if(item.event.service==='checkin'&&(decision!=='confirmed'||reason!==undefined))return fail('No documented check-in denial command');
  if(item.event.service==='booking'&&(decision==='denied'?typeof reason!=='string'||!reasonSet.has(reason):reason!==undefined))return fail('Booking denial requires documented reason');
  const attempt=JSON.stringify([decision,reason??null]);
  if(item.attempt&&item.attempt!==attempt)return fail('Conflicting fixture command');
  if(item.inFlight)return item.inFlight;
  if(item.record.state!=='received_fixture')return this.copy(item.record);
  if(item.event.expiresAt<=this.#clock()){item.record.state='expired';return this.copy(item.record)}
  item.attempt=attempt;
  const p=(async()=>{
   const booking=item.event.service==='booking';
   let token:string|undefined;
   if(booking){try{token=await this.auth('booking')}catch{item.record.state='rejected';return this.copy(item.record)}}
   if(item.event.expiresAt<=this.#clock()){item.record.state='expired';return this.copy(item.record)}
   let response:TransportResponse;
   try{response=await this.request({operation:booking?'confirm_booking':'confirm_checkin',service:item.event.service,scope:scopeOf(this.#c),confirmationRef:item.event.confirmationRef,...(booking?{token,state:decision,reason}:{})})}
   catch{item.record.state='needs_reconciliation';return this.copy(item.record)}
   if(response.status===200){
    // Booking HTTP 200 may reflect prior terminal state, never assume our requested status.
    if(booking){item.record.state=response.fixtureSlotState==='confirmed'?'confirmed_fixture':response.fixtureSlotState==='denied'?'denied_fixture':'needs_reconciliation'}
    else item.record.state='confirmed_fixture';
   } else if(!booking&&response.status===422){item.record.state='unavailable_or_expired'}
   else if([400,401,404].includes(response.status)){item.record.state='rejected';if(response.status===401)this.#tokens.delete(item.event.service)}
   else item.record.state='needs_reconciliation';
   return this.copy(item.record);
  })();item.inFlight=p;try{return await p}finally{item.inFlight=undefined}
 }
}
