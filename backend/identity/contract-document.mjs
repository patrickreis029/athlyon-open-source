// Local issuance helper only: no user data, no route, no electronic signing.
import {createHash} from 'node:crypto';
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {commercialContract} from '../../frontend/lib/commercial-contract.ts';
import {inspectCnpj} from './cnpj.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
// Review and version changes must deliberately update the pin. Never silently
// issue a PDF whose approved source changed after someone reviewed it.
export const PINNED_TEMPLATE_SHA256='cff8f355e9d35554cc6ffd20bf8563487ba939ed47b7a495da067d7f2fbbe137';
const templateVersion='ATHLYON-OSS-B2B-DEMO-V1';
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const requireValue=(ok,reason)=>{if(!ok)throw new Error(reason)};
const exact=(x,fields)=>requireValue(object(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k)),'Unexpected or missing field');
const ref=/^DEMO-[A-Z0-9_-]{1,70}$/;
const demoText=/^DEMO(?:\s|[-:])/u;
const fixtureExamples=new Set(['DEMO0000000162','DEMO0000000243']);
function canonicalJson(value){return JSON.stringify(value,(_key,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])):v)}
function utc(value){requireValue(typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value,'Canonical issuance date required');return value}
function fictionalText(value,label,max=160){requireValue(typeof value==='string'&&value.length<=max&&value.trim()===value&&demoText.test(value)&&!/[\u0000-\u001f\u007f]/u.test(value),'Synthetic '+label+' required');return value}
function template(){const text=canonicalJson(commercialContract);requireValue(sha(text)===PINNED_TEMPLATE_SHA256&&commercialContract.acceptanceEnabled===false&&commercialContract.sections.length===16,'Source template changed or is not the reviewed draft');requireValue(commercialContract.sections.every((section,i)=>section.title.startsWith((i+1)+'. ')&&section.paragraphs.length>0),'Invalid clause sequence');return JSON.parse(text)}
export function contractTemplateFingerprint(){const document=template();return Object.freeze({templateVersion,sourceVersion:document.version,templateSha256:PINNED_TEMPLATE_SHA256,clauseCount:document.sections.length,acceptanceEnabled:false});}

export function canonicalContractSnapshot(input){
 requireValue(process.env.NODE_ENV!=='production','Contract document fixture unavailable in production');
 exact(input,['expectedTemplateSha256','reviewRef','transactionRef','issuanceRef','issuedAt','company']);
 requireValue(input.expectedTemplateSha256===PINNED_TEMPLATE_SHA256,'Reviewed template digest mismatch');
 const refs=[input.reviewRef,input.transactionRef,input.issuanceRef];requireValue(refs.every(x=>typeof x==='string'&&ref.test(x))&&new Set(refs).size===3,'Distinct synthetic references required');
 exact(input.company,['legalName','cnpj','registeredAddress','representativeName','representativeCapacity']);
 const identity=inspectCnpj(input.company.cnpj);requireValue(identity&&fixtureExamples.has(identity.canonical),'Reserved DEMO fixture CNPJ required');
 const snapshot={schemaVersion:1,purpose:'synthetic_review_only',status:'unsigned_unverified',templateVersion,templateSha256:PINNED_TEMPLATE_SHA256,reviewRef:input.reviewRef,transactionRef:input.transactionRef,issuanceRef:input.issuanceRef,issuedAt:utc(input.issuedAt),company:{legalName:fictionalText(input.company.legalName,'legal name'),cnpj:identity.canonical,registeredAddress:fictionalText(input.company.registeredAddress,'address',240),representativeName:fictionalText(input.company.representativeName,'representative'),representativeCapacity:fictionalText(input.company.representativeCapacity,'capacity')},template:template()};
 const canonicalText=canonicalJson(snapshot);return {snapshot:JSON.parse(canonicalText),canonicalText,canonicalSha256:sha(canonicalText)};
}

