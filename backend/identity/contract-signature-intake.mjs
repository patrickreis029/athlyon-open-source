// Synthetic reviewer-side guard only. No upload, storage, GOV.BR or ITI call,
// cryptographic signature validation, real identity verification or acceptance.
// The caller must be trusted admin backend code; never derive authorization or
// review attestation from a self-asserted browser object. Production disabled.
import {createHash} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {PINNED_TEMPLATE_SHA256} from './contract-document.mjs';
import {inspectCnpj} from './cnpj.mjs';
const MAX_SIGNED=10*1024*1024,MAX_ORIGINAL=2*1024*1024,MAX_REPORT=2*1024*1024;
const hash=/^[a-f0-9]{64}$/,ref=/^DEMO-[A-Z0-9_-]{1,70}$/;
const sha=x=>createHash('sha256').update(x).digest('hex');
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const requireValue=(ok,msg)=>{if(!ok)throw new Error(msg)};
const exact=(x,fields)=>requireValue(object(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k)),'Unexpected or missing field');
const canonicalJson=value=>JSON.stringify(value,(_key,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const refs=(...values)=>requireValue(values.every(v=>typeof v==='string'&&ref.test(v)),'Synthetic reference required');
const hashes=(...values)=>requireValue(values.every(v=>typeof v==='string'&&hash.test(v)),'SHA-256 required');
function instant(value){requireValue(typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value,'Canonical UTC timestamp required');return Date.parse(value);}
function pdfBytes(value,max,label){requireValue(value instanceof Uint8Array&&value.byteLength>=16&&value.byteLength<=max,label+' PDF size/type invalid');const bytes=Buffer.from(value);requireValue(/^%PDF-(?:1\.[0-7]|2\.0)(?:\r\n|\r|\n)/.test(bytes.subarray(0,16).toString('latin1'))&&/%%EOF[\t\n\r ]*$/.test(bytes.subarray(Math.max(0,bytes.length-128)).toString('latin1')),label+' PDF header/trailer invalid');return bytes;}
function lastXref(bytes){const tail=bytes.subarray(Math.max(0,bytes.length-512)).toString('latin1'),m=/startxref\s+(\d+)\s+%%EOF[\t\n\r ]*$/.exec(tail);if(!m)return null;const n=Number(m[1]);return Number.isSafeInteger(n)&&n>=0&&n<bytes.length?n:null}
// Strict supported framing: exact original bytes followed by a classic xref
// incremental update whose /Prev points at the exact original last xref.
// This proves prefix/framing only. An update may replace old PDF objects, so
// even a matching prefix and unchanged page count do NOT prove content, signer,
// valid signature ByteRange, trust chain or absence of visual overlays.
function incrementalEvidence(original,signed){
 if(signed.length<=original.length||!signed.subarray(0,original.length).equals(original))return 'original_prefix_not_matched';
 const prev=lastXref(original),current=lastXref(signed);if(prev===null||current===null||current<original.length)return 'incremental_framing_unsupported';
 const suffix=signed.subarray(current).toString('latin1');if(!/^xref\s/.test(suffix))return 'incremental_framing_unsupported';
 // Only one straightforward classic trailer, exact /Prev offset. Any other
 // format goes to manual review, even if it might be a legitimate signature.
 const trailer=/\btrailer\s*<<([\s\S]*?)>>\s*startxref\s+\d+\s+%%EOF[\t\n\r ]*$/.exec(suffix);if(!trailer||/<<|>>/.test(trailer[1]))return 'incremental_framing_unsupported';
 const prevFields=[...trailer[1].matchAll(/\/Prev\s+(\d+)\b/g)];if(prevFields.length!==1||Number(prevFields[0][1])!==prev)return 'incremental_framing_unsupported';
 return 'original_prefix_confirmed';
}
const result=(status,reason,metadata)=>Object.freeze({status,reason,...metadata,synthetic:true,signatureCryptographicallyVerified:false,officialReportAuthenticated:false,signatureVerified:false,acceptanceRecorded:false,activationAuthorized:false});
export async function reviewContractSignature(input){
 requireValue(process.env.NODE_ENV!=='production','Signature intake fixture unavailable in production');
 exact(input,['issuance','signedBytes','claimedSignedSha256','candidate','admin','review','reportBytes','priorReviews']);const {issuance,candidate,admin,review,priorReviews}=input;
 exact(issuance,['bytes','canonicalText','canonicalSha256','pdfSha256','templateSha256','templateVersion','issuanceRef','transactionRef','issuedAt','pageCount','synthetic','signed','signatureVerified']);
 requireValue(issuance.synthetic===true&&issuance.signed===false&&issuance.signatureVerified===false,'Expected unsigned synthetic issuance');refs(issuance.issuanceRef,issuance.transactionRef);hashes(issuance.pdfSha256,issuance.canonicalSha256,issuance.templateSha256,input.claimedSignedSha256);
 requireValue(issuance.templateSha256===PINNED_TEMPLATE_SHA256&&typeof issuance.canonicalText==='string'&&Buffer.byteLength(issuance.canonicalText)<=256*1024&&sha(issuance.canonicalText)===issuance.canonicalSha256,'Original canonical digest mismatch');
 let snapshot;try{snapshot=JSON.parse(issuance.canonicalText)}catch{throw new Error('Malformed canonical snapshot')}
 requireValue(object(snapshot)&&canonicalJson(snapshot)===issuance.canonicalText&&snapshot.templateSha256===PINNED_TEMPLATE_SHA256&&sha(canonicalJson(snapshot.template))===PINNED_TEMPLATE_SHA256&&snapshot.templateVersion===issuance.templateVersion&&snapshot.issuanceRef===issuance.issuanceRef&&snapshot.transactionRef===issuance.transactionRef&&snapshot.issuedAt===issuance.issuedAt&&snapshot.status==='unsigned_unverified'&&snapshot.purpose==='synthetic_review_only','Original canonical snapshot mismatch');
 const issuedAt=instant(issuance.issuedAt);requireValue(Number.isSafeInteger(issuance.pageCount)&&issuance.pageCount>=1&&issuance.pageCount<=100,'Invalid issued page count');
 const original=pdfBytes(issuance.bytes,MAX_ORIGINAL,'Original'),signed=pdfBytes(input.signedBytes,MAX_SIGNED,'Submitted'),report=pdfBytes(input.reportBytes,MAX_REPORT,'Review report');
 requireValue(sha(original)===issuance.pdfSha256,'Original PDF digest mismatch');const signedSha=sha(signed),reportSha=sha(report);requireValue(signedSha===input.claimedSignedSha256,'Submitted PDF digest mismatch');requireValue(reportSha!==signedSha&&reportSha!==issuance.pdfSha256,'Separate review report artifact required');
 exact(candidate,['candidateRef','canonicalCnpj','ownerSubject','approvalAuditRef','ownerAuthorityRef','representationMode','approved','ownerVerified']);refs(candidate.candidateRef,candidate.ownerSubject,candidate.approvalAuditRef,candidate.ownerAuthorityRef);const cnpj=inspectCnpj(candidate.canonicalCnpj);requireValue(cnpj&&['DEMO0000000162','DEMO0000000243'].includes(cnpj.canonical)&&cnpj.canonical===candidate.canonicalCnpj&&cnpj.canonical===snapshot.company?.cnpj&&['legalName','registeredAddress','representativeName','representativeCapacity'].every(k=>typeof snapshot.company[k]==='string'&&/^DEMO(?:\s|[-:])/u.test(snapshot.company[k])),'Candidate identity mismatch');requireValue(candidate.approved===true&&candidate.ownerVerified===true&&['individual','joint'].includes(candidate.representationMode),'Approved candidate and verified owner required');
 exact(admin,['actorRef','authorizationRef','authorized']);refs(admin.actorRef,admin.authorizationRef);requireValue(admin.authorized===true&&admin.actorRef!==candidate.ownerSubject,'Independent authorized admin required');
 exact(review,['reviewRef','candidateRef','approvalAuditRef','ownerSubject','ownerAuthorityRef','reviewerActorRef','adminAuthorizationRef','issuanceRef','canonicalSha256','originalPdfSha256','signedPdfSha256','reviewedAt','decision','officialReport','contentCheck','representationCheck']);
 refs(review.reviewRef,review.candidateRef,review.approvalAuditRef,review.ownerSubject,review.ownerAuthorityRef,review.reviewerActorRef,review.adminAuthorizationRef,review.issuanceRef);hashes(review.canonicalSha256,review.originalPdfSha256,review.signedPdfSha256);requireValue(instant(review.reviewedAt)>=issuedAt&&['approve','deny','manual_review'].includes(review.decision),'Review date/decision invalid');
 requireValue(review.candidateRef===candidate.candidateRef&&review.approvalAuditRef===candidate.approvalAuditRef&&review.ownerSubject===candidate.ownerSubject&&review.ownerAuthorityRef===candidate.ownerAuthorityRef&&review.reviewerActorRef===admin.actorRef&&review.adminAuthorizationRef===admin.authorizationRef&&review.issuanceRef===issuance.issuanceRef&&review.canonicalSha256===issuance.canonicalSha256&&review.originalPdfSha256===issuance.pdfSha256&&review.signedPdfSha256===signedSha,'Review identity or artifact mismatch');
 const v=review.officialReport,content=review.contentCheck,representation=review.representationCheck;
 exact(v,['source','reportRef','reportSha256','signedPdfSha256','signerSubject','result']);refs(v.reportRef,v.signerSubject);hashes(v.reportSha256,v.signedPdfSha256);requireValue(v.source==='ITI_VALIDAR_ATTESTED'&&v.reportSha256===reportSha&&v.signedPdfSha256===signedSha&&v.signerSubject===candidate.ownerSubject&&['approved','denied','pending'].includes(v.result),'Official report attestation mismatch');
 exact(content,['evidenceRef','result','canonicalSha256','originalPdfSha256','signedPdfSha256']);refs(content.evidenceRef);hashes(content.canonicalSha256,content.originalPdfSha256,content.signedPdfSha256);requireValue(content.canonicalSha256===issuance.canonicalSha256&&content.originalPdfSha256===issuance.pdfSha256&&content.signedPdfSha256===signedSha&&['approved','denied','pending'].includes(content.result),'Content review mismatch');
 exact(representation,['evidenceRef','result','ownerSubject','authorityRef','mode']);refs(representation.evidenceRef,representation.ownerSubject,representation.authorityRef);requireValue(representation.ownerSubject===candidate.ownerSubject&&representation.authorityRef===candidate.ownerAuthorityRef&&representation.mode===candidate.representationMode&&['approved','denied','pending'].includes(representation.result),'Representation check mismatch');
 requireValue(new Set([review.reviewRef,v.reportRef,content.evidenceRef,representation.evidenceRef]).size===4,'Distinct review evidence references required');
 requireValue(Array.isArray(priorReviews)&&priorReviews.length<=1000,'Bounded trusted review history required');
 for(const prior of priorReviews){exact(prior,['issuanceRef','signedPdfSha256','reviewRef','status','reportRef','reportSha256']);refs(prior.issuanceRef,prior.reviewRef,prior.reportRef);hashes(prior.signedPdfSha256,prior.reportSha256);requireValue(['attestation_recorded_fixture','manual_review','rejected'].includes(prior.status),'Invalid review history status');}
 const meta={issuanceRef:issuance.issuanceRef,candidateRef:candidate.candidateRef,canonicalSha256:issuance.canonicalSha256,originalPdfSha256:issuance.pdfSha256,signedPdfSha256:signedSha,reviewRef:review.reviewRef,reportRef:v.reportRef,reportSha256:reportSha,reviewedAt:review.reviewedAt};
 if(priorReviews.some(p=>p.reviewRef===review.reviewRef||p.reportRef===v.reportRef||p.reportSha256===reportSha||p.issuanceRef===issuance.issuanceRef&&(p.signedPdfSha256===signedSha||p.status==='attestation_recorded_fixture')))return result('duplicate','review_already_recorded',meta);
 if(review.decision==='deny'||v.result==='denied'||content.result==='denied'||representation.result==='denied')return result('rejected','review_or_evidence_denied',meta);
 const framing=incrementalEvidence(original,signed);if(framing!=='original_prefix_confirmed')return result('manual_review',framing,meta);
 let issuedPages,submittedPages;try{issuedPages=(await PDFDocument.load(original)).getPageCount();submittedPages=(await PDFDocument.load(signed)).getPageCount();await PDFDocument.load(report);}catch{return result('manual_review','pdf_parse_unconfirmed',meta)}
 if(issuedPages!==issuance.pageCount||submittedPages!==issuedPages)return result('manual_review','page_count_not_matched',meta);
 if(candidate.representationMode!=='individual')return result('manual_review','joint_representation_unimplemented',meta);
 if(review.decision!=='approve'||v.result!=='approved'||content.result!=='approved'||representation.result!=='approved')return result('manual_review','review_evidence_incomplete',meta);
 // Record only the simulated admin's attestations. Prefix + page count is not
 // content/crypto verification. A real validator must be independent and
 // confirm the signed file digest and entire visible/semantic document.
 return result('attestation_recorded_fixture','admin_review_attested_not_cryptographically_verified',{...meta,originalPrefixConfirmed:true,pageCount:issuedPages,contentMatchAttested:true,representationAttested:true,reportResultAttested:true});
}
