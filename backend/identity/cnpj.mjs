// Pure lexical/checksum helper for the future authorized onboarding flow.
// Does not connect to Receita, prove existence, ownership, tax status or KYC.
const compact=/^[A-Za-z0-9]{12}[0-9]{2}$/;
const formatted=/^[A-Za-z0-9]{2}\.[A-Za-z0-9]{3}\.[A-Za-z0-9]{3}\/[A-Za-z0-9]{4}-[0-9]{2}$/;
const weights1=[5,4,3,2,9,8,7,6,5,4,3,2];
const weights2=[6,5,4,3,2,9,8,7,6,5,4,3,2];
function dv(value,weights) {
 const sum=weights.reduce((total,w,i)=>total+(value.charCodeAt(i)-48)*w,0);
 const r=sum%11;
 return String(r<2?0:11-r);
}
export function inspectCnpj(input) {
 if(typeof input!=='string'||input.length>32)return null;
 const raw=input.trim();
 if(!compact.test(raw)&&!formatted.test(raw))return null;
 const canonical=raw.replace(/[./-]/g,'').toUpperCase();
 // Reject degenerate placeholder, even though a raw checksum can be zero.
 if(/^0+$/.test(canonical))return null;
 const base=canonical.slice(0,12),first=dv(base,weights1),second=dv(base+first,weights2);
 if(canonical.slice(12)!==first+second)return null;
 return Object.freeze({canonical,root:base.slice(0,8),establishment:base.slice(8),checkDigits:first+second,format:/[A-Z]/.test(base)?'alphanumeric':'numeric'});
}
export const validCnpjChecksum=value=>inspectCnpj(value)!==null;
