// Offline-only foundation. No process credentials, network transport, or real email addresses.
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export type EmailKind='invitation'|'password_recovery'|'email_verification'|'payment_receipt';
type Base={kind:EmailKind;tenantRef:string;unitRef:string;eventRef:string;to:string;displayName:string};
type ActionEvent=Base&{kind:'invitation'|'password_recovery'|'email_verification';actionRef:string;expiresMinutes:number};
type ReceiptEvent=Base&{kind:'payment_receipt';receiptRef:string;amountMinor:number;currency:'BRL'};
export type FixtureEvent=ActionEvent|ReceiptEvent;
type Message={from:string;to:string[];reply_to:string;subject:string;html:string;text:string};
export type FixtureOutcome='accepted'|'rate_limited'|'server_error'|'unknown_outcome'|'permanent_error'|'idempotency_conflict';
type FixtureScenario=FixtureOutcome|'unknown_after_acceptance';
type State='pending'|'blocked'|'retry_pending'|'accepted_simulated'|'failed_permanent'|'manual_review';
type PublicRecord={synthetic:true;externalDelivery:false;kind:EmailKind;idempotencyKey:string;state:State;attempts:number;createdAt:number;nextAttemptAt:number|null;lastOutcome:FixtureOutcome|'disabled'|null;providerFixtureId:string|null};
type Entry={record:PublicRecord;message:Message;fingerprint:string;actionExpiry:number|null};
const kinds=new Set<EmailKind>(['invitation','password_recovery','email_verification','payment_receipt']);
const REF=/^DEMO-[A-Z0-9][A-Z0-9_-]{0,79}$/;
const ADDRESS=/^[a-z0-9][a-z0-9._+-]{0,63}@athlyon\.invalid$/;
const sha=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const html=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]??c));
const texts={
 invitation:{subject:'Athlyon • Convite de acesso (demonstração)',heading:'Convite para sua equipe',intro:'Uma organização de demonstração registrou um convite para você.',label:'Consultar convite fictício',path:'convite'},
 password_recovery:{subject:'Athlyon • Recuperação de acesso (demonstração)',heading:'Redefinir senha',intro:'Uma solicitação fictícia de recuperação de acesso foi registrada.',label:'Consultar recuperação fictícia',path:'recuperar'},
 email_verification:{subject:'Athlyon • Confirmação de e-mail (demonstração)',heading:'Confirmar endereço de e-mail',intro:'Uma verificação fictícia de endereço foi solicitada.',label:'Consultar confirmação fictícia',path:'confirmar'},
 payment_receipt:{subject:'Athlyon • Recibo de exemplo',heading:'Recibo de exemplo',intro:'Registro exclusivamente sintético. Nenhum pagamento, cobrança ou documento fiscal real foi emitido.',label:'',path:''},
};
function validate(input:unknown):FixtureEvent{
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid fixture event');
 const v=input as Record<string,unknown>,kind=v.kind as EmailKind;
 if(!kinds.has(kind))throw Error('Unknown transactional template');
 const common=['kind','tenantRef','unitRef','eventRef','to','displayName'];
 const expected=kind==='payment_receipt'?[...common,'receiptRef','amountMinor','currency']:[...common,'actionRef','expiresMinutes'];
 if(Object.keys(v).length!==expected.length||Object.keys(v).some(k=>!expected.includes(k)))throw Error('Unexpected fixture fields');
 for(const f of ['tenantRef','unitRef','eventRef',kind==='payment_receipt'?'receiptRef':'actionRef'])if(typeof v[f]!=='string'||!REF.test(v[f] as string))throw Error('Use only DEMO references');
 if(typeof v.to!=='string'||!ADDRESS.test(v.to)||typeof v.displayName!=='string'||!v.displayName.startsWith('Pessoa Exemplo ')||v.displayName.length>100||/[\p{Cc}\p{Cf}]/u.test(v.displayName))throw Error('Synthetic recipient required');
 if(kind==='payment_receipt'){
  if(v.currency!=='BRL'||!Number.isSafeInteger(v.amountMinor)||Number(v.amountMinor)<0||Number(v.amountMinor)>100_000_000)throw Error('Invalid synthetic receipt amount');
 }else if(!Number.isInteger(v.expiresMinutes)||Number(v.expiresMinutes)<1||Number(v.expiresMinutes)>1440)throw Error('Invalid synthetic expiry');
 return {...v} as FixtureEvent;
}
export function renderFixtureEmail(input:unknown):Message{
 const v=validate(input),t=texts[v.kind];
 const salutation='Olá, '+v.displayName+'.';
 const action=v.kind!=='payment_receipt'?new URL('/'+t.path+'?ref='+encodeURIComponent(v.actionRef),'https://athlyon.invalid').href:null;
 const disclaimer='DEMONSTRAÇÃO LOCAL. Este e-mail não foi enviado. Não use links ou dados fictícios em uma conta real.';
 const detail=v.kind==='payment_receipt'?[
  'Referência: '+v.receiptRef,
  'Valor de exemplo: '+(v.amountMinor/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),
 ]:['Validade representada: '+v.expiresMinutes+' minuto(s).','Se não solicitou esta ação, ignore o exemplo.'];
 const plain=[t.heading,salutation,t.intro,...detail,...(action?[t.label+': '+action]:[]),disclaimer].join('\n\n');
 return {from:'Athlyon Demonstração <transacional@athlyon.invalid>',to:[v.to],reply_to:'suporte@athlyon.invalid',subject:t.subject,
 html:'<!doctype html><html lang="pt-BR" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+html(t.subject)+'</title></head><body><main lang="pt-BR" dir="ltr" style="max-width:560px;margin:0 auto;padding:24px;font-family:Arial,sans-serif;color:#161621;background:#fff;font-size:16px;line-height:1.55"><p style="font-weight:bold">Athlyon · Demonstração</p><h1 style="font-size:24px">'+html(t.heading)+'</h1>'+[salutation,t.intro,...detail].map(x=>'<p>'+html(x)+'</p>').join('')+(action?'<p><a style="display:inline-block;padding:12px 20px;color:#fff;background:#4630b8;font-weight:bold" href="'+html(action)+'">'+html(t.label)+'</a></p>':'')+'<p style="color:#4b4b58;font-size:14px">'+html(disclaimer)+'</p></main></body></html>',
 text:plain};
}
function keyFor(v:FixtureEvent){return 'athlyon-fixture/'+v.kind+'/'+sha([v.tenantRef,v.unitRef,v.eventRef].join('\0'));}
export type FixtureResendRequest={method:'POST';endpoint:'https://api.resend.com/emails';headers:{'Content-Type':'application/json';'Idempotency-Key':string};body:Message};
// This adapter stores the intended API contract only; it cannot make HTTP requests.
export class ResendFixtureAdapter{
 readonly mode='resend-fixture';
 private readonly outcomes:FixtureScenario[];
 private readonly requests:FixtureResendRequest[]=[];
 private readonly accepted=new Map<string,{hash:string;fixtureId:string}>();
 constructor(outcomes:readonly FixtureScenario[]=['accepted']){this.outcomes=[...outcomes];}
 record(input:FixtureResendRequest):{outcome:FixtureOutcome;fixtureId:string|null}{
  const copy=structuredClone(input);this.requests.push(copy);
  const key=copy.headers['Idempotency-Key'],hash=sha(JSON.stringify(copy.body)),prior=this.accepted.get(key);
  if(prior)return prior.hash===hash?{outcome:'accepted',fixtureId:prior.fixtureId}:{outcome:'idempotency_conflict',fixtureId:null};
  const result=this.outcomes.shift()??'accepted';
  if(result==='accepted'||result==='unknown_after_acceptance'){const fixtureId='DEMO-RESEND-'+sha(key).slice(0,20);this.accepted.set(key,{hash,fixtureId});return result==='unknown_after_acceptance'?{outcome:'unknown_outcome',fixtureId:null}:{outcome:'accepted',fixtureId};}
  return {outcome:result,fixtureId:null};
 }
 recordedRequests(){return structuredClone(this.requests);}
}
const MAX_ATTEMPTS=3,MAX_RETRY_MS=12*60*60*1000;
const retryable=new Set<FixtureOutcome>(['rate_limited','server_error','unknown_outcome']);
export class TransactionalEmailFixture{
 private readonly entries=new Map<string,Entry>();
 private readonly adapter:ResendFixtureAdapter|null;
 private readonly clock:()=>number;
 constructor(adapter:ResendFixtureAdapter|null=null,clock:()=>number=Date.now){this.adapter=adapter;this.clock=clock;}
 enqueue(input:unknown):PublicRecord{
  const event=validate(input),message=renderFixtureEmail(event),idempotencyKey=keyFor(event);
  const fingerprint=sha(JSON.stringify({message,expiry:event.kind==='payment_receipt'?null:event.expiresMinutes}));
  const existing=this.entries.get(idempotencyKey);
  if(existing){if(existing.fingerprint!==fingerprint)throw Error('Idempotency conflict: payload differs');return structuredClone(existing.record);}
  if(this.entries.size>=1000)throw Error('Fixture outbox limit reached');
  const now=this.clock();
  const record:PublicRecord={synthetic:true,externalDelivery:false,kind:event.kind,idempotencyKey,state:'pending',attempts:0,createdAt:now,nextAttemptAt:null,lastOutcome:null,providerFixtureId:null};
  this.entries.set(idempotencyKey,{record,message,fingerprint,actionExpiry:event.kind==='payment_receipt'?null:now+event.expiresMinutes*60_000});
  return structuredClone(record);
 }
 process(key:string):PublicRecord{
  const entry=this.entries.get(key);if(!entry)throw Error('Fixture event not found');
  const r=entry.record,now=this.clock();
  if(!['pending','retry_pending'].includes(r.state))return structuredClone(r);
  if(r.nextAttemptAt!==null&&now<r.nextAttemptAt)return structuredClone(r);
  if(!this.adapter){r.state='blocked';r.lastOutcome='disabled';return structuredClone(r);}
  if(entry.actionExpiry!==null&&now>=entry.actionExpiry||now-r.createdAt>=MAX_RETRY_MS){r.state='manual_review';r.nextAttemptAt=null;return structuredClone(r);}
  r.attempts++;
  const result=this.adapter.record({method:'POST',endpoint:'https://api.resend.com/emails',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:entry.message});
  r.lastOutcome=result.outcome;r.nextAttemptAt=null;
  if(result.outcome==='accepted'){r.state='accepted_simulated';r.providerFixtureId=result.fixtureId;}
  else if(!retryable.has(result.outcome)){r.state='failed_permanent';}
  else if(r.attempts>=MAX_ATTEMPTS){r.state='manual_review';}
  else{r.state='retry_pending';const delay=Math.max(result.outcome==='rate_limited'?60_000:0,1000*2**(r.attempts-1));r.nextAttemptAt=now+delay;}
  return structuredClone(r);
 }
 status(key:string):PublicRecord|null{const e=this.entries.get(key);return e?structuredClone(e.record):null;}
}
export function sampleFixture(kind:EmailKind):FixtureEvent{
 const common={kind,tenantRef:'DEMO-TENANT',unitRef:'DEMO-UNIT',eventRef:'DEMO-EVENT-'+kind.toUpperCase().replace(/_/g,'-'),to:'pessoa@athlyon.invalid',displayName:'Pessoa Exemplo Local'};
 return kind==='payment_receipt'?{...common,kind,receiptRef:'DEMO-RECIBO-01',amountMinor:10000,currency:'BRL'}:{...common,kind,actionRef:'DEMO-ACAO-01',expiresMinutes:30};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const kind=process.argv[2] as EmailKind,mode=process.argv[3]??'disabled';
 if(!kinds.has(kind)||!['disabled','resend-fixture'].includes(mode)||process.argv.length>4){console.error('Use: transactional-email-fixture.ts <invitation|password_recovery|email_verification|payment_receipt> [disabled|resend-fixture]');process.exitCode=2;}
 else{const outbox=new TransactionalEmailFixture(mode==='resend-fixture'?new ResendFixtureAdapter():null);const record=outbox.enqueue(sampleFixture(kind));console.log(JSON.stringify(outbox.process(record.idempotencyKey),null,2));}
}