/** Generate unsigned PDF bytes + separate receipt; caller must persist original artifact immutably. */
export async function issueContractDocument(input){
 const {snapshot,canonicalText,canonicalSha256}=canonicalContractSnapshot(input),doc=snapshot.template;
 const pdf=await PDFDocument.create();const normal=await pdf.embedFont(StandardFonts.TimesRoman),bold=await pdf.embedFont(StandardFonts.TimesRomanBold),italic=await pdf.embedFont(StandardFonts.TimesRomanItalic),mono=await pdf.embedFont(StandardFonts.Courier);
 // A4 white paper; standard WinAnsi fonts support all reviewed Portuguese glyphs.
 const W=595.28,H=841.89,M=54,contentW=W-2*M,BOTTOM=58;const black=rgb(.09,.09,.09),muted=rgb(.28,.28,.28),rule=rgb(.72,.72,.72);
 let page,y;const pages=[];
 function newPage(){page=pdf.addPage([W,H]);pages.push(page);y=H-55;page.drawText('ATHLYON  |  INSTRUMENTO COMERCIAL B2B', {x:M,y:H-30,font:bold,size:8,color:muted});page.drawLine({start:{x:M,y:H-38},end:{x:W-M,y:H-38},thickness:.5,color:rule});}
 function ensure(height){if(y-height<BOTTOM)newPage()}
 function lines(value,font,size){
  // Fail on unsupported glyphs instead of altering contractual wording.
  font.encodeText(value);
  const result=[];let line='';
  for(const word of value.split(' ')){const candidate=line?line+' '+word:word;if(font.widthOfTextAtSize(candidate,size)<=contentW){line=candidate;continue}if(line){result.push(line);line=''}if(font.widthOfTextAtSize(word,size)>contentW){let chunk='';for(const char of word){if(chunk&&font.widthOfTextAtSize(chunk+char,size)>contentW){result.push(chunk);chunk=''}chunk+=char}line=chunk}else line=word;}
  if(line)result.push(line);return result;
 }
 function text(value,{font=normal,size=11,leading=14,space=5,color=black}={}){for(const line of lines(value,font,size)){ensure(leading);page.drawText(line,{x:M,y:y-size,font,size,color});y-=leading}y-=space}
 function heading(value){ensure(42);text(value,{font:bold,size:12,leading:15,space:6});}
 function detail(label,value){text(label+': '+value,{font:normal,size:10.5,leading:13.5,space:3});}
 newPage();text(doc.title,{font:bold,size:20,leading:24,space:8});text(doc.subtitle,{font:italic,size:11,leading:14,color:muted,space:12});
 text('MINUTA DE DEMONSTRAÇÃO — NÃO ASSINAR',{font:bold,size:12,leading:16,space:10});text(doc.status,{font:italic,size:10.5,leading:13,space:8});
 heading('Identificação do documento');detail('Versão técnica',snapshot.templateVersion);detail('Versão editorial',doc.version);detail('Referência de revisão fictícia',snapshot.reviewRef);detail('Referência da transação',snapshot.transactionRef);detail('Referência da emissão',snapshot.issuanceRef);detail('Data da emissão (UTC)',snapshot.issuedAt);
 text('SHA-256 do texto canônico desta emissão:',{font:bold,size:10,leading:13,space:1});text(canonicalSha256,{font:mono,size:9,leading:13,space:6});text('SHA-256 da versão-fonte:',{font:bold,size:10,leading:13,space:1});text(snapshot.templateSha256,{font:mono,size:9,leading:13,space:9});
 heading('Partes e representação');detail('Contratada',doc.provider.legalName);detail('CNPJ',doc.provider.cnpj);detail('Produto',doc.provider.product);text(doc.provider.verification,{font:italic,size:10,leading:13,color:muted,space:7});detail('Contratante (ficção)',snapshot.company.legalName);detail('CNPJ de exemplo',snapshot.company.cnpj);detail('Endereço fictício',snapshot.company.registeredAddress);detail('Representante fictício',snapshot.company.representativeName);detail('Qualidade fictícia',snapshot.company.representativeCapacity);
 heading('Resumo da proposta em revisão');detail('Período experimental',doc.summary.trialLabel);detail('Mensalidade de referência',doc.summary.monthlyFee+' '+doc.summary.billingUnit);detail('Implantação',doc.summary.setupFee);text(doc.summary.aboveLimit);text(doc.summary.optIn);text(doc.summary.variableFee);
 for(const section of doc.sections){heading(section.title);for(const paragraph of section.paragraphs)text(paragraph,{space:6});y-=5;}
 heading('Estado da formalização');text(doc.acceptance);text('EMISSÃO LOCAL FICTÍCIA. Não assinada. Identidade, poderes, autoria e integridade de assinatura não foram verificados. O PDF não representa um contrato celebrado, não inicia teste gratuito e não autoriza cobrança.',{font:bold,size:10.5,leading:14,space:8});text('O hash binário SHA-256 deste PDF será registrado separadamente no comprovante da emissão, nunca no próprio arquivo que o origina.',{font:italic,size:10,leading:13,space:6});
 for(const [i,p] of pages.entries()){p.drawLine({start:{x:M,y:42},end:{x:W-M,y:42},thickness:.5,color:rule});p.drawText(snapshot.issuanceRef+'  |  MINUTA FICTÍCIA NÃO ASSINADA',{x:M,y:29,font:normal,size:7.5,color:muted});const n='Página '+(i+1)+' de '+pages.length;p.drawText(n,{x:W-M-normal.widthOfTextAtSize(n,8),y:17,font:normal,size:8,color:muted});}
 pdf.setTitle(doc.title);pdf.setAuthor('Athlyon — emissão fictícia');pdf.setSubject('Minuta para revisão, sem aceite ou assinatura');pdf.setCreationDate(new Date(snapshot.issuedAt));pdf.setModificationDate(new Date(snapshot.issuedAt));
 const bytes=await pdf.save();return {bytes,canonicalText,canonicalSha256,pdfSha256:sha(bytes),templateSha256:snapshot.templateSha256,templateVersion:snapshot.templateVersion,issuanceRef:snapshot.issuanceRef,transactionRef:snapshot.transactionRef,issuedAt:snapshot.issuedAt,pageCount:pages.length,synthetic:true,signed:false,signatureVerified:false};
}
