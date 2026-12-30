// Pure boundary validation for the future business application interface.
// No network, KYC, database, tenant provisioning, approval or payment. Checksum
// is not an official Receita registration/status or authority verification.
// Call only after body-size limits and trusted JSON parsing. Never log payloads,
// canonical records, idempotency fingerprints or validation input values.
import {createHmac} from 'node:crypto';
import {inspectCnpj} from './cnpj.mjs';
const REQUIRED=Object.freeze([
 'cnpj','legalName','businessEmail','businessPhone','cep','street','addressNumberComplement','neighborhood','city','uf',
 'representativeName','representativeRole','representativeEmail','declaredUnits','estimatedActiveStudents','representationPrivacyAcknowledged'
]);
const OPTIONAL=Object.freeze(['tradeName','website']);
const KEYS=new Set([...REQUIRED,...OPTIONAL]);
const STATES=new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
const DDD=new Set('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(' '));
// Permit Brazilian and other Unicode letters/combining marks, ordinary spaces,
// numbers and common name/address punctuation. No markup, invisible format
// controls, bidi overrides, line breaks, replacement chars or unpaired surrogates.
const safeChars=/^[\p{L}\p{M}\p{N} .,'’&()\-–/ºª#+:]+$/u;
const unsafeUnicode=/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\uFFFD\p{Zl}\p{Zp}]/u;
export class BusinessApplicationValidationError extends Error {
 constructor(field,code='invalid_value'){super('Invalid business application field: '+field);this.name='BusinessApplicationValidationError';this.field=field;this.code=code;}
}
const reject=(field,code)=>{throw new BusinessApplicationValidationError(field,code)};
function inputObject(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype)reject('application','invalid_shape');
 const keys=Object.keys(value);
 if(keys.length>KEYS.size||keys.some(k=>!KEYS.has(k)))reject('application','unknown_field');
 if(REQUIRED.some(k=>!Object.hasOwn(value,k)))reject('application','missing_field');
 return value;
}
function rawString(value,field,max){
 if(typeof value!=='string'||value.length>max||unsafeUnicode.test(value))reject(field);
 return value;
}
function text(value,field,max,{optional=false,min=1,letters=false}={}){
 if(optional&&(value===null||value===undefined))return null;
 const raw=rawString(value,field,max*2);
 const normalized=raw.normalize('NFC').replace(/\p{Zs}+/gu,' ').trim();
 if(optional&&!normalized)return null;
 if([...normalized].length<min||[...normalized].length>max||!safeChars.test(normalized)||!/[\p{L}\p{N}]/u.test(normalized)||letters&&!/\p{L}/u.test(normalized))reject(field);
 return normalized;
}
function email(value,field){
 const s=rawString(value,field,254).trim();
 if(!s||s.length>254||!/^[\x21-\x7E]+$/.test(s))reject(field);
 const parts=s.split('@');if(parts.length!==2)reject(field);
 const [local,domain]=parts;
 if(!local||local.length>64||!(/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local))||local.startsWith('.')||local.endsWith('.')||local.includes('..'))reject(field);
 const labels=domain.toLowerCase().split('.');
 if(labels.length<2||labels.some(k=>!k||k.length>63||!/^([a-z0-9]|[a-z0-9][a-z0-9-]*[a-z0-9])$/.test(k))||!/^[a-z][a-z0-9-]*[a-z0-9]$/.test(labels.at(-1)))reject(field);
 return local+'@'+labels.join('.');
}
function phone(value){
 const field='businessPhone',s=rawString(value,field,32).trim();
 if(!/^(?:(?:\+55|55)[ .-]?)?(?:\(\d{2}\)|\d{2})[ .-]?\d{4,5}[ .-]?\d{4}$/.test(s))reject(field);
 let digits=s.replace(/[^0-9]/g,'');
 if(s.startsWith('+')){if(!digits.startsWith('55')||![12,13].includes(digits.length))reject(field);digits=digits.slice(2)}
 else if([12,13].includes(digits.length)){if(!digits.startsWith('55'))reject(field);digits=digits.slice(2)}
 if(![10,11].includes(digits.length)||!DDD.has(digits.slice(0,2)))reject(field);
 const sub=digits.slice(2);
 if(!(/^[2-5]\d{7}$/.test(sub)||/^9\d{8}$/.test(sub))||/^(\d)\1+$/.test(sub))reject(field);
 return '+55'+digits;
}
function postal(value){
 const s=rawString(value,'cep',12).trim();
 if(!/^\d{5}-?\d{3}$/.test(s))reject('cep');
 const digits=s.replace('-','');if(digits==='00000000')reject('cep');return digits;
}
function website(value){
 if(value===null||value===undefined)return null;
 const field='website',s=rawString(value,field,300).trim();
 if(!s)return null;
 if(!/^https?:\/\//i.test(s)||/[\s\\]/u.test(s)||s.includes('?')||s.includes('#'))reject(field);
 const authority=s.replace(/^https?:\/\//i,'').split('/')[0];
 if(!authority||/[@:%]/.test(authority))reject(field);
 let u;try{u=new URL(s)}catch{reject(field)}
 // Public website URL is a declaration only, not a link fetch or existence
 // check. No credentials, ports, queries, fragments or literal IPs.
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||u.search||u.hash||!u.hostname.includes('.')||u.hostname.endsWith('.')||/^\d+(\.\d+)+$/.test(u.hostname)||u.hostname.endsWith('.local')||u.hostname.endsWith('.internal'))reject(field);
 if(u.hostname.split('.').some(l=>!l||l.length>63||!/^([a-z0-9]|[a-z0-9][a-z0-9-]*[a-z0-9])$/i.test(l)))reject(field);
 // Keep unambiguous plain public website paths. No encoded controls or path
 // data that a future renderer might decode differently.
 if(!/^[A-Za-z0-9/._~-]*$/.test(u.pathname)||u.href.length>300)reject(field);
 return u.href;
}
function count(value,field,min,max){
 if(!Number.isSafeInteger(value)||value<min||value>max)reject(field);
 return value;
}
export function validateBusinessApplication(input){
 const x=inputObject(input);
 const document=inspectCnpj(rawString(x.cnpj,'cnpj',32));if(!document)reject('cnpj','invalid_checksum');
 const uf=rawString(x.uf,'uf',4).trim().toUpperCase();if(!STATES.has(uf))reject('uf');
 if(x.representationPrivacyAcknowledged!==true)reject('representationPrivacyAcknowledged','acknowledgement_required');
 // Explicit stable property order for canonical representation. This
 // acknowledgement is not proof of legal representation or blanket LGPD
 // consent; the authority and lawful basis must still be assessed.
 return Object.freeze({
  cnpj:document.canonical,
  legalName:text(x.legalName,'legalName',160,{min:2,letters:true}),
  tradeName:text(x.tradeName,'tradeName',120,{optional:true,letters:true}),
  businessEmail:email(x.businessEmail,'businessEmail'),
  businessPhone:phone(x.businessPhone),
  website:website(x.website),
  cep:postal(x.cep),
  street:text(x.street,'street',160,{min:2,letters:true}),
  addressNumberComplement:text(x.addressNumberComplement,'addressNumberComplement',100),
  neighborhood:text(x.neighborhood,'neighborhood',100,{min:2,letters:true}),
  city:text(x.city,'city',100,{min:2,letters:true}),
  uf,
  representativeName:text(x.representativeName,'representativeName',120,{min:2,letters:true}),
  representativeRole:text(x.representativeRole,'representativeRole',100,{min:2,letters:true}),
  representativeEmail:email(x.representativeEmail,'representativeEmail'),
  declaredUnits:count(x.declaredUnits,'declaredUnits',1,100000),
  estimatedActiveStudents:count(x.estimatedActiveStudents,'estimatedActiveStudents',0,100000000),
  representationPrivacyAcknowledged:true,
 });
}
export function fingerprintBusinessApplication(input,secretBytes){
 // Use a separate server-side HMAC key, not a plain hash of personally
 // identifiable data. Caller must protect this fingerprint and key; equality
 // is not proof of identity, authority, duplicate registration or approval.
 if(!(secretBytes instanceof Uint8Array)||secretBytes.byteLength<32||secretBytes.byteLength>128)throw new Error('A server-only HMAC key of 32–128 bytes is required');
 const canonical=validateBusinessApplication(input);
 return createHmac('sha256',secretBytes).update('athlyon:business-application:v1\0').update(JSON.stringify(canonical),'utf8').digest('hex');
}
